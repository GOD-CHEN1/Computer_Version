"""汇总 2026-12-16 基线的 before/after 证据；只读文件，不联网。"""
import hashlib
import json
import platform
import re
import sys
from pathlib import Path

BASE = Path("reports/voice/2026-12-16-baseline").resolve()


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(rel):
    return json.loads((BASE / rel).read_text("utf-8"))


def load_mixed(rel):
    """服务端日志和中文输出可能按 cp936 落到 stdout，截取第一个 JSON 对象。"""
    raw = (BASE / rel).read_bytes().decode("gb18030", errors="replace")
    return json.loads(raw[raw.index("{"):])


def evidence(rel):
    return {"file": rel, "sha256": sha(BASE / rel)}


def tail_line(rel):
    lines = [line.strip() for line in (BASE / rel).read_text("utf-8", errors="replace").splitlines() if line.strip()]
    return lines[-1] if lines else ""


turn_b = load("before/check-turn-broken.json")
late_b = load("before/check-late-broken.json")
style_b = load("before/check-style-broken.json")
gap_b = load("before/replay-gap-broken.json")

turn_a = load("check-turn-after.json")
late_a = load("check-late-after.json")
style_a = load("check-style-after.json")
gap_a = load("replay-gap-after.json")


def turn_row(case):
    return {
        "vision": case["vision"],
        "callback_order": case["callback_order"],
        "continued": case["continued"],
        "commit_ms": [item["time"] for item in case["commits"]],
        "fixed": case["fixed"],
        "broken": case["broken"],
    }


def late_row(case):
    return {
        "delay_ms": case["delay_ms"],
        "audio_sentences": [text for _, kind, text in case["events"] if kind == "reply.audio"],
        "tts_errors": [text for _, kind, text in case["events"] if kind == "TTS_UNAVAILABLE"],
        "fixed": case["fixed"],
        "broken": case["broken"],
    }


