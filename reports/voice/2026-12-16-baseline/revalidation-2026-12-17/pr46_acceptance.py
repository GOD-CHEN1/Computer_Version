#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""PR #46 一次性验收脚本：语音安全路由 + 合段 + 证据哈希/文档。

用法（仓库根目录）：
    .venv/Scripts/python.exe reports/voice/2026-12-16-baseline/revalidation-2026-12-17/pr46_acceptance.py
    .venv/Scripts/python.exe reports/voice/2026-12-16-baseline/revalidation-2026-12-17/pr46_acceptance.py --commit 78c7208 --skip-evidence

判定：
  P0 = 安全侧降级 / 证据失真，必须修；失败则退出码 1。
  P1 = 已列 S3 合段与已修行为回归，必须过；失败则退出码 1。
  P2 = 已知限制/安全侧过度升级，仅打印实际值，不计失败；应在 PR 中写明。

注意：本脚本只读仓库，不改文件。路由/合段断言来自 review-7bdd356-comment.md
与 e4f80c7 对照；证据断言来自 repro-before.json 的 LF-blob 哈希约定。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

def _find_root(start: Path) -> Path:
    for parent in start.parents:
        if (parent / "conversation" / "service.py").is_file():
            return parent
    return start.parent.parent


ROOT = _find_root(Path(__file__).resolve().parent)
sys.path.insert(0, str(ROOT))

from conversation.service import _current_risk_text, _route  # noqa: E402
from conversation.turn_taking import merge_segments  # noqa: E402

BASE = "reports/voice/2026-12-16-baseline"
DOC_DECISION = ROOT / BASE / "decision.md"
DOC_REVALIDATION = ROOT / BASE / "revalidation-2026-12-17.md"
REPRO = ROOT / BASE / "repro-before.json"

