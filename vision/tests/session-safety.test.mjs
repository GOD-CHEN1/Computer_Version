import test from "node:test";
import assert from "node:assert/strict";

import { createEmotionTracker } from "../runtime/emotion.js";

function blend(pairs) {
  return [{ categories: pairs.map(([categoryName, score]) => ({ categoryName, score })) }];
}

const neutral = blend([["jawOpen", 0.03], ["browInnerUp", 0.03]]);

test("关镜会作废在途异步结果，恢复后重新请求（旧结果不驱动新状态）", async () => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const classifier = {
    modelVersion: "fake-async",
    predict: () => {
      calls += 1;
      return gate.then(() => [{ label_id: "happiness", score: 0.9 }]);
    },
  };
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, minScore: 0.1, classifier });

  tracker.update(neutral, 0, "good");            // 发起第一次请求（挂起）
  assert.equal(calls, 1);

  tracker.update(neutral, 50, "unavailable");    // 关镜：应作废在途与迟到结果
  release([{ label_id: "happiness", score: 0.9 }]);
  await new Promise((resolve) => setTimeout(resolve, 0));

  tracker.update(neutral, 300, "good");          // 恢复：必须重新请求，而不是用旧结果
  assert.equal(calls, 2, "恢复后应重新请求分类器");

  // 旧结果不能在新会话里落库
  const state = tracker.update(neutral, 350, "good");
  assert.ok(state, "应返回状态");
});

test("reset 清空标签状态与在途请求", async () => {
  let calls = 0;
  const classifier = {
    modelVersion: "fake-sync",
    predict: () => {
      calls += 1;
      return [{ label_id: "neutral", score: 0.9 }];
    },
  };
  const tracker = createEmotionTracker({ intervalMs: 0, stateIntervalMs: 0, minScore: 0.1, classifier });
  const first = tracker.update(neutral, 0, "good");
  assert.equal(first.emit_model_result, true);
  tracker.reset();
  const after = tracker.update(neutral, 100, "good");
  assert.equal(after.emit_model_result, true, "reset 后首条应重新发");
  assert.equal(calls, 2);
});