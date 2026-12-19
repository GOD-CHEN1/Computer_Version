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
test("断流 expired 后头转状态清零：再次转头必须重新发 head_turn start，峰值不沿用旧状态（回归 #52 F3）", () => {
  const seen = [];
  const pipeline = createPipeline({ calibrateMs: 0, expiredMs: 500, onObservation: (o) => seen.push(o) });
  const withNose = (x) => {
    const points = centeredFace();
    points[1] = { x, y: 0.55 };
    return points;
  };
  const frame = (t, x) => ({
    t_ms: t,
    landmarks: withNose(x),
    blendshapes: blend([["jawOpen", 0.03]]),
    brightness: 130,
  });
  for (let t = 0; t <= 160; t += 80) pipeline.feed(frame(t, 0.5));
  for (const t of [240, 320, 400]) pipeline.feed(frame(t, 0.75));
  const firstStart = seen.find((o) => o.event === "head_turn" && o.phase === "start");
  assert.ok(firstStart, `第一次转头应发 start：${JSON.stringify(seen)}`);
  assert.ok(firstStart.start_ms < 1000);

  const expired = pipeline.feed(frame(2000, 0.5));
  assert.equal(expired.event, "unavailable");
  assert.deepEqual(expired.reasons, ["expired"]);

  // 复位后先回正打底，再朝同方向转头：必须重新发一条新的 start（旧 headEmitted 不能再挡住）
  for (const t of [2080, 2160, 2240]) pipeline.feed(frame(t, 0.5));
  for (const t of [2320, 2400, 2480, 2560]) pipeline.feed(frame(t, 0.75));
  const secondStart = seen.find((o) => o.event === "head_turn" && o.phase === "start" && o.start_ms > 2000);
  assert.ok(secondStart, `断流复位后再次转头应重新发 head_turn start：${JSON.stringify(seen)}`);
  assert.ok(secondStart.start_ms >= 2320, `start_ms=${secondStart.start_ms}`);
  assert.ok(Number.isFinite(secondStart.peak_value) && secondStart.peak_value > 0, `peak_value=${secondStart.peak_value}`);
  assert.ok(secondStart.peak_ms >= 2320, `峰值时间应为新一轮转动：${secondStart.peak_ms}`);
  assert.equal(seen.filter((o) => o.event === "head_turn" && o.phase === "start").length, 2);
});
