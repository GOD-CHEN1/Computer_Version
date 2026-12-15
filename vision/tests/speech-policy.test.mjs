import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { createEmotionTracker } from "../runtime/emotion.js";

const here = dirname(fileURLToPath(import.meta.url));
const blend = (pairs) => [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];

function captureClassifier() {
  const seen = [];
  return {
    seen,
    classifier: {
      modelVersion: "capture",
      predict: ({ blendshapes }) => {
        const jaw = blendshapes?.[0]?.categories?.find((item) => item.categoryName === "jawOpen")?.score ?? 0;
        seen.push(jaw);
        return [{ label_id: "neutral", score: 0.9 }];
      },
    },
  };
}

const talking = blend([["jawOpen", 0.6]]);

test("讲话策略 off：jawOpen 原样进入分类器", () => {
  const { seen, classifier } = captureClassifier();
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, minScore: 0.1, classifier, speechPolicy: "off" });
  tracker.update(talking, 0, "good", { speaking: true, plan: {} });
  assert.equal(seen[0], 0.6);
});

test("讲话策略 mask：只把 jawOpen 置 0，嘴部活动仍按原始值", () => {
  const { seen, classifier } = captureClassifier();
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, minScore: 0.1, classifier, speechPolicy: "mask" });
  const state = tracker.update(talking, 0, "good", { speaking: true, plan: {} });
  assert.equal(seen[0], 0);
  assert.equal(state.mouth?.active, true, "嘴部活动不得被策略改掉（续说判断要用）");
});

test("讲话策略 downweight：jawOpen 降权到 0.3；不讲话时不调整", () => {
  const { seen, classifier } = captureClassifier();
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, minScore: 0.1, classifier, speechPolicy: "downweight" });
  tracker.update(talking, 0, "good", { speaking: true, plan: {} });
  tracker.update(talking, 100, "good", { speaking: false, plan: {} });
  assert.ok(Math.abs(seen[0] - 0.18) < 1e-9, String(seen[0]));
  assert.equal(seen[1], 0.6);
});

test("规则分类器：讲话时 mask 策略能让“只张口”不再判成惊讶", () => {
  const withMask = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, minScore: 0.05, speechPolicy: "mask" });
  const state = withMask.update(talking, 0, "good", { speaking: true, plan: {} });
  assert.notEqual(state.labels?.[0]?.label_id, "surprise", JSON.stringify(state.labels));
});

test("startVision 与 Worker 都透传 emotionSpeechPolicy", () => {
  const index = readFileSync(join(here, "..", "runtime", "index.js"), "utf8");
  const worker = readFileSync(join(here, "..", "runtime", "worker.classic.body.js"), "utf8");
  assert.match(index, /emotionSpeechPolicy/);
  assert.match(worker, /speechPolicy: config\.emotionSpeechPolicy/);
});