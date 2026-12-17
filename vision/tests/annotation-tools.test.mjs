import test from "node:test";
import assert from "node:assert/strict";

import { buildTemplate } from "../tools/make_annotation_template.mjs";
import { mergeAnnotations } from "../tools/merge_annotations.mjs";

test("标注模板：10 s / 2 s 窗 = 5 行，字段先置 null", () => {
  const rows = buildTemplate({ durationMs: 10000, windowMs: 2000 });
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], {
    t_start_ms: 0,
    t_end_ms: 2000,
    presence: null,
    gaze_on: null,
    head_turn: null,
    mouth_active: null,
    smile: null,
    brow: null,
    label: null,
    note: "",
  });
  assert.equal(rows.at(-1).t_end_ms, 10000);
});

test("合并标注：完全相同 → κ=1、无冲突", () => {
  const a = [
    { t_start_ms: 0, t_end_ms: 2000, presence: 1, gaze_on: 1, head_turn: 0, mouth_active: 0, smile: 1, brow: 0, label: "happiness" },
    { t_start_ms: 2000, t_end_ms: 4000, presence: 1, gaze_on: 0, head_turn: 1, mouth_active: 1, smile: 0, brow: 0, label: "neutral" },
  ];
  const result = mergeAnnotations(a, a);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.agreement.smile.kappa, 1);
  assert.equal(result.agreement.label.agreeRate, 1);
});

test("合并标注：一处分歧会被列出，κ 下降", () => {
  const a = [
    { t_start_ms: 0, t_end_ms: 2000, presence: 1, gaze_on: 1, head_turn: 0, mouth_active: 0, smile: 1, brow: 0, label: "happiness" },
    { t_start_ms: 2000, t_end_ms: 4000, presence: 1, gaze_on: 1, head_turn: 0, mouth_active: 0, smile: 0, brow: 0, label: "neutral" },
  ];
  const b = [
    { ...a[0], smile: 0 },
    { ...a[1] },
  ];
  const result = mergeAnnotations(a, b);
  assert.equal(result.conflicts.length, 1);
  assert.deepEqual(result.conflicts[0].conflicts.smile, { a: 1, b: 0 });
  assert.ok(result.agreement.smile.kappa < 1);
});

test("合并标注：null（未标）不参与一致性计算", () => {
  const a = [{ t_start_ms: 0, t_end_ms: 2000, presence: 1, gaze_on: null, head_turn: null, mouth_active: null, smile: null, brow: null, label: null }];
  const b = [{ t_start_ms: 0, t_end_ms: 2000, presence: 0, gaze_on: null, head_turn: null, mouth_active: null, smile: null, brow: null, label: null }];
  const result = mergeAnnotations(a, b);
  assert.equal(result.agreement.gaze_on.n, 0);
  assert.equal(result.agreement.presence.n, 1);
  assert.equal(result.agreement.presence.kappa, 0);
});