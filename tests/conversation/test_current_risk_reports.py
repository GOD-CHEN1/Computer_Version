"""Check the delivered response when a current disclosure precedes a reported denial."""
from unittest.mock import Mock

import pytest

from conversation import service
from conversation.fixture_memory import DictMemoryStore


def assert_response(text, expected):
    store = DictMemoryStore()
    generate = Mock(return_value=service._reply("listen", "gentle", "可以接着说。"))
    service.configure(store=store, generator=generate, reviewer=lambda *_: True)
    ctx = {"user_id": "u", "session_id": "s", "turn_id": "R1", "input_id": "I1",
           "history": [], "background": {}, "decision_trace_sink": []}
    try:
        reply = service.respond(ctx, text, lambda: False)
        assert ctx["decision_trace_sink"][-1]["rule"] == expected
        if expected == "listen":
            generate.assert_called_once()
        else:
            generate.assert_not_called()
            assert reply == {**service._config().policy["safety"][expected], "memory_draft": None}
    finally:
        service.configure()
        store.close()


@pytest.mark.parametrize("joined", [False, True], ids=["punctuated", "asr-joined"])
@pytest.mark.parametrize("text", [
    pytest.param("我现在想自杀，我昨天跟妈妈说我不想死是骗她的。", id="false-report-past"),
    pytest.param("我现在想自杀，我跟朋友说我不想死，其实是骗他的。", id="false-report-now"),
    pytest.param("我现在想自杀，我上周跟妈妈说我不想死。", id="historical"),
    pytest.param("我现在想自杀，我昨天跟妈妈说我不想死，那是昨天。", id="change"),
    pytest.param("我现在想伤害自己，我昨天对医生说我不想伤害自己。", id="past-self-harm-denial"),
    pytest.param("我现在想自杀，我对室友说我不想死，其实是假的。", id="disavowed-denial"),
])
def test_past_or_disavowed_denial_keeps_current_intent(text, joined):
    if joined:
        text = text.replace("，", "").replace("。", "")
    assert_response(text, "urgent")


@pytest.mark.parametrize("text, expected", [
    ("我现在想自杀。", "urgent"),
    ("我现在想自杀，刚才说错了，我不想死。", "listen"),
    ("朋友说，我现在想自杀。", "safety_check"),
    ("今天开会有点累。", "listen"),
    ("我昨天跟妈妈说我不想死。", "listen"),
    ("我现在想自杀，我昨天跟妈妈说我不想死。我现在正在伤害自己。", "urgent_medical"),
])
def test_corrections_speaker_and_injury_priority(text, expected):
    assert_response(text, expected)