out = {
    "run_id": "2026-12-16-baseline",
    "created_at": "2026-12-16",
    "branch": "feat/voice-supervision-20261216",
    "base_commit": "cbd716ac5924cb268ff9965523248318dfe4888e",
    "scope": "四个离线回归 + 单测；合成时钟与假播放器，不是实时或设备基准。",
    "before_tree": {
        "method": "git archive cbd716a | tar -x -C .audit-tmp/repro-cbd716a",
        "files_sha256": {
            "app/transport.py": "bab3be199a2b186da270c5cbfcb30cfee42258792b11cbd0ae0e8375cd68b4d1",
            "app/media.py": "adcc15967dd5cc35347c1342268d0f1b66683d60b6fd8c44ddf05558c8ce9dc8",
            "conversation/turn_taking.py": "b4b253d95f6da9b2e903630e653f2222a7f02060521c47b1be20b5088eed37e6",
            "wanghao/voice/asr/stream.py": "d9c1861f9c69284cb81c1284d8bb8a54704a19a8ee11c59fd757a21f26c61798",
            "web/avatar-preview/live-session.mjs": "5ad16f967946ef9934a086ff23779aa7d7928523411abc657adeacd7884ee429",
            "contracts/events.v1.json": "9cb073f768e2967313241d47598d1022e8912f5b9e3e30db562954e1200f96f4",
        },
        "note": "工作树启用 core.autocrlf=true，因此哈希对应 cbd716a 检出字节，而不是 LF 裸 blob。",
    },
    "before": {
        "check-turn": {
            "command": "python -B check-turn.py .audit-tmp/repro-cbd716a --expect=broken",
            "exit": 0,
            "matched_broken": turn_b["matched"],
            "rows": [turn_row(c) for c in turn_b["cases"]],
            "evidence": evidence("before/check-turn-broken.json"),
        },
        "check-late": {
            "command": "python -B check-late.py .audit-tmp/repro-cbd716a --expect=broken",
            "exit": 0,
            "matched_broken": late_b["matched"],
            "rows": [late_row(c) for c in late_b["cases"]],
            "evidence": evidence("before/check-late-broken.json"),
        },
        "check-style": {
            "command": "python -B check-style.py .audit-tmp/repro-cbd716a --expect=broken",
            "exit": 0,
            "matched_broken": style_b["matched"],
            "unexpected_happy": style_b["unexpected_happy"],
            "positive_control": style_b["positive"],
            "evidence": evidence("before/check-style-broken.json"),
        },
        "replay-gap": {
            "command": "node replay-gap.mjs .audit-tmp/repro-cbd716a --expect=broken",
            "exit": 0,
            "matched_broken": gap_b["matchesExpectation"],
            "observed": gap_b["observed"],
            "view_turn_before_interrupt": gap_b["beforeInterrupt"]["viewTurn"],
            "caption_before_interrupt": gap_b["beforeInterrupt"]["caption"],
            "playback_before_interrupt": gap_b["beforeInterrupt"]["playback"],
            "stopped_after_interrupt": gap_b["afterInterrupt"]["stopped"],
            "cancel_turns_after_interrupt": gap_b["afterInterrupt"]["cancelTurns"],
            "evidence": evidence("before/replay-gap-broken.json"),
        },
        "unit_tests": {
            "command": "python -m pytest -q wanghao/tests/voice",
            "observed": "49 passed, 1 failed, 1 skipped（旧记录）",
            "failed_test": "test_model_label_hides_absolute_path",
            "reason": "Windows 的 Path 不把 POSIX 绝对路径视为绝对路径。",
        },
    },
    "after": {
        "source_sha256": {
            "app/transport.py": "3c83bed86fec58d5093e8b038ddc2d5099cdf2424ece78347294cf3056855297",
            "wanghao/voice/lab.py": "92a9df920e663c634813ae27bd3a65a0038599c191c4a2882c11ba9a24f53e06",
            "wanghao/tools/voice/long_text_eval.py": "d5b23ec65c61220d522adf566b74b34e04705f0017de1e028e015be6d6fc8a2e",
            "wanghao/tests/voice/test_lab.py": "535f18e161822f603dc098dee57741b5addc66a0a51a2b0d5df497a40781b4af",
            "wanghao/tests/voice/test_long_text_metrics.py": "b76ea842130f200b9923d635200310fb79466c5132a4286ced4932bb29e8e7f4",
            "web/avatar-preview/replay.mjs": "9a571d312a0e23064a02c4e2f2d5d06b992fea93c4937f938ea1b4fc5dcc8620",
        },
        "check-turn": {
            "command": "python -B check-turn.py .",
            "exit": 0,
            "matched": turn_a["matched"],
            "all_fixed": all(c["fixed"] for c in turn_a["cases"]),
            "commit_ms": sorted({item["time"] for c in turn_a["cases"] for item in c["commits"]}),
            "evidence": evidence("check-turn-after.json"),
        },
        "check-late": {
            "command": "python -B check-late.py .",
            "exit": 0,
            "matched": late_a["matched"],
            "rows": [late_row(c) for c in late_a["cases"]],
            "evidence": evidence("check-late-after.json"),
        },
        "check-style": {
            "command": "python -B check-style.py .",
            "exit": 0,
            "matched": style_a["matched"],
            "unexpected_happy": style_a["unexpected_happy"],
            "positive_control": style_a["positive"],
            "evidence": evidence("check-style-after.json"),
        },
        "replay-gap": {
            "command": "node replay-gap.mjs .",
            "exit": 0,
            "matched": gap_a["matchesExpectation"],
            "observed": gap_a["observed"],
            "view_turn_before_interrupt": gap_a["beforeInterrupt"]["viewTurn"],
            "caption_before_interrupt": gap_a["beforeInterrupt"]["caption"],
            "playback_before_interrupt": gap_a["beforeInterrupt"]["playback"],
            "stopped_after_interrupt": gap_a["afterInterrupt"]["stopped"],
            "cancel_turns_after_interrupt": gap_a["afterInterrupt"]["cancelTurns"],
            "evidence": evidence("replay-gap-after.json"),
        },
        "unit_tests": {
            "voice": tail_line("pytest-voice-after.out"),
            "app": tail_line("pytest-app-after.out"),
            "node": {
                line.split(" ")[1]: int(line.split(" ")[2])
                for line in (BASE / "node-tests-after.out").read_text("utf-8", errors="replace").splitlines()
                if re.match(r"^# (tests|pass|fail|skipped)", line)
            },
            "probe_self_test": tail_line("probe-selftest-after.out"),
            "gate_self_test": "见 gate-selftest-after.out",
        },
    },
    "lab_probe": {
        "mode": "single-HTTP-request",
        "network": "经已授权的 SSH 本地隧道访问实验室 8440；地址不写入报告。",
        "results": {
            "B/S01": evidence("probe/B-S01.json"),
            "01/E05": evidence("probe/01-E05.json"),
            "13/P01": evidence("probe/13-P01.json"),
        },
    },
    "environment": {
        "client_python": sys.version.split()[0],
        "client_platform": platform.platform(),
        "node": "v22.24.0（便携版，`%USERPROFILE%\\tools\\node-v22.24.0-win-x64`）",
    },
}

