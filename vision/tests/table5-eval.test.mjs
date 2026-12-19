import test from "node:test";
import assert from "node:assert/strict";

import { assessQuality, createSignalTracker, headPose } from "../runtime/signals.js";
import { computeMetrics, summarizeStates } from "../runtime/metrics.js";

function faceWithNose(noseX, noseY = 0.55, scale = 1) {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  points[1] = { x: noseX, y: noseY };
  points[10] = { x: 0.5, y: 0.3 };
  points[152] = { x: 0.5, y: 0.78 };
  points[33] = { x: 0.38, y: 0.45 };
  points[133] = { x: 0.46, y: 0.45 };
  points[362] = { x: 0.54, y: 0.45 };
  points[263] = { x: 0.62, y: 0.45 };
  if (scale === 1) return points;
  return points.map((point) => ({
    x: 0.5 + (point.x - 0.5) * scale,
    y: 0.5 + (point.y - 0.5) * scale,
  }));
}

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];

test("headPose：占位点 (0,0) 按缺失处理，不产生伪偏航", () => {
  const placeholder = faceWithNose(0, 0);
  assert.equal(headPose(placeholder), null);
});

test("headPose：人脸缩小一半，同姿态偏航读数基本不变", () => {
  const full = headPose(faceWithNose(0.58));
  const half = headPose(faceWithNose(0.58, 0.55, 0.5));
  assert.ok(full && half);
  assert.ok(Math.abs(full.yaw - half.yaw) < 0.5, `full=${full.yaw} half=${half.yaw}`);
});

test("head_turn：9 帧正负交替只报一次 start，不刷 4 对", () => {
  const tracker = createSignalTracker();
  const starts = [];
  for (let i = 0; i < 9; i += 1) {
    const noseX = i % 2 === 0 ? 0.62 : 0.38;
    const observation = tracker.push({
      t_ms: i * 100,
      landmarks: faceWithNose(noseX),
      blendshapes: blend([["jawOpen", 0.03]]),
      brightness: 130,
    });
    if (observation?.event === "head_turn" && observation.phase === "start") starts.push(i * 100);
  }
  assert.ok(starts.length <= 1, `start 次数 ${starts.length}: ${starts}`);
});

test("head_turn：正中 + 1% 抖动不制造转头", () => {
  const tracker = createSignalTracker();
  const starts = [];
  for (let i = 0; i < 20; i += 1) {
    const observation = tracker.push({
      t_ms: i * 83,
      landmarks: faceWithNose(0.5 + (i % 2 === 0 ? 0.01 : -0.01)),
      blendshapes: blend([["jawOpen", 0.03]]),
      brightness: 130,
    });
    if (observation?.event === "head_turn") starts.push(i);
  }
  assert.equal(starts.length, 0);
});

test("指标：结束延迟按 end_ms 计算，不把 5 s 收尾算成 100 ms", () => {
  const states = [{
    t_ms: 5100,
    labels: [],
    events: [{ kind: "smile_onset", state: "end", start_ms: 0, end_ms: 5000 }],
  }];
  const result = summarizeStates(states, { durationMs: 5100 });
  const endEvent = result.eventList.find((item) => item.state === "end");
  assert.ok(endEvent, "应有 end 事件");
  assert.equal(result.events.latencySamples.at(-1), 100);
});

test("指标：最差滚动 2 s 能抓住 500 ms 内 5 次翻转（平均值会掩盖）", () => {
  const labels = ["A", "B", "A", "B", "A"];
  const states = labels.map((label, index) => ({
    t_ms: index * 100,
    labels: [{ label_id: label, score: 0.9 }],
    events: [],
  }));
  states.push({ t_ms: 10000, labels: [{ label_id: "A", score: 0.9 }], events: [] });
  const result = summarizeStates(states, { durationMs: 10000 });
  assert.ok(result.labels.flipsWorst2s >= 4, `worst=${result.labels.flipsWorst2s}`);
  assert.equal(result.pass.flips, false);
});

test("指标：无 stop 标记与空输入都判未测（null），不冒充通过", () => {
  const noStop = computeMetrics([{ t_ms: 0, blendshapes: blend([["jawOpen", 0.7]]), landmarks: faceWithNose(0.5) }]);
  assert.equal(noStop.pass.stop, null);
  assert.equal(noStop.measured.stop, false);

  const empty = computeMetrics([]);
  assert.equal(empty.pass.latency, null);
  assert.equal(empty.pass.stop, null);
  assert.equal(empty.measured.flips, false);
});