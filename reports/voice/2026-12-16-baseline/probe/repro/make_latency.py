"""把已采集的真实实验室证据展开为逐试次 latency.csv（只读证据，不重算阈值）。"""
import csv
import hashlib
import json
from pathlib import Path

BASE = Path("reports/voice/2026-12-16-baseline")
OUT = BASE / "latency.csv"
RUN_ID = "2026-12-16-baseline"


def load(path):
    raw = path.read_bytes()
    try:
        return json.loads(raw.decode("utf-8"))
    except UnicodeDecodeError:
        text = raw.decode("gb18030", errors="replace")
        return json.loads(text[text.index("{"):])


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


rows = []
probe_order = [("B", "S01"), ("01", "E05"), ("13", "P01")]
probe_metrics = [
    ("header_ms", "ms"),
    ("first_pcm_ms", "ms"),
    ("energy_confirm_received_ms", "ms"),
    ("energy_offset_in_pcm_ms", "ms"),
    ("eof_ms", "ms"),
    ("pcm_ms", "ms"),
    ("client_rtf", "ratio"),
    ("payload_bytes", "bytes"),
    ("reads", "count"),
]
for voice, case in probe_order:
    path = BASE / "probe" / f"{voice}-{case}.json"
    data = load(path)
    digest = sha(path)
    for metric, unit in probe_metrics:
        if metric not in data:
            continue
        rows.append({
            "run_id": RUN_ID,
            "trial_id": f"g0-{voice}-{case}",
            "source": "lab-8440-single-probe",
            "voice": voice,
            "case": case,
            "round": 1,
            "metric": metric,
            "value": data[metric],
            "unit": unit,
            "status": data.get("status", "measured"),
            "attempt": 1,
            "request_id": data.get("request_id", ""),
            "audio_sha256": data.get("pcm_sha256", ""),
            "evidence_sha256": digest,
            "note": "单个 HTTP 请求；服务已预热、队列为空；style=gentle；first_pcm 含整句合成，不是耳端首声",
        })

cancel_path = BASE / "probe" / "cancel-repeat.json"
cancel = load(cancel_path)
cancel_digest = sha(cancel_path)
for run in cancel["runs"]:
    trial = f"cancel-pre-first-{run['round']:02d}"
    status = "error" if run.get("error") else "ok"
    for metric, unit in (
        ("returned_ms", "ms"),
        ("cancel_to_return_ms", "ms"),
        ("queue_clear_after_cancel_ms", "ms"),
        ("queue_depth_after", "count"),
        ("worker_alive", "bool"),
    ):
        rows.append({
            "run_id": RUN_ID,
            "trial_id": trial,
            "source": "lab-8440-cancel-pre-first",
            "voice": "B",
            "case": "S01",
            "round": run["round"],
            "metric": metric,
            "value": run.get(metric),
            "unit": unit,
            "status": status,
            "attempt": 1,
            "request_id": "",
            "audio_sha256": "",
            "evidence_sha256": cancel_digest,
            "note": "S01 公开句；一次一个请求；取消后等待队列空闲再开始下一轮",
        })

def add_matrix(name, source, metrics, note):
    path = BASE / "probe" / name
    data = load(path)
    digest = sha(path)
    for run in data["runs"]:
        if run.get("ok") is False:
            status = "error"
        elif run.get("error"):
            status = "error"
        else:
            status = "ok"
        for metric, unit in metrics:
            if metric not in run:
                continue
            rows.append({
                "run_id": RUN_ID,
                "trial_id": f"{source}-{run['round']:02d}",
                "source": source,
                "voice": "B",
                "case": "S01",
                "round": run["round"],
                "metric": metric,
                "value": run[metric],
                "unit": unit,
                "status": status,
                "attempt": 1,
                "request_id": "",
                "audio_sha256": "",
                "evidence_sha256": digest,
                "note": note,
            })


add_matrix(
    "cancel-repeat-patched.json",
    "lab-8440-postpatch-pre-first",
    [("returned_ms", "ms"), ("cancel_to_return_ms", "ms"),
     ("queue_clear_after_cancel_ms", "ms"), ("queue_depth_after", "count"),
     ("worker_alive", "bool")],
    "补丁部署后；S01 公开句；取消后等待队列空闲再开始下一轮",
)
add_matrix(
    "cancel-queued-patched.json",
    "lab-8440-postpatch-queued",
    [("pre_idle_ms", "ms"), ("a_read_ms", "ms"), ("a_bytes", "bytes"),
     ("cancel_call_ms", "ms"), ("b_close_ms", "ms"),
     ("queue_clear_after_cancel_ms", "ms"), ("second_cancel_ms", "ms")],
    "补丁部署后；A 占 worker、B 排队时取消 B；second_cancel 回执为 unknown_or_finished",
)
add_matrix(
    "cancel-half-patched.json",
    "lab-8440-postpatch-half-client",
    [("first_chunk_ms", "ms"), ("cancel_to_return_ms", "ms"),
     ("returned_ms", "ms"), ("queue_clear_after_cancel_ms", "ms"),
     ("chunks_after_cancel", "count")],
    "补丁部署后；客户端收到首块后取消；不读取取消后的音频块",
)
add_matrix(
    "cancel-disconnect-patched.json",
    "lab-8440-postpatch-disconnect",
    [("close_ms", "ms"), ("queue_clear_after_close_ms", "ms"),
     ("second_cancel_ms", "ms"), ("active_at_close", "bool")],
    "补丁部署后；合成中直接关闭连接；second_cancel 回执为 unknown_or_finished",
)

for voice, case in (("B", "S01"), ("01", "E05"), ("13", "P01")):
    sanity_path = BASE / "probe" / f"postpatch-{voice}-{case}.json"
    sanity = load(sanity_path)
    sanity_digest = sha(sanity_path)
    for metric, unit in probe_metrics:
        if metric not in sanity:
            continue
        rows.append({
            "run_id": RUN_ID,
            "trial_id": f"g0-postpatch-{voice}-{case}",
            "source": "lab-8440-postpatch-sanity",
            "voice": voice,
            "case": case,
            "round": 1,
            "metric": metric,
            "value": sanity[metric],
            "unit": unit,
            "status": sanity.get("status", "measured"),
            "attempt": 1,
            "request_id": sanity.get("request_id", ""),
            "audio_sha256": sanity.get("pcm_sha256", ""),
            "evidence_sha256": sanity_digest,
            "note": "补丁重启后的单请求冒烟；采样解码使 PCM 哈希与重启前不同，属预期",
        })

fields = [
    "run_id", "trial_id", "source", "voice", "case", "round", "metric", "value",
    "unit", "status", "attempt", "request_id", "audio_sha256", "evidence_sha256", "note",
]
with OUT.open("w", encoding="utf-8-sig", newline="") as handle:
    writer = csv.DictWriter(handle, fieldnames=fields)
    writer.writeheader()
    writer.writerows(rows)

print(f"wrote {OUT} rows={len(rows)}")
print("trials", len({row['trial_id'] for row in rows}))
