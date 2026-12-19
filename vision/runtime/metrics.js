/**
 * 性能基线指标（纯逻辑，浏览器与 Node 共用）。
 *
 * 两条入口：
 *   - computeMetrics(frames)：从**原始帧序列**跑完整流水线（回放台用，可复算历史）
 *   - summarizeStates(states)：从页面**已经产出的过程量**直接汇总（演示页用，零重复计算）
 *
 * 指标口径见《一周技术路线与验收方案》§3.5：
 *   事件起止延迟 P95 ≤300 ms、翻转 ≤1 次/2s、静息 1.5 s 内归零、关摄像头后不再输出。
 */

import { createEmotionTracker } from "./emotion.js";
import { createCalibration } from "./calibrate.js";
import { createPipeline } from "./pipeline.js";

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return Math.round(sorted[index]);
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/** 帧序列里只有 blendshape 时，合成一张标准正脸，供质量评估与头姿计算使用 */
export function syntheticLandmarks({ yaw = 0, pitch = 0, roll = 0 } = {}) {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const box = { x0: 0.3, y0: 0.2, x1: 0.7, y1: 0.8 };
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  // headPose 的 yaw = (nose.x - centerX) * 100，这里反解
  const noseX = cx + yaw / 100;
  points[1] = { x: noseX, y: cy };                 // noseTip
  points[10] = { x: cx, y: box.y0 + 0.05 };        // forehead
  points[152] = { x: cx, y: box.y1 - 0.02 };       // chin
  const half = 0.12;
  const tilt = (roll * Math.PI) / 180;
  points[33] = { x: cx - half, y: cy - half * Math.tan(tilt) };            // leftEyeOuter
  points[133] = { x: cx - half * 0.5, y: cy - half * 0.5 * Math.tan(tilt) };
  points[362] = { x: cx + half * 0.5, y: cy + half * 0.5 * Math.tan(tilt) };
  points[263] = { x: cx + half, y: cy + half * Math.tan(tilt) };            // rightEyeOuter
  // 其余点铺在脸框内，保证 faceBox 面积与真实人脸同量级
  for (let i = 0; i < points.length; i += 1) {
    if (points[i].x === 0.5 && points[i].y === 0.5) {
      points[i] = {
        x: box.x0 + ((i % 17) / 17) * (box.x1 - box.x0),
        y: box.y0 + ((i % 23) / 23) * (box.y1 - box.y0),
      };
    }
  }
  return points;
}

function toBlendshapes(frame) {
  if (Array.isArray(frame.blendshapes)) return frame.blendshapes;
  const values = frame.values ?? frame.map;
  if (!values || typeof values !== "object") return null;
  return [{ categories: Object.entries(values).map(([categoryName, score]) => ({ categoryName, score })) }];
}

