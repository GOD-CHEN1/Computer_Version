import test from "node:test";
import assert from "node:assert/strict";

import { createEmotionTracker } from "../runtime/emotion.js";
import { estimateAffect } from "../runtime/emotion/affect.js";

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];

function trackerWith(scores) {
  return createEmotionTracker({
    intervalMs: 0,
    stateIntervalMs: 0,
    minScore: 0.1,
    affect: true,
    classifier: { modelVersion: "test-12", labelIds: null, predict: () => scores },
  });
}

test("扩类混入：新类被逐项过滤，保留有效八类标签，不整条丢弃", () => {
  const tracker = trackerWith([
    { label_id: "happiness", score: 0.55 },
    { label_id: "confusion", score: 0.44 }, // 新增四类之一，尚未在八类表里
  ]);
  const state = tracker.update(blend([["mouthSmileLeft", 0.8]]), 0, "good");
  assert.equal(state.labels.length, 1);
  assert.equal(state.labels[0].label_id, "happiness");
  assert.equal(state.emit_model_result, true);
});

test("全部是未知标签：不产出 model_result（不冒充八类）", () => {
  const tracker = trackerWith([{ label_id: "confusion", score: 0.9 }]);
  const state = tracker.update(blend([["mouthSmileLeft", 0.8]]), 0, "good");
  assert.deepEqual(state.labels, []);
  assert.equal(state.emit_model_result, false);
});

test("正负证据同时很强：效价接近 0，但置信度显著下降（冲突不包装成高置信）", () => {
  const affect = estimateAffect({
    mouthSmileLeft: 0.8,
    mouthSmileRight: 0.8,
    browInnerUp: 0.8,
    mouthFrownLeft: 0.8,
    mouthFrownRight: 0.8,
  });
  assert.equal(affect.conflict, true);
  assert.ok(Math.abs(affect.valence) < 0.2, String(affect.valence));
  assert.ok(affect.confidence <= 0.55, String(affect.confidence));
  const sides = new Set(affect.evidence.map((item) => item.side));
  assert.ok(sides.has("positive") && sides.has("negative"), JSON.stringify(affect.evidence));
});

test("只张口：唤醒度有来源，不出现“唤醒 0.5、解释为空”", () => {
  const affect = estimateAffect({ jawOpen: 0.6 });
  assert.ok(affect.arousal > 0.2, String(affect.arousal));
  assert.ok(affect.evidence.some((item) => item.side === "arousal"), JSON.stringify(affect.evidence));
});

test("低质量帧：动作直算的 affect 置信被压到 ≤0.4", () => {
  const tracker = trackerWith([{ label_id: "happiness", score: 0.9 }]);
  const state = tracker.update(blend([["mouthSmileLeft", 0.9], ["mouthSmileRight", 0.9]]), 0, "low");
  assert.ok(state.affect, "低质仍给过程量");
  assert.ok(state.affect.confidence <= 0.4, String(state.affect.confidence));
});