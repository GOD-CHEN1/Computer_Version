"""取消时点复测：排队中、客户端半句、客户端断开。只发公开测试句。

用法：
  PSYCHE_TTS_URL=http://127.0.0.1:<tunnel> python -I cancel-matrix.py queued 20 out.json
"""
import json
import math
import os
import sys
import threading
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(".").resolve()))
from wanghao.voice import lab  # noqa: E402

LONG = "嗯，我在。你不用急着说清楚，想到哪儿说到哪儿就行。"
SHORT = "慢慢来，好好休息。"

scenario = sys.argv[1]
rounds = int(sys.argv[2]) if len(sys.argv) > 2 else 20
out_path = Path(sys.argv[3]) if len(sys.argv) > 3 else Path(
    f"reports/voice/2026-12-16-baseline/probe/cancel-{scenario}-patched.json")


def health():
    return lab.health(timeout_s=3.0)


def wait_idle(timeout_s=60.0):
    began = time.monotonic()
    last = None
    while time.monotonic() - began <= timeout_s:
        try:
            last = health()
        except Exception:
            time.sleep(0.05)
            continue
        queue = last["queue"]
        if queue["active"]["task_id"] is None and queue["depth"] == 0:
            return round((time.monotonic() - began) * 1000, 1), last
        time.sleep(0.05)
    return None, last


def wait_active(task_id, timeout_s=15.0):
    began = time.monotonic()
    while time.monotonic() - began <= timeout_s:
        try:
            queue = health()["queue"]
        except Exception:
            time.sleep(0.05)
            continue
        if queue["active"]["task_id"] == task_id:
            return True
        time.sleep(0.02)
    return False


def wait_depth(min_depth, timeout_s=15.0):
    began = time.monotonic()
    while time.monotonic() - began <= timeout_s:
        try:
            queue = health()["queue"]
        except Exception:
            time.sleep(0.05)
            continue
        if queue["depth"] >= min_depth:
            return True
        time.sleep(0.02)
    return False


def open_tts(text, timeout=40):
    response = urllib.request.urlopen(
        lab._request(text, "gentle", "B", "", 1.0), timeout=timeout)
    return response, response.headers.get("X-Task-ID")


def cancel(task_id):
    request = urllib.request.Request(
        lab.url() + f"/tts/{task_id}/cancel", data=b"", method="POST")
    token = os.environ.get("PSYCHE_TTS_TOKEN", "").strip()
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    began = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=2.0) as response:
            body = json.loads(response.read())
        return round((time.monotonic() - began) * 1000, 1), body, None
    except Exception as exc:
        return round((time.monotonic() - began) * 1000, 1), None, (
            f"{type(exc).__name__}: {exc}")


def close_quietly(response):
    began = time.monotonic()
    try:
        response.close()
    except Exception as exc:
        return round((time.monotonic() - began) * 1000, 1), type(exc).__name__
    return round((time.monotonic() - began) * 1000, 1), None


def round_queued(index):
    record = {"round": index}
    a = b = None
    drain = {}

    def drain_a():
        began = time.monotonic()
        try:
            drain["bytes"] = len(a.read())
        except Exception as exc:
            drain["error"] = type(exc).__name__
        drain["ms"] = round((time.monotonic() - began) * 1000, 1)

    try:
        idle_ms, _ = wait_idle(60)
        record["pre_idle_ms"] = idle_ms
        if idle_ms is None:
            raise RuntimeError("queue not idle before round")

        a, a_id = open_tts(LONG)
        record["a_task"] = bool(a_id)
        thread = threading.Thread(target=drain_a, daemon=True)
        thread.start()
        record["a_active"] = wait_active(a_id, 15)
        if not record["a_active"]:
            raise RuntimeError("A never became active")

        b, b_id = open_tts(SHORT)
        record["b_task"] = bool(b_id)
        record["b_queued"] = wait_depth(1, 15)
        state = health()
        record["queue_before_cancel"] = {
            "depth": state["queue"]["depth"],
            "active_is_a": state["queue"]["active"]["task_id"] == a_id,
        }
        if not record["b_queued"]:
            raise RuntimeError("B was not queued")

        cancel_ms, receipt, error = cancel(b_id)
        record["cancel_call_ms"] = cancel_ms
        record["cancel_receipt"] = receipt
        record["cancel_error"] = error
        close_ms, close_error = close_quietly(b)
        record["b_close_ms"] = close_ms
        record["b_close_error"] = close_error

        clear_ms, final = wait_idle(60)
        record["queue_clear_after_cancel_ms"] = clear_ms
        record["queue_after"] = None if final is None else {
            "depth": final["queue"]["depth"],
            "active": final["queue"]["active"]["task_id"],
            "worker_alive": final["queue"]["worker_alive"],
        }

        second_ms, second, second_error = cancel(b_id)
        record["second_cancel_ms"] = second_ms
        record["second_cancel"] = second
        record["second_cancel_error"] = second_error

        thread.join(10)
        record["a_bytes"] = drain.get("bytes")
        record["a_read_ms"] = drain.get("ms")
        record["a_error"] = drain.get("error")
        record["b_bytes_read"] = 0
        record["ok"] = bool(
            receipt and receipt.get("cancelled") is True
            and clear_ms is not None
            and second and second.get("cancelled") is False
            and drain.get("bytes")
        )
    except Exception as exc:
        record["error"] = f"{type(exc).__name__}: {exc}"
        try:
            wait_idle(60)
        except Exception:
            pass
    finally:
        for response in (b, a):
            if response is not None:
                close_quietly(response)
    return record


