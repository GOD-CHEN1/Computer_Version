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

test("DTW：归一化口径是除以 n+m（注释与实现一致）", () => {
  // [0] vs [2]：单步代价 2；normalize=false → 2，true → 2/(1+1)=1
  assert.equal(dtwDistance([0], [2], { normalize: false }), 2);
  assert.equal(dtwDistance([0], [2]), 1);
  // 不同长度：[0,5] vs [0,1,2]：最优路径 [0,0]→[0,1]→[1,2]，
  // 原始代价 0+1+3=4，除以 n+m=5 得 0.8（不是除以路径步数 3）
  assert.equal(dtwDistance([0, 5], [0, 1, 2], { normalize: false }), 4);
  assert.equal(dtwDistance([0, 5], [0, 1, 2]), 0.8);
});

test("DTW：band 限制对齐带，band=0 时只允许对角线（宽度至少为长度差）", () => {
  const a = [0, 1, 2];
  const b = [0, 2, 1];
  // 等长 + band=0：只能对角匹配，代价 |0-0|+|1-2|+|2-1| = 2，归一化 2/(3+3)=1/3
  assert.equal(dtwDistance(a, b, { band: 0, normalize: false }), 2);
  assert.ok(Math.abs(dtwDistance(a, b, { band: 0 }) - 1 / 3) < 1e-12);
  assert.deepEqual(dtwPath(a, b, { band: 0 }), [[0, 0], [1, 1], [2, 2]]);
  // 带宽更大时允许错位对齐，距离不高于窄带
  const wide = dtwDistance(a, b, { band: 3, normalize: false });
  assert.ok(wide <= 2, `wide=${wide}`);
  // 长度不等时带宽下限是 |n-m|：band=0 仍允许宽度 1 的对齐（结果为确定值，不返回伪距离）
  assert.equal(dtwDistance([0, 1, 2], [0, 1], { band: 0, normalize: false }), 1);
  assert.deepEqual(dtwPath([0, 1, 2], [0, 1], { band: 0 }), [[0, 0], [1, 1], [2, 1]]);
});
