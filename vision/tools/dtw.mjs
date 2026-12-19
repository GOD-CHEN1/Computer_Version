/**
 * 动态时间规整（DTW），只用于**离线**比较两条动作曲线。
 *
 * 为什么离线：DTW 需要看到完整序列才能给出全局对齐；实时决策不能使用
 * “未来峰值/完整句”，只能用前缀或固定滞后窗口。这里提供纯函数，供解读
 * 与实验脚本使用，不进入浏览器运行时。
 */

/** 两条序列的 DTW 距离（绝对差代价；默认除以 n + m 归一化，不是按实际对齐步数） */
export function dtwDistance(a, b, { band = Infinity, normalize = true } = {}) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || b.length === 0) return null;
  const n = a.length;
  const m = b.length;
  const width = Math.max(Math.abs(n - m), Number.isFinite(band) ? band : Math.max(n, m));
  const inf = Infinity;
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(inf));
  dp[0][0] = 0;
  for (let i = 1; i <= n; i += 1) {
    const lo = Math.max(1, i - width);
    const hi = Math.min(m, i + width);
    for (let j = lo; j <= hi; j += 1) {
      const cost = Math.abs(a[i - 1] - b[j - 1]);
      dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  let distance = dp[n][m];
  if (!Number.isFinite(distance)) return null;
  if (normalize) distance /= n + m;
  return distance;
}

/** 返回对齐路径（0 基索引），便于画图；找不到返回 null */
export function dtwPath(a, b, { band = Infinity } = {}) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || b.length === 0) return null;
  const n = a.length;
  const m = b.length;
  const width = Math.max(Math.abs(n - m), Number.isFinite(band) ? band : Math.max(n, m));
  const inf = Infinity;
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(inf));
  dp[0][0] = 0;
  for (let i = 1; i <= n; i += 1) {
    const lo = Math.max(1, i - width);
    const hi = Math.min(m, i + width);
    for (let j = lo; j <= hi; j += 1) {
      const cost = Math.abs(a[i - 1] - b[j - 1]);
      dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  if (!Number.isFinite(dp[n][m])) return null;
  const path = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    path.push([i - 1, j - 1]);
    const diag = dp[i - 1][j - 1];
    const up = dp[i - 1][j];
    const left = dp[i][j - 1];
    if (diag <= up && diag <= left) { i -= 1; j -= 1; }
    else if (up <= left) i -= 1;
    else j -= 1;
  }
  return path.reverse();
}