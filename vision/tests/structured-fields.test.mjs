import test from "node:test";
import assert from "node:assert/strict";

import { createEmotionTracker } from "../runtime/emotion.js";
import { createSeqCounter, toVisionFrame } from "../runtime/emit.js";
import { eyeGaze } from "../runtime/signals.js";

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];
const mouthOpen = blend([["jawOpen", 0.6]]);
const mouthClosed = blend([["jawOpen", 0.02]]);

function tracker(options = {}) {
  return createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, onlyOnChange: false, ...options });
}

test("gaze：没有虹膜数据时为 null（不编造）", () => {
  const state = tracker().update(mouthClosed, 0, "good");
  assert.equal(state.gaze, null);
});

test("gaze：on_screen 按 |gazeX| ≤ 0.35 判定，离屏时长累计", () => {
  const t = tracker();
  const on = t.update(mouthClosed, 0, "good", { gaze: { gazeX: 0.1, gazeY: 0.0, source: "iris" } });
  assert.equal(on.gaze.on_screen, true);
  assert.equal(on.gaze.off_ms, 0);

  const off1 = t.update(mouthClosed, 100, "good", { gaze: { gazeX: 0.8, gazeY: 0.0, source: "iris" } });
  assert.equal(off1.gaze.on_screen, false);
  assert.equal(off1.gaze.off_ms, 0, "刚离屏时从 0 开始计时");

  const off2 = t.update(mouthClosed, 400, "good", { gaze: { gazeX: 0.8, gazeY: 0.0, source: "iris" } });
  assert.ok(off2.gaze.off_ms >= 290 && off2.gaze.off_ms <= 320, String(off2.gaze.off_ms));

  const back = t.update(mouthClosed, 500, "good", { gaze: { gazeX: 0.2, gazeY: 0.0, source: "iris" } });
  assert.equal(back.gaze.on_screen, true);
  assert.equal(back.gaze.off_ms, 0, "回屏后计时清零");
});

test("head：yaw/pitch/roll 原样透传；没有头姿时为 null", () => {
  const t = tracker();
  const state = t.update(mouthClosed, 0, "good", { head: { yaw: 3.2, pitch: -0.4, roll: 1.1 } });
  assert.deepEqual(state.head, { yaw: 3.2, pitch: -0.4, roll: 1.1 });
  assert.equal(tracker().update(mouthClosed, 0, "good").head, null);
});

test("mouth：active 跟随嘴部活动，silent_ms 随静止增长，closed_ratio 在 0..1", () => {
  const t = tracker();
  const active = t.update(mouthOpen, 0, "good");
  assert.equal(active.mouth.active, true);
  assert.ok(active.mouth.closed_ratio >= 0 && active.mouth.closed_ratio <= 1);
  assert.ok(active.mouth.closed_ratio < 0.9, String(active.mouth.closed_ratio));

  const silent1 = t.update(mouthClosed, 500, "good");
  assert.equal(silent1.mouth.active, false);
  assert.ok(silent1.mouth.silent_ms >= 490 && silent1.mouth.silent_ms <= 510, String(silent1.mouth.silent_ms));
  const silent2 = t.update(mouthClosed, 1500, "good");
  assert.ok(silent2.mouth.silent_ms >= 1490 && silent2.mouth.silent_ms <= 1510, String(silent2.mouth.silent_ms));
});

test("blink：rate 是最近 60 s 眨眼次数，last_ms 记录最近一次", () => {
  const t = tracker();
  const closed = blend([["eyeBlinkLeft", 0.9], ["eyeBlinkRight", 0.9]]);
  const s1 = t.update(closed, 1000, "good");
  assert.equal(s1.blink.rate, 1);
  assert.equal(s1.blink.last_ms, 1000);

  // 150 ms 内不重复计数（去抖）
  t.update(closed, 1050, "good");
  const s2 = t.update(closed, 2000, "good");
  assert.equal(s2.blink.rate, 2);

  // 超过 60 s 的旧眨眼被移出窗口
  const s3 = t.update(closed, 62000, "good");
  assert.equal(s3.blink.rate, 2, String(s3.blink.rate));
});

