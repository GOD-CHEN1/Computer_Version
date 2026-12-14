import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { aggregateWindows, computeScores, predictFrames, readJsonl } from "../tools/evaluate_vision.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const recording = join(here, "fixtures", "replay-demo.jsonl");
const labels = join(here, "fixtures", "replay-demo-labels.jsonl");

test("正确性评估：回放 + 标注能算出 presence 满分（演示工具链）", () => {
  const predictions = predictFrames(readJsonl(recording));
  const rows = aggregateWindows(predictions, readJsonl(labels), 1000);
  const scores = computeScores(rows);
  assert.equal(scores.perField.presence.accuracy, 1);
  assert.ok(scores.labelAccuracy > 0.5, String(scores.labelAccuracy));
});

test("正确性评估：没有传感器数据的窗口会被跳过，而不是当成“否”", () => {
  const predictions = predictFrames(readJsonl(recording));
  const rows = aggregateWindows(predictions, readJsonl(labels), 1000);
  const scores = computeScores(rows);
  // gaze 只在 3.8–4.4 s 有数据，其余窗口应被跳过：gaze 的 tn/tp 总数远小于窗口数
  const gazeTotal = scores.perField.gaze_on.tp + scores.perField.gaze_on.tn
    + scores.perField.gaze_on.fp + scores.perField.gaze_on.fn;
  assert.ok(gazeTotal < scores.windows, `gaze 参与窗口 ${gazeTotal} / ${scores.windows}`);
});

test("正确性评估：同一输入两次计算的分数一致", () => {
  const run = () => computeScores(aggregateWindows(predictFrames(readJsonl(recording)), readJsonl(labels), 1000));
  assert.deepEqual(run(), run());
});