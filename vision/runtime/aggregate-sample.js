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