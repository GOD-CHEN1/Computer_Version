import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { createPipeline } from "../runtime/pipeline.js";
import { createEmotionTracker } from "../runtime/emotion.js";

const here = dirname(fileURLToPath(import.meta.url));

function centeredFace(overrides = {}) {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  points[1] = { x: 0.5, y: 0.55 };
  points[10] = { x: 0.5, y: 0.3 };
  points[152] = { x: 0.5, y: 0.78 };
  points[33] = { x: 0.38, y: 0.45 };
  points[133] = { x: 0.46, y: 0.45 };
  points[362] = { x: 0.54, y: 0.45 };
  points[263] = { x: 0.62, y: 0.45 };
  return Object.assign(points, overrides);
}

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];
const neutral = blend([["jawOpen", 0.03], ["browInnerUp", 0.03]]);
const talking = blend([["jawOpen", 0.7]]);

test("校准期外发 0：feed 与 pushModelResult 都不产出", () => {
  const seen = [];
  const pipeline = createPipeline({ calibrateMs: 1500, onObservation: (o) => seen.push(o) });
  const frame = { t_ms: 0, landmarks: centeredFace(), blendshapes: talking, brightness: 130 };

  for (let t = 0; t < 1500; t += 100) {
    assert.equal(pipeline.feed({ ...frame, t_ms: t }), null, `校准中 t=${t} 不应产出`);
    assert.equal(pipeline.pushModelResult({ t_ms: t, labels: [{ label_id: "neutral", score: 0.9 }] }), null);
  }
  assert.equal(pipeline.calibrating, true);
  assert.equal(seen.length, 0, "校准期不得外发任何观察");

  // 校准结束后的下一帧应恢复产出
  let after = null;
  for (let t = 1500; t <= 1700; t += 50) {
    const out = pipeline.feed({ ...frame, t_ms: t });
    if (out) after = out;
  }
  assert.ok(after, "校准结束后应恢复产出");
  assert.equal(pipeline.calibrating, false);
});

test("稳定输入：标签心跳 ≤1 s，不会只发一条就沉默", () => {
  const tracker = createEmotionTracker({ intervalMs: 250, stateIntervalMs: 0, minScore: 0.1, onlyOnChange: true });
  const emissions = [];
  for (let t = 0; t <= 1500; t += 250) {
    const state = tracker.update(neutral, t, "good");
    if (state?.emit_model_result) emissions.push(t);
  }
  assert.ok(emissions.length >= 2, `1.5 s 内应至少续报一次，实际 ${emissions}`);
  assert.ok(emissions[1] - emissions[0] <= 1000, `续报间隔应 ≤1000ms，实际 ${emissions}`);
});

test("forceNextLabel：校准结束后强制首条，不等标签变化", () => {
  const tracker = createEmotionTracker({ intervalMs: 250, stateIntervalMs: 0, minScore: 0.1, onlyOnChange: true });
  const first = tracker.update(neutral, 0, "good");
  assert.equal(first.emit_model_result, true, "第一条应发");
  const second = tracker.update(neutral, 250, "good");
  assert.equal(second.emit_model_result, false, "未变化时不应重复发");

  tracker.forceNextLabel();
  const forced = tracker.update(neutral, 500, "good");
  assert.equal(forced.emit_model_result, true, "强制后下一次标签机会必须发");
});

test("主线程与 Worker 都在校准回调里调用 forceNextLabel（防止只修一边）", () => {
  for (const name of ["../runtime/index.js", "../runtime/worker.classic.body.js"]) {
    const source = readFileSync(join(here, name), "utf8");
    assert.match(source, /onCalibration[\s\S]{0,200}forceNextLabel/, `${name} 未在校准回调里强制首条`);
  }
});
test("校准期内的过期帧不外发 unavailable，但仍进入校准采样并完成校准（回归 #52 F9）", () => {
  const seen = [];
  const reports = [];
  const pipeline = createPipeline({
    calibrateMs: 200,
    expiredMs: 500,
    onObservation: (o) => seen.push(o),
    onCalibration: (r) => reports.push(r),
  });
  const frame = (t) => ({ t_ms: t, landmarks: centeredFace(), blendshapes: neutral, brightness: 130 });
  // 5 帧（0..160ms）后再来一帧间隔 1840ms（> expiredMs）：校准尚未结束（缺第 6 帧）
  for (const t of [0, 40, 80, 120, 160]) {
    assert.equal(pipeline.feed(frame(t)), null);
  }
  assert.equal(pipeline.calibrating, true);
  const expiredDuringCalibration = pipeline.feed(frame(2000));
  assert.equal(expiredDuringCalibration, null, "校准期内过期帧不得外发 unavailable");
  assert.equal(seen.length, 0, "校准期内 onObservation 调用次数必须为 0");
  // 该帧仍被送入校准采样：6 帧齐全 → 自然完成
  assert.equal(reports.length, 1, "校准应完成一次");
  assert.equal(reports[0].frames, 6, JSON.stringify(reports[0]));
  assert.equal(reports[0].verdict, "good");
  assert.equal(pipeline.calibrating, false);
  // 校准结束后恢复正常产出
  const after = pipeline.feed(frame(2040));
  assert.ok(after || pipeline.debug().face, "校准后应恢复处理");
});
