import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { createEmotionTracker } from "../runtime/emotion.js";

const here = dirname(fileURLToPath(import.meta.url));
const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];
const face = blend([["jawOpen", 0.4], ["browInnerUp", 0.3]]);

function fakeTemporal(overrides = {}) {
  const calls = [];
  return {
    calls,
    analyze(payload) {
      calls.push(payload);
      return overrides.result?.(payload) ?? null;
    },
    reset() {
      calls.push({ reset: true });
    },
  };
}

test("temporal.analyze 每帧调用，并显式收到参考/说话状态/采样时钟", () => {
  const temporal = fakeTemporal();
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, temporal });
  tracker.update(face, 100, "good", { speaking: true, plan: {} });
  tracker.update(face, 200, "good", { speaking: false, plan: {} });
  assert.equal(temporal.calls.length, 2);
  const [first] = temporal.calls;
  assert.equal(first.t_ms, 100);
  assert.equal(first.speaking, true);
  assert.ok(first.reference && typeof first.reference === "object", "应传静息参考");
  assert.equal(first.quality, "good");
});

test("temporal 返回 scores 时共用一次打分，不再调用 predict", () => {
  let predicted = 0;
  const temporal = fakeTemporal({
    result: () => ({ scores: [{ label_id: "happiness", score: 0.9 }] }),
  });
  const tracker = createEmotionTracker({
    intervalMs: 0,
    stateIntervalMs: 0,
    minScore: 0.1,
    classifier: { modelVersion: "x", predict: () => { predicted += 1; return [{ label_id: "neutral", score: 0.9 }]; } },
    temporal,
  });
  const state = tracker.update(face, 0, "good");
  assert.ok(state.labels.length > 0);
  assert.equal(state.labels[0].label_id, "happiness");
  assert.equal(predicted, 0, "temporal 已给分数时不应重复调用分类器");
});

test("temporal 返回 events 时并入本帧事件", () => {
  const temporal = fakeTemporal({
    result: ({ t_ms }) => ({ events: [{ kind: "brow_flash", state: "start", start_ms: t_ms }] }),
  });
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, temporal });
  const state = tracker.update(face, 0, "good");
  assert.ok(state.events.some((event) => event.kind === "brow_flash"), JSON.stringify(state.events));
});

test("tracker.reset() 会复位 temporal 状态", () => {
  const temporal = fakeTemporal();
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, temporal });
  tracker.reset();
  assert.ok(temporal.calls.some((call) => call.reset === true), "reset 应传给 temporal");
});

test("startVision 配置把 emotionTemporal 传给 tracker（主线程）", () => {
  const source = readFileSync(join(here, "..", "runtime", "index.js"), "utf8");
  assert.match(source, /emotionTemporal:/);
  // 布尔开关走内部时序证据；对象才当外部适配器
  assert.match(source, /temporalEvidence: config\.emotionTemporal === true/);
  assert.match(source, /typeof config\.emotionTemporal === "object"/);
});