/** 从"帧序列"跑一遍流水线，得到指标（回放台用）。 */
export function computeMetrics(frames, options = {}) {
  const calibrateMs = options.calibrateMs ?? 1500;
  const tracker = createEmotionTracker({
    temporal: options.emotionTemporal === true,
    speechPolicy: options.emotionSpeechPolicy ?? options.speechPolicy ?? "off",
    intervalMs: options.intervalMs ?? 250,
    stateIntervalMs: options.stateIntervalMs ?? 83,
    onlyOnChange: options.onlyOnChange ?? false,
  });
  const calibration = calibrateMs > 0 ? createCalibration({ durationMs: calibrateMs }) : null;

  // 行为事件（mouth_motion / head_turn / unavailable）由 signals 流水线产出；
  // 表情与手势事件由 emotion tracker 产出。回放台两条都跑，避免"只统计了一半"。
  const signalPipeline = createPipeline({ calibrateMs: 0 });
  const signalEvents = [];
  const states = [];
  let stoppedAt = null;
  let afterStop = 0;
  let baseline = null;
  let firstT = null;
  let lastT = null;

  for (const frame of frames) {
    if (frame?.type === "stop") {
      stoppedAt = lastT;
      continue;
    }
    if (typeof frame?.t_ms !== "number") continue;
    if (firstT === null) firstT = frame.t_ms;
    lastT = frame.t_ms;

    const blendshapes = toBlendshapes(frame);
    if (!blendshapes) {
      if (options.emotionTemporal === true) tracker.reset();
      continue;
    }
    const quality = frame.quality ?? "good";

    // 只有 blendshape 的帧：合成一张正脸，让行为事件（嘴部/转头）与质量评估都能工作；
    // 但显式 landmarks:null（关镜/遮挡）或 quality=unavailable 必须按“无脸”走运行时路径
    const landmarks = frame.landmarks !== undefined
      ? frame.landmarks
      : quality === "unavailable"
        ? null
        : syntheticLandmarks({
            yaw: frame.head?.yaw ?? 0,
            pitch: frame.head?.pitch ?? 0,
            roll: frame.head?.roll ?? 0,
          });

    // 行为流水线：校准期也照常跑（calibrateMs=0，不做静默），保证事件统计完整
    const signalObservation = signalPipeline.feed({
      t_ms: frame.t_ms,
      landmarks,
      blendshapes,
      brightness: frame.brightness ?? 130,
    });
    if (signalObservation && stoppedAt !== null) afterStop += 1;
    if (signalObservation) {
      const phase = signalObservation.phase ?? "start";
      const startMs = signalObservation.start_ms ?? signalObservation.t_ms;
      // 结束事件必须用 end_ms 算延迟：只取 start_ms 会把 5 s 的收尾延迟算成 100 ms
      const anchor = phase === "end" ? (signalObservation.end_ms ?? startMs) : startMs;
      signalEvents.push({
        kind: signalObservation.event,
        state: phase,
        start_ms: startMs,
        end_ms: signalObservation.end_ms ?? null,
        peak_ms: signalObservation.peak_ms ?? null,
        announce_ms: signalObservation.t_ms,
        latency_ms: signalObservation.t_ms - anchor,
      });
    }

    if (calibration && !calibration.done()) {
      calibration.add({
        t_ms: frame.t_ms,
        face: frame.face !== undefined ? Boolean(frame.face) : quality !== "unavailable",
        quality,
        faceRatio: frame.faceRatio ?? 0.1,
        brightness: frame.brightness ?? 130,
        yaw: frame.head?.yaw ?? 0,
        centerX: frame.centerX ?? 0.5,
        gazeX: frame.gaze?.gazeX ?? null,
        values: frame.values ?? null,
      });
      if (calibration.done()) {
        const result = calibration.result();
        baseline = result.baseline;
        if (baseline) tracker.setBaseline(baseline);
      }
      continue;
    }

    const state = tracker.update(blendshapes, frame.t_ms, quality, {
      speaking: frame.speaking === true,
      gaze: frame.gaze ?? null,
      head: frame.head ?? null,
    });
    if (stoppedAt !== null && state) afterStop += 1;
    if (state) states.push({ ...state, quality });
  }

  const result = summarizeStates(states, { durationMs: firstT === null ? 0 : lastT - firstT });
  // 把行为事件并入统计（summarizeStates 只统计 emotion tracker 的事件）。
  // 延迟只统计"每次动作的第一条"：持续说话会按冷却刷新 start，
  // 把刷新也计入的话 P95 会被拖到秒级（实测 4648 ms），失去意义。
  const latencySeen = new Set();
  for (const event of signalEvents) {
    const key = `${event.kind}:${event.state}`;
    result.events.byKind[key] = (result.events.byKind[key] ?? 0) + 1;
    result.events.total += 1;
    result.eventList.push({
      kind: event.kind,
      state: event.state,
      start_ms: event.start_ms,
      end_ms: event.end_ms,
      peak_ms: event.peak_ms,
      announce_ms: event.announce_ms,
    });
    // 开始与结束各自记延迟（end 用 end_ms），避免“结束晚了 5 s 仍判通过”
    const episodeKey = `${event.kind}:${event.state}:${event.start_ms}`;
    if (!latencySeen.has(episodeKey)) {
      latencySeen.add(episodeKey);
      result.events.latencySamples.push(event.latency_ms);
    }
  }

  // 静息后"状态复位"（口径 B）：不再用"强度归零"，而是检查事件状态机是否卡住——
  //   dangling：有 start 却没有对应 end 的 episode（录制结尾仍在进行的不算）；
  //   stale：episode 已经 end 之后，又出现同一 start_ms 的 start（状态泄漏 / 未复位）。
  const episodes = new Map();
  let lastAnnounce = -Infinity;
  for (const event of result.eventList) {
    lastAnnounce = Math.max(lastAnnounce, event.announce_ms ?? 0);
    const key = `${event.kind}:${event.start_ms}`;
    const record = episodes.get(key) ?? { kind: event.kind, start_ms: event.start_ms, end_ms: null };
    if (event.state === "end") record.end_ms = event.announce_ms;
    episodes.set(key, record);
  }
  let dangling = 0;
  let stale = 0;
  for (const record of episodes.values()) {
    if (record.end_ms === null) {
      // 录制结尾 8 s 内才开始的事件（与 MAX_ACTIVE_MS 对齐），可能只是关摄像头时动作还没做完，不算悬空
      if (record.start_ms < lastT - 8000) dangling += 1;
    }
  }
  for (const event of result.eventList) {
    if (event.state !== "start") continue;
    const record = episodes.get(`${event.kind}:${event.start_ms}`);
    if (record?.end_ms !== null && record?.end_ms !== undefined && event.announce_ms > record.end_ms) {
      stale += 1;
    }
  }
  const danglingList = Array.from(episodes.values())
    .filter((record) => record.end_ms === null && record.start_ms < lastT - 8000)
    .map((record) => ({ kind: record.kind, start_ms: record.start_ms }));
  // 复位检查保留为**参考信息**（能发现状态机卡住），但不再作为归零判定。
  // 判定回到口径 A：强度回落到静息地板（≤1500 ms），见 docs/open-issues/baseline-drift.md。
  result.reset = { dangling, stale, episodes: episodes.size, danglingList };
  result.pass.zero = result.intensity.zeroAfterRestMs !== null && result.intensity.zeroAfterRestMs <= 1500;
  result.pass.zeroBasis = "intensity-to-rest-floor";
  result.events.latencyP50Ms = percentile(result.events.latencySamples, 0.5);
  result.events.latencyP95Ms = percentile(result.events.latencySamples, 0.95);
  result.pass.latency = result.events.latencySamples.length === 0
    ? null
    : (result.events.latencyP95Ms ?? 0) <= 300;
  return {
    ...result,
    frames: frames.length,
    baselineFrames: baseline?.frames ?? 0,
    afterStopOutputs: afterStop,
    measured: {
      stop: stoppedAt !== null,
      latency: result.events.latencySamples.length > 0,
      flips: (result.labels?.changes ?? 0) >= 2,
    },
    // 没有 stop 标记不能判“通过”，只能是未测（null）
    pass: { ...result.pass, stop: stoppedAt === null ? null : afterStop === 0 },
  };
}

