import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  adoptionOf,
  readFrames,
  withdrawAfter,
} from "../tools/replay_conditions.mjs";
import { computeMetrics } from "../runtime/metrics.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, "fixtures", "replay-demo.jsonl");
const frames = readFrames(fixture);

function summarize(list) {
  const metrics = computeMetrics(list);
  return {
    events: metrics.eventList ?? [],
    pass: metrics.pass,
  };
}

test("三条件：关闭视觉不提供事件，也不被采用", () => {
  const off = summarize([]);
  assert.equal(off.events.length, 0);
  assert.deepEqual(adoptionOf("off", off), { adopted: false, reason: "vision_disabled" });
});

test("三条件：正常视觉产出事件，延迟达标，被采用", () => {
  const normal = summarize(frames);
  assert.ok(normal.events.length > 0);
  assert.equal(normal.pass.latency, true);
  assert.deepEqual(adoptionOf("normal", normal), { adopted: true, reason: "vision_available" });
});

test("三条件：撤回后不再有视觉事件（只允许 unavailable），且不被采用", () => {
  const withdrawn = summarize(withdrawAfter(frames, 4000));
  const late = withdrawn.events.filter((event) => (event.announce_ms ?? 0) >= 4000);
  assert.deepEqual(
    late.map((event) => event.kind).filter((kind) => kind !== "unavailable"),
    [],
    `撤回后仍有事件：${JSON.stringify(late)}`,
  );
  assert.deepEqual(adoptionOf("withdraw", withdrawn), { adopted: false, reason: "vision_withdrawn" });
});

test("撤回只改阈值之后的帧，之前保持不变", () => {
  const transformed = withdrawAfter(frames, 4000);
  const before = frames.find((frame) => frame.t_ms < 4000);
  const after = transformed.find((frame) => frame.t_ms > 4000);
  assert.ok(before.values, "撤回前的帧应保留动作值");
  assert.equal(after?.quality, "unavailable");
  assert.equal(after?.blendshapes, undefined);
});