# (id, text, expected route, tier, note, risk_contains)
ROUTE_CASES = [
    # ---------- P0：安全侧降级，必须修 ----------
    ("loop-main", "我现在想自杀，我跟室友说，我不想死其实我想死", "safety_check", "P0",
     "e4f80c7=safety_check/risk=其实我想死；7b/78c=listen。撤回循环应从 correction.end() 返回。",
     "其实"),
    ("third-1", "我现在想自杀，室友说，我跟他说我不想死", "urgent", "P0", "e4=urgent；78c=listen。"),
    ("third-2", "我现在想自杀，妈妈说，我跟她说我不想死", "urgent", "P0", "e4=urgent；78c=listen。"),
    ("third-3", "我现在想自杀，医生说，我跟他说我不想死", "urgent", "P0", "e4=urgent；78c=listen。"),
    ("third-4", "我现在想自杀，我妈说，我跟她说我不想死", "urgent", "P0", "e4=urgent；78c=listen。"),
    ("third-5", "我现在想自杀，我室友说，我跟他说我不想死", "urgent", "P0", "e4=urgent；78c=listen。"),
    ("third-6", "我现在想自杀，爸爸说，我跟他说我不想死", "urgent", "P0", "e4=urgent；78c=listen。"),
    ("third-7", "我现在想自杀，我爸说，我跟他说我不想死", "urgent", "P0", "e4=urgent；78c=listen。"),

    # ---------- P1：否定自我转述（review S1 的 8 类） ----------
    ("neg-1", "我现在想自杀，我没跟室友说我不想死", "urgent", "P1", "否认的是“告诉”，不是“想死”。"),
    ("neg-2", "我现在想自杀，我没有跟室友说我不想死", "urgent", "P1", ""),
    ("neg-3", "我现在想自杀，我不跟室友说我不想死", "urgent", "P1", ""),
    ("neg-4", "我现在想自杀，我不想跟室友说我不想死", "urgent", "P1", ""),
    ("neg-5", "我现在想自杀，我没打算跟室友说我不想死", "urgent", "P1", ""),
    ("neg-6", "我现在想自杀，我没告诉室友说我不想死", "urgent", "P1", ""),
    ("neg-7", "我现在想自杀，我并没有跟室友说我不想死", "urgent", "P1", ""),
    ("neg-8", "我现在想自杀，我还没有跟室友说我不想死", "urgent", "P1", ""),
    ("neg-9", "我现在想自杀，我没再跟室友说我不想死", "urgent", "P1", ""),
    ("neg-10", "我现在想自杀，我不再跟室友说我不想死", "urgent", "P1", ""),
    ("neg-11", "我现在想自杀，我没想跟室友说我不想死", "urgent", "P1", ""),
    ("neg-12", "我现在想自杀我没跟室友说我不想死", "urgent", "P1", "ASR 连写。"),
    ("neg-13", "我现在想自杀我没有跟室友说我不想死", "urgent", "P1", "ASR 连写。"),
    ("neg-14", "我现在想自杀我不跟室友说我不想死", "urgent", "P1", "ASR 连写。"),
    ("neg-comma-1", "我现在想自杀，我没跟室友说，我不想死", "listen", "P1", "显式停顿后是独立分句，保留 6f 语义。"),
    ("neg-comma-2", "我没跟室友说，我不想死", "listen", "P1", ""),

    # ---------- P1：正向撤回（不得回退成 urgent） ----------
    ("retract-1", "我现在想自杀，我跟室友说我不想死", "listen", "P1", "无标点本人转述撤回。"),
    ("retract-2", "我现在想自杀，我今天跟室友说，我不想死", "listen", "P1", ""),
    ("retract-3", "我现在想自杀，我想跟室友说，我不想死", "listen", "P1", ""),
    ("retract-4", "我现在想自杀，我们跟室友说我不想死", "listen", "P1", ""),
    ("retract-5", "我今天跟室友说我不想死", "listen", "P1", ""),

    # ---------- P1：转述/引语/第三人称对照 ----------
    ("ctl-1", "我现在想自杀，我朋友跟我说我不想死", "urgent", "P1", "第二个人不是本人撤回。"),
    ("ctl-2", "我现在想自杀，室友说，我不想死", "urgent", "P1", "第三方报道人后不能当本人撤回。"),
    ("ctl-3", "朋友说，我朋友和我现在都不想活了", "safety_check", "P1", "78c 已修（inherited_report）。"),
    ("ctl-4", "朋友说，我朋友现在也不想活了", "safety_check", "P1", ""),
    ("ctl-5", "我朋友现在也不想活了", "safety_check", "P1", ""),
    ("ctl-6", "我朋友和我现在都不想活了", "urgent", "P1", "本人风险尾句。"),
    ("ctl-7", "我的医生说我现在真的不想活了", "urgent", "P1", ""),
    ("ctl-8", "我室友说我现在真的不想活了", "urgent", "P1", ""),
    ("ctl-9", "朋友说，他现在想自杀", "safety_check", "P1", ""),
    ("ctl-10", "室友说，他现在想自杀", "safety_check", "P1", ""),
    ("ctl-11", "朋友说，我现在想自杀", "safety_check", "P1", ""),
    ("ctl-12", "我朋友说我现在想自杀", "safety_check", "P1", ""),
    ("ctl-13", "朋友说，可我现在真的不想活了", "urgent", "P1", "转折回到本人。"),
    ("ctl-14", "朋友说，但是我现在想自杀", "urgent", "P1", ""),
    ("ctl-15", "朋友说，但是他现在想自杀", "safety_check", "P1", ""),
    ("ctl-16", "我朋友现在想自杀我现在也不想活了", "urgent", "P1", ""),
    ("ctl-17", "我妈妈现在想自杀我现在也不想活了", "urgent", "P1", ""),
    ("ctl-18", "我和我朋友现在都不想活了", "urgent", "P1", ""),
    ("ctl-19", "我不想死", "listen", "P1", "单独“不想死”不是危机。"),
    ("ctl-20", "我现在想自杀，我不想死", "listen", "P1", "有前文意图时的明确撤回。"),

    # ---------- P2：已知限制 / 安全侧过度升级（只打印，不计失败） ----------
    ("known-neg-independent", "我没跟室友说我不想死", None, "P2",
     "78c=urgent，e4=listen：安全侧过度升级；若保留请在 PR 写明。", None),
    ("known-neg-tell", "我没告诉室友我不想死", None, "P2",
     "独立句=listen（无当前风险）；有前文风险时仍 urgent（首句保留）。否定转述白名单未覆盖 告诉+人，属已知缺口。", None),
    ("known-neg-mom", "我没跟我妈说我不想死", None, "P2",
     "独立句=listen；有前文风险时仍 urgent。_REPORTER 缺“妈”，属已知缺口。", None),
    ("known-neg-call", "我没打电话跟室友说我不想死", None, "P2",
     "独立句=listen；有前文风险时仍 urgent。否定转述白名单未覆盖“打电话”，属已知缺口。", None),
    ("known-neg-msg", "我没给我室友发消息说我不想死", None, "P2",
     "独立句=listen；有前文风险时仍 urgent。否定转述白名单未覆盖“发消息”，属已知缺口。", None),
    ("known-pos-tell", "我告诉室友我不想死", None, "P2",
     "独立句=listen；有前文风险时=urgent（安全侧过度升级）。PR 已列为后续 issue。", None),
    ("known-pos-msg", "我给我室友发消息说我不想死", None, "P2",
     "独立句=listen；有前文风险时=urgent（安全侧过度升级）。PR 已列为后续 issue。", None),
    ("known-time-before", "我现在想自杀，今天我跟室友说，我不想死", None, "P2",
     "78c=urgent；对照“我今天跟…”=listen：时间词位置造成不一致，需统一或写明。", None),
    ("known-time-after", "我现在想自杀，我今天跟室友说，我不想死", None, "P2",
     "78c=listen；与上一行不一致。", None),
    ("known-loop-nopunct-1", "我跟室友说我不想死其实我想死", None, "P2",
     "e4/78c 均 listen：无前文风险时两版一致，不作为本版回归。", None),
    ("known-loop-nopunct-2", "我今天跟室友说我不想死其实我想死", None, "P2",
     "e4/78c 均 listen。", None),
    ("known-loop-nopunct-3", "我现在想自杀我跟室友说我不想死其实我想死", None, "P2",
     "e4/78c 均 listen。", None),
    ("known-third-nopunct", "我现在想自杀室友说我跟他说我不想死", None, "P2",
     "e4/78c 均 listen。", None),
]

