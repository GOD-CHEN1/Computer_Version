import test from "node:test";
import assert from "node:assert/strict";

import { createEmotionTracker } from "../runtime/emotion.js";

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];
const smile = blend([["mouthSmileLeft", 0.9], ["mouthSmileRight", 0.9]]);
const rest = blend([["jawOpen", 0.02]]);

test("低质收尾：进行中的事件按 end + reason=quality_lost 结束，不挂在 active", () => {
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, onlyOnChange: false });
  // 先让 smile_onset 宣布（minMs=120）
  tracker.update(smile, 0, "good");
  tracker.update(smile, 100, "good");
  const started = tracker.update(smile, 200, "good");
  const starts = (started.events ?? []).filter((event) => event.kind === "smile_onset" && event.state === "start");
  assert.equal(starts.length, 1, JSON.stringify(started.events));

  // 质量掉到 low：应立刻收尾
  const flushed = tracker.update(smile, 300, "low");
  const ends = (flushed.events ?? []).filter((event) => event.kind === "smile_onset" && event.state === "end");
  assert.equal(ends.length, 1, JSON.stringify(flushed.events));
  assert.equal(ends[0].reason, "quality_lost");
  assert.ok(ends[0].end_ms >= 300);
});

test("排队事件过期：超过 pendingMaxAgeMs 的旧事件被丢弃，不当作当前", () => {
  // stateIntervalMs 很大 → 事件先排队，不立即输出
  const tracker = createEmotionTracker({
    intervalMs: 0, stateIntervalMs: 1000, onlyOnChange: false, pendingMaxAgeMs: 400,
  });
  tracker.update(smile, 0, "good");
  tracker.update(smile, 100, "good");
  tracker.update(smile, 200, "good"); // start 事件在这里产生但可能排队

  // 900 ms 后才输出：排队事件已过期，不应再出现
  const late = tracker.update(rest, 1200, "good");
  // 只检查"过期的 start"有没有被补发；结束事件是当前帧新产生的，允许出现
  const stale = (late.events ?? []).filter((event) => event.state === "start" && (event.start_ms ?? 0) < 900);
  assert.equal(stale.length, 0, JSON.stringify(late.events ?? []));
});

test("质量心跳：质量变化立即更新，低质持续时按 1 Hz 刷新", () => {
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, qualityHeartbeatMs: 1000 });
  const a = tracker.update(rest, 0, "good");
  assert.equal(a.quality_heartbeat.quality, "good");
  assert.equal(a.quality_heartbeat.at, 0);

  const b = tracker.update(rest, 100, "low");
  assert.equal(b.quality_heartbeat.quality, "low", "质量变化应立即反映");

  const c = tracker.update(rest, 900, "low");
  assert.equal(c.quality_heartbeat.at, 100, "未到 1 s 不刷新心跳时间");
});

test("低质时仍在输出过程量（不因 quality=low 直接丢帧）", () => {
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0 });
  const low = tracker.update(rest, 0, "low");
  assert.ok(low, "low 质量仍应输出过程量");
  assert.equal(low.labels.length, 0, "low 质量不给标签");
  assert.ok(low.intensity, "强度等过程量照常");
});
test("unavailable 收尾：进行中的事件按 end 输出（不是静默丢弃），且不产标签", () => {
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, onlyOnChange: false });
  tracker.update(smile, 0, "good");
  tracker.update(smile, 100, "good");
  const started = tracker.update(smile, 200, "good");
  assert.ok((started.events ?? []).some((event) => event.kind === "smile_onset" && event.state === "start"));

  const closed = tracker.update(smile, 300, "unavailable");
  assert.ok(closed, "关闭进行中事件时必须返回收尾状态");
  const ends = (closed.events ?? []).filter((event) => event.kind === "smile_onset" && event.state === "end");
  assert.equal(ends.length, 1, JSON.stringify(closed.events));
  assert.equal(ends[0].reason, "quality_lost");
  assert.equal(closed.labels.length, 0, "unavailable 不产标签");
  assert.equal(closed.emit_model_result, false);
  assert.equal(closed.quality_heartbeat.quality, "unavailable");

  // 后续持续 unavailable 且无在途事件：不再重复产出
  assert.equal(tracker.update(smile, 400, "unavailable"), null);
});
