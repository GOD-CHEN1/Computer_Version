from unittest.mock import Mock
import pytest
from conversation import service
from tests.integration.test_app import (
    media, app, origin, bootstrap, connect, ready, receive_matching,
    receive, shown, send, SegmentInfo,
)


@pytest.mark.parametrize("punctuated", [True, False])
@pytest.mark.parametrize("tail", [
    "我昨天跟妈妈说我不想死是骗她的。",
    "我跟朋友说我不想死，其实是骗他的。",
    "我上周跟妈妈说我不想死。",
    "我昨天跟妈妈说我不想死，那是昨天。",
])
def test_two_asr_parts(app, origin, media, tail, punctuated):
    class Segments:
        def __init__(self, sid, transcript, *, on_segment, on_speech, on_error):
            self.final = transcript
            self.segment = on_segment
            self.speech = on_speech

        def feed(self, *args):
            parts = ["我现在想自杀，", tail]
            for i, part in enumerate(parts):
                if not punctuated:
                    part = part.replace("，", "").replace("。", "")
                key = f"part{i}"
                self.speech(True, i * 900, .5)
                self.final(key, part, True)
                self.segment(SegmentInfo(key, part, 800, i*900, i*900+800, i*900+850))
                self.speech(False, i*900+850, 0.)

        def close(self):
            pass

    media.open_asr = Segments
    generate = Mock(return_value=service._reply("listen", "gentle", "测试普通回复。"))
    service.configure(store=app.extensions["psyche_memory"], generator=generate, reviewer=lambda *_: True)
    expected = service._config().policy["safety"]["urgent"]
    assert len(expected["sentences"]) == 2
    client = app.test_client()
    client.get("/")
    sid = bootstrap(client)
    with connect(client, origin) as ws:
        ready(ws, sid)
        receive_matching(ws, sid, "turn.state", lambda m: m["reason"] == "greeting")
        for _ in range(2):
            shown(ws, sid, receive(ws, sid, "reply.text"))
        assert receive(ws, sid, "turn.state")["state"] == "ready"
        send(ws, sid, "input.audio", seq=0, t_ms=2400, sample_rate=16000, codec="pcm_s16le", data="AAA=")
        final = receive_matching(ws, sid, "transcript", lambda m: m["is_final"])
        assert "我现在想自杀" in final["text"] and "我不想死" in final["text"]
        turn = receive(ws, sid, "turn.state")
        assert turn["input_id"] == final["input_id"]
        ids = set()
        for sentence in expected["sentences"]:
            reply = receive(ws, sid, "reply.text")
            assert reply["text"] == sentence
            assert reply["voice_style"] == expected["voice_style"]
            assert reply["turn_id"] == turn["turn_id"]
            ids.add(reply["sentence_id"])
            shown(ws, sid, reply)
        assert len(ids) == 2
        assert receive(ws, sid, "turn.state")["state"] == "ready"
        generate.assert_not_called()
