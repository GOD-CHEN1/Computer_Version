import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { createPipeline } from "../runtime/pipeline.js";
import { createEmotionTracker } from "../runtime/emotion.js";

const here = dirname(fileURLToPath(import.meta.url));

function centeredFace() {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  points[1] = { x: 0.5, y: 0.55 };
  points[10] = { x: 0.5, y: 0.3 };
  points[152] = { x: 0.5, y: 0.78 };
  points[33] = { x: 0.38, y: 0.45 };
  points[133] = { x: 0.46, y: 0.45 };
  points[362] = { x: 0.54, y: 0.45 };
  points[263] = { x: 0.62, y: 0.45 };
  return points;
}

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];

test("断流超过 TTL → 单独报 expired，并从旧状态复位", () => {
  const seen = [];
  const pipeline = createPipeline({ calibrateMs: 0, expiredMs: 800, onObservation: (o) => seen.push(o) });
  pipeline.feed({ t_ms: 0, landmarks: centeredFace(), blendshapes: blend([["jawOpen", 0.7]]), brightness: 130 });
  const expired = pipeline.feed({ t_ms: 2000, landmarks: centeredFace(), blendshapes: blend([["jawOpen", 0.7]]), brightness: 130 });
  assert.equal(expired.event, "unavailable");
  assert.equal(expired.quality, "unavailable");
  assert.deepEqual(expired.reasons, ["expired"]);
  assert.ok(seen.some((item) => item.reasons?.includes("expired")), "onObservation 应收到 expired");
});

test("五段计数：sampled→computed→accepted→delivered→adopted 都有数", () => {
  const pipeline = createPipeline({ calibrateMs: 0, onObservation: () => {} });
  pipeline.feed({ t_ms: 0, landmarks: centeredFace(), blendshapes: blend([["jawOpen", 0.7]]), brightness: 130 });
  pipeline.feed({ t_ms: 120, landmarks: centeredFace(), blendshapes: blend([["jawOpen", 0.7]]), brightness: 130 });
  let counters = pipeline.counters;
  assert.equal(counters.sampled, 2);
  assert.equal(counters.computed, 2);
  assert.equal(counters.accepted, 1);
  assert.equal(counters.delivered, 1);

  pipeline.pushModelResult({
    t_ms: 100,
    labels: [{ label_id: "neutral", score: 0.9 }],
    model_version: "test-v1",
    quality: "good",
  });
  counters = pipeline.counters;
  assert.equal(counters.adopted, 1, "model_result 应计入已采用");
});

test("置信 0.19 低于 minScore：不产出标签、不触发 model_result", () => {
  const tracker = createEmotionTracker({
    intervalMs: 0,
    stateIntervalMs: 0,
    minScore: 0.4,
    classifier: {
      modelVersion: "low-confidence",
      predict: () => [{ label_id: "happiness", score: 0.19 }],
    },
  });
  const state = tracker.update(blend([["mouthSmileLeft", 0.8]]), 0, "good");
  assert.deepEqual(state.labels, []);
  assert.equal(state.emit_model_result, false);
});

test("Worker 生成物包含本轮的判据与复位逻辑（防止只改主线程）", () => {
  const bundle = readFileSync(join(here, "..", "runtime", "worker.classic.js"), "utf8");
  for (const token of ["maxBrightness", "insufficient_samples", "forceNextLabel"]) {
    assert.ok(bundle.includes(token), `Worker 缺少 ${token}`);
  }
});