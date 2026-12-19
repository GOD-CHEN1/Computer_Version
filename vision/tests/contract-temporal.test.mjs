import test from "node:test";
import assert from "node:assert/strict";

import { toVisionFrame } from "../runtime/emit.js";

const observation = {
  t_ms: 1000,
  event: "model_result",
  quality: "good",
  confidence: 0.8,
  labels: [{ label_id: "neutral", score: 0.8 }],
  model_version: "blendshape-temporal-v2",
  classification_status: "ok",
  events: [{ kind: "smile_onset", state: "start", start_ms: 900 }],
  // 本地调试字段：不能进契约
  temporal: { happiness: { boost: 0.3, phase: "apex" } },
  temporal_events: [{ label_id: "happiness", start_ms: 900, end_ms: 1400 }],
};

for (const contractVersion of [1, 2]) {
  test(`契约 v${contractVersion}：temporal / temporal_events 不出现`, () => {
    const frame = toVisionFrame(observation, { sessionId: "s", seq: 1 }, { contractVersion });
    assert.equal("temporal" in frame, false);
    assert.equal("temporal_events" in frame, false);
    if (contractVersion >= 2) assert.deepEqual(frame.events, observation.events);
    else assert.equal(frame.events, undefined);
  });
}
