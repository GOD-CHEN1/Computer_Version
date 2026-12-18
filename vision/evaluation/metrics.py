"""视觉对照实验的指标计算（对应 docs/demo-development-baseline.md §8「CV 增量」）。

读 JSONL 或 JSON 数组，每行一个 trial。字段定义见 annotations.schema.json。

用法：
    python vision/evaluation/metrics.py --log vision/evaluation/samples/demo.jsonl
    python vision/evaluation/metrics.py --log a.jsonl --compare vision_on vision_off
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

REQUIRED = ("trial_id", "clip", "variant", "scenario", "t_pause_ms", "actual_action")


def load(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8").strip()
    if not text:
        return []
    if text.startswith("["):
        rows = json.loads(text)
    else:
        rows = [json.loads(line) for line in text.splitlines() if line.strip()]
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("每条 trial 必须是 JSON 对象")
        missing = [key for key in REQUIRED if key not in row]
        if missing:
            raise ValueError(f"{row.get('trial_id', '?')}: 缺少字段 {', '.join(missing)}")
        for key in ("trial_id", "clip", "variant", "participant_id", "device"):
            if key in row and (not isinstance(row[key], str) or not row[key].strip()):
                raise ValueError(f"{key} 必须为非空字符串")
        if row.get("visual_quality", "unknown") not in ("good", "low", "unavailable", "unknown"):
            raise ValueError("visual_quality 无效")
        count = row.get("extra_clarifications", 0)
        if type(count) is not int or count < 0:
            raise ValueError("extra_clarifications 必须为非负整数")
        if row["scenario"] not in ("continue", "handoff") or row["actual_action"] not in ("wait", "respond"):
            raise ValueError(f"{row['trial_id']}: 场景或动作无效")
        for key in ("t_pause_ms", "t_decision_ms", "t_first_audio_ms"):
            if key != "t_pause_ms" and row.get(key) is None:
                continue
            if type(row[key]) is not int or row[key] < 0:
                raise ValueError(f"{row['trial_id']}: {key} 必须为非负整数")
    return rows


def rate(numerator: int, denominator: int) -> float | None:
    return None if denominator == 0 else numerator / denominator


def summarize(rows: list[dict]) -> dict:
    """抢话率 / 该接未接率 / 等待时长 / 额外澄清数。

    分母口径（与基线一致）：
      - 抢话率分母 = 标注为"继续说"的片段数，分子 = 系统在这些片段里提交了接话决定
      - 该接未接率分母 = 标注为"交棒"的片段数，分子 = 交棒后 HANDOFF_BUDGET_MS 内仍未决定接话
    """
    handoff_budget = 1200  # 基线：交棒后 1.2 s 仍未决定即计入"该接未接"

    continue_clips = [r for r in rows if r["scenario"] == "continue"]
    handoff_clips = [r for r in rows if r["scenario"] == "handoff"]

    barge_in = sum(1 for r in continue_clips if r.get("actual_action") == "respond")
    counts = dict(early=0, on_time=0, late=0, missing=0)
    decision_waits = []
    for row in handoff_clips:
        if row["actual_action"] != "respond" or row.get("t_decision_ms") is None:
            counts["missing"] += 1
            continue
        delay = row["t_decision_ms"] - row["t_pause_ms"]
        if delay < 0:
            counts["early"] += 1
            continue
        counts["late" if delay > handoff_budget else "on_time"] += 1
        decision_waits.append(delay)
    missed = counts["late"] + counts["missing"]
    audio_waits = [
        r["t_first_audio_ms"] - r["t_pause_ms"]
        for r in rows
        if r.get("t_first_audio_ms") is not None and r["t_first_audio_ms"] >= r["t_pause_ms"]
    ]

    qualities = defaultdict(int)
    for r in rows:
        qualities[r.get("visual_quality", "unknown")] += 1

    return {
        "trials": len(rows),
        "continue_clips": len(continue_clips),
        "handoff_clips": len(handoff_clips),
        "handoff": counts,
        "barge_in_rate": rate(barge_in, len(continue_clips)),
        "missed_handoff_rate": rate(missed, len(handoff_clips)),
        "decision_wait_ms": {
            "n": len(decision_waits),
            "median": round(statistics.median(decision_waits)) if decision_waits else None,
            "p95": round(percentile(decision_waits, 95)) if decision_waits else None,
        },
        "first_audio_wait_ms": {
            "n": len(audio_waits),
            "median": round(statistics.median(audio_waits)) if audio_waits else None,
            "p95": round(percentile(audio_waits, 95)) if audio_waits else None,
        },
        "extra_clarifications": sum(int(r.get("extra_clarifications", 0)) for r in rows),
        "visual_quality": dict(qualities),
    }


def percentile(values: list[float], p: float) -> float:
    if not values:
        return float("nan")
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    rank = (len(ordered) - 1) * (p / 100.0)
    low = int(rank)
    high = min(low + 1, len(ordered) - 1)
    weight = rank - low
    return ordered[low] * (1 - weight) + ordered[high] * weight


def fmt(value) -> str:
    if value is None:
        return "—"
    if isinstance(value, float):
        return f"{value * 100:.1f}%" if value <= 1 else f"{value:.1f}"
    return str(value)


def print_report(name: str, stats: dict) -> None:
    print(f"\n== {name} ==")
    print(f"  片段数              {stats['trials']}  (继续说 {stats['continue_clips']} / 交棒 {stats['handoff_clips']})")
    print(f"  抢话率              {fmt(stats['barge_in_rate'])}")
    print(f"  该接未接率          {fmt(stats['missed_handoff_rate'])}")
    print("  交棒 提前/按时/超时/未接  " + " / ".join(map(str, stats["handoff"].values())))
    wait = stats["decision_wait_ms"]
    print(f"  停顿→决定 中位/P95  {fmt(wait['median'])} / {fmt(wait['p95'])} ms (n={wait['n']})")
    audio = stats["first_audio_wait_ms"]
    print(f"  停顿→首声 中位/P95  {fmt(audio['median'])} / {fmt(audio['p95'])} ms (n={audio['n']})")
    print(f"  额外澄清数          {stats['extra_clarifications']}")
    print(f"  画面质量分布        {stats['visual_quality']}")


def compare(rows: list[dict], left: str, right: str) -> dict:
    """Only two unambiguous trials with identical annotations form a pair."""
    if left == right:
        raise ValueError("请选择两个不同的条件")
    by_clip = defaultdict(lambda: defaultdict(list))
    for row in rows:
        if row["variant"] in (left, right):
            by_clip[row["clip"]][row["variant"]].append(row)
    pairs, excluded = [], {}
    for clip, variants in sorted(by_clip.items()):
        issues = [f"{key} 缺失" if not variants[key] else f"{key} 重复"
                  for key in (left, right) if len(variants[key]) != 1]
        if not issues:
            a, b = variants[left][0], variants[right][0]
            issues = [key + " 不一致" for key in ("scenario", "t_pause_ms", "device", "participant_id")
                      if a.get(key) != b.get(key)]
        if issues:
            excluded[clip] = issues
        else:
            pairs.append((clip, a, b))
    return dict(pairs=pairs, excluded=excluded,
                changed=sum(a["actual_action"] != b["actual_action"] for _, a, b in pairs))


def paired(rows: list[dict], left: str, right: str) -> None:
    report = compare(rows, left, right)
    pairs = report["pairs"]
    for clip, issues in report["excluded"].items():
        print(f"  排除 {clip}（{'，'.join(issues)}）")
    if not pairs:
        print("未测（无有效配对）")
        return

    print(f"\n== 配对比较 {left} → {right}（{len(pairs)} 个 clip）==")
    for i, name in enumerate((left, right), 1):
        print_report(name, summarize([pair[i] for pair in pairs]))
    print("  clip                场景      决定变化        首声变化     动作")
    for clip, a, b in sorted(pairs):
        def delta(field):
            if a.get(field) is None or b.get(field) is None:
                return "—"
            return f"{(b[field] - a[field]) / 1000:+.2f}s"

        print(f"  {clip:<18} {a['scenario']:<9} {delta('t_decision_ms'):>8}      {delta('t_first_audio_ms'):>8}"
              f"     {a['actual_action']} → {b['actual_action']}")
    print(f"决策发生变化的 clip 数：{report['changed']} / {len(pairs)}")
    for person in sorted({a.get("participant_id") for _, a, _ in pairs if a.get("participant_id")}):
        group = [(a, b) for _, a, b in pairs if a.get("participant_id") == person]
        def correct(row):
            if row["scenario"] == "continue":
                return row["actual_action"] == "wait"
            return bool(summarize([row])["handoff"]["on_time"])
        changes = [int(correct(b)) - int(correct(a)) for a, b in group]
        print(f"  {person} 改善 {changes.count(1)}，恶化 {changes.count(-1)}，不变 {changes.count(0)}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--log", type=Path, required=True, help="trial 日志（JSONL 或 JSON 数组）")
    parser.add_argument("--compare", nargs=2, metavar=("LEFT", "RIGHT"), help="两个 variant 名做配对比较")
    args = parser.parse_args()

    try:
        rows = load(args.log)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 1
    if not rows:
        print("未测（日志为空）", file=sys.stderr)
        return 1

    if args.compare:
        if args.compare[0] == args.compare[1]:
            parser.error("请选择两个不同的条件")
        paired(rows, *args.compare)
        return 0

    overall = summarize(rows)
    print_report("全部", overall)
    for variant in sorted({row["variant"] for row in rows}):
        print_report(variant, summarize([row for row in rows if row["variant"] == variant]))

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