/**
 * 从"已产出的过程量"汇总指标（演示页用）。
 * @param {object[]} states tracker 输出的状态序列（可带 quality）
 * @param {{durationMs?:number, restThreshold?:number}} [options]
 */
export function summarizeStates(states, options = {}) {
  const events = [];
  const labelsSeen = [];
  const intensities = [];
  const eventList = [];
  for (const state of states) {
    for (const event of state.events ?? []) {
      const anchor = event.state === "end" ? (event.end_ms ?? event.start_ms) : event.start_ms;
      events.push({ ...event, announce_ms: state.t_ms, latency_ms: state.t_ms - anchor });
      eventList.push({
        kind: event.kind,
        state: event.state,
        start_ms: event.start_ms,
        announce_ms: state.t_ms,
      });
    }
    if (state.labels?.length) labelsSeen.push({ t_ms: state.t_ms, label: state.labels[0].label_id });
    if (state.intensity) intensities.push({ t_ms: state.t_ms, overall: state.intensity.overall });
  }

  const firstT = states.length ? states[0].t_ms : null;
  const lastT = states.length ? states[states.length - 1].t_ms : null;
  const durationMs = options.durationMs ?? (firstT === null ? 0 : lastT - firstT);
  // 开始/结束都要统计延迟（结束用 end_ms），否则“结束晚 5 s”永远看不到
  const latency = events.map((item) => item.latency_ms);
  const startLatency = events.filter((item) => item.state === "start").map((item) => item.latency_ms);
  const endLatency = events.filter((item) => item.state === "end").map((item) => item.latency_ms);

  let flips = 0;
  for (let i = 1; i < labelsSeen.length; i += 1) {
    if (labelsSeen[i].label !== labelsSeen[i - 1].label) flips += 1;
  }
  // 长空档会把平均值压下去：500 ms 内翻 5 次、两秒平均仍只有 0.17。
  // 同时报“最差滚动 2 s”，并用它做通过判定。
  const flipsWorst2s = (() => {
    let worst = 0;
    for (let end = 0; end < labelsSeen.length; end += 1) {
      let count = 0;
      for (let i = end; i > 0 && labelsSeen[end].t_ms - labelsSeen[i - 1].t_ms <= 2000; i -= 1) {
        if (labelsSeen[i].label !== labelsSeen[i - 1].label) count += 1;
      }
      worst = Math.max(worst, count);
    }
    return worst;
  })();

  // 静息归零：真实数据里"强度"是相对基线的量，静息时不会到 0（实测中位数约 0.09、
  // p10 约 0.03），所以不能用绝对值判定。这里改用"回到你自己的静息地板"：
  //   地板 floor = 强度序列的 p10；
  //   活动片段 = 连续 > floor + 0.06；
  //   归零耗时 = 片段结束后，强度首次 <= floor + 0.02 的时间差。
  // 取这些耗时的 P95 作为 zeroAfterRestMs（单次抖动不会主导）。
  const sortedIntensity = [...intensities].map((item) => item.overall).sort((a, b) => a - b);
  const floor = sortedIntensity.length
    ? sortedIntensity[Math.floor((sortedIntensity.length - 1) * 0.1)]
    : 0;
  const activeLevel = floor + 0.06;
  const restLevel = floor + 0.02;
  const zeroDurations = [];
  let zeroUnclosed = 0;
  for (let i = 0; i < intensities.length; i += 1) {
    if (intensities[i].overall <= activeLevel) continue;
    let end = i;
    while (end + 1 < intensities.length && intensities[end + 1].overall > activeLevel) end += 1;
    let next = end + 1;
    while (next < intensities.length && intensities[next].overall > restLevel) next += 1;
    if (next < intensities.length) zeroDurations.push(intensities[next].t_ms - intensities[end].t_ms);
    else zeroUnclosed += 1;
    i = end;
  }
  zeroDurations.sort((a, b) => a - b);
  const zeroAfterMs = zeroDurations.length
    ? zeroDurations[Math.min(zeroDurations.length - 1, Math.round((zeroDurations.length - 1) * 0.95))]
    : null;

  return {
    durationMs,
    outputStates: states.length,
    eventList,
    events: {
      total: events.length,
      byKind: events.reduce((acc, item) => {
        const key = `${item.kind}:${item.state}`;
        acc[key] = (acc[key] ?? 0) + 1;
        return acc;
      }, {}),
      latencyP50Ms: percentile(latency, 0.5),
      latencyP95Ms: percentile(latency, 0.95),
      latencySamples: latency, // 供 computeMetrics 合并行为事件后重算
      startLatencySamples: startLatency,
      endLatencySamples: endLatency,
      truncated: events.filter((item) => item.truncated).length,
    },
    labels: {
      changes: labelsSeen.length,
      flips,
      flipsPer2s: durationMs > 0 ? round2((flips / durationMs) * 2000) : 0,
      flipsWorst2s,
      sequence: labelsSeen.slice(0, 12).map((item) => item.label),
    },
    intensity: {
      zeroAfterRestMs: zeroAfterMs,
      zeroSamples: zeroDurations.length,
      zeroUnclosed,
      restFloor: round2(floor),
      peak: intensities.reduce((max, item) => Math.max(max, item.overall), 0),
    },
    pass: {
      latency: latency.length === 0 ? null : (percentile(latency, 0.95) ?? 0) <= 300,
      flips: labelsSeen.length >= 2 ? flipsWorst2s <= 1 : null,
      zero: zeroAfterMs === null ? null : zeroAfterMs <= 1500,
    },
  };
}

