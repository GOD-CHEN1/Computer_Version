/**
 * 稀疏 LK 光流（运行时可跑版，纯 JS，无 OpenCV）。
 *
 * 目标（12-16 图解）：先用相邻灰度帧估计局部位移，再用参考点拟合整体相似变换，
 * 把“整张脸在动”扣掉，只保留嘴角/面颊相对面部的残差。
 *
 * 这里只做“能跑”的最小实现：
 *   - 金字塔 LK（默认 3 层，7×7 窗口，10 次迭代）；
 *   - forward-backward error 剔除跟丢点；
 *   - 参考点最小二乘拟合相似变换（平移/旋转/缩放）；
 *   - 嘴角/面颊残差按眼间距归一化。
 *
 * 依赖输入是灰度 Float32Array（0..255），由调用方从 ImageData 转换。
 * 不处理遮挡/大幅三维转头；这些情况由 valid=false 拒判，不硬给结果。
 */

export function toGray(imageData) {
  const { data } = imageData;
  const gray = new Float32Array(data.length / 4);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
    gray[j] = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return gray;
}

export function buildPyramid(gray, width, height, levels = 3) {
  const pyr = [{ data: gray, w: width, h: height }];
  for (let level = 1; level < levels; level += 1) {
    const prev = pyr[level - 1];
    const w = Math.max(1, Math.floor(prev.w / 2));
    const h = Math.max(1, Math.floor(prev.h / 2));
    const data = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const x0 = x * 2;
        const y0 = y * 2;
        const x1 = Math.min(prev.w - 1, x0 + 1);
        const y1 = Math.min(prev.h - 1, y0 + 1);
        data[y * w + x] = (prev.data[y0 * prev.w + x0] + prev.data[y0 * prev.w + x1]
          + prev.data[y1 * prev.w + x0] + prev.data[y1 * prev.w + x1]) / 4;
      }
    }
    pyr.push({ data, w, h });
  }
  return pyr;
}

