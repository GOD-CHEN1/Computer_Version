import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_OPTIONS,
  createEmotionFromConfig,
  readSpeaking,
  resolveConfig,
  resolveMode,
  resolveUseWorker,
  workerInitConfig,
} from "../runtime/index.js";
import { createSessionWindow } from "../runtime/aggregate.js";
import {
  createVisionStateReporter,
  visionStateDue,
} from "../runtime/aggregate-sample.js";
import { createPipeline } from "../runtime/pipeline.js";

const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];
const smile = blend([["mouthSmileLeft", 0.9], ["mouthSmileRight", 0.9]]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function rejectingClassifier(message = "ort session 崩了") {
  return {
    modelVersion: "reject-async",
    labelIds: ["happiness", "neutral"],
    predict: () => Promise.reject(new Error(message)),
  };
}

test("startVision 的默认配置里有 onClassifierError（不再是未声明的字段）", () => {
  assert.ok("onClassifierError" in DEFAULT_OPTIONS, "DEFAULT_OPTIONS 必须声明 onClassifierError");
  assert.equal(DEFAULT_OPTIONS.onClassifierError, null);
});

test("createEmotionFromConfig：onClassifierError 会传给 tracker，reject 时真的被调用", async () => {
  const errors = [];
  const tracker = createEmotionFromConfig({
    emotion: true,
    emotionIntervalMs: 0,
    emotionStateIntervalMs: 0,
    emotionMinScore: 0.1,
    emotionClassifier: rejectingClassifier("显存不足"),
    onClassifierError: (error) => errors.push(String(error)),
  });

  tracker.update(smile, 0, "good");
  await sleep(10);
  const next = tracker.update(smile, 83, "good");
  assert.ok(next, "出错后帧循环仍应继续");
  assert.equal(errors.length, 1, `onClassifierError 应被调用一次，实际 ${errors.length}`);
  assert.match(errors[0], /显存不足/);
});

test("createEmotionFromConfig：没传 onClassifierError 时回退到 onError", async () => {
  const errors = [];
  const tracker = createEmotionFromConfig({
    emotion: true,
    emotionIntervalMs: 0,
    emotionStateIntervalMs: 0,
    emotionClassifier: rejectingClassifier("回退给 onError"),
    onError: (message) => errors.push(String(message)),
  });

  tracker.update(smile, 0, "good");
  await sleep(10);
  tracker.update(smile, 83, "good");
  assert.equal(errors.length, 1);
  assert.match(errors[0], /回退给 onError/);
});

test("createEmotionFromConfig：两个回调都传时 onClassifierError 优先", async () => {
  const specific = [];
  const generic = [];
  const tracker = createEmotionFromConfig({
    emotion: true,
    emotionIntervalMs: 0,
    emotionStateIntervalMs: 0,
    emotionClassifier: rejectingClassifier("优先测试"),
    onClassifierError: (error) => specific.push(String(error)),
    onError: (message) => generic.push(String(message)),
  });

  tracker.update(smile, 0, "good");
  await sleep(10);
  tracker.update(smile, 83, "good");
  assert.equal(specific.length, 1);
  assert.equal(generic.length, 0, "有专用回调时不应再走通用 onError");
});

test("createEmotionFromConfig：emotion=false 时不建 tracker", () => {
  assert.equal(createEmotionFromConfig({ emotion: false }), null);
});

test("resolveUseWorker：函数与对象型分类器都必须切主线程（否则会被 Worker 静默忽略）", () => {
  assert.equal(resolveUseWorker({}), true, "没有分类器时默认仍是 Worker");
  assert.equal(resolveUseWorker({ useWorker: true }), true);
  // createOnnxClassifier / createClassifier 返回的是 { predict, modelVersion } 对象
  assert.equal(resolveUseWorker({ emotionClassifier: { predict: () => [] } }), false,
    "带 predict 的对象同样是分类器，不能留在 Worker");
  assert.equal(resolveUseWorker({ emotionClassifier: () => [] }), false,
    "函数无法传给 Worker，必须切主线程");
  assert.equal(resolveUseWorker({ emotionClassifier: { predict: () => [] }, useWorker: false }), false);
  assert.equal(resolveUseWorker({ emotionClassifier: () => [], useWorker: false }), false);
});

test("resolveConfig：startVision 的入口配置会带上 onClassifierError 并切到主线程", () => {
  const classifier = () => [];
  const config = resolveConfig({ emotionClassifier: classifier, onError: () => {} });
  assert.ok("onClassifierError" in config, "合并后的配置必须含 onClassifierError");
  assert.equal(config.useWorker, false, "注入函数型分类器后 startVision 必须走主线程");
  // 配置能直接交给 createEmotionFromConfig（startVision 主线程分支用的就是它）
  assert.ok(createEmotionFromConfig(config), "应能据该配置建出 tracker");
});

test("显式 useWorker: true + 函数型分类器 → 直接抛错（配置自相矛盾，不静默）", () => {
  assert.throws(
    () => resolveConfig({ useWorker: true, emotionClassifier: () => [] }),
    /无法传给 Worker|useWorker/,
  );
});

test("未写 useWorker + 函数型分类器 → 自动切主线程，并通过 onNotice 明确告知", () => {
  const notices = [];
  const config = resolveConfig({ emotionClassifier: () => [], onNotice: (text) => notices.push(text) });
  assert.equal(config.useWorker, false);
  assert.equal(notices.length, 1, "必须发出一次通知");
  assert.match(notices[0], /主线程/);
});

test("没接 onNotice 时退化为 console.warn，不会完全无声", () => {
  const original = console.warn;
  const warns = [];
  console.warn = (text) => warns.push(String(text));
  try {
    const config = resolveConfig({ emotionClassifier: () => [] });
    assert.equal(config.useWorker, false);
    assert.equal(warns.length, 1, "至少要在控制台留下一条");
    assert.match(warns[0], /主线程/);
  } finally {
    console.warn = original;
  }
});

test("resolveMode 返回结构化结果（模式 + 通知）", () => {
  const switched = resolveMode({ emotionClassifier: () => [] }, { emotionClassifier: () => [] });
  assert.equal(switched.useWorker, false);
  assert.ok(switched.notice);
  const normal = resolveMode({}, {});
  assert.equal(normal.useWorker, true);
  assert.equal(normal.notice, null);
});

test("对象型分类器 + 省略 useWorker → 切主线程并通知（不能在 Worker 里静默丢）", () => {
  const notices = [];
  const classifier = { modelVersion: "fer8-v2", predict: () => [{ label_id: "happiness", score: 0.9 }] };
  const config = resolveConfig({ emotionClassifier: classifier, onNotice: (text) => notices.push(text) });
  assert.equal(config.useWorker, false);
  assert.equal(notices.length, 1, "必须有一次 onNotice");
  assert.match(notices[0], /主线程/);
});

test("对象型分类器 + 显式 useWorker: true → 直接抛错", () => {
  assert.throws(
    () => resolveConfig({
      useWorker: true,
      emotionClassifier: { modelVersion: "fer8-v2", predict: () => [] },
    }),
    /无法传给 Worker|useWorker/,
  );
});

test("裸函数分类器：被包装为统一接口，首帧 update 不再抛 active.predict", () => {
  const tracker = createEmotionFromConfig({
    emotion: true,
    emotionIntervalMs: 0,
    emotionStateIntervalMs: 0,
    emotionMinScore: 0.1,
    emotionClassifier: () => [{ label_id: "happiness", score: 0.9 }],
  });
  const blend = [{ categories: [["mouthSmileLeft", 0.9], ["mouthSmileRight", 0.9]].map(([categoryName, score]) => ({ categoryName, score })) }];
  const state = tracker.update(blend, 0, "good");
  assert.ok(state, "首帧应返回状态");
  assert.equal(state.model_version, "custom-fn", "裸函数的来源必须如实标注");
  assert.ok(state.labels.length > 0, "应使用函数返回的标签");
});

test("非法分类器（数字/字符串）在入口直接报错", () => {
  assert.throws(
    () => createEmotionFromConfig({ emotion: true, emotionClassifier: 42 }),
    /emotionClassifier 必须是/,
  );
});

test("DEFAULT_OPTIONS：聚合节流默认 1000ms、时序默认关、speaking/onVisionState 已声明（回归 #52 F6）", () => {
  assert.equal(DEFAULT_OPTIONS.visionStateIntervalMs, 1000);
  assert.equal(DEFAULT_OPTIONS.emotionTemporal, false);
  assert.equal(DEFAULT_OPTIONS.emotionSpeechPolicy, "off");
  assert.equal(DEFAULT_OPTIONS.speaking, false);
  assert.equal(DEFAULT_OPTIONS.onVisionState, null);
  assert.equal(DEFAULT_OPTIONS.onCalibrationStale, null);
});

test("readSpeaking：布尔/函数都取同一帧同源值", () => {
  assert.equal(readSpeaking({}), false);
  assert.equal(readSpeaking({ speaking: true }), true);
  assert.equal(readSpeaking({ speaking: "true" }), false);
  let playing = false;
  const config = { speaking: () => playing };
  assert.equal(readSpeaking(config), false);
  playing = true;
  assert.equal(readSpeaking(config), true);
});

test("workerInitConfig：emotionTemporal 只认布尔 true，节流间隔与默认值一起进 Worker（回归 #52 F5/F6）", () => {
  const config = resolveConfig({ emotionTemporal: true, emotionSpeechPolicy: "mask", onVisionState: () => {} });
  const init = workerInitConfig(config);
  assert.equal(init.emotionTemporal, true);
  assert.equal(init.emotionSpeechPolicy, "mask");
  assert.equal(init.visionState, true);
  assert.equal(init.visionStateIntervalMs, 1000);
  assert.equal(workerInitConfig({ emotionTemporal: "true" }).emotionTemporal, false);
  assert.equal(workerInitConfig({}).emotionTemporal, false);
  assert.equal(workerInitConfig(resolveConfig({ visionStateIntervalMs: 500 })).visionStateIntervalMs, 500);
});

test("createEmotionFromConfig：emotionTemporal 与 speechPolicy 真正透传给 tracker（回归 #52 F5）", () => {
  const seenJaw = [];
  const capture = {
    modelVersion: "capture",
    predict: ({ blendshapes }) => {
      seenJaw.push(blendshapes?.[0]?.categories?.find((item) => item.categoryName === "jawOpen")?.score ?? 0);
      return [{ label_id: "neutral", score: 0.9 }];
    },
  };
  const masked = createEmotionFromConfig({
    emotion: true, emotionIntervalMs: 0, emotionStateIntervalMs: 0, emotionMinScore: 0.1,
    emotionSpeechPolicy: "mask", emotionClassifier: capture,
  });
  masked.update(blend([["jawOpen", 0.6]]), 0, "good", { speaking: true });
  assert.equal(seenJaw[0], 0, "speaking=true 时 mask 策略应把 jawOpen 置 0");

  const temporalTracker = createEmotionFromConfig({
    emotion: true, emotionIntervalMs: 0, emotionStateIntervalMs: 0, emotionMinScore: 0.4, emotionTemporal: true,
  });
  const seq = [[0, 0.03], [100, 0.03], [200, 0.03], [300, 0.03], [400, 0.25], [500, 0.25], [600, 0.25], [700, 0.25], [800, 0.25], [900, 0.25]];
  let last = null;
  for (const [t, v] of seq) {
    const map = [{ categories: [
      { categoryName: "mouthSmileLeft", score: v }, { categoryName: "mouthSmileRight", score: v },
      { categoryName: "cheekSquintLeft", score: v * 0.4 }, { categoryName: "cheekSquintRight", score: v * 0.4 },
      { categoryName: "jawOpen", score: 0.03 },
    ] }];
    last = temporalTracker.update(map, t, "good", {});
  }
  assert.ok(last.temporal?.happiness, "emotionTemporal=true 应产生时序证据");
  assert.equal(last.model_version, "blendshape-temporal-v2");
  const stringFlag = createEmotionFromConfig({ emotion: true, emotionIntervalMs: 0, emotionStateIntervalMs: 0, emotionTemporal: "true" });
  let s2 = null;
  for (const [t, v] of seq) {
    const map = [{ categories: [{ categoryName: "mouthSmileLeft", score: v }, { categoryName: "mouthSmileRight", score: v }] }];
    s2 = stringFlag.update(map, t, "good", {});
  }
  assert.equal(s2.temporal, undefined, "字符串 'true' 不得开启时序");
  assert.equal(s2.model_version, "blendshape-au-v1");
});

test("聚合节流：未传 interval 默认 1000ms，传值按传值（回归 #52 F6）", () => {
  assert.equal(visionStateDue(999, 0), false);
  assert.equal(visionStateDue(1000, 0), true);
  assert.equal(visionStateDue(499, 0, 500), false);
  assert.equal(visionStateDue(500, 0, 500), true);
  assert.equal(visionStateDue(0, 0, 0), false, "非法 0 回退默认 1000ms");

  const emits = [];
  const reporter = createVisionStateReporter({
    window: createSessionWindow(),
    onState: (summary) => emits.push(summary.updated_at),
  });
  for (let t = 0; t <= 2500; t += 100) reporter.push({ tMs: t, face: true, quality: "good", snapshot: { mouthActive: false, headTurned: false }, model: null });
  // 第一帧立即产出首条摘要（与旧实现一致），之后按 1000ms 节流
  assert.deepEqual(emits, [0, 1000, 2000], "默认 1000ms 节流产出摘要");

  const fast = [];
  const reporter2 = createVisionStateReporter({
    window: createSessionWindow(), intervalMs: 500, onState: (s) => fast.push(s.updated_at),
  });
  for (let t = 0; t <= 1200; t += 100) reporter2.push({ tMs: t, face: true, quality: "good", snapshot: { mouthActive: false, headTurned: false }, model: null });
  assert.deepEqual(fast, [0, 500, 1000]);
});

test("聚合喂样与 emotion/model 解耦：从 pipeline.feed 的 30 s 无脸与关镜 → presence 归零/stale，emotion:false 仍回调（回归 #52 F7）", () => {
  const pipeline = createPipeline({ calibrateMs: 0 });
  const summaries = [];
  const reporter = createVisionStateReporter({
    window: createSessionWindow(),
    intervalMs: 1000,
    onState: (summary) => summaries.push(summary),
  });
  const faceFrame = (t) => {
    const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
    points[1] = { x: 0.5, y: 0.55 }; points[10] = { x: 0.5, y: 0.3 }; points[152] = { x: 0.5, y: 0.78 };
    points[33] = { x: 0.38, y: 0.45 }; points[133] = { x: 0.46, y: 0.45 };
    points[362] = { x: 0.54, y: 0.45 }; points[263] = { x: 0.62, y: 0.45 };
    return { t_ms: t, landmarks: points, blendshapes: blend([["jawOpen", 0.02]]), brightness: 130 };
  };
  const push = (t, face) => {
    const snapshot = pipeline.debug();
    reporter.push({
      tMs: t, face, quality: snapshot.quality, snapshot, model: null, // emotion:false → model 恒为 null
      gazeX: face ? 0.05 : null, gazeSource: face ? "iris" : null,
    });
  };
  for (let t = 0; t <= 5000; t += 100) { pipeline.feed(faceFrame(t)); push(t, true); }
  const alive = summaries.at(-1);
  assert.ok(alive.presence_ratio > 0.9, String(alive.presence_ratio));
  assert.equal(alive.presence_stale, false);

  for (let t = 5100; t <= 36000; t += 100) {
    const out = pipeline.feed({ t_ms: t, landmarks: null, blendshapes: null, brightness: null });
    push(t, false);
  }
  const gone = summaries.at(-1);
  assert.ok(summaries.length >= 30, `emotion:false 也应按节流回调，实际 ${summaries.length}`);
  assert.equal(gone.presence_ratio, 0, `30s 无脸后 presence 应归零：${gone.presence_ratio}`);
  assert.equal(gone.presence_stale, true);
  assert.ok(gone.quality.unavailable_ratio >= 0.9, JSON.stringify(gone.quality));
});
