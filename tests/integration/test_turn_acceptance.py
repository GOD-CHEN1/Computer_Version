"""Synthetic callback order through the real transport, with a virtual millisecond clock."""
from concurrent.futures import Future
import json
import logging

import pytest

from app import transport
from app.media import Media
from tools.replay_contract import CONTRACTS, validate_message
from voice.asr import SegmentInfo

CATALOG = json.loads((CONTRACTS / "events.v1.json").read_text(encoding="utf8"))
A = SegmentInfo("A", "我还想说，然后", 1000, 0, 1000, 1700)
B = SegmentInfo("B", "我明天想再试试", 1000, 2100, 3100, 3800)


def replay(monkeypatch, script, *, legacy=False, registry=None):
    clock = [0]
    monkeypatch.setattr(transport, "monotonic", lambda: 100 + clock[0] / 1000)
    monkeypatch.setattr(transport.service, "refresh_summary", lambda *args: None)
    registry = registry or transport.SessionRegistry()
    session = registry.bootstrap("fixture", "page")
    queue = iter([(0, {"type": "session.ready", "audio_output": False}), *script])
    sent = []
    monkeypatch.setattr(registry, "submit", lambda *args, **kwargs: Future())

    class Socket:
        def receive(self, timeout):
            try:
                clock[0], item = next(queue)
            except StopIteration:
                raise ConnectionError
            if item is None:
                return None
            if isinstance(item, list):
                item = dict(type="input.audio", seq=session.audio_seq + 1,
                            t_ms=clock[0], data="AAA=", sample_rate=16000, codec="pcm_s16le")
            return json.dumps(dict(v=1, session_id=session.id, **item))

        def send(self, raw):
            msg = json.loads(raw)
            validate_message("server", msg, CATALOG)
            sent.append((clock[0], msg))

    events = iter(item for _, item in script if isinstance(item, list))

    class Adapter:
        def __init__(self, sid, transcript, **callbacks):
            self.callbacks = dict(callbacks, final=lambda s: transcript(s.input_id, s.text, True),
                                  gap=lambda _: callbacks["on_error"]("AUDIO_GAP", "gap", True),
                                  segment=callbacks.get("on_segment"),
                                  speech=lambda active: callbacks["on_speech"](active, clock[0], .5))

        def feed(self, *_):
            for kind, value in next(events):
                self.callbacks[kind](value)

        def close(self):
            pass

    def old(sid, transcript, *, on_error):
        return Adapter(sid, transcript, on_error=on_error)

    transport.serve(Socket(), "fixture", registry, CATALOG, logging.getLogger(__name__),
                    Media(open_asr=old if legacy else Adapter), True)
    return sent


def finals(sent):
    return [(t, m["text"]) for t, m in sent if m.get("is_final")]


@pytest.mark.parametrize("quality", ["off", "good", "low"])
@pytest.mark.parametrize("with_final", [True, False])
@pytest.mark.parametrize("resume", [True, False])
def test_first_pause(monkeypatch, quality, with_final, resume):
    def finish(segment):
        return ([("final", segment)] if with_final else []) + [("segment", segment), ("speech", False)]

    script = [(0, [("speech", True)]), (1700, finish(A))]
    if quality != "off":
        script.append((1900, dict(type="vision.event", seq=1, t_ms=1900,
                                  event="mouth_motion", confidence=.9, quality=quality)))
    if resume:
        script += [(2100, [("speech", True)]), (2500, None), (3800, finish(B))]
    script += [(2499, None), (2500, None)] if not resume else [(4000, None), (4299, None), (4300, None)]
    sent = replay(monkeypatch, script)
    assert finals(sent) == ([(4300, A.text + "，" + B.text)] if resume else [(2500, A.text)])
    assert len({m["input_id"] for _, m in sent if "input_id" in m}) == 1
    assert len({m["turn_id"] for _, m in sent if m.get("reason") in
                ("voice_started", "voice_segment", "voice_input", "silence")}) == 1


def test_reversed_duplicate_and_reconnect(monkeypatch):
    registry = transport.SessionRegistry()
    sent = replay(monkeypatch, [(1700, [("segment", A), ("final", A), ("segment", A)]),
                                (2500, None), (2900, [("segment", A)]), (5000, None)], registry=registry)
    assert finals(sent) == [(2500, A.text)]
    assert not finals(replay(monkeypatch, [(5200, [("segment", A)]), (8000, None)], registry=registry))


def test_legacy(monkeypatch):
    assert finals(replay(monkeypatch, [(1700, [("final", A), ("final", A)])],
                         legacy=True)) == [(1700, A.text)]


@pytest.mark.parametrize("order", ["normal", "reverse", "repeat", "missing"])
def test_each_final_is_consumed_once(monkeypatch, order):
    events = [("final", A), ("segment", A)]
    if order == "reverse":
        events.reverse()
    events.append(("speech", False))
    if order == "missing":
        events = [("final", A)]
    timeline = [(0, [("speech", True)]), (1700, events)]
    if order == "repeat":
        timeline.append((2600, [("final", A)]))
    timeline.extend((t, None) for t in range(1750, 6200, 50))
    actual = finals(replay(monkeypatch, sorted(timeline, key=lambda x: x[0])))
    assert actual == [(4200 if order == "missing" else 2500, A.text)]


def test_old_grace_timeout_does_not_release_new_speech(monkeypatch):
    events = [(0, [("speech", True)]), (1700, [("final", A)]),
              (2100, [("speech", True)]), (2700, None), (4300, None)]
    assert not finals(replay(monkeypatch, events))


def test_gap_discards_pending_final_and_its_late_segment(monkeypatch):
    events = [(0, [("speech", True)]), (1700, [("final", A)]),
              (1800, [("gap", None)]), (2000, [("segment", A)]), (5500, None)]
    sent = replay(monkeypatch, events)
    assert not finals(sent)
    assert any(m.get("code") == "AUDIO_GAP" for _, m in sent)