function sample(pyr, x, y) {
  const { data, w, h } = pyr;
  if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return null;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * w + x0;
  const a = data[i];
  const b = data[i + 1];
  const c = data[i + w];
  const d = data[i + w + 1];
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

/** 单点 LK：从 prev 的金字塔起点 (x,y) 追到 next，返回 next 坐标或 null */
export function trackPoint(prevPyr, nextPyr, point, { win = 7, maxIter = 10, eps = 0.01 } = {}) {
  const top = prevPyr.length - 1;
  // ux/uy 是“next 相对 prev”的位移；每层在自己的尺度上迭代，结束后 ×2 上采样
  let ux = 0;
  let uy = 0;
  for (let level = top; level >= 0; level -= 1) {
    const scale = 2 ** level;
    const px = point.x / scale;
    const py = point.y / scale;
    const prev = prevPyr[level];
    const next = nextPyr[level];
    for (let iter = 0; iter < maxIter; iter += 1) {
      let a11 = 0; let a12 = 0; let a22 = 0; let b1 = 0; let b2 = 0;
      let used = 0;
      for (let dy = -win; dy <= win; dy += 1) {
        for (let dx = -win; dx <= win; dx += 1) {
          const x = px + dx;
          const y = py + dy;
          const gxR = sample(prev, x + 1, y);
          const gxL = sample(prev, x - 1, y);
          const gyD = sample(prev, x, y + 1);
          const gyU = sample(prev, x, y - 1);
          const cur = sample(prev, x, y);
          const nxt = sample(next, x + ux, y + uy);
          if (gxR == null || gxL == null || gyD == null || gyU == null || cur == null || nxt == null) continue;
          const ix = (gxR - gxL) / 2;
          const iy = (gyD - gyU) / 2;
          const it = nxt - cur;
          a11 += ix * ix;
          a12 += ix * iy;
          a22 += iy * iy;
          b1 += ix * it;
          b2 += iy * it;
          used += 1;
        }
      }
      if (used < 20) return null;
      const det = a11 * a22 - a12 * a12;
      if (Math.abs(det) < 1e-6) return null;
      const du = -(a22 * b1 - a12 * b2) / det;
      const dv = -(a11 * b2 - a12 * b1) / det;
      ux += Math.max(-2, Math.min(2, du));
      uy += Math.max(-2, Math.min(2, dv));
      if (Math.hypot(du, dv) < eps) break;
    }
    if (level > 0) {
      ux *= 2;
      uy *= 2;
    }
  }
  return { x: point.x + ux, y: point.y + uy };
}

/** 金字塔 + 前后向误差；返回 {ok, point, fbError} */
export function trackPointFB(prevPyr, nextPyr, point, options = {}) {
  const forward = trackPoint(prevPyr, nextPyr, point, options);
  if (!forward) return { ok: false, point: null, fbError: null };
  const back = trackPoint(nextPyr, prevPyr, forward, options);
  if (!back) return { ok: false, point: forward, fbError: null };
  const fbError = Math.hypot(back.x - point.x, back.y - point.y);
  const maxFb = options.maxFbError ?? 0.6;
  return { ok: fbError <= maxFb, point: forward, fbError };
}

/**
 * RANSAC 稳健相似变换：少量参考点跑偏（镜框、反光、眼睑）时排除外点。
 * 每次随机取 2 个点解相似变换，按重投影误差 < threshold 计内点，最后用内点重拟合。
 */
export function ransacSimilarity(src, dst, { threshold = 1.5, iterations = 80, minInliers = 4 } = {}) {
  const n = Math.min(src.length, dst.length);
  if (n < 2) return null;
  let best = null;
  let bestInliers = [];
  for (let iter = 0; iter < iterations; iter += 1) {
    const i = Math.floor(Math.random() * n);
    let j = Math.floor(Math.random() * n);
    if (i === j) j = (j + 1) % n;
    const transform = similarityFromPair(src[i], src[j], dst[i], dst[j]);
    if (!transform) continue;
    const inliers = [];
    for (let k = 0; k < n; k += 1) {
      const predicted = applySimilarity(transform, src[k]);
      if (Math.hypot(predicted.x - dst[k].x, predicted.y - dst[k].y) <= threshold) inliers.push(k);
    }
    if (inliers.length > bestInliers.length) {
      best = transform;
      bestInliers = inliers;
    }
  }
  if (!best || bestInliers.length < Math.min(minInliers, n)) {
    return estimateSimilarity(src, dst);
  }
  const refined = estimateSimilarity(
    bestInliers.map((index) => src[index]),
    bestInliers.map((index) => dst[index]),
  );
  return refined ? { ...refined, inliers: bestInliers.length } : best;
}

/** 两个点对解相似变换：src 向量旋转/缩放后对齐 dst 向量 */
export function similarityFromPair(p0, p1, q0, q1) {
  const sx = p1.x - p0.x;
  const sy = p1.y - p0.y;
  const qx = q1.x - q0.x;
  const qy = q1.y - q0.y;
  const den = sx * sx + sy * sy;
  if (den < 1e-6) return null;
  const a = (sx * qx + sy * qy) / den;
  const b = (sx * qy - sy * qx) / den;
  return { a, b, tx: q0.x - (a * p0.x - b * p0.y), ty: q0.y - (b * p0.x + a * p0.y) };
}

/** 2D 相似变换最小二乘：dst ≈ [a -b; b a] src + [tx,ty] */
export function estimateSimilarity(src, dst) {
  const n = Math.min(src.length, dst.length);
  if (n < 3) return null;
  let sx = 0; let sy = 0; let dx = 0; let dy = 0;
  for (let i = 0; i < n; i += 1) {
    sx += src[i].x; sy += src[i].y; dx += dst[i].x; dy += dst[i].y;
  }
  sx /= n; sy /= n; dx /= n; dy /= n;
  let numA = 0; let numB = 0; let den = 0;
  for (let i = 0; i < n; i += 1) {
    const px = src[i].x - sx;
    const py = src[i].y - sy;
    const qx = dst[i].x - dx;
    const qy = dst[i].y - dy;
    numA += px * qx + py * qy;
    numB += px * qy - py * qx;
    den += px * px + py * py;
  }
  if (den < 1e-6) return null;
  const a = numA / den;
  const b = numB / den;
  return { a, b, tx: dx - (a * sx - b * sy), ty: dy - (b * sx + a * sy) };
}

export function applySimilarity(transform, point) {
  return {
    x: transform.a * point.x - transform.b * point.y + transform.tx,
    y: transform.b * point.x + transform.a * point.y + transform.ty,
  };
}

const MOUTH = [61, 291, 13, 14];
const CHEEK = [50, 280, 205, 425];
const REFERENCE = [168, 6, 197, 33, 263];

/**
 * 一帧的 LK 残差。
 * @param {{gray:Float32Array,width:number,height:number,landmarks:Array}} input
 * @returns {{valid:boolean, mouth:number|null, cheek:number|null, refCount:number, tracked:number, reason:string|null}}
 */
export function computeFrameResiduals({
  prevGray, prevWidth, prevHeight, gray, width, height, landmarks,
  levels = 3, ransac = true, ransacThreshold = 1.5,
}) {
  if (!prevGray || !gray || !Array.isArray(landmarks) || landmarks.length === 0) {
    return { valid: false, mouth: null, cheek: null, refCount: 0, tracked: 0, reason: "no_input" };
  }
  if (prevWidth !== width || prevHeight !== height) {
    return { valid: false, mouth: null, cheek: null, refCount: 0, tracked: 0, reason: "size_changed" };
  }
  const index = [...new Set([...MOUTH, ...CHEEK, ...REFERENCE])];
  const points = index.map((id) => {
    const p = landmarks[id];
    return p && Number.isFinite(p.x) && Number.isFinite(p.y)
      ? { id, x: p.x * width, y: p.y * height }
      : null;
  });
  if (points.some((p) => p == null)) {
    return { valid: false, mouth: null, cheek: null, refCount: 0, tracked: 0, reason: "missing_landmark" };
  }
  const prevPyr = buildPyramid(prevGray, prevWidth, prevHeight, levels);
  const nextPyr = buildPyramid(gray, width, height, levels);
  const tracked = points.map((point) => ({ ...point, result: trackPointFB(prevPyr, nextPyr, point) }));

  const refValid = tracked.filter((p) => REFERENCE.includes(p.id) && p.result.ok);
  if (refValid.length < 4) {
    return { valid: false, mouth: null, cheek: null, refCount: refValid.length, tracked: 0, reason: "ref_points" };
  }
  const refSrc = refValid.map((p) => ({ x: p.x, y: p.y }));
  const refDst = refValid.map((p) => p.result.point);
  const transform = ransac
    ? ransacSimilarity(refSrc, refDst, { threshold: ransacThreshold })
    : estimateSimilarity(refSrc, refDst);
  if (!transform) {
    return { valid: false, mouth: null, cheek: null, refCount: refValid.length, tracked: 0, reason: "similarity" };
  }

  const eyeLeft = landmarks[33];
  const eyeRight = landmarks[263];
  const eyeSpan = eyeLeft && eyeRight
    ? Math.hypot((eyeLeft.x - eyeRight.x) * width, (eyeLeft.y - eyeRight.y) * height)
    : 0;
  if (!(eyeSpan > 1)) {
    return { valid: false, mouth: null, cheek: null, refCount: refValid.length, tracked: 0, reason: "eye_span" };
  }

  const residuals = (ids) => {
    const list = tracked.filter((p) => ids.includes(p.id) && p.result.ok);
    if (list.length === 0) return null;
    const dys = list.map((p) => {
      const predicted = applySimilarity(transform, { x: p.x, y: p.y });
      // 图像 y 向下；向上为正
      return -(p.result.point.y - predicted.y) / eyeSpan;
    });
    return dys.sort((a, b) => a - b)[Math.floor(dys.length / 2)];
  };

  const mouth = residuals(MOUTH);
  const cheek = residuals(CHEEK);
  return {
    valid: mouth != null || cheek != null,
    mouth,
    cheek,
    refCount: refValid.length,
    tracked: tracked.filter((p) => p.result.ok).length,
    reason: mouth == null && cheek == null ? "no_region_points" : null,
  };
}