import test from "node:test";
import assert from "node:assert/strict";

import {
  SEGMENT_DIM,
  SEGMENT_SPEC_VERSION,
  buildSegmentVector,
  segmentTensorShape,
  validateSegmentSpec,
} from "../runtime/segment-adapter.js";

function channels(prefix = "c") {
  return Array.from({ length: 56 }, (_, index) => `${prefix}${index}`);
}

function statsFor(order) {
  return Object.fromEntries(order.map((channel, index) => [channel, {
    mean: index,
    std: index + 0.1,
    max: index + 0.2,
    delta: index + 0.3,
  }]));
}

test("片段规格：56 通道 × 4 统计量 = 224 维，版本固定", () => {
  const spec = validateSegmentSpec({ featureOrder: channels() });
  assert.equal(spec.dim, 224);
  assert.equal(SEGMENT_DIM, 224);
  assert.equal(SEGMENT_SPEC_VERSION, "v2-224");
  assert.deepEqual(segmentTensorShape(), [1, 224]);
});

test("片段向量：按通道优先、统计量次之拼装，顺序可复现", () => {
  const order = channels();
  const vector = buildSegmentVector(statsFor(order), { featureOrder: order });
  assert.equal(vector.length, 224);
  // 第一个通道的 4 个统计量在前
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + " vs " + expected);
  [0, 0.1, 0.2, 0.3].forEach((value, i) => close(vector[i], value));
  // 第二个通道紧接着
  [1, 1.1, 1.2, 1.3].forEach((value, i) => close(vector[4 + i], value));
});

test("片段规格：通道数不对/重复/未知统计量都直接报错", () => {
  assert.throws(() => validateSegmentSpec({ featureOrder: channels().slice(0, 55) }), /56/);
  assert.throws(() => validateSegmentSpec({ featureOrder: [...channels().slice(0, 55), "c0"] }), /重复/);
  assert.throws(
    () => validateSegmentSpec({ featureOrder: channels(), statsOrder: ["mean", "std", "max", "p99"] }),
    /未知统计量/,
  );
});

test("片段向量：缺通道或非有限值时不静默补零", () => {
  const order = channels();
  const stats = statsFor(order);
  delete stats[order[10]];
  assert.throws(() => buildSegmentVector(stats, { featureOrder: order }), /缺少通道/);

  const bad = statsFor(order);
  bad[order[0]] = { mean: Number.NaN, std: 0, max: 0, delta: 0 };
  assert.throws(() => buildSegmentVector(bad, { featureOrder: order }), /不是有限数值/);
});