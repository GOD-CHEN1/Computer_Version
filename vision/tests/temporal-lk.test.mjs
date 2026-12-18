import test from "node:test";
import assert from "node:assert/strict";

import { createEmotionTracker, scoreEmotions } from "../runtime/emotion.js";

const face = (smile) => [{ categories: [
  { categoryName: "mouthSmileLeft", score: smile },
  { categoryName: "mouthSmileRight", score: smile },
  { categoryName: "cheekSquintLeft", score: smile * 0.4 },
  { categoryName: "cheekSquintRight", score: smile * 0.4 },
  { categoryName: "jawOpen", score: 0.03 },
] }];

test("scoreEmotions：时序 boost 能把弱微笑抬成 happiness", () => {
  const weak = face(0.12);
  const base = scoreEmotions(weak);
  const boosted = scoreEmotions(weak, { happiness: { boost: 0.5 } });
  const pick = (list) => list.find((item) => item.label_id === "happiness").score;
  assert.ok(pick(boosted) > pick(base));
});

test("tracker：temporal=true 时输出 temporal 证据；无 LK 也能跑", () => {
  const tracker = createEmotionTracker({ temporal: true, intervalMs: 0, stateIntervalMs: 0, onlyOnChange: false });
  let state = null;
  for (let t = 0; t <= 800; t += 100) {
    state = tracker.update(face(0.2), t, "good", {});
  }
  assert.ok(state, "should emit state");
  assert.ok(state.temporal && typeof state.temporal === "object", JSON.stringify(state.temporal));
});

test("tracker：LK 残差进入时序（mouth/cheek 越高，happiness 证据越强）", () => {
  const run = (mouth, cheek) => {
    const tracker = createEmotionTracker({ temporal: true, intervalMs: 0, stateIntervalMs: 0, onlyOnChange: false });
    let last = null;
    for (let t = 0; t <= 900; t += 100) {
      last = tracker.update(face(0.1), t, "good", {
        lk: { t_ms: t, mouth, cheek, mode: "flow" },
      });
    }
    const evidence = last?.temporal?.happiness;
    return evidence?.boost ?? 0;
  };
  const low = run(0.01, 0.01);
  const high = run(0.08, 0.06);
  assert.ok(high >= low, `high=${high} low=${low}`);
});

test("tracker：speaking=true 时暂停口部时序增强（speechPolicy 仍可独立工作）", () => {
  const run = (speaking) => {
    const tracker = createEmotionTracker({ temporal: true, intervalMs: 0, stateIntervalMs: 0, onlyOnChange: false });
    let last = null;
    for (let t = 0; t <= 900; t += 100) {
      last = tracker.update(face(0.1), t, "good", {
        speaking,
        lk: { t_ms: t, mouth: 0.08, cheek: 0.06, mode: "flow" },
      });
    }
    return last?.temporal?.happiness?.boost ?? 0;
  };
  const quiet = run(false);
  const speaking = run(true);
  assert.ok(quiet > 0, "quiet=" + quiet);
  assert.equal(speaking, 0, "speaking=" + speaking);
});
