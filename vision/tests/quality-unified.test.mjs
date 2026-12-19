import test from "node:test";
import assert from "node:assert/strict";

import { assessQuality, DEFAULT_THRESHOLDS } from "../runtime/signals.js";
import { createCalibration, DEFAULT_CALIBRATION } from "../runtime/calibrate.js";
import { createPipeline } from "../runtime/pipeline.js";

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

const calibrationSample = (overrides = {}) => ({
  t_ms: 0,
  face: true,
  faceRatio: 0.08,
  brightness: 130,
  yaw: 0.05,
  centerX: 0.5,
  gazeX: 0.05,
  ...overrides,
});

test("逐帧质量：亮度 245 判过曝（与校准同一上限）", () => {
  const bright = assessQuality({ landmarks: centeredFace(), brightness: 245 });
  assert.equal(bright.quality, "low");
  assert.ok(bright.reasons.includes("too_bright"), JSON.stringify(bright.reasons));
  assert.equal(DEFAULT_THRESHOLDS.maxBrightness, DEFAULT_CALIBRATION.maxBrightness);
});

test("校准与逐帧共用阈值：过曝 245 判 low，偏航 10 判侧脸", () => {
  const bright = createCalibration({ durationMs: 1500 });
  for (let t = 0; t < 6; t += 1) bright.add(calibrationSample({ t_ms: t * 100, brightness: 245 }));
  bright.finish();
  assert.equal(bright.result().verdict, "low");
  assert.ok(bright.result().reasons.includes("too_bright"));

  const turned = createCalibration({ durationMs: 1500 });
  for (let t = 0; t < 6; t += 1) turned.add(calibrationSample({ t_ms: t * 100, yaw: 10 }));
  turned.finish();
  assert.equal(turned.result().verdict, "unavailable");
  assert.ok(turned.result().reasons.includes("turned_away"));
});

test("校准样本不足：强制结束不能判通过，也不给基线", () => {
  const calibration = createCalibration({ durationMs: 1500 });
  calibration.add(calibrationSample({ t_ms: 0 }));
  calibration.finish();
  const result = calibration.result();
  assert.equal(result.verdict, "insufficient_samples");
  assert.equal(result.baseline, null);
  assert.ok(result.reasons.includes("insufficient_samples"));
});

test("pipeline：一帧就停摄时不产出基线，只报 insufficient_samples", () => {
  const reports = [];
  const pipeline = createPipeline({
    calibrateMs: 1500,
    onCalibration: (result) => reports.push(result),
  });
  pipeline.feed({ t_ms: 0, landmarks: centeredFace(), brightness: 130 });
  pipeline.finishCalibration();
  assert.equal(pipeline.baseline, null);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].verdict, "insufficient_samples");
});