test("v1 帧不带 mouth/gaze/head；v2 帧带（不静默漂移）", () => {
  const state = tracker().update(mouthOpen, 0, "good", {
    gaze: { gazeX: 0.5, gazeY: 0.0, source: "iris" }, head: { yaw: 1, pitch: 0, roll: 0 },
  });
  const observation = { t_ms: 0, event: "model_result", quality: "good", confidence: 0.5, ...state };
  const v1 = toVisionFrame(observation, { sessionId: "S", seq: 0 });
  for (const key of ["mouth", "gaze", "head"]) assert.equal(v1[key], undefined, `v1 不应带 ${key}`);

  const v2 = toVisionFrame(observation, { sessionId: "S", seq: 1 }, { contractVersion: 2 });
  assert.ok(v2.gaze && v2.head, "v2 应带 gaze/head（契约已声明）");
  assert.equal(typeof v2.gaze.on_screen, "boolean");
  // mouth 目前只在内存态：契约里还没有 mouth 类型，等 owner 加完再写入帧
  assert.equal(v2.mouth, undefined, "mouth 暂不进协议帧（等契约）");
});

test("同一输入两次回放，结构化字段逐帧一致", () => {
  const run = () => {
    const t = tracker();
    const out = [];
    for (let i = 0; i < 30; i += 1) {
      out.push(t.update(i % 5 === 0 ? mouthOpen : mouthClosed, i * 83, "good", {
        gaze: { gazeX: i % 3 === 0 ? 0.6 : 0.1, gazeY: 0, source: "iris" },
        head: { yaw: i * 0.2, pitch: 0, roll: 0 },
      }));
    }
    return out.map((s) => ({ gaze: s.gaze, head: s.head, mouth: s.mouth, blink: s.blink }));
  };
  assert.deepEqual(run(), run());
});
test("gaze source 不再有兜底：无来源的原始 gaze 不冒充 iris（回归 #52 F10）", () => {
  const state = tracker().update(mouthClosed, 0, "good", { gaze: { gazeX: 0.1, gazeY: 0 } });
  assert.equal(state.gaze.source, null, "未标注 source 的 gaze 不能默认成 iris");
  const fallback = tracker().update(
    blend([["eyeLookOutLeft", 0.8], ["eyeLookInRight", 0.8]]), 0, "good",
  );
  assert.equal(fallback.gaze.source, "blendshape", "blendshape 回退要显式标注来源");
});

test("运行时链路：eyeGaze(landmarks) → tracker 能产出 gaze_aversion start/end；blendshape 回退不触发（回归 #52 F10）", () => {
  const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  landmarks[33] = { x: 0.40, y: 0.50, z: 0 };
  landmarks[133] = { x: 0.45, y: 0.50, z: 0 };
  landmarks[362] = { x: 0.55, y: 0.50, z: 0 };
  landmarks[263] = { x: 0.60, y: 0.50, z: 0 };
  landmarks[468] = { x: 0.445, y: 0.50, z: 0 };
  landmarks[473] = { x: 0.595, y: 0.50, z: 0 };
  const gaze = eyeGaze(landmarks);
  assert.ok(gaze && gaze.source === "iris", JSON.stringify(gaze));
  assert.ok(gaze.gazeX >= 0.6, `应超过 gaze_aversion 起判 0.6，实际 ${gaze.gazeX}`);

  const t = tracker();
  const events = [];
  for (const t_ms of [0, 100, 200, 300, 400]) {
    const state = t.update(mouthClosed, t_ms, "good", { gaze });
    for (const event of state.events ?? []) events.push(event);
  }
  // 回到屏幕内（虹膜居中）→ 事件结束
  landmarks[468] = { x: 0.425, y: 0.50, z: 0 };
  landmarks[473] = { x: 0.575, y: 0.50, z: 0 };
  const centered = eyeGaze(landmarks);
  for (const t_ms of [500, 600, 700, 800, 900, 1000]) {
    const state = t.update(mouthClosed, t_ms, "good", { gaze: centered });
    for (const event of state.events ?? []) events.push(event);
  }
  const aversion = events.filter((event) => event.kind === "gaze_aversion");
  assert.ok(aversion.some((event) => event.state === "start"), `应有 start：${JSON.stringify(events)}`);
  assert.ok(aversion.some((event) => event.state === "end"), `应有 end：${JSON.stringify(events)}`);

  // blendshape 回退（无虹膜 extras）不触发 gaze_aversion
  const fallback = tracker();
  const lookMap = blend([["eyeLookOutLeft", 0.9], ["eyeLookInRight", 0.9]]);
  const fallbackEvents = [];
  for (let t_ms = 0; t_ms <= 800; t_ms += 100) {
    const state = fallback.update(lookMap, t_ms, "good");
    for (const event of state.events ?? []) fallbackEvents.push(event);
  }
  assert.equal(fallbackEvents.filter((event) => event.kind === "gaze_aversion").length, 0);
});
