import test from "node:test";
import assert from "node:assert/strict";

import { dtwDistance, dtwPath } from "../tools/dtw.mjs";
import { ransacSimilarity, similarityFromPair } from "../runtime/emotion/lk.js";

test("DTW：相同序列距离为 0", () => {
  assert.equal(dtwDistance([0, 1, 2, 3], [0, 1, 2, 3]), 0);
});

test("DTW：重复帧/速度不同也能对齐（距离小于逐点欧氏）", () => {
  const a = [0, 0.2, 0.8, 1, 0.4, 0];
  const b = [0, 0, 0.2, 0.8, 1, 1, 0.4, 0];
  const dtw = dtwDistance(a, b);
  const naive = a.reduce((sum, value, index) => sum + Math.abs(value - (b[index] ?? 0)), 0) / a.length;
  assert.ok(dtw < naive, `dtw=${dtw} naive=${naive}`);
});

test("DTW：带宽限制会拒绝跨越过大的对齐", () => {
  const a = [0, 1, 0, 1, 0];
  const b = [1, 0, 1, 0, 1, 0, 0];
  const wide = dtwDistance(a, b, { band: 10 });
  const narrow = dtwDistance(a, b, { band: 1 });
  assert.ok(narrow === null || narrow >= wide);
});

test("DTW：路径覆盖首尾", () => {
  const path = dtwPath([0, 1, 0], [0, 0, 1, 0]);
  assert.ok(path.length > 0);
  assert.deepEqual(path[0], [0, 0]);
  assert.deepEqual(path.at(-1), [2, 3]);
});

test("RANSAC：参考点里有一个 20 px 外点，仍能恢复真实平移", () => {
  const src = [{ x: 10, y: 10 }, { x: 50, y: 12 }, { x: 30, y: 45 }, { x: 70, y: 40 }, { x: 90, y: 20 }];
  const dst = src.map((p) => ({ x: p.x + 2, y: p.y + 3 }));
  dst[2] = { x: dst[2].x + 20, y: dst[2].y - 15 }; // 外点
  const fit = ransacSimilarity(src, dst, { threshold: 1.5 });
  assert.ok(fit);
  assert.ok(Math.abs(fit.a - 1) < 0.05);
  assert.ok(Math.abs(fit.b) < 0.05);
  assert.ok(Math.abs(fit.tx - 2) < 1.5, `tx=${fit.tx}`);
  assert.ok(Math.abs(fit.ty - 3) < 1.5, `ty=${fit.ty}`);
});

test("两点解相似变换：平移+旋转可还原", () => {
  const p0 = { x: 0, y: 0 };
  const p1 = { x: 10, y: 0 };
  const q0 = { x: 5, y: 5 };
  const q1 = { x: 5, y: 15 }; // 旋转 90°
  const t = similarityFromPair(p0, p1, q0, q1);
  assert.ok(Math.abs(t.a) < 1e-6);
  assert.ok(Math.abs(t.b - 1) < 1e-6);
});