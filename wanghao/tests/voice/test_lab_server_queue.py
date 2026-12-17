"""队列终态不丢音频：不加载模型，只测 _finish 的背压语义。"""

import queue
import threading
import time

import pytest

pytest.importorskip("torch", reason="服务端导入需要 torch")
pytest.importorskip("fastapi", reason="服务端导入需要 fastapi")

from wanghao.tools.voice import lab_tts_server as server


def _task(maxsize=1):
    return server.Task(
        task_id="t", request_id="r", req=None, voice="B", profile={},
        vec=None, alpha=1.0, factor=1.0, gen_kwargs={},
        out=queue.Queue(maxsize=maxsize),
    )


def test_finish_waits_instead_of_dropping_audio():
    task = _task()
    task.out.put_nowait(("data", b"audio"))
    worker = threading.Thread(target=server._finish, args=(task,))
    worker.start()
    worker.join(0.1)
    # 正常完成时队列满不能丢块；消费端读走一块后终态才能入队。
    assert worker.is_alive()
    assert task.out.get_nowait() == ("data", b"audio")
    worker.join(1.0)
    assert not worker.is_alive()
    assert task.out.get_nowait()[0] == "end"


def test_finish_drops_audio_only_after_cancel():
    task = _task()
    task.out.put_nowait(("data", b"audio"))
    task.cancel.set()
    server._finish(task)
    assert task.out.get_nowait()[0] == "end"


def test_finish_wait_is_bounded_when_client_never_reads(monkeypatch):
    # 客户端既不读也不取消时，不能无限占住唯一 worker。
    monkeypatch.setattr(server, "FINISH_TIMEOUT_S", 0.1)
    task = _task()
    task.out.put_nowait(("data", b"audio"))
    started = time.monotonic()
    server._finish(task)
    assert time.monotonic() - started < 2.0
    assert task.out.get_nowait()[0] == "end"
