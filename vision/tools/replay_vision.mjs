/**
 * 视觉事件回放台（验收用）：读一段帧序列 → 跑真实流水线 → 输出事件序列、指标与指纹。
 *
 *   node vision/tools/replay_vision.mjs --input vision/tests/fixtures/replay-demo.jsonl
 *   node vision/tools/replay_vision.mjs --input ... --json members/wangjie/evidence/replay-events.json
 *
 * 判定（全部满足才 exit 0）：
 *   - metrics.pass 的 latency / flips / zero / stop 全为 true；
 *   - 必需事件齐全（smile_onset、brow_flash、blink 的 start/end）；
 *   - 同一输入回放两次，事件序列与指纹完全一致（可复现）。
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { computeMetrics } from "../runtime/metrics.js";

const here = dirname(fileURLToPath(import.meta.url));

export function readFrames(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => JSON.parse(line));
}

const REQUIRED = [
  "smile_onset:start",
  "smile_onset:end",
  "brow_flash:start",
  "brow_flash:end",
  "blink:start",
  "blink:end",
];

function percentileOf(values) {
  if (!values || !values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.round((sorted.length - 1) * 0.95))];
}

function fingerprint(metrics) {
  const payload = JSON.stringify({
    eventList: metrics.eventList,
    byKind: metrics.events?.byKind ?? {},
    pass: metrics.pass,
    labels: metrics.labels?.sequence ?? [],
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

/** 当前 git HEAD（拿不到时返回 null，不阻断回放） */
export function currentCommit() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: dirname(fileURLToPath(import.meta.url)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() || null;
  } catch {
    return null;
  }
}

export function replayOnce(frames) {
  const metrics = computeMetrics(frames);
  return {
    durationMs: metrics.durationMs,
    outputStates: metrics.outputStates,
    eventList: metrics.eventList,
    byKind: metrics.events?.byKind ?? {},
    pass: metrics.pass,
    measured: metrics.measured ?? {},
    latency: {
      all: { p50: metrics.events?.latencyP50Ms ?? null, p95: metrics.events?.latencyP95Ms ?? null, n: (metrics.events?.latencySamples ?? []).length },
      start: { p50: percentileOf(metrics.events?.startLatencySamples), p95: percentileOf(metrics.events?.startLatencySamples), n: (metrics.events?.startLatencySamples ?? []).length },
      end: { p50: percentileOf(metrics.events?.endLatencySamples), p95: percentileOf(metrics.events?.endLatencySamples), n: (metrics.events?.endLatencySamples ?? []).length },
    },
    flipsPer2s: metrics.labels?.flipsPer2s ?? null,
    flipsWorst2s: metrics.labels?.flipsWorst2s ?? null,
    labelSequence: metrics.labels?.sequence ?? [],
    baselineFrames: metrics.baselineFrames,
    fingerprint: fingerprint(metrics),
  };
}

export function replayTwice(frames) {
  const first = replayOnce(frames);
  const second = replayOnce(frames);
  const deterministic = first.fingerprint === second.fingerprint;
  const missing = REQUIRED.filter((key) => !(key in first.byKind));
  // pass 里可能有非布尔说明字段（如 zeroBasis），只把明确的 false 当失败
  const passFlags = Object.entries(first.pass ?? {}).filter(([, ok]) => ok === false).map(([key]) => key);
  const untested = Object.entries(first.measured ?? {}).filter(([, ok]) => ok !== true).map(([key]) => key);
  return {
    ...first,
    deterministic,
    missingEvents: missing,
    failedChecks: passFlags,
    untested,
    passed: deterministic && missing.length === 0 && passFlags.length === 0 && untested.length === 0,
  };
}

if (process.argv[1] && process.argv[1].endsWith("replay_vision.mjs")) {
  const args = process.argv.slice(2);
  const inputIndex = args.indexOf("--input");
  const jsonIndex = args.indexOf("--json");
  if (inputIndex === -1) {
    console.error("用法: node vision/tools/replay_vision.mjs --input <frames.jsonl> [--json out.json]");
    process.exit(2);
  }
  const input = args[inputIndex + 1];
  const result = replayTwice(readFrames(input));
  result.input = input;
  result.generatedAt = new Date().toISOString();
  result.commit = currentCommit();

  const md = [
    `# 视觉事件回放（${input}）`,
    "",
    `- 时长：${result.durationMs} ms，输出状态：${result.outputStates}`,
    `- 事件：${Object.entries(result.byKind).map(([k, v]) => `${k}×${v}`).join("、")}`,
    `- pass：${JSON.stringify(result.pass)}`,
    `- 未测项：${result.untested.length ? result.untested.join("、") : "无"}`,
    `- 延迟：开始 P95 ${result.latency.start.p95 ?? "—"} ms（n=${result.latency.start.n}）`
      + ` / 结束 P95 ${result.latency.end.p95 ?? "—"} ms（n=${result.latency.end.n}）`
      + ` / 合并 P95 ${result.latency.all.p95 ?? "—"} ms`,
    `- 标签翻转：平均 ${result.flipsPer2s ?? "—"} 次/2s · 最差滚动 2s ${result.flipsWorst2s ?? "—"} 次`,
    `- 两次回放一致：${result.deterministic}（fingerprint ${result.fingerprint}）`,
    `- 生成：${result.generatedAt} · commit ${result.commit ?? "—"}`,
    `- 缺失必需事件：${result.missingEvents.length ? result.missingEvents.join("、") : "无"}`,
    `- 未通过项：${result.failedChecks.length ? result.failedChecks.join("、") : "无"}`,
    `- 结论：${result.passed ? "PASS" : "FAIL"}`,
  ].join("\n");

  console.log(md);
  if (jsonIndex !== -1) {
    const out = args[jsonIndex + 1];
    writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    console.log(`\n已写入 ${out}`);
  }
  process.exit(result.passed ? 0 : 1);
}