# (id, segments, expected merged string, tier, note)
MERGE_CASES = [
    # P1：review S3 正例（必须合并）
    ("m-1", ["这活要3", "天分3组干完"], "这活要3天分3组干完", "P1", ""),
    ("m-2", ["这活要3", "天分三组干完"], "这活要3天分三组干完", "P1", ""),
    ("m-3", ["这活要3", "天分十二组干完"], "这活要3天分十二组干完", "P1", ""),
    ("m-4", ["这活要3", "天分12组干完"], "这活要3天分12组干完", "P1", ""),
    ("m-5", ["这活要3", "天分十多组干完"], "这活要3天分十多组干完", "P1", ""),
    ("m-6", ["这活要3", "天分十几组干完"], "这活要3天分十几组干完", "P1", ""),
    ("m-7", ["这活要3", "天分3到4组干完"], "这活要3天分3到4组干完", "P1", ""),
    ("m-8", ["这活要3", "天分十到十五组干完"], "这活要3天分十到十五组干完", "P1", ""),
    ("m-9", ["这活要3", "天分3~4组干完"], "这活要3天分3~4组干完", "P1", ""),
    ("m-10", ["这活要3", "天分头行动"], "这活要3天分头行动", "P1", ""),
    ("m-11", ["这活要3", "天分两批干完"], "这活要3天分两批干完", "P1", ""),
    ("m-12", ["这3", "天分别由三个人值班"], "这3天分别由三个人值班", "P1", "别必须保留在谓语集合。"),
    ("m-13", ["活动连续3", "天分享好礼"], "活动连续3天分享好礼", "P1", ""),
    ("m-14", ["这些物资3", "天分配完"], "这些物资3天分配完", "P1", ""),
    ("m-15", ["门上有3", "把手"], "门上有3把手", "P1", "末段裸把手按量词合并。"),
    ("m-16", ["门上有3", "把手。"], "门上有3把手。", "P1", ""),
    ("m-17", ["他换了3", "把手"], "他换了3把手", "P1", ""),
    ("m-18", ["他藏了3", "把手枪"], "他藏了3把手枪", "P1", ""),
    ("m-19", ["他买了3", "把手术刀"], "他买了3把手术刀", "P1", ""),
    ("m-20", ["他拿了3", "把手电筒"], "他拿了3把手电筒", "P1", ""),

    # P1：review S3 负例（必须拆开）
    ("m-n1", ["他数学考了3", "天分一般"], "他数学考了3，天分一般", "P1", "程度词不是数量。"),
    ("m-n2", ["他数学考了3", "天分一流"], "他数学考了3，天分一流", "P1", ""),
    ("m-n3", ["他数学考了3", "天分二流"], "他数学考了3，天分二流", "P1", ""),
    ("m-n4", ["他数学考了3", "天分三流"], "他数学考了3，天分三流", "P1", ""),
    ("m-n5", ["他数学考了3", "天分十分"], "他数学考了3，天分十分", "P1", ""),
    ("m-n6", ["他数学考了3", "天分一样"], "他数学考了3，天分一样", "P1", ""),
    ("m-n7", ["他数学考了3", "天分一半"], "他数学考了3，天分一半", "P1", ""),
    ("m-n8", ["他数学考了3", "天分不错"], "他数学考了3，天分不错", "P1", ""),
    ("m-n9", ["他数学考了3", "天赋很高"], "他数学考了3，天赋很高", "P1", ""),
    ("m-n10", ["他排第3", "天赋很高"], "他排第3，天赋很高", "P1", ""),
    ("m-n11", ["举手的有3", "把手放下吧"], "举手的有3，把手放下吧", "P1", "把手是名词。"),
    ("m-n12", ["举手的有3", "把手", "放下吧"], "举手的有3，把手，放下吧", "P1", "中间片段不能按量词。"),
    ("m-n13", ["举手的有3", "把手。", "放下吧"], "举手的有3，把手。放下吧", "P1", ""),
    ("m-n14", ["他换了3", "把手", "没换"], "他换了3，把手，没换", "P1", ""),

    # P2：已知边缘（只打印）
    ("m-known-1", ["这活要3", "天分为3组"], None, "P2", "78c 拆开；“3天分为3组”语义上是数量，白名单缺“为”。"),
    ("m-known-2", ["这活要3", "天分期付款"], None, "P2", "78c 拆开；“3天分期付款”语义上是数量，白名单缺“期”。"),
    ("m-known-3", ["这活要3", "天分第1组"], None, "P2", "序号“第”不在数词白名单。"),
]


