import json
from pathlib import Path

import pytest

from vision.evaluation.metrics import compare, load, summarize

DEMO = Path(__file__).resolve().parents[2] / "vision/evaluation/samples/demo.jsonl"


@pytest.mark.parametrize("field,value", [
    ("trial_id", " "), ("clip", []), ("variant", 0), ("participant_id", {}),
    ("device", None), ("visual_quality", []), ("extra_clarifications", -1),
])
def test_reject_invalid_metadata(tmp_path, field, value):
    row = load(DEMO)[0]
    row[field] = value
    path = tmp_path / "invalid.jsonl"
    path.write_text(json.dumps(row), encoding="utf-8")
    with pytest.raises(ValueError, match=field):
        load(path)


def test_only_selected_complete_pairs_count():
    rows = load(DEMO)
    result = compare(rows, "vision_off", "vision_on")
    assert len(result["pairs"]) == 2 and result["changed"] == 1
    assert result["excluded"] == {"clip-03-occluded": ["vision_on 缺失"]}
    result = compare(rows + rows[:1], "vision_off", "vision_on")
    assert len(result["pairs"]) == 1 and result["changed"] == 0
    assert result["excluded"]["clip-01-hesitate"] == ["vision_off 重复"]
    with pytest.raises(ValueError):
        compare(rows, "vision_on", "vision_on")


@pytest.mark.parametrize("field,value", [("scenario", "handoff"), ("t_pause_ms", 0),
                                         ("participant_id", "other"), ("device", "another")])
def test_mismatched_annotations(field, value):
    a, b = load(DEMO)[:2]
    b[field] = value
    assert not compare([a, b], "vision_on", "vision_off")["pairs"]


def test_mutually_exclusive_timing_and_empty_data():
    rows = [dict(scenario="handoff", actual_action="respond", t_pause_ms=500,
                 t_decision_ms=t, t_first_audio_ms=t) for t in (100, 500, 1700, 1701, None)]
    stats = summarize(rows)
    assert stats["handoff"] == dict(early=1, on_time=2, late=1, missing=1)
    assert stats["missed_handoff_rate"] == 2 / 5
    assert stats["decision_wait_ms"]["n"] == stats["first_audio_wait_ms"]["n"] == 3
    assert stats["decision_wait_ms"]["median"] == 1200
    assert summarize([])["missed_handoff_rate"] is None
    assert not compare([], "vision_off", "vision_low")["pairs"]
