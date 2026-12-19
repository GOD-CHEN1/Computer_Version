import test from "node:test";
import assert from "node:assert/strict";

import { createSessionWindow } from "../runtime/aggregate.js";

const STEP = 100; // 10 Hz 便于构造

function feed(window, { seconds, facePresent = true, quality = "good", gazeOn = true, mouthActive = false, headTurned = false, blinkActive = false, affect = null }) {
  const frames = Math.round((seconds * 1000) / STEP);
  let t = 0;
  for (let i = 0; i < frames; i += 1) {
    t += STEP;
    window.push({ t_ms: t, facePresent, quality, gazeOn, mouthActive, headTurned, blinkActive, affect });
  }
  return t;
}

test("会话聚合：30 秒静坐（有人脸、看屏、不动嘴）→ presence/gaze 高、mouth 低", () => {
  const window = createSessionWindow();
  const t = feed(window, { seconds: 30, mouthActive: false });
  const summary = window.summary(t);
  assert.ok(summary.presence_ratio >= 0.95, String(summary.presence_ratio));
  assert.ok(summary.gaze_on_ratio >= 0.95, String(summary.gaze_on_ratio));
  assert.ok(summary.mouth_active_ratio <= 0.05, String(summary.mouth_active_ratio));
  assert.equal(summary.source, "vision-aggregate-v1");
});

test("会话聚合：30 秒说话 → mouth_active_ratio 明显升高", () => {
  const window = createSessionWindow();
  const t = feed(window, { seconds: 30, mouthActive: true });
  const summary = window.summary(t);
  assert.ok(summary.mouth_active_ratio >= 0.9, String(summary.mouth_active_ratio));
});

test("会话聚合：30 秒低头/离屏（无脸）→ presence≈0，且 presence_at 不再刷新", () => {
  const window = createSessionWindow();
  feed(window, { seconds: 5 });
  const before = window.summary().presence_at;
  const t = feed(window, { seconds: 30, facePresent: false });
  const summary = window.summary(t);
  assert.ok(summary.presence_ratio <= 0.25, String(summary.presence_ratio));
  assert.equal(summary.presence_at, before, "无人脸时不应刷新 presence_at");

  // 另起一个"全程无脸"的窗口：没有视线样本时比例必须是 0，不能编造
  const noFace = createSessionWindow();
  const t2 = feed(noFace, { seconds: 10, facePresent: false });
  assert.equal(noFace.summary(t2).gaze_on_ratio, 0);
});

test("会话聚合：presence 语义——low 仍算在场，unavailable 才算不在", () => {
  // 转头/暗光会被判 low，但人确实在画面里 → 算在场（与"转头不清空在场"一致）
  const low = createSessionWindow();
  const t1 = feed(low, { seconds: 10, quality: "low" });
  assert.equal(low.summary(t1).presence_ratio, 1);

  // 关镜/无脸 → unavailable → 不在场
  const gone = createSessionWindow();
  const t2 = feed(gone, { seconds: 10, quality: "unavailable", facePresent: false });
  assert.equal(gone.summary(t2).presence_ratio, 0);
});

test("会话聚合：情绪走向（短窗 vs 长窗）", () => {
  // 前 10 秒负、后 20 秒正 → 短窗均值明显高于长窗均值
  const up = createSessionWindow();
  for (let i = 1; i <= 300; i += 1) {
    up.push({ t_ms: i * 100, facePresent: true, quality: "good", gazeOn: true, mouthActive: false, affect: { valence: i <= 100 ? -0.6 : 0.6 } });
  }
  assert.equal(up.summary(30000).affect_trend, "rising");

  // 前 20 秒正、后 10 秒负 → 短窗均值明显低于长窗均值
  const down = createSessionWindow();
  for (let i = 1; i <= 300; i += 1) {
    down.push({ t_ms: i * 100, facePresent: true, quality: "good", gazeOn: true, mouthActive: false, affect: { valence: i <= 200 ? 0.6 : -0.8 } });
  }
  assert.equal(down.summary(30000).affect_trend, "falling");
});

