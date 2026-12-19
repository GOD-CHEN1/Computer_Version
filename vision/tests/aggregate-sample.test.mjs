import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { toAggregateSample } from "../runtime/aggregate-sample.js";

const here = dirname(fileURLToPath(import.meta.url));

test("聚合样本：blink 用 level 阈值，gaze 用 on_screen，head/mouth 透传", () => {
  const sample = toAggregateSample({
    tMs: 1000,
    face: true,
    quality: "good",
    snapshot: { mouthActive: true, headTurned: true },
    model: { blink: { level: 0.8 }, gaze: { source: "blendshape" } },
    gazeX: 0.2,
  });
  assert.equal(sample.blinkActive, true);
  assert.equal(sample.gazeOn, true);
  assert.equal(sample.gazeSource, "blendshape");
  assert.equal(sample.gazeX, 0.2);
  assert.equal(sample.mouthActive, true);
  assert.equal(sample.headTurned, true);
});

test("聚合样本：没有视线数据时 gazeOn/gazeX 为 null，不编造", () => {
  const sample = toAggregateSample({
    tMs: 0,
    face: true,
    quality: "low",
    snapshot: { mouthActive: false, headTurned: false },
    model: { blink: { level: 0.1 }, gaze: null },
    gazeX: null,
  });
  assert.equal(sample.gazeOn, null);
  assert.equal(sample.gazeX, null);
  assert.equal(sample.blinkActive, false);
});

test("主线程与 Worker 都使用同一份 createVisionStateReporter/toAggregateSample（防止两条路径漂移）", () => {
  const shared = readFileSync(join(here, "../runtime/aggregate-sample.js"), "utf8");
  assert.match(shared, /export function toAggregateSample\(/, "共享构造必须导出");
  assert.match(shared, /export function createVisionStateReporter\(/, "共享喂样+节流封装必须导出");
  for (const name of ["../runtime/index.js", "../runtime/worker.classic.body.js"]) {
    const source = readFileSync(join(here, name), "utf8");
    assert.match(source, /createVisionStateReporter\(/, `${name} 未使用共享 reporter（喂样/节流）`);
    assert.doesNotMatch(source, /toAggregateSample\(/, `${name} 不应各自手写聚合样本构造`);
    assert.doesNotMatch(source, /blinkActive:\s*\(model\.blink/, `${name} 仍有手写 blink 逻辑`);
  }
});