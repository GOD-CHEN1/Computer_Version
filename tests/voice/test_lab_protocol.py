"""用本机假服务验证实验室 TTS 的取消协议；不依赖 SSH、GPU 或真实模型。"""

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from voice import lab

TASK_ID = "a" * 32


class FakeLab:
    """够用的 HTTP 假服务：流式吐 PCM，支持 /tts/{id}/cancel。"""

    def __init__(self, *, header_delay=0.0, chunk_delay=0.05, chunks=100):
        self.header_delay = header_delay
        self.chunk_delay = chunk_delay
        self.chunks = chunks
        self.cancelled = []
        self.cancel_seen = threading.Event()
        self.request_started = threading.Event()
        self.requests = 0
        fake = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.0"

            def log_message(self, *args):
                pass

            def _json(self, payload):
                body = json.dumps(payload).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                length = int(self.headers.get("Content-Length") or 0)
                self.rfile.read(length)
                if self.path.endswith("/cancel"):
                    task_id = self.path.split("/")[-2]
                    fake.cancelled.append(task_id)
                    fake.cancel_seen.set()
                    self._json({"ok": True, "cancelled": True})
                    return
                fake.requests += 1
                fake.request_started.set()
                if fake.header_delay:
                    time.sleep(fake.header_delay)
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("X-Sample-Rate", "22050")
                self.send_header("X-Task-ID", TASK_ID)
                self.end_headers()
                try:
                    for _ in range(fake.chunks):
                        if fake.cancel_seen.wait(timeout=fake.chunk_delay):
                            return
                        self.wfile.write(b"\x00\x01" * 64)
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError):
                    pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}"

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def fake_lab(monkeypatch):
    fake = FakeLab(chunk_delay=0.01, chunks=3)
    monkeypatch.setenv("PSYCHE_TTS_URL", fake.url)
    yield fake
    fake.close()


def test_stream_delivers_pcm_without_cancelling(fake_lab):
    chunks = list(lab.synthesize("你好。", voice="B"))
    assert len(b"".join(pcm for pcm, _ in chunks)) == 3 * 128
    assert {rate for _, rate in chunks} == {22050}
    assert fake_lab.cancelled == []


def test_cancel_while_task_is_queued_over_http(monkeypatch):
    # 排队中：响应头已到（带 X-Task-ID），但一直没有音频块。
    fake = FakeLab(header_delay=0.0, chunk_delay=2.0, chunks=100)
    monkeypatch.setenv("PSYCHE_TTS_URL", fake.url)
    started = time.monotonic()
    try:
        chunks = list(lab.synthesize(
            "慢慢来。", "gentle", cancelled=lambda: time.monotonic() > started + 0.15,
            voice="B"))
        assert chunks == []
        assert time.monotonic() - started < 1.5
        assert fake.cancel_seen.wait(2.0)
        assert fake.cancelled == [TASK_ID]
    finally:
        fake.close()


def test_cancel_before_response_headers_over_http(monkeypatch):
    # 首包前：服务端迟迟不发响应头，生成器先退出；reader 拿到头后补发取消。
    fake = FakeLab(header_delay=0.4, chunk_delay=0.01, chunks=3)
    monkeypatch.setenv("PSYCHE_TTS_URL", fake.url)
    started = time.monotonic()
    try:
        chunks = list(lab.synthesize(
            "慢慢来。", "gentle", cancelled=lambda: time.monotonic() > started + 0.1,
            voice="B"))
        assert chunks == []
        assert fake.cancel_seen.wait(2.0)
        assert fake.cancelled == [TASK_ID]
    finally:
        fake.close()


def test_cancel_after_first_chunk_releases_the_request(monkeypatch):
    # 半句取消 / 断开：已经读到音频后不再继续，客户端必须通知服务端终结任务。
    fake = FakeLab(chunk_delay=0.2, chunks=100)
    monkeypatch.setenv("PSYCHE_TTS_URL", fake.url)
    try:
        gen = lab.synthesize("慢慢来。", voice="B")
        assert next(gen)
        gen.close()
        assert fake.cancel_seen.wait(2.0)
        assert fake.cancelled == [TASK_ID]
    finally:
        fake.close()