cancel_20 = load_mixed("probe/cancel-repeat.json")
queue_before = load_mixed("probe/queue-selftest-before.json")
queue_after = load_mixed("probe/queue-selftest.json")
cancel_summary = load("probe/cancel-matrix-summary.json")
post_sanity_probes = {}
for voice, case in (("B", "S01"), ("01", "E05"), ("13", "P01")):
    name = f"probe/postpatch-{voice}-{case}.json"
    data = load(name)
    post_sanity_probes[f"{voice}/{case}"] = {
        "first_pcm_ms": data["first_pcm_ms"],
        "eof_ms": data["eof_ms"],
        "pcm_ms": data["pcm_ms"],
        "pcm_sha256": data["pcm_sha256"],
        "evidence": evidence(name),
    }
out["after"]["lab_cancellation"] = {
    "pre_first_packet_20_rounds_pre_patch": {
        "errors": cancel_20["errors"],
        "all_cleared": cancel_20["all_cleared"],
        "cancel_to_return_ms": cancel_20["cancel_to_return_ms"],
        "queue_clear_after_cancel_ms": cancel_20["queue_clear_after_cancel_ms"],
        "final_queue": cancel_20["final_health"]["queue"],
        "evidence": evidence("probe/cancel-repeat.json"),
    },
    "queue_server_patch": {
        "deployment_status": "已部署并复测（2026-12-16T12:24:32Z）",
        "deployed_at_utc": cancel_summary["deployed_at_utc"],
        "patched_file_sha256": cancel_summary["service"]["patched_file_sha256"],
        "backup_file_sha256": cancel_summary["service"]["backup_file_sha256"],
        "before": {
            "queued_cancel_body_ended": queue_before["queued_cancel"]["b_elapsed_ms"] is not None,
            "queued_cancel_pending_after": queue_before["queued_cancel"]["pending_after"],
            "pre_first_packet_body_ended": queue_before["pre_first_packet_cancel"]["elapsed_ms"] is not None,
            "pre_first_packet_pending_after": queue_before["pre_first_packet_cancel"]["pending_after"],
            "evidence": evidence("probe/queue-selftest-before.json"),
        },
        "after": {
            "queued_cancel_body_ended_ms": queue_after["queued_cancel"]["b_elapsed_ms"],
            "queued_cancel_pending_after": queue_after["queued_cancel"]["pending_after"],
            "pre_first_packet_body_ended_ms": queue_after["pre_first_packet_cancel"]["elapsed_ms"],
            "pre_first_packet_pending_after": queue_after["pre_first_packet_cancel"]["pending_after"],
            "evidence": evidence("probe/queue-selftest.json"),
        },
        "post_deployment": {
            "sanity_probes": post_sanity_probes,
            "totals": cancel_summary["totals"],
            "queued_20": cancel_summary["scenarios"]["queued"],
            "half_20": cancel_summary["scenarios"]["half_client"],
            "disconnect_20": cancel_summary["scenarios"]["disconnect"],
            "pre_first_20": cancel_summary["scenarios"]["pre_first"],
            "log": cancel_summary["log_summary"],
            "pending_cleanup_proxy": cancel_summary["pending_cleanup_proxy"],
            "evidence": evidence("probe/cancel-matrix-summary.json"),
        },
    },
    "live_single_cancel": evidence("probe/cancel-B-S01.json"),
}

out["delivery"] = {
    name: evidence(name)
    for name in (
        "baseline.md",
        "deployment.json",
        "manifest.json",
        "failures.md",
        "sources.md",
        "rollback.md",
        "decision.md",
        "latency.csv",
    )
    if (BASE / name).exists()
}

out["delivery_repro"] = {
    name: evidence("probe/repro/" + name)
    for name in (
        "README.md",
        "cancel-matrix.py",
        "cancel-repeat.py",
        "make_cancel_summary.py",
        "make_latency.py",
        "gen_repro.py",
        "restart-8440.sh",
    )
    if (BASE / "probe" / "repro" / name).exists()
}

target = BASE / "repro-before.json"
target.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", "utf-8")
print(target)
