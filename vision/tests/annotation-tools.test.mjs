import test from "node:test";
import assert from "node:assert/strict";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
const here = dirname(fileURLToPath(import.meta.url));
const annotateHtml = readFileSync(join(here, "..", "tools", "annotate.html"), "utf8");
const annotateScript = (annotateHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "").replace(/\r\n/g, "\n");

test("标注页：重建前二次确认，提示写明已填标注会丢失，取消则不改表", () => {
  assert.match(annotateScript, /window\.confirm\(/);
  assert.match(annotateScript, /标注会丢失|丢弃这些标注/);
  assert.match(annotateScript, /已取消重建/);
  assert.ok(annotateScript.indexOf("window.confirm(") < annotateScript.indexOf("buildRows(video.duration);\n  const restored = load();"));
});

test("标注页：缓存键包含偏移与窗长，读取时逐行校验时间轴，旧行不会错位", () => {
  assert.match(annotateScript, /offset=\$\{builtOffset\}:window=\$\{builtWindow\}/);
  assert.match(annotateScript, /saved\.offsetSec !== builtOffset \|\| saved\.windowMs !== builtWindow/);
  assert.match(annotateScript, /oldRow\.t_start_ms !== rows\[i\]\.t_start_ms \|\| oldRow\.t_end_ms !== rows\[i\]\.t_end_ms/);
  assert.match(annotateScript, /version: 2/);
  assert.match(annotateScript, /offsetSec: builtOffset, windowMs: builtWindow/);
});

test("标注页：脚本语法可解析（浏览器内联脚本不依赖模块）", () => {
  assert.ok(annotateScript.length > 1000);
  assert.doesNotThrow(() => new Function(annotateScript));
});
