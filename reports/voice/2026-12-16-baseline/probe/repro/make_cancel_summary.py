"""汇总补丁部署后的四类取消复测（只读证据文件）。"""
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

BASE = Path("reports/voice/2026-12-16-baseline")
PROBE = BASE / "probe"


def load(name):
    return json.loads((PROBE / name).read_text("utf-8"))


def sha(name):
    return hashlib.sha256((PROBE / name).read_bytes()).hexdigest()


def scenario(name, label):
    data = load(name)
    runs = data["runs"]
    if "summary" in data:
        summary = data["summary"]
        errors = [r["round"] for r in runs if "error" in r]
        ok = sum(1 for r in runs if r.get("ok") is True)
    else:
        summary = {
            key: data[key]
            for key in ("cancel_to_return_ms", "queue_clear_after_cancel_ms",
                        "all_cleared")
            if key in data
        }
        errors = list(data.get("errors", []))
        ok = sum(1 for r in runs if "error" not in r)
    return {
        "label": label,
        "rounds": data["rounds"],
        "errors": errors,
        "ok": ok,
        "summary": summary,
        "secondary": {
            "cancel_receipts": dict(Counter(
                (r.get("cancel_receipt") or {}).get("cancelled") for r in runs
                if r.get("cancel_receipt") is not None)),
            "second_cancel_reasons": dict(Counter(
                (r.get("second_cancel") or {}).get("reason") for r in runs
                if r.get("second_cancel") is not None)),
            "active_at_close": dict(Counter(r.get("active_at_close") for r in runs
                                           if "active_at_close" in r)),
            "chunks_after_cancel": dict(Counter(
                r.get("chunks_after_cancel") for r in runs
                if "chunks_after_cancel" in r)),
            "worker_alive": dict(Counter(r.get("worker_alive") for r in runs
                                         if "worker_alive" in r)),
            "queue_depth_after": dict(Counter(
                r.get("queue_depth_after") for r in runs
                if "queue_depth_after" in r)),
        },
        "evidence": {"file": str(PROBE / name), "sha256": sha(name)},
    }


queued = scenario("cancel-queued-patched.json", "排队中取消")
half = scenario("cancel-half-patched.json", "半句（客户端首块后）取消")
disconnect = scenario("cancel-disconnect-patched.json", "客户端断开（合成中）")
prefirst = scenario("cancel-repeat-patched.json", "首包前取消")

sanity_probes = {}
for voice, case in (("B", "S01"), ("01", "E05"), ("13", "P01")):
    name = f"postpatch-{voice}-{case}.json"
    data = load(name)
    sanity_probes[f"{voice}/{case}"] = {
        "first_pcm_ms": data["first_pcm_ms"],
        "eof_ms": data["eof_ms"],
        "pcm_ms": data["pcm_ms"],
        "pcm_sha256": data["pcm_sha256"],
        "status": data["status"],
        "evidence": {"file": str(PROBE / name), "sha256": sha(name)},
    }
final_health = load("cancel-disconnect-patched.json")["service"]["final_health"]

result = {
    "run_id": "2026-12-16-baseline",
    "deployed_at_utc": "2026-12-16T12:24:32Z",
    "service": {
        "patched_file_sha256":
            "22a9ddf0aa55741b0f60facc9f9507c3021fd55e6bbc5bf0089813e30ef10112",
        "backup_file_sha256":
            "04df5658d7de4fd33b127d3e1af760a5cb7bcbf68194b67deade78d60ec5b676",
        "backup_file": "~/psyche/index-tts/lab_tts_server_queue.py.bak-20261216",
        "final_health": final_health,
    },
    "sanity_probes": sanity_probes,
    "sanity_note": "重启后三音色合成正常；B/S01 与 13/P01 走采样解码，PCM 哈希与重启前不同属预期；01/E05 含叠字走确定性解码，PCM 时长与重启前一致。",
    "scenarios": {
        "queued": queued,
        "half_client": half,
        "disconnect": disconnect,
        "pre_first": prefirst,
    },
    "log_summary": {
        "file": str(PROBE / "lab-8440-postpatch-log.txt"),
        "sha256": sha("lab-8440-postpatch-log.txt"),
        **{
            key: int(match.group(1))
            for key, label in (
                ("tasks_done", "tasks_done"),
                ("cancelled_true", "cancelled_true"),
                ("cancelled_false", "cancelled_false"),
                ("tasks_without_audio", "tasks_without_audio (first_audio_ms=-1)"),
                ("tracebacks", "tracebacks"),
                ("error_lines", "ERROR lines"),
            )
            if (match := re.search(
                rf"^{re.escape(label)}\s*=\s*(\d+)",
                (PROBE / "lab-8440-postpatch-log.txt").read_text("utf-8"),
                re.MULTILINE))
        },
    },
    "pending_cleanup_proxy": {
        "method": "取消完成后再次 POST /tts/{id}/cancel；若 PENDING 未清理会再次返回 cancelled=true",
        "queued_second_cancel": queued["secondary"]["second_cancel_reasons"],
        "disconnect_second_cancel": disconnect["secondary"]["second_cancel_reasons"],
        "conclusion": "排队中与断开两类各 20 次均为 unknown_or_finished，未观察到 PENDING 残留。",
    },
    "totals": {
        "rounds": queued["rounds"] + half["rounds"] + disconnect["rounds"] + prefirst["rounds"],
        "ok": queued["ok"] + half["ok"] + disconnect["ok"] + prefirst["ok"],
        "errors": queued["errors"] + half["errors"] + disconnect["errors"] + prefirst["errors"],
    },
}

target = PROBE / "cancel-matrix-summary.json"
target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", "utf-8")
print(target)