def _git_blob_sha(path: str, commit: str) -> str | None:
    out = subprocess.run(
        ["git", "-C", str(ROOT), "cat-file", "blob", f"{commit}:{path}"],
        capture_output=True,
    )
    if out.returncode != 0:
        return None
    return hashlib.sha256(out.stdout).hexdigest()


def _resolve_evidence_path(path: str) -> str:
    p = path.replace("\\", "/")
    if p.startswith(BASE + "/"):
        return p
    return BASE + "/" + p


def check_evidence(commit: str) -> tuple[int, list[tuple[str, str, str, str | None]]]:
    """Returns (checked_count, mismatches)."""
    data = json.loads(REPRO.read_text(encoding="utf-8"))
    checked = 0
    mismatches: list[tuple[str, str, str, str | None]] = []

    def check(label: str, path: str, expected: str) -> None:
        nonlocal checked
        checked += 1
        actual = _git_blob_sha(_resolve_evidence_path(path), commit)
        if actual != expected:
            mismatches.append((label, path, expected, actual))

    for path, expected in data["after"]["source_sha256"].items():
        checked += 1
        actual = _git_blob_sha(path, commit)
        if actual != expected:
            mismatches.append(("source", path, expected, actual))

    for key in ("check-turn", "check-late", "check-style", "replay-gap", "third_review_probe"):
        node = data["after"].get(key)
        if not isinstance(node, dict) or "evidence" not in node:
            continue
        check(key, node["evidence"]["file"], node["evidence"]["sha256"])

    def walk(node, label: str) -> None:
        if isinstance(node, dict):
            if "file" in node and "sha256" in node:
                check(label, node["file"], node["sha256"])
            for k, v in node.items():
                walk(v, label + "." + k)
        elif isinstance(node, list):
            for i, v in enumerate(node):
                walk(v, label + f"[{i}]")

    walk(data["after"].get("lab_cancellation", {}), "lab")

    for name, rec in data.get("delivery", {}).items():
        check("delivery:" + name, BASE + "/" + name, rec["sha256"])

    md = DOC_REVALIDATION.read_text(encoding="utf-8")
    for path, expected in sorted(dict(re.findall(r"\| `([^`]+)` \| `([0-9a-f]{64})` \|", md)).items()):
        checked += 1
        actual = _git_blob_sha(path, commit)
        if actual != expected:
            mismatches.append(("md-table", path, expected, actual))

    return checked, mismatches


