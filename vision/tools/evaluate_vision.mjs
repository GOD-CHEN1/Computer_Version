/**
 * 视觉判断正确性评估：录像回放 vs 人工标注。
 *
 *   node vision/tools/evaluate_vision.mjs \
 *     --recording vision/tests/fixtures/replay-demo.jsonl \
 *     --labels vision/tests/fixtures/replay-demo-labels.jsonl \
 *     --window 1000 --out metrics.json
 *
 * 标注格式（JSONL，一行一个时间窗）：
 *   {"t_start_ms":0,"t_end_ms":2000,"presence":1,"gaze_on":1,"head_turn":0,
 *    "mouth_active":0,"smile":0,"brow":0,"label":"neutral"}
 *
 * 预测：把系统在同一窗口内每帧的输出做多数表决（>=50% 记为 1）。
 * 输出：每个字段的 accuracy / precision / recall / F1 + 标签混淆矩阵。
 *
 * 口径声明：本工具是离线标注一致性评估，不是线上运行时的完整事件检测器：
 *   - `head_turn_raw_yaw_proxy` 是 raw-yaw 代理：按帧上 `head.yaw` 绝对值 >= 2 的静态阈值
 *     多数表决，不包含运行时 signals.js 的个人 yaw 基线、滚动参考、两帧起判与滞回；
 *   - `smile_sticky_label_proxy` 是 sticky-label 代理：沿用最近一次 happiness 标签，
 *     不包含运行时 smile_onset 事件的起止/消抖状态机。
 *   二者只用于回归评估工具链；结论里必须写成代理指标，不能写成 head_turn / smile_onset
 *   事件准确率。运行时事件准确率需用 `replay_vision.mjs` 或真人标注对照。
 *
 * 注意：合成 fixture 的“真值”来自生成脚本，只能证明工具链正确，
 * 不能证明系统在真人身上的准确率；真人结论必须用人工标注。
 */
import { readFileSync, writeFileSync } from "node:fs";

import { createCalibration } from "../runtime/calibrate.js";
import { createEmotionTracker } from "../runtime/emotion.js";

export function readJsonl(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => JSON.parse(line));
}

function blendshapesOf(frame) {
  if (!frame.values) return null;
  return [{ categories: Object.entries(frame.values).map(([categoryName, score]) => ({ categoryName, score })) }];
}

/** 代理字段口径声明（随结果输出，避免把代理指标误读成运行时事件准确率） */
export const PROXY_DISCLOSURE = {
  head_turn_raw_yaw_proxy: "raw-yaw 代理：按帧上 head.yaw 绝对值 >= 2 的静态阈值逐帧多数表决；不是运行时 head_turn 事件检测器（个人 yaw 基线/滚动参考/两帧起判/滞回）的准确率",
  smile_sticky_label_proxy: "sticky-label 代理：沿用最近一次 happiness 标签；不是运行时 smile_onset 事件检测器的准确率",
};

export const FIELD_SPECS = [
  { key: "presence", truth: "presence" },
  { key: "gaze_on", truth: "gaze_on" },
  { key: "head_turn_raw_yaw_proxy", truth: "head_turn" },
  { key: "mouth_active", truth: "mouth_active" },
  { key: "smile_sticky_label_proxy", truth: "smile" },
  { key: "brow", truth: "brow" },
];

/** 回放录像，返回每帧系统判断（代理字段名以 _proxy 结尾） */
export function predictFrames(frames) {
  const tracker = createEmotionTracker({ intervalMs: 250, stateIntervalMs: 83 });
  const calibration = createCalibration({ durationMs: 1500 });
  const predictions = [];
  let lastLabel = null;
  // 录制里的 t_ms 是页面时钟（可能是 1.8e6 这种绝对值）；标注是 0 起的相对时间。
  // 统一归零后再比较，否则窗口匹配全空。
  const t0 = frames.find((frame) => typeof frame.t_ms === "number")?.t_ms ?? 0;
  const active = new Set(); // 事件区间：head_turn / brow_flash
  for (const frame of frames) {
    if (frame.type === "stop") break;
    const blendshapes = blendshapesOf(frame);
    if (!blendshapes) continue;
    const quality = frame.quality ?? "good";
    if (!calibration.done()) {
      calibration.add({
        t_ms: frame.t_ms - t0, face: true, quality,
        faceRatio: frame.faceRatio ?? 0.1, brightness: frame.brightness ?? 130,
        yaw: frame.head?.yaw ?? 0, centerX: 0.5,
        gazeX: frame.gaze?.gazeX ?? null, values: frame.values,
      });
      if (calibration.done()) {
        const result = calibration.result();
        if (result.baseline) tracker.setBaseline(result.baseline);
      }
      continue;
    }
    const state = tracker.update(blendshapes, frame.t_ms - t0, quality, {
      gaze: frame.gaze ?? null, head: frame.head ?? null,
    });
    if (!state) continue;
    // 事件带 start/end：按当前是否处于区间内判断，而不是只看某一帧
    for (const ev of state.events ?? []) {
      if (ev.state === "start") active.add(ev.kind);
      if (ev.state === "end") active.delete(ev.kind);
    }
    // 标签是"变化时才发"，窗口内多数帧没有 labels；沿用上一次有效标签
    const emitted = state.labels?.[0]?.label_id ?? null;
    if (emitted) lastLabel = emitted;
    const label = lastLabel;
    // 没有对应传感器数据时给 null，评估时跳过，而不是当成"否"
    predictions.push({
      t_ms: frame.t_ms - t0,
      presence: frame.facePresent === false ? 0 : (quality === "unavailable" ? 0 : 1),
      gaze_on: state.gaze ? (state.gaze.on_screen === true ? 1 : 0) : null,
      // 代理口径：raw-yaw（|head.yaw| >= 2）。运行时 head_turn 事件由 signals.js 按
      // 个人 yaw 基线 + 滚动参考 + 两帧起判 + 滞回判定，二者不等价（见 PROXY_DISCLOSURE）。
      head_turn_raw_yaw_proxy: state.head ? (Math.abs(state.head.yaw ?? 0) >= 2 ? 1 : 0) : null,
      mouth_active: state.mouth ? (state.mouth.active === true ? 1 : 0) : null,
      // 代理口径：sticky-label（沿用最近一次有效标签）。运行时 smile_onset 有独立事件状态机。
      smile_sticky_label_proxy: label === null ? null : (label === "happiness" ? 1 : 0),
      brow: active.has("brow_flash") ? 1 : (label === null ? null : 0),
      label,
    });
  }
  return predictions;
}