def round_disconnect(index):
    record = {"round": index}
    d = None
    try:
        idle_ms, _ = wait_idle(60)
        record["pre_idle_ms"] = idle_ms
        if idle_ms is None:
            raise RuntimeError("queue not idle before round")

        d, d_id = open_tts(LONG)
        record["task"] = bool(d_id)
        time.sleep(0.05)
        state = health()
        record["active_at_close"] = state["queue"]["active"]["task_id"] == d_id
        record["queue_at_close"] = {
            "depth": state["queue"]["depth"],
            "active": state["queue"]["active"]["task_id"],
        }
        close_ms, close_error = close_quietly(d)
        d = None
        record["close_ms"] = close_ms
        record["close_error"] = close_error

        clear_ms, final = wait_idle(60)
        record["queue_clear_after_close_ms"] = clear_ms
        record["queue_after"] = None if final is None else {
            "depth": final["queue"]["depth"],
            "active": final["queue"]["active"]["task_id"],
            "worker_alive": final["queue"]["worker_alive"],
        }

        second_ms, second, second_error = cancel(d_id)
        record["second_cancel_ms"] = second_ms
        record["second_cancel"] = second
        record["second_cancel_error"] = second_error
        record["ok"] = bool(
            clear_ms is not None
            and second and second.get("cancelled") is False
        )
    except Exception as exc:
        record["error"] = f"{type(exc).__name__}: {exc}"
        try:
            wait_idle(60)
        except Exception:
            pass
    finally:
        if d is not None:
            close_quietly(d)
    return record


def round_half_client(index):
    record = {"round": index}
    cancelled = threading.Event()
    state = {}

    def consume():
        began = time.monotonic()
        first = None
        try:
            for chunk, _rate in lab.synthesize(
                    LONG, "gentle", cancelled.is_set, voice="B"):
                if first is None:
                    first = time.monotonic()
                    state["first_chunk_ms"] = round((first - began) * 1000, 1)
                    state["first_chunk_bytes"] = len(chunk)
                    state["cancel_at"] = time.monotonic()
                    cancelled.set()
                else:
                    state["chunks_after_cancel"] = state.get(
                        "chunks_after_cancel", 0) + 1
        except Exception as exc:
            state["error"] = type(exc).__name__
        state["returned_ms"] = round((time.monotonic() - began) * 1000, 1)
        if "cancel_at" in state:
            state["cancel_to_return_ms"] = round(
                (time.monotonic() - state["cancel_at"]) * 1000, 1)

    try:
        idle_ms, _ = wait_idle(60)
        record["pre_idle_ms"] = idle_ms
        if idle_ms is None:
            raise RuntimeError("queue not idle before round")

        thread = threading.Thread(target=consume, daemon=True)
        thread.start()
        thread.join(40)
        if thread.is_alive():
            cancelled.set()
            record["error"] = "consumer did not return within 40s"
        record["first_chunk_ms"] = state.get("first_chunk_ms")
        record["first_chunk_bytes"] = state.get("first_chunk_bytes")
        record["cancel_to_return_ms"] = state.get("cancel_to_return_ms")
        record["returned_ms"] = state.get("returned_ms")
        record["chunks_after_cancel"] = state.get("chunks_after_cancel", 0)
        record["consumer_error"] = state.get("error")

        clear_ms, final = wait_idle(60)
        record["queue_clear_after_cancel_ms"] = clear_ms
        record["queue_after"] = None if final is None else {
            "depth": final["queue"]["depth"],
            "active": final["queue"]["active"]["task_id"],
            "worker_alive": final["queue"]["worker_alive"],
        }
        record["ok"] = bool(
            record["first_chunk_ms"] is not None
            and record["cancel_to_return_ms"] is not None
            and clear_ms is not None
        )
    except Exception as exc:
        record["error"] = f"{type(exc).__name__}: {exc}"
        try:
            wait_idle(60)
        except Exception:
            pass
    return record


def pct(values, p):
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(p * len(ordered)) - 1)]


runner = {
    "queued": round_queued,
    "disconnect": round_disconnect,
    "half-client": round_half_client,
}[scenario]

runs = []
for index in range(rounds):
    record = runner(index + 1)
    runs.append(record)
    print(json.dumps(record, ensure_ascii=False), file=sys.stderr, flush=True)
    partial = {
        "scenario": scenario,
        "rounds": rounds,
        "text": {"long": LONG, "short": SHORT},
        "runs": runs,
    }
    out_path.write_text(
        json.dumps(partial, ensure_ascii=False, indent=2) + "\n", "utf-8")

summary = {"rounds": rounds, "errors": [r["round"] for r in runs if "error" in r]}
for key in (
    "pre_idle_ms",
    "a_read_ms",
    "cancel_call_ms",
    "b_close_ms",
    "queue_clear_after_cancel_ms",
    "second_cancel_ms",
    "close_ms",
    "queue_clear_after_close_ms",
    "first_chunk_ms",
    "cancel_to_return_ms",
    "returned_ms",
):
    values = [r[key] for r in runs if isinstance(r.get(key), (int, float))]
    if values:
        summary[key] = {
            "p50": pct(values, 0.50),
            "p95": pct(values, 0.95),
            "max": max(values),
            "n": len(values),
        }

final_health = health()
result = {
    "scenario": scenario,
    "rounds": rounds,
    "text": {"long": LONG, "short": SHORT},
    "service": {
        "url_class": "authorized local SSH tunnel to lab 8440",
        "final_health": final_health,
    },
    "runs": runs,
    "summary": summary,
}
out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n",
                    "utf-8")
print(f"wrote {out_path} runs={len(runs)}", file=sys.stderr)
