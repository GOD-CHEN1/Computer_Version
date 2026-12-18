import test from "node:test";
import assert from "node:assert/strict";

import {
  applySimilarity,
  buildPyramid,
  computeFrameResiduals,
  estimateSimilarity,
  trackPoint,
  trackPointFB,
} from "../runtime/emotion/lk.js";

const W = 160;
const H = 120;

function texture(width = W, height = H) {
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      gray[y * width + x] = 128 + 45 * Math.sin(x / 4.3) + 35 * Math.cos(y / 5.1) + 20 * Math.sin((x + y) / 7.3);
    }
  }
  return gray;
}

function shifted(gray, width, height, dx, dy) {
  const out = new Float32Array(width * height);
  const sample = (x, y) => {
    const x0 = Math.max(0, Math.min(width - 1, Math.floor(x)));
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(y)));
    return gray[y0 * width + x0];
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) out[y * width + x] = sample(x - dx, y - dy);
  }
  return out;
}

function landmarksWith(pixelDeltas) {
  const list = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const base = {
    168: [0.5, 0.45], 6: [0.5, 0.3], 197: [0.45, 0.55], 33: [0.4, 0.4], 263: [0.6, 0.4],
    61: [0.45, 0.65], 291: [0.55, 0.65], 13: [0.5, 0.62], 14: [0.5, 0.68],
    50: [0.38, 0.6], 280: [0.62, 0.6], 205: [0.42, 0.7], 425: [0.58, 0.7],
  };
  for (const [id, [x, y]] of Object.entries(base)) {
    const [dx, dy] = pixelDeltas[id] ?? [0, 0];
    list[Number(id)] = { x: x + dx / W, y: y + dy / H };
  }
  return list;
}

const ALL = [168, 6, 197, 33, 263, 61, 291, 13, 14, 50, 280, 205, 425];

test("LK：已知平移能被追回（±0.6 px）", () => {
  const prev = texture();
  const next = shifted(prev, W, H, 2, 3);
  const prevPyr = buildPyramid(prev, W, H, 1);
  const nextPyr = buildPyramid(next, W, H, 1);
  const result = trackPoint(prevPyr, nextPyr, { x: 80, y: 60 });
  assert.ok(result, "should track");
  assert.ok(Math.abs(result.x - 82) < 0.6, "x=" + result.x);
  assert.ok(Math.abs(result.y - 63) < 0.6, "y=" + result.y);
});

test("LK：前后向误差在正常平移下通过，平坦模板拒绝", () => {
  const prev = texture();
  const next = shifted(prev, W, H, 1, 2);
  const prevPyr = buildPyramid(prev, W, H, 1);
  const nextPyr = buildPyramid(next, W, H, 1);
  const ok = trackPointFB(prevPyr, nextPyr, { x: 70, y: 50 });
  assert.equal(ok.ok, true);
  assert.ok(ok.fbError < 0.6);

  const flatPyr = buildPyramid(new Float32Array(W * H), W, H, 1);
  assert.equal(trackPoint(flatPyr, prevPyr, { x: 70, y: 50 }), null);
});

test("相似变换：平移可被最小二乘还原", () => {
  const src = [{ x: 10, y: 10 }, { x: 50, y: 12 }, { x: 30, y: 45 }, { x: 70, y: 40 }];
  const dst = src.map((p) => ({ x: p.x + 3, y: p.y - 2 }));
  const transform = estimateSimilarity(src, dst);
  assert.ok(Math.abs(transform.a - 1) < 1e-6);
  assert.ok(Math.abs(transform.b) < 1e-6);
  const predicted = applySimilarity(transform, src[0]);
  assert.ok(Math.abs(predicted.x - dst[0].x) < 1e-6);
});

test("残差：整张脸平移时嘴角/面颊残差接近 0", () => {
  const prev = texture();
  const next = shifted(prev, W, H, 2, 3);
  const allShift = Object.fromEntries(ALL.map((id) => [id, [2, 3]]));
  const result = computeFrameResiduals({
    prevGray: prev, prevWidth: W, prevHeight: H,
    gray: next, width: W, height: H,
    landmarks: landmarksWith(allShift), levels: 1,
  });
  assert.equal(result.valid, true, result.reason);
  assert.ok(Math.abs(result.mouth) < 0.03, "mouth=" + result.mouth);
  assert.ok(Math.abs(result.cheek) < 0.03, "cheek=" + result.cheek);
});

test("残差：只有嘴角局部上移时，嘴角残差为正、面颊接近 0", () => {
  const prev = texture();
  const next = shifted(prev, W, H, 2, 3);
  // 让嘴角区域内容额外上移 4 px：out(y)=in(y+4)
  const warped = new Float32Array(next);
  for (let y = 70; y < 92; y += 1) {
    for (let x = 45; x < 115; x += 1) warped[y * W + x] = next[(y + 4) * W + x];
  }
  const allShift = Object.fromEntries(ALL.map((id) => [id, [2, 3]]));
  const result = computeFrameResiduals({
    prevGray: prev, prevWidth: W, prevHeight: H,
    gray: warped, width: W, height: H,
    landmarks: landmarksWith(allShift), levels: 1,
  });
  assert.equal(result.valid, true, result.reason);
  assert.ok(result.mouth > 0.01, "mouth=" + result.mouth);
  assert.ok(Math.abs(result.cheek) < 0.12, "cheek=" + result.cheek);
});