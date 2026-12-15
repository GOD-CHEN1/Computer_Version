import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { replayOnce, replayTwice, readFrames } from "../tools/replay_vision.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, "fixtures", "replay-demo.jsonl");

test("视觉事件回放：fixture 触发微笑/抬眉/眨眼/视线/转头事件", () => {
  const result = replayOnce(readFrames(fixture));
  for (const key of [
    "smile_onset:start",
    "smile_onset:end",
    "brow_flash:start",
    "brow_flash:end",
    "blink:start",
    "blink:end",
    "gaze_aversion:start",
    "gaze_aversion:end",
    "head_turn:start",
  ]) {
    assert.ok(key in result.byKind, `缺少事件 ${key}`);
  }
});

test("视觉事件回放：指标门槛全部通过（延迟/翻转/归零/stop）", () => {
  const result = replayTwice(readFrames(fixture));
  assert.deepEqual(result.failedChecks, [], JSON.stringify(result.pass));
  assert.deepEqual(result.untested, [], "不应有未测项");
  assert.ok(result.latency.start.p95 <= 300, String(result.latency.start.p95));
  assert.ok(result.latency.end.p95 <= 300, String(result.latency.end.p95));
  assert.ok(result.flipsWorst2s <= 1, String(result.flipsWorst2s));
  assert.ok(result.baselineFrames >= 3, String(result.baselineFrames));
});

test("视觉事件回放：同一输入两次回放完全一致（可复核）", () => {
  const result = replayTwice(readFrames(fixture));
  assert.equal(result.deterministic, true);
  assert.deepEqual(result.missingEvents, []);
  assert.equal(result.passed, true);
});

test("视觉事件回放：事件里没有控制字段（结束/打断/取消）", () => {
  const result = replayOnce(readFrames(fixture));
  for (const event of result.eventList) {
    for (const banned of ["end_session", "interrupt", "cancel", "turn_id", "action"]) {
      assert.equal(banned in event, false, `事件里不应有 ${banned}`);
    }
  }
});