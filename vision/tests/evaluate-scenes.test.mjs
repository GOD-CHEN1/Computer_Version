import test from "node:test";
import assert from "node:assert/strict";

import { evaluateScenes } from "../tools/evaluate_scenes.mjs";

function frame(t, patch = {}) {
  return {
    t_ms: t,
    quality: "good",
    values: {
      jawOpen: 0.03,
      mouthSmileLeft: 0.0,
      mouthSmileRight: 0.0,
      browInnerUp: 0.2,
      ...patch,
    },
  };
}

test("场景核对：静息段 jaw/smile 均值低，覆盖帧数正确", () => {
  const frames = Array.from({ length: 10 }, (_, i) => frame(i * 100));
  const [scene] = evaluateScenes(frames, [{ name: "rest", t_start_ms: 0, t_end_ms: 1000 }]);
  assert.equal(scene.frames, 10);
  assert.ok(scene.jawMean < 0.05);
  assert.ok(scene.smileMean < 0.01);
});

test("场景核对：微笑段 smile 均值高；转向段 yaw 均值高", () => {
  const frames = [
    ...Array.from({ length: 10 }, (_, i) => frame(i * 100, { mouthSmileLeft: 0.8, mouthSmileRight: 0.8 })),
    ...Array.from({ length: 10 }, (_, i) => frame(1000 + i * 100)),
  ];
  frames[15].head = { yaw: 12 };
  const [smile, turn] = evaluateScenes(frames, [
    { name: "smile", t_start_ms: 0, t_end_ms: 1000 },
    { name: "turn", t_start_ms: 1000, t_end_ms: 2000 },
  ]);
  assert.ok(smile.smileMean > 0.5);
  assert.ok(turn.yawMean > 1);
});

test("场景核对：只统计落在窗口内的帧", () => {
  const frames = [frame(0), frame(1000), frame(2000)];
  const [scene] = evaluateScenes(frames, [{ name: "one", t_start_ms: 0, t_end_ms: 1100 }]);
  assert.equal(scene.frames, 2);
});