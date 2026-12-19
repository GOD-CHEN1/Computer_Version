import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { FIELD_SPECS, PROXY_DISCLOSURE, aggregateWindows, computeScores, predictFrames, readJsonl } from "../tools/evaluate_vision.mjs";
import { createPipeline } from "../runtime/pipeline.js";
import { syntheticLandmarks } from "../runtime/metrics.js";

const here = dirname(fileURLToPath(import.meta.url));
const recording = join(here, "fixtures", "replay-demo.jsonl");
const labels = join(here, "fixtures", "replay-demo-labels.jsonl");

test("正确性评估：回放 + 标注能算出 presence 满分（演示工具链）", () => {
  const predictions = predictFrames(readJsonl(recording));
  const rows = aggregateWindows(predictions, readJsonl(labels), 1000);
  const scores = computeScores(rows);
  assert.equal(scores.perField.presence.accuracy, 1);
  assert.ok(scores.labelAccuracy > 0.5, String(scores.labelAccuracy));
  // brow / head_turn 的实际计数（旧文档写 1.00/0.89，与当前 head 输出不符，见 validation-protocol §5）
  assert.deepEqual(
    { tp: scores.perField.brow.tp, fp: scores.perField.brow.fp, fn: scores.perField.brow.fn, tn: scores.perField.brow.tn },
    { tp: 0, fp: 0, fn: 1, tn: 8 },
  );
  assert.equal(scores.perField.brow.accuracy, 8 / 9);
  assert.equal(scores.perField.brow.recall, 0);
  const head = scores.perField.head_turn_raw_yaw_proxy;
  assert.deepEqual({ tp: head.tp, fp: head.fp, fn: head.fn, tn: head.tn }, { tp: 0, fp: 0, fn: 1, tn: 0 });
  assert.equal(head.accuracy, 0);
  assert.equal(head.recall, 0);
  assert.equal(head.truthField, "head_turn");
  const smile = scores.perField.smile_sticky_label_proxy;
  assert.deepEqual({ tp: smile.tp, fp: smile.fp, fn: smile.fn, tn: smile.tn }, { tp: 1, fp: 1, fn: 0, tn: 7 });
  assert.equal(smile.precision, 0.5);
  assert.equal(smile.recall, 1);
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
test("正确性评估：代理字段显式命名，输出声明不是运行时事件准确率", () => {
  const keys = FIELD_SPECS.map((spec) => spec.key);
  assert.ok(keys.includes("head_turn_raw_yaw_proxy"));
  assert.ok(keys.includes("smile_sticky_label_proxy"));
  assert.ok(!keys.includes("head_turn"), "不得沿用 head_turn 字段名冒充运行时事件指标");
  assert.ok(!keys.includes("smile"), "不得沿用 smile 字段名冒充运行时事件指标");
  assert.match(PROXY_DISCLOSURE.head_turn_raw_yaw_proxy, /不是运行时 head_turn 事件检测器/);
  assert.match(PROXY_DISCLOSURE.smile_sticky_label_proxy, /不是运行时 smile_onset 事件检测器/);
  const predictions = predictFrames(readJsonl(recording));
  assert.ok(predictions.some((p) => p.head_turn_raw_yaw_proxy === 0));
  assert.ok(predictions.some((p) => p.head_turn_raw_yaw_proxy === null), "无 head 数据的帧应为 null 而不是 0");
  assert.ok(predictions.some((p) => "smile_sticky_label_proxy" in p));
  assert.ok(predictions.every((p) => !("head_turn" in p) && !("smile" in p)));
});

test("口径对照：原始 yaw≈3° 稳定保持时运行时 head_turn 事件=0，而 raw-yaw 代理=1", () => {
  const REST = {
    jawOpen: 0.03, browInnerUp: 0.04, mouthSmileLeft: 0.02, mouthSmileRight: 0.02,
    eyeBlinkLeft: 0.02, eyeBlinkRight: 0.02,
  };
  const shapes = (values) => [{ categories: Object.entries(values).map(([categoryName, score]) => ({ categoryName, score })) }];
  // 反解 headPose：syntheticLandmarks(yaw) 的原始 yaw ≈ 3.0（稳定偏头，不是“转头动作”）
  const landmarks = syntheticLandmarks({ yaw: 2.88 });
  const pipeline = createPipeline({ calibrateMs: 1500 });
  const runtimeEvents = [];
  for (let t = 0; t <= 3000; t += 80) {
    const obs = pipeline.feed({ t_ms: t, landmarks, blendshapes: shapes(REST), brightness: 132 });
    if (obs?.event === "head_turn") runtimeEvents.push(obs);
  }
  assert.equal(runtimeEvents.length, 0, "稳定偏头相对个人基线 yawDev≈0，运行时不应报 head_turn");
  assert.ok(Math.abs(pipeline.debug().yawSigned) > 2.5, `raw yaw=${pipeline.debug().yawSigned}`);

  // 同一段“稳定原始 yaw≈3°”的帧喂给代理评估器：静态阈值 |yaw|>=2 → 代理恒为 1
  const evalFrames = [];
  for (let t = 0; t <= 3000; t += 80) {
    evalFrames.push({
      t_ms: t, quality: "good", brightness: 130, faceRatio: 0.1,
      values: REST, head: { yaw: 3 },
    });
  }
  const preds = predictFrames(evalFrames);
  assert.ok(preds.length > 0);
  assert.ok(preds.every((p) => p.head_turn_raw_yaw_proxy === 1));
});