/** 把逐帧预测按标注窗口聚合（多数表决） */
export function aggregateWindows(predictions, labels, windowMs) {
  const rows = [];
  for (const label of labels) {
    const start = label.t_start_ms;
    const end = label.t_end_ms ?? start + windowMs;
    const inWindow = predictions.filter((p) => p.t_ms >= start && p.t_ms < end);
    if (!inWindow.length) {
      rows.push({ ...label, predicted: null, frames: 0 });
      continue;
    }
    const vote = (key) => {
      const values = inWindow.map((p) => p[key]).filter((v) => v !== null && v !== undefined);
      if (!values.length) return null;
      return values.filter((v) => v === 1).length / values.length >= 0.5 ? 1 : 0;
    };
    const counts = new Map();
    for (const p of inWindow) {
      if (p.label === null || p.label === undefined) continue;
      counts.set(p.label, (counts.get(p.label) ?? 0) + 1);
    }
    const topLabel = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    rows.push({
      ...label,
      predicted: {
        presence: vote("presence"),
        gaze_on: vote("gaze_on"),
        head_turn_raw_yaw_proxy: vote("head_turn_raw_yaw_proxy"),
        mouth_active: vote("mouth_active"),
        smile_sticky_label_proxy: vote("smile_sticky_label_proxy"),
        brow: vote("brow"),
        label: topLabel,
      },
      frames: inWindow.length,
    });
  }
  return rows;
}

export function computeScores(rows) {
  const perField = {};
  for (const spec of FIELD_SPECS) {
    const field = spec.key;
    let tp = 0; let fp = 0; let fn = 0; let tn = 0;
    for (const row of rows) {
      if (!row.predicted) continue;
      const rawPred = row.predicted[field];
      if (rawPred === null || rawPred === undefined) continue; // 无数据不参与
      const rawTruth = row[spec.truth];
      const truth = rawTruth === null || rawTruth === undefined ? null : Number(rawTruth) === 1;
      if (truth === null) continue;
      const pred = Number(rawPred) === 1;
      if (truth && pred) tp += 1;
      else if (!truth && pred) fp += 1;
      else if (truth && !pred) fn += 1;
      else tn += 1;
    }
    const precision = tp + fp ? tp / (tp + fp) : null;
    const recall = tp + fn ? tp / (tp + fn) : null;
    perField[field] = {
      truthField: spec.truth,
      tp, fp, fn, tn,
      accuracy: tp + fp + fn + tn ? (tp + tn) / (tp + fp + fn + tn) : null,
      precision, recall,
      f1: precision !== null && recall !== null && precision + recall > 0
        ? (2 * precision * recall) / (precision + recall)
        : null,
    };
  }
  const labelled = rows.filter((row) => row.predicted && row.label && row.predicted.label);
  const confusion = {};
  for (const row of labelled) {
    const key = `${row.label}→${row.predicted.label}`;
    confusion[key] = (confusion[key] ?? 0) + 1;
  }
  const correct = labelled.filter((row) => row.label === row.predicted.label).length;
  return {
    windows: rows.length,
    scoredWindows: rows.filter((row) => row.predicted).length,
    perField,
    labelAccuracy: labelled.length ? correct / labelled.length : null,
    confusion,
  };
}

if (process.argv[1] && process.argv[1].endsWith("evaluate_vision.mjs")) {
  const args = process.argv.slice(2);
  const arg = (name) => {
    const index = args.indexOf(name);
    return index === -1 ? null : args[index + 1];
  };
  const recording = arg("--recording");
  const labelsPath = arg("--labels");
  const windowMs = Number(arg("--window") ?? 2000);
  const out = arg("--out");
  if (!recording || !labelsPath) {
    console.error("用法: node vision/tools/evaluate_vision.mjs --recording <jsonl> --labels <jsonl> [--window 2000] [--out metrics.json]");
    process.exit(2);
  }
  const predictions = predictFrames(readJsonl(recording));
  const labels = readJsonl(labelsPath);
  const rows = aggregateWindows(predictions, labels, windowMs);
  const scores = computeScores(rows);
  const result = { recording, labels: labelsPath, windowMs, ...scores, proxies: PROXY_DISCLOSURE };
  console.log(JSON.stringify(result, null, 2));
  if (out) writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}