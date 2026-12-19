"""The client-side vision_state aggregate stays out of the dialogue interface."""

from contextlib import closing
from copy import deepcopy

import pytest

from conversation import service
from conversation.memory import MemoryStore


@pytest.mark.parametrize("override", [
    pytest.param({}, id="fresh-high-quality"),
    pytest.param({"updated_at": 0}, id="stale"),
    pytest.param({"confidence": 0.1, "quality": {"good": 0, "low": 1, "unavailable": 0}}, id="low-quality"),
    pytest.param({"end": True, "interrupt": True, "cancel": True, "action": "closing",
                  "turn_id": "vision-only"}, id="unexpected-control-fields"),
])
def test_client_vision_summary_does_not_change_dialogue(override):
    history = [{"role": "user", "text": "我想准备答辩开场。", "turn_id": "R1", "ts": 1.0}]
    text = "我想继续聊聊今天上课的事情。"
    context = {
        "user_id": "user-a", "session_id": "session-1", "turn_id": "R2",
        "input_id": "I2", "background": {}, "history": history,
    }
    client_summary = {
        "engagement": "high", "affect_trend": "rising", "presence_ratio": 0.97,
        "gaze_on_ratio": 0.85, "mouth_active_ratio": 0.34, "head_turn_ratio": 0.15,
        "blink_count": 3, "blink_rate_per_min": 15, "blink_last_ms": 10500,
        "confidence": 0.94, "source": "synthetic-alignment-probe", "updated_at": 12000,
        "presence_at": 12000, "motion_at": 11700,
        "quality": {"good": 1, "low": 0, "unavailable": 0}, "frames": 36,
        **override,
    }
    candidate = {
        "intent": "listen", "sentences": ["你可以从刚才提到的课堂说起。"],
        "voice_style": "gentle", "memory_draft": None,
    }

    def take_snapshot(ctx):
        generation, review, trace = [], [], []

        def generate(payload):
            generation.append(deepcopy(payload))
            return dict(candidate)

        def approve(payload, reply):
            review.append(deepcopy((payload, reply)))
            return True

        with closing(MemoryStore(":memory:")) as store:
            service.configure(store=store, generator=generate, reviewer=approve)
            try:
                result = service.respond({**ctx, "decision_trace_sink": trace}, text, lambda: False)
                assert result["sentences"] == candidate["sentences"]
                assert len(generation) == len(review) == 1
                assert trace[0]["rule"] == "listen"
                summary = service.refresh_summary(ctx, text, history)
                assert summary["fields"]["goals"]
                assert service.list_memories(ctx["user_id"]) == []
                return result, generation, review, summary["fields"]
            finally:
                service.configure()

    baseline = take_snapshot(context)
    assert take_snapshot({**context, "vision_state": client_summary}) == baseline
