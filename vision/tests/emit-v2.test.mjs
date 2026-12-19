import test from "node:test";
import assert from "node:assert/strict";

import {
  VISION_EVENTS,
  VISION_EVENTS_V2,
  assertVisionFrame,
  toAffectStateFrame,
  toVisionFrame,
} from "../runtime/emit.js";
import { createEmotionTracker } from "../runtime/emotion.js";

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];

function stateAt(t = 1000) {
  const tracker = createEmotionTracker({ intervalMs: 0, minScore: 0.2 });
  return {
    ...tracker.update(blend([["mouthSmileLeft", 0.9], ["mouthSmileRight", 0.9]]), t, "good"),
    quality: "good",
  };
}

test("v2 事件集合包含 affect_state，v1 不包含（默认不越界）", () => {
  assert.equal(VISION_EVENTS.has("affect_state"), false, "v1 不应认识 affect_state");
  assert.equal(VISION_EVENTS_V2.has("affect_state"), true);
});

test("toAffectStateFrame：构造合法 v2 帧并带过程量", () => {
  const frame = toAffectStateFrame(stateAt(), { sessionId: "S-test", seq: 7 });
  assert.equal(frame.event, "affect_state");
  assert.equal(frame.seq, 7);
  assert.equal(frame.session_id, "S-test");
  assert.ok(frame.affect.source);
  assert.ok(frame.regions && frame.asym && frame.intensity);
  // 过程量不能带分数进"用户可见"层，但契约字段本身可以有
  assert.ok(Number.isFinite(frame.affect.valence));
});

test("v1 校验会拒绝 affect_state（防止未升版就发）", () => {
  const frame = toAffectStateFrame(stateAt(), { sessionId: "S-test", seq: 1 });
  assert.throws(() => assertVisionFrame(frame), /不在枚举内/);
});

test("toAffectStateFrame：缺 affect / 数值越界 / unavailable 都要报错", () => {
  assert.throws(() => toAffectStateFrame({ t_ms: 1 }, { sessionId: "S", seq: 0 }), /需要带 affect/);

  const bad = stateAt();
  bad.affect = { ...bad.affect, valence: 2 };
  assert.throws(() => toAffectStateFrame(bad, { sessionId: "S", seq: 0 }), /valence/);

  const unavailable = stateAt();
  unavailable.quality = "unavailable";
  assert.throws(() => toAffectStateFrame(unavailable, { sessionId: "S", seq: 0 }), /unavailable/);
});

test("toAffectStateFrame：无人脸/无虹膜时 tracker 的 gaze/head=null 会被省略（回归 #52 F1）", () => {
  const state = stateAt();
  assert.equal(state.gaze, null, "前置：单帧 smile 时没有 gaze/head");
  assert.equal(state.head, null);
  const frame = toAffectStateFrame(state, { sessionId: "S-test", seq: 0 });
  assert.equal("gaze" in frame, false, "gaze=null 不得写入 affect_state 帧");
  assert.equal("head" in frame, false, "head=null 不得写入 affect_state 帧");
  // 有值时仍然保留
  const withData = toAffectStateFrame(
    { ...state, gaze: { gazeX: 0.1, gazeY: 0.2, source: "iris" }, head: { yaw: 5 } },
    { sessionId: "S-test", seq: 1 },
  );
  assert.deepEqual(withData.gaze, { gazeX: 0.1, gazeY: 0.2, source: "iris" });
  assert.deepEqual(withData.head, { yaw: 5 });
});

test("assertVisionFrame：affect_state 显式 gaze/head=null 或非对象必须拒绝（与服务端 parse_frame 一致）", () => {
  const base = toAffectStateFrame(stateAt(), { sessionId: "S", seq: 0 });
  assert.throws(
    () => assertVisionFrame({ ...base, gaze: null }, { allowedEvents: VISION_EVENTS_V2 }),
    /gaze 不能为 null/,
  );
  assert.throws(
    () => assertVisionFrame({ ...base, head: null }, { allowedEvents: VISION_EVENTS_V2 }),
    /head 不能为 null/,
  );
  assert.throws(
    () => assertVisionFrame({ ...base, gaze: 1 }, { allowedEvents: VISION_EVENTS_V2 }),
    /gaze 必须是对象/,
  );
  assert.throws(
    () => assertVisionFrame({ ...base, head: [] }, { allowedEvents: VISION_EVENTS_V2 }),
    /head 必须是对象/,
  );
  // 省略字段是合法的
  assert.doesNotThrow(() => assertVisionFrame(base, { allowedEvents: VISION_EVENTS_V2 }));
});

test("v2 帧：gaze/head/blink/affect 为 null 时省略字段（契约 object 不接受 null）", () => {
  const frame = toVisionFrame(
    {
      t_ms: 100, event: "model_result", confidence: 0.8, quality: "good",
      labels: [{ label_id: "neutral", score: 0.8 }], model_version: "fer8-v2",
      gaze: null, head: null, blink: null, affect: null, events: null,
    },
    { sessionId: "s1", seq: 1 },
    { contractVersion: 2 },
  );
  for (const key of ["gaze", "head", "blink", "affect", "events"]) {
    assert.equal(key in frame, false, `不应写入 ${key}: null`);
  }
});