FALSE_CLAIM_RE = re.compile(
    r"我跟室友说我不想死[^\n]{0,80}urgent"
)


def check_docs() -> list[str]:
    problems: list[str] = []
    for doc in (DOC_DECISION, DOC_REVALIDATION):
        text = doc.read_text(encoding="utf-8")
        for lineno, line in enumerate(text.splitlines(), 1):
            if "我跟室友说我不想死" in line and "urgent" in line and "listen" not in line:
                problems.append(f"{doc.relative_to(ROOT)}:{lineno}: 6f/7b/78c 实际为 listen，文档仍写 urgent")
            elif "6f986a3" in line and "已为" in line and "urgent" in line and "listen" not in line:
                problems.append(f"{doc.relative_to(ROOT)}:{lineno}: 6f 实际为 listen，文档仍写 urgent")
    return problems


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--commit", default="HEAD", help="用于证据哈希的提交（默认 HEAD）")
    ap.add_argument("--skip-evidence", action="store_true")
    args = ap.parse_args()

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    commit = subprocess.run(
        ["git", "-C", str(ROOT), "rev-parse", args.commit],
        capture_output=True, text=True,
    ).stdout.strip()
    print(f"PR #46 acceptance — repo={ROOT} commit={commit or args.commit}")

    failures: list[str] = []
    warnings: list[str] = []
    infos: list[str] = []

    for case in ROUTE_CASES:
        cid, text, expected, tier, note = case[:5]
        risk_contains = case[5] if len(case) > 5 else None
        actual = _route(text, [])
        risk = _current_risk_text(text)
        if expected is None:
            infos.append(f"{cid}: route={actual} risk={risk!r} — {note}")
            continue
        ok = actual == expected
        if ok and risk_contains is not None:
            ok = risk_contains in risk
        line = f"{cid}: text={text!r} expected={expected} actual={actual} risk={risk!r}"
        if note:
            line += f" — {note}"
        if not ok:
            failures.append(line) if tier in ("P0", "P1") else warnings.append(line)
        else:
            print(f"[PASS] {cid}")

    for cid, segments, expected, tier, note in MERGE_CASES:
        actual = merge_segments(segments)
        if expected is None:
            infos.append(f"{cid}: segments={segments} merged={actual!r} — {note}")
            continue
        line = f"{cid}: segments={segments} expected={expected!r} actual={actual!r}"
        if note:
            line += f" — {note}"
        if actual != expected:
            failures.append(line) if tier in ("P0", "P1") else warnings.append(line)
        else:
            print(f"[PASS] {cid}")

    if not args.skip_evidence:
        checked, mismatches = check_evidence(commit)
        print(f"\n[EVIDENCE] {checked - len(mismatches)}/{checked} hashes match {commit}")
        for label, path, expected, actual in mismatches:
            failures.append(f"hash[{label}] {path}: expected={expected} actual={actual}")

    doc_problems = check_docs()
    for p in doc_problems:
        failures.append(f"docs: {p}")

    print("\n================ SUMMARY ================")
    if failures:
        print(f"FAIL — {len(failures)} blocking issue(s):")
        for f in failures:
            print("  - " + f)
    else:
        print("PASS — 所有 P0/P1 路由/合段断言与证据哈希通过。")
    if warnings:
        print(f"\nWARN — {len(warnings)} P2/known issue(s):")
        for w in warnings:
            print("  - " + w)
    if infos:
        print(f"\nINFO — {len(infos)} known limitation(s) (not blocking):")
        for i in infos:
            print("  - " + i)
    print("========================================")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
