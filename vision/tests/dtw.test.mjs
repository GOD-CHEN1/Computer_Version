import test from "node:test";
import assert from "node:assert/strict";

import { dtwDistance, dtwPath } from "../tools/dtw.mjs";

test("DTW：相同序列距离为 0", () => {
  assert.equal(dtwDistance([0, 1, 2, 3], [0, 1, 2, 3]), 0);
});

test("DTW：重复帧/速度不同也能对齐（距离小于逐点欧氏）", () => {
  const a = [0, 0.2, 0.8, 1, 0.4, 0];
  const b = [0, 0, 0.2, 0.8, 1, 1, 0.4, 0];
  const dtw = dtwDistance(a, b);
  const naive = a.reduce((sum, value, index) => sum + Math.abs(value - (b[index] ?? 0)), 0) / a.length;
  assert.ok(dtw < naive);
});

test("DTW：路径覆盖首尾", () => {
  const path = dtwPath([0, 1, 0], [0, 0, 1, 0]);
  assert.deepEqual(path[0], [0, 0]);
  assert.deepEqual(path.at(-1), [2, 3]);
});