test("会话聚合：固定环形缓冲——长时间喂帧内存不增长", () => {
  const window = createSessionWindow();
  for (let i = 1; i <= 20000; i += 1) {
    window.push({ t_ms: i * STEP, facePresent: true, quality: "good", gazeOn: true, mouthActive: false, affect: null });
  }
  assert.equal(window.size, window.capacity, `size=${window.size} capacity=${window.capacity}`);
  assert.ok(window.capacity <= Math.ceil((60000 / 83) * 1.2) + 1, `capacity=${window.capacity}`);
});

test("会话聚合：视觉不得单独触发结束/打断——摘要里没有原始帧/关键点/控制字段", () => {
  const window = createSessionWindow();
  const t = feed(window, { seconds: 5 });
  const summary = window.summary(t);
  const allowed = new Set([
    "engagement", "affect_trend", "presence_ratio", "gaze_on_ratio", "mouth_active_ratio",
    "confidence", "source", "updated_at", "presence_at", "motion_at", "frames", "windows",
    "quality", "gaze_source", "gaze_x_median", "presence_stale",
    "head_turn_ratio", "blink_count", "blink_rate_per_min", "blink_last_ms",
  ]);
  for (const key of Object.keys(summary)) assert.ok(allowed.has(key), `多出字段 ${key}`);
  // 明确不允许出现"结束/打断/控制"：
  for (const banned of [
    "end", "end_session", "should_end", "interrupt", "interrupt_turn", "cancel", "stop",
    "command", "action", "next_action", "turn_id", "turn_state",
    "raw", "landmarks", "values", "frames_data",
  ]) {
    assert.equal(banned in summary, false, `不应包含 ${banned}`);
  }
});

test("会话聚合：同一录像两次回放摘要一致", () => {
  const build = () => {
    const window = createSessionWindow();
    let t = 0;
    for (let i = 0; i < 600; i += 1) {
      t += STEP;
      window.push({
        t_ms: t, facePresent: i % 7 !== 0, quality: i % 11 === 0 ? "low" : "good",
        gazeOn: i % 5 !== 0, mouthActive: i % 3 === 0, affect: { valence: Math.sin(i / 20) },
      });
    }
    return window.summary(t);
  };
  assert.deepEqual(build(), build());
});

test("会话聚合：三个窗口的明细各自独立（短窗更能反映最近状态）", () => {
  const window = createSessionWindow();
  // 先 5 秒有人脸、后 5 秒没人脸
  feed(window, { seconds: 5 });
  const t = feed(window, { seconds: 5, facePresent: false });
  const summary = window.summary(t);
  assert.ok(summary.windows.short.presence_ratio <= 0.1, JSON.stringify(summary.windows));
  assert.ok(summary.windows.mid.presence_ratio > 0.3, JSON.stringify(summary.windows));
  assert.equal(summary.windows.long.frames >= summary.windows.mid.frames, true);
});

test("会话聚合：presence 超过 TTL 未刷新 → 视为不在场（关镜归零）", () => {
  const window = createSessionWindow();
  const t = feed(window, { seconds: 3 });   // 最后 3 秒有人脸
  const alive = window.summary(t);
  assert.ok(alive.presence_ratio > 0.9, String(alive.presence_ratio));
  assert.equal(alive.presence_stale, false);

  // 再往后 2 秒没有任何帧（关镜）：presence 应过期归零
  const closed = window.summary(t + 2000);
  assert.equal(closed.presence_ratio, 0, String(closed.presence_ratio));
  assert.equal(closed.presence_stale, true);
});

test("会话聚合：12 秒口径 + head_turn_ratio", () => {
  const window = createSessionWindow();
  // 先来 30 秒不转头，再来 12 秒一半转头：顶层（12s）应约 0.5
  feed(window, { seconds: 30, headTurned: false });
  let t = 31000;
  for (let i = 0; i < 60; i += 1) { // 10 Hz × 6 s
    t += STEP;
    window.push({ t_ms: t, facePresent: true, quality: "good", gazeOn: true, headTurned: true });
  }
  for (let i = 0; i < 60; i += 1) {
    t += STEP;
    window.push({ t_ms: t, facePresent: true, quality: "good", gazeOn: true, headTurned: false });
  }
  const summary = window.summary(t);
  assert.ok(summary.head_turn_ratio > 0.35 && summary.head_turn_ratio < 0.65, String(summary.head_turn_ratio));
  // 顶层 presence 用 12 秒窗口：最近 12 秒都有脸
  assert.ok(summary.presence_ratio > 0.9, String(summary.presence_ratio));
});

