/**
 * 把一帧的运行时状态压成聚合窗口的输入样本。
 *
 * 主线程（index.js）与 Worker（worker.classic.body.js）必须用**同一份**构造逻辑，
 * 否则两个路径的摘要会悄悄不一致（历史上 Worker 少了 blink/gaze 来源，导致
 * blink_count 恒为 0）。改这里即可同时影响两边。
 */
export function toAggregateSample({
  tMs,
  face,
  quality,
  snapshot,
  model,
  gazeX = null,
  gazeSource = null,
}) {
  const finiteGaze = Number.isFinite(gazeX) ? gazeX : null;
  return {
    t_ms: tMs,
    facePresent: Boolean(face),
    quality,
    // 视线是否在屏：|gazeX| ≤ 0.35 视为看屏幕；没有虹膜数据时 null（不编造）
    gazeOn: finiteGaze === null ? null : Math.abs(finiteGaze) <= 0.35,
    mouthActive: Boolean(snapshot?.mouthActive),
    // 眨眼看 blendshape level，>=0.5 记一次"闭眼帧"；上升沿由聚合窗口计数
    blinkActive: ((model?.blink?.level ?? 0) >= 0.5),
    gazeSource: gazeSource ?? model?.gaze?.source ?? null,
    gazeX: finiteGaze,
    headTurned: Boolean(snapshot?.headTurned),
    affect: model?.affect ?? null,
  };
}

/** 会话聚合摘要的默认节流间隔（毫秒）：主线程与 Worker 共用同一默认值 */
export const DEFAULT_VISION_STATE_INTERVAL_MS = 1000;

/**
 * 节流判断：距离上次摘要是否已到间隔。
 * 显式传值（>0）按传值；未传/非法值回退 1000 ms（主线程与 Worker 同口径）。
 */
export function visionStateDue(tMs, lastAt, intervalMs) {
  const interval = Number.isFinite(intervalMs) && intervalMs > 0
    ? intervalMs
    : DEFAULT_VISION_STATE_INTERVAL_MS;
  return tMs - lastAt >= interval;
}

/**
 * 主线程与 Worker 共用的聚合喂样 + 节流回调封装：
 *   - 每个处理帧（含无脸/unavailable/emotion:false）都 push 样本；
 *   - 到节流间隔才产出 summary 并回调 onState；
 *   - 内部只保留计数/时间戳，不保存原始帧。
 */
export function createVisionStateReporter({
  window,
  intervalMs = DEFAULT_VISION_STATE_INTERVAL_MS,
  onState = null,
} = {}) {
  if (!window || typeof window.push !== "function") {
    throw new Error("createVisionStateReporter: 需要 createSessionWindow() 产物");
  }
  let lastAt = -Infinity;
  return {
    push(input) {
      const sample = toAggregateSample(input);
      window.push(sample);
      if (!visionStateDue(input.tMs, lastAt, intervalMs)) return null;
      lastAt = input.tMs;
      const summary = window.summary(input.tMs);
      if (typeof onState === "function") onState(summary);
      return summary;
    },
    summary(tMs) {
      return window.summary(tMs);
    },
    get lastAt() {
      return lastAt;
    },
    get window() {
      return window;
    },
  };
}
