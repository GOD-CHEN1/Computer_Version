import test from "node:test";
import assert from "node:assert/strict";

import { createEmotionTracker } from "../runtime/emotion.js";

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];
const neutral = blend([["jawOpen", 0.03], ["browInnerUp", 0.03]]);
const smile = blend([["mouthSmileLeft", 0.85], ["mouthSmileRight", 0.85], ["cheekSquintLeft", 0.3], ["cheekSquintRight", 0.3]]);

test("事件按有效帧更新：83 ms 帧率下开始/结束不被 250 ms 标签节流拖住", () => {
  const tracker = createEmotionTracker({ intervalMs: 250, stateIntervalMs: 83 });
  const events = [];
  for (let t = 0; t <= 2600; t += 83) {
    const frame = t >= 1000 && t < 1600 ? smile : neutral;
    const state = tracker.update(frame, t, "good");
    for (const event of state?.events ?? []) {
      events.push({ kind: event.kind, state: event.state, at: t, start_ms: event.start_ms });
    }
  }
  const starts = events.filter((event) => event.kind === "smile_onset" && event.state === "start");
  const ends = events.filter((event) => event.kind === "smile_onset" && event.state === "end");
  assert.ok(starts.length >= 1, JSON.stringify(events));
  assert.ok(ends.length >= 1, JSON.stringify(events));
  // 消抖需要 2 帧 + 最短持续，允许 3 帧（249 ms）内的宣告延迟
  assert.ok(starts[0].at <= 1300, `start announced too late: ${starts[0].at}`);
  assert.ok(Math.abs(ends[0].at - 1600) <= 250, `end announced too late: ${ends[0].at}`);
});

test("标签按 4 Hz 节流：1 s 内最多 4–5 次标签机会", () => {
  const tracker = createEmotionTracker({ intervalMs: 250, stateIntervalMs: 83 });
  let labelEmits = 0;
  for (let t = 0; t <= 1000; t += 83) {
    const state = tracker.update(smile, t, "good");
    if (state?.emit_model_result) labelEmits += 1;
  }
  assert.ok(labelEmits >= 1 && labelEmits <= 5, `label emits: ${labelEmits}`);
});

test("在线不回填：结束事件不改变已发出的 start_ms/peak_ms", () => {
  const tracker = createEmotionTracker({ intervalMs: 250, stateIntervalMs: 83 });
  let start = null;
  let end = null;
  for (let t = 0; t <= 2600; t += 83) {
    const frame = t >= 1000 && t < 1600 ? smile : neutral;
    const state = tracker.update(frame, t, "good");
    for (const event of state?.events ?? []) {
      if (event.kind !== "smile_onset") continue;
      if (event.state === "start") start = { ...event, at: t };
      if (event.state === "end") end = { ...event, at: t };
    }
  }
  assert.ok(start && end, "missing start/end");
  assert.equal(end.start_ms, start.start_ms, "end must not rewrite start_ms");
  assert.ok((end.peak_ms ?? end.start_ms) >= start.start_ms, "peak before start");
  assert.ok((end.peak_ms ?? end.start_ms) <= end.at, "peak after end");
});