test("会话聚合：blink 按上升沿计数，并换算成每分钟次数", () => {
  const window = createSessionWindow();
  let t = 0;
  // 每次眨眼：3 帧闭眼 + 7 帧睁开，共 3 次
  for (let blink = 0; blink < 3; blink += 1) {
    for (let i = 0; i < 3; i += 1) {
      t += STEP;
      window.push({ t_ms: t, facePresent: true, quality: "good", gazeOn: true, blinkActive: true });
    }
    for (let i = 0; i < 7; i += 1) {
      t += STEP;
      window.push({ t_ms: t, facePresent: true, quality: "good", gazeOn: true, blinkActive: false });
    }
  }
  const summary = window.summary(t);
  assert.equal(summary.blink_count, 3);
  assert.ok(Math.abs(summary.blink_rate_per_min - 15) < 0.5, String(summary.blink_rate_per_min)); // 3 次 / 12 秒
  assert.ok(summary.blink_last_ms !== null);
});

test("会话聚合：12 秒窗口只看最近 12 秒，不被 60 秒旧帧稀释", () => {
  const window = createSessionWindow();
  feed(window, { seconds: 40 }); // 40 秒有人在
  const t = feed(window, { seconds: 13, facePresent: false, quality: "unavailable" }); // 最近 13 秒没人
  const summary = window.summary(t);
  assert.equal(summary.presence_ratio, 0, String(summary.presence_ratio));
  // 60 秒长窗里仍有大量旧帧，说明顶层确实用了 12 秒口径
  assert.ok(summary.windows.long.presence_ratio > 0.5, String(summary.windows.long.presence_ratio));
});

test("会话聚合：blink_last_ms 精确记录最近一次上升沿（1100/2100），多轮后仍取最新（回归 #52 F11）", () => {
  const window = createSessionWindow();
  let t = 0;
  const pushBlink = (blinkActive) => {
    t += STEP;
    window.push({ t_ms: t, facePresent: true, quality: "good", gazeOn: true, blinkActive });
  };
  const round = () => {
    for (let i = 0; i < 3; i += 1) pushBlink(true);   // 100ms 步进：闭眼 3 帧只算一次上升沿
    for (let i = 0; i < 7; i += 1) pushBlink(false);
  };
  round();
  round();
  assert.equal(window.summary(t).blink_last_ms, 1100, "第二轮眨眼的上升沿在 1100ms（不能停在第一轮的 100ms）");
  round();
  assert.equal(window.summary(t).blink_last_ms, 2100, "第三轮眨眼后应更新为最新 2100ms");
  assert.equal(window.summary(t).blink_count, 3);
});

test("会话聚合：短/长窗 blink_rate_per_min 按各窗实际时长折算（回归 #52 F14）", () => {
  const window = createSessionWindow();
  let t = 0;
  for (let blink = 0; blink < 3; blink += 1) {
    for (let i = 0; i < 3; i += 1) { t += STEP; window.push({ t_ms: t, facePresent: true, quality: "good", gazeOn: true, blinkActive: true }); }
    for (let i = 0; i < 7; i += 1) { t += STEP; window.push({ t_ms: t, facePresent: true, quality: "good", gazeOn: true, blinkActive: false }); }
  }
  // t=3000；上升沿位于 1100 / 2100 / 3100?（上面每轮 10 帧=1000ms：1st 1100, 2nd 2100, 3rd 3100）
  const summary = window.summary(t);
  // 短窗 2s（t>1000）：包含 2100/3100 两次上升沿 → 2 次 / (2s/60) = 60/min（旧实现误用 midMs → 10）
  assert.equal(summary.windows.short.blink_count, 2, JSON.stringify(summary.windows.short));
  assert.equal(summary.windows.short.blink_rate_per_min, 60, JSON.stringify(summary.windows.short));
  // 长窗 60s：3 次 / (60s/60) = 3/min（旧实现误用 midMs → 15）
  assert.equal(summary.windows.long.blink_count, 3, JSON.stringify(summary.windows.long));
  assert.equal(summary.windows.long.blink_rate_per_min, 3, JSON.stringify(summary.windows.long));
  // 中窗 12s：3 次 / (12s/60) = 15/min
  assert.equal(summary.blink_rate_per_min, 15, String(summary.blink_rate_per_min));
});