/** 把指标渲染成可直接贴进文档/答辩的 Markdown 表。 */
export function metricsToMarkdown(metrics, title = "视觉性能基线") {
  const cell = (value) => (value === true ? "✅" : value === false ? "❌" : "未测");
  const rows = [
    ["事件起止延迟 P95", "≤300 ms", `${metrics.events.latencyP95Ms ?? "—"} ms（P50 ${metrics.events.latencyP50Ms ?? "—"} ms）`, cell(metrics.pass.latency)],
    ["标签翻转率（全程平均）", "参考", `${metrics.labels.flipsPer2s} 次/2 s`, "—"],
    ["标签翻转（最差滚动 2 s）", "≤1 次", `${metrics.labels.flipsWorst2s ?? "—"} 次`, cell(metrics.pass.flips)],
    ["静息后强度归零（口径 A）", "≤1500 ms",
      `${metrics.intensity.zeroAfterRestMs == null ? "—" : Math.round(metrics.intensity.zeroAfterRestMs)} ms（静息地板 ${metrics.intensity.restFloor ?? "—"}）`,
      cell(metrics.pass.zero)],
    ["stop 之后的输出", "0 条", `${metrics.afterStopOutputs ?? 0} 条`, cell(metrics.pass.stop)],
  ];
  const lines = [
    `### ${title}`,
    "",
    "| 指标 | 目标 | 实测 | 判定 |",
    "| --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row[0]} | ${row[1]} | ${row[2]} | ${row[3]} |`),
    "",
    `- 时长：${(metrics.durationMs / 1000).toFixed(1)} s · 过程量 ${metrics.outputStates ?? "—"} 条 · 事件 ${metrics.events.total} 条`,
    `- 事件分布：${Object.entries(metrics.events.byKind).map(([key, count]) => `${key}×${count}`).join("、") || "无"}`,
    `- 事件截断：${metrics.events.truncated ?? 0} 条（单次活动超过 8 s 上限时自动分段）`,
    `- 状态复位（参考）：悬空 ${metrics.reset?.dangling ?? "—"} · 泄漏 ${metrics.reset?.stale ?? "—"}`,

    `- 标签变化：${metrics.labels.flips} 次（序列 ${metrics.labels.sequence.join(" → ") || "无"}）`,
    "",
    "> 隐私：本报告只含**聚合指标**（延迟/翻转/归零/条数）与标签序列，"
    + "不含 52 维原值、画面、会话 id 或时间戳；数据仅在本机生成与保存。",
  ];
  const text = lines.join("\n");
  return metrics.pass.zero === false
    ? text + "\n\n> ⚠️ 归零未达标属于**已知问题**，已移交（见 docs/open-issues/baseline-drift.md），确认前不计为通过。"
    : text;
}