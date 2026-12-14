/**
 * 会话级聚合（12 秒观测窗口的另一半：短/中/长三窗）。
 *
 * 对应《组内工作要求更新-2026-12-09》§2.6 与《long-dialogue-division-review》§5.4 P0-1：
 * 视觉侧只给**摘要**，不给原始帧、关键点或逐帧序列。
 *
 * 输出字段（供 `ctx['vision_state']` 消费）：
 *   engagement, affect_trend, presence_ratio, gaze_on_ratio, mouth_active_ratio,
 *   head_turn_ratio, blink_count, blink_rate_per_min, blink_last_ms,
 *   confidence, source:'vision-aggregate-v1', updated_at,
 *   presence_at, motion_at
 *
 * 设计约束：
 * - 固定环形缓冲，10 分钟内存不增长（不 push 到无限数组）；
 * - 只累计计数/时间戳，不保存人脸点、图像或 52 维原值；
 * - 视觉摘要**不得**包含"结束/打断"这类控制字段，避免视觉单独触发结束。
 */

const DEFAULT_SOURCE = "vision-aggregate-v1";

/**
 * @param {{shortMs?:number, midMs?:number, longMs?:number, expectedIntervalMs?:number}} [options]
 */
export function createSessionWindow({
  shortMs = 2000,
  midMs = 12000,
  longMs = 60000,
  expectedIntervalMs = 83,
} = {}) {
  // 环形缓冲容量：按最长窗口 + 20% 余量；超出后覆盖最旧样本，内存恒定。
  const capacity = Math.max(32, Math.ceil((longMs / expectedIntervalMs) * 1.2));
  const samples = new Array(capacity).fill(null);
  let cursor = 0;
  let count = 0;

  let presenceAt = null;
  let motionAt = null;
  let blinkAt = null;

  function push(sample) {
    if (!sample || !Number.isFinite(sample.t_ms)) return;
    const frame = {
      t: sample.t_ms,
      face: Boolean(sample.facePresent),
      good: sample.quality === "good",
      unavailable: sample.quality === "unavailable",
      gazeOn: sample.gazeOn === true,
      // 没有脸就没有可信的视线：即使调用方给了 gazeOn 也不计入
      gazeKnown: sample.facePresent === true && sample.gazeOn !== null && sample.gazeOn !== undefined,
      gazeSource: sample.gazeSource ?? null,
      gazeX: Number.isFinite(sample.gazeX) ? sample.gazeX : null,
      mouth: sample.mouthActive === true,
      headTurned: sample.headTurned === true,
  blinkActive: sample.blinkActive === true,
      valence: Number.isFinite(sample.affect?.valence) ? sample.affect.valence : null,
    };
    samples[cursor] = frame;
    cursor = (cursor + 1) % capacity;
    count = Math.min(count + 1, capacity);

    // presence：有人脸且质量不是 unavailable 就刷新。
    // 之前要求 quality=good，结果"转头超过 turnedYaw"被判 low 时在场直接掉 0，
    // 与验收要求"转头不清空在场"冲突（见 2026-12-11 六场景数据）。
    // 人确实在画面里 → 算在场；数据能不能用于判断由 quality 比例单独体现。
    if (frame.face && !frame.unavailable) presenceAt = frame.t;
    // 动作：嘴部活动或转头都算（presence 不受转头影响，只由 face+good 决定）
    if (frame.mouth || frame.headTurned) motionAt = frame.t;
    // 眨眼：只在 0→1 的上升沿计数，避免一次闭眼被多帧重复统计
    const prev = count > 1 ? samples[(cursor - 1 + capacity) % capacity] : null;
    if (frame.blinkActive && (!prev || !prev.blinkActive)) blinkAt = frame.t;
  }

  function recent(t, windowMs) {
    const start = t - windowMs;
    const out = [];
    for (let i = 0; i < count; i += 1) {
      const frame = samples[(cursor - 1 - i + capacity) % capacity];
      if (!frame || frame.t < start) break;
      out.push(frame);
    }
    return out;
  }

  function ratio(list, predicate, denominator = list.length) {
    if (!list.length || denominator === 0) return 0;
    return list.filter(predicate).length / denominator;
  }

  function meanValence(list) {
    const values = list.map((f) => f.valence).filter((v) => v !== null);
    if (!values.length) return null;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }

  /**
   * @param {number} [tNow] 当前时刻；不传用最后一条样本
   */
  function summary(tNow = null, { presenceTtlMs = 1500 } = {}) {
    if (!count) {
      return {
        engagement: 0,
        affect_trend: "unknown",
        presence_ratio: 0,
        gaze_on_ratio: 0,
        mouth_active_ratio: 0,
        head_turn_ratio: 0,
        blink_count: 0,
        blink_rate_per_min: 0,
        blink_last_ms: null,
        confidence: 0,
        source: DEFAULT_SOURCE,
        updated_at: tNow ?? 0,
        presence_at: presenceAt,
        motion_at: motionAt,
        blink_last_ms: null,
        frames: 0,
      };
    }
    const last = samples[(cursor - 1 + capacity) % capacity];
    const t = tNow ?? last.t;
    const long = recent(t, longMs);
    const mid = recent(t, midMs);
    const short = recent(t, shortMs);

    // 窗口内眨眼次数：按时间顺序数 blinkActive 的 0→1 边沿
    const countBlinks = (list) => {
      let n = 0;
      let prevBlink = false;
      for (const f of list) {
        if (f.blinkActive && !prevBlink) n += 1;
        prevBlink = f.blinkActive;
      }
      return n;
    };
    const stats = (list) => {
      const known = list.filter((f) => f.gazeKnown);
      return {
        presence_ratio: round3Agg(ratio(list, (f) => f.face && !f.unavailable)),
        quality_good_ratio: round3Agg(ratio(list, (f) => f.good)),
        quality_low_ratio: round3Agg(ratio(list, (f) => f.face && !f.good && !f.unavailable)),
        quality_unavailable_ratio: round3Agg(ratio(list, (f) => f.unavailable)),
        gaze_on_ratio: round3Agg(ratio(known, (f) => f.gazeOn, Math.max(1, known.length))),
        mouth_active_ratio: round3Agg(ratio(list, (f) => f.mouth)),
        head_turn_ratio: round3Agg(ratio(list.filter((f) => f.face), (f) => f.headTurned)),
        blink_count: countBlinks(list),
        blink_rate_per_min: round3Agg(countBlinks(list) / (midMs / 60000)),
        frames: list.length,
      };
    };
    const windows = { short: stats(short), mid: stats(mid), long: stats(long) };

    // presence 过期：超过 presenceTtlMs 没有刷新 → 人已经不在（关镜/离镜）。
    // 这样"关镜后 1.5 s 内归零"在摘要里直接可验，不必等窗口把旧帧挤出去。
    const presenceStale = presenceAt === null || t - presenceAt > presenceTtlMs;
    const presence = presenceStale ? 0 : ratio(mid, (f) => f.face && !f.unavailable);
    // 原始 gazeX 中位数：用于校准 on_screen 阈值（摘要不暴露逐帧值）
    const gazeXs = mid.map((f) => f.gazeX).filter((v) => v !== null).sort((a, b) => a - b);
    const gazeXMedian = gazeXs.length ? gazeXs[Math.floor(gazeXs.length / 2)] : null;
    const gazeSources = mid.map((f) => f.gazeSource).filter(Boolean);
    const gaze_source = gazeSources.length ? gazeSources[gazeSources.length - 1] : null;
    const gazeKnown = mid.filter((f) => f.gazeKnown);
    const gazeOn = ratio(gazeKnown, (f) => f.gazeOn, Math.max(1, gazeKnown.length));
    const mouthActive = ratio(mid, (f) => f.mouth);
    const goodRatio = ratio(mid, (f) => f.good);

    // 参与度：在场为主，视线上屏与嘴部活动为辅（权重写死并可测）
    const engagement = 0.5 * presence + 0.3 * gazeOn + 0.2 * mouthActive;

    // 情绪走向：短窗均值 vs 长窗均值
    const vs = meanValence(short);
    const vl = meanValence(long);
    let trend = "unknown";
    if (vs !== null && vl !== null) {
      const delta = vs - vl;
      trend = delta > 0.1 ? "rising" : delta < -0.1 ? "falling" : "stable";
    }

    return {
      engagement: round3Agg(engagement),
      affect_trend: trend,
      presence_ratio: round3Agg(presence),
      presence_stale: presenceStale,
      quality: {
        good_ratio: windows.mid.quality_good_ratio,
        low_ratio: windows.mid.quality_low_ratio,
        unavailable_ratio: windows.mid.quality_unavailable_ratio,
      },
      gaze_on_ratio: round3Agg(gazeOn),
      gaze_source,
      gaze_x_median: gazeXMedian === null ? null : round3Agg(gazeXMedian),
      mouth_active_ratio: round3Agg(mouthActive),
      head_turn_ratio: ratio(mid.filter((f) => f.face), (f) => f.headTurned),
      blink_count: countBlinks(mid),
      blink_rate_per_min: round3Agg(countBlinks(mid) / (midMs / 60000)),
      blink_last_ms: blinkAt,
      confidence: round3Agg(Math.min(1, goodRatio * Math.min(1, mid.length / 30))),
      source: DEFAULT_SOURCE,
      updated_at: t,
      presence_at: presenceAt,
      motion_at: motionAt,
      frames: { short: short.length, mid: mid.length, long: long.length },
      windows,
    };
  }

  function reset() {
    samples.fill(null);
    cursor = 0;
    count = 0;
    presenceAt = null;
    motionAt = null;
    blinkAt = null;
  }

  return {
    push,
    summary,
    reset,
    get size() {
      return count;
    },
    get capacity() {
      return capacity;
    },
  };
}

function round3Agg(value) {
  return Math.round(value * 1000) / 1000;
}