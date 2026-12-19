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
  const unavailable = late.filter((event) => event.kind === "unavailable");
  assert.ok(unavailable.length >= 1, `撤回必须走运行时 unavailable 路径：${JSON.stringify(late)}`);
  assert.deepEqual(adoptionOf("withdraw", withdrawn), { adopted: false, reason: "vision_withdrawn" });
});

test("撤回只改阈值之后的帧，之前保持不变", () => {
  const transformed = withdrawAfter(frames, 4000);
  const before = frames.find((frame) => frame.t_ms < 4000);
  const after = transformed.find((frame) => frame.t_ms > 4000);
  assert.ok(before.values, "撤回前的帧应保留动作值");
  assert.equal(after?.quality, "unavailable");
  assert.equal(after?.landmarks, null, "撤回后 landmarks 置空（无脸）");
  assert.equal(after?.face, false);
  assert.deepEqual(after?.values, transformed.find((frame) => frame.t_ms < 4000).values, "保留 blendshape 原值，走质量状态机");
});
test("撤回时进行中的事件被显式收尾：withdrawAt=2000 有 end/unavailable、无未闭合活动事件", () => {
  const withdrawn = summarize(withdrawAfter(frames, 2000));
  const late = withdrawn.events.filter((event) => (event.announce_ms ?? 0) >= 2000);
  // 撤回点后只允许：unavailable 通知 + 撤回前已开始事件的 end 收尾；不允许新 start
  const newStarts = late.filter((event) => event.state === "start" && event.kind !== "unavailable");
  assert.deepEqual(newStarts, [], `撤回点后不应有新动作 start：${JSON.stringify(late)}`);
  const unavailable = late.filter((event) => event.kind === "unavailable");
  assert.ok(unavailable.length >= 1, `撤回必须走运行时 unavailable 路径：${JSON.stringify(late)}`);
  const smileStart = withdrawn.events.find((event) => event.kind === "smile_onset" && event.state === "start");
  assert.ok(smileStart, "撤回前应已宣布 smile_onset start");
  const smileEnd = withdrawn.events.find((event) => event.kind === "smile_onset" && event.state === "end" && event.start_ms === smileStart.start_ms);
  assert.ok(smileEnd, `进行中的 smile_onset 必须在撤回后收尾：${JSON.stringify(withdrawn.events)}`);
  assert.ok(smileEnd.announce_ms >= 2000, "收尾应发生在撤回点");
  const dangling = withdrawn.events.filter((event) => {
    if (event.state !== "start" || event.kind === "unavailable") return false;
    return !withdrawn.events.some((other) => other.state === "end" && other.kind === event.kind && other.start_ms === event.start_ms);
  });
  assert.deepEqual(dangling, [], `不应有未闭合活动事件：${JSON.stringify(dangling)}`);
});
