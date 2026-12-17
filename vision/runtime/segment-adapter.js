/**
 * v2 片段特征适配器（接口层，**不是**模型推理）。
 *
 * §06 改动四要求：v2 接收 224 维片段统计、输出四个头；新增独立片段适配器，
 * 冻结字段顺序、归一化、时间窗、输出与标签版本。当前仓库没有郭子毅的正式片段包，
 * 所以这里只冻结“输入怎么拼、长度怎么校验、顺序怎么固定”，不冒充已接通模型。
 *
 * 约定：
 *   - 56 个通道 × 4 个统计量（mean / std / max / delta）= 224 维；
 *   - 通道顺序与统计量顺序由 manifest 显式给出，禁止依赖对象遍历顺序；
 *   - 缺通道、长度不符、统计量不全时直接抛错，不做静默补零。
 */

export const SEGMENT_SPEC_VERSION = "v2-224";
export const SEGMENT_CHANNEL_COUNT = 56;
export const SEGMENT_STATS = Object.freeze(["mean", "std", "max", "delta"]);
export const SEGMENT_DIM = SEGMENT_CHANNEL_COUNT * SEGMENT_STATS.length; // 224

/** 校验 manifest 里的片段规格；返回规范化后的顺序（副本） */
export function validateSegmentSpec({ featureOrder, statsOrder = SEGMENT_STATS } = {}) {
  if (!Array.isArray(featureOrder) || featureOrder.length !== SEGMENT_CHANNEL_COUNT) {
    throw new Error(`片段特征需要 ${SEGMENT_CHANNEL_COUNT} 个通道，实际 ${Array.isArray(featureOrder) ? featureOrder.length : "非数组"}`);
  }
  if (new Set(featureOrder).size !== featureOrder.length) {
    throw new Error("片段特征通道有重复");
  }
  if (!Array.isArray(statsOrder) || statsOrder.length !== SEGMENT_STATS.length) {
    throw new Error(`统计量需要 ${SEGMENT_STATS.length} 个（${SEGMENT_STATS.join("/")}）`);
  }
  for (const stat of statsOrder) {
    if (!SEGMENT_STATS.includes(stat)) throw new Error(`未知统计量 ${stat}`);
  }
  return { featureOrder: [...featureOrder], statsOrder: [...statsOrder], dim: SEGMENT_DIM };
}

/**
 * 按“通道优先、统计量次之”的顺序拼 224 维向量。
 * @param {Record<string, Record<string, number>>} statsByChannel 通道 → {mean,std,max,delta}
 * @param {{featureOrder:string[], statsOrder?:string[]}} spec
 * @returns {Float32Array}
 */
export function buildSegmentVector(statsByChannel, spec) {
  const resolved = validateSegmentSpec(spec);
  if (!statsByChannel || typeof statsByChannel !== "object") {
    throw new Error("statsByChannel 必须是对象");
  }
  const vector = new Float32Array(SEGMENT_DIM);
  let index = 0;
  for (const channel of resolved.featureOrder) {
    const stats = statsByChannel[channel];
    if (!stats || typeof stats !== "object") throw new Error(`缺少通道 ${channel} 的统计量`);
    for (const stat of resolved.statsOrder) {
      const value = stats[stat];
      if (!Number.isFinite(value)) throw new Error(`通道 ${channel} 的 ${stat} 不是有限数值`);
      vector[index] = value;
      index += 1;
    }
  }
  return vector;
}

/** 片段推理的输入形状：单样本、224 维 */
export function segmentTensorShape() {
  return [1, SEGMENT_DIM];
}