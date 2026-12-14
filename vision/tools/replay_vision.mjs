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

function fingerprint(metrics) {
  const payload = JSON.stringify({
    eventList: metrics.eventList,
    byKind: metrics.events?.byKind ?? {},
    pass: metrics.pass,
    labels: metrics.labels?.sequence ?? [],
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

export function replayOnce(frames) {
  const metrics = computeMetrics(frames);
  return {
    durationMs: metrics.durationMs,
    outputStates: metrics.outputStates,
    eventList: metrics.eventList,
    byKind: metrics.events?.byKind ?? {},
    pass: metrics.pass,
    flipsPer2s: metrics.labels?.flipsPer2s ?? null,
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
  return {
    ...first,
    deterministic,
    missingEvents: missing,
    failedChecks: passFlags,
    passed: deterministic && missing.length === 0 && passFlags.length === 0,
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

  const md = [
    `# 视觉事件回放（${input}）`,
    "",
    `- 时长：${result.durationMs} ms，输出状态：${result.outputStates}`,
    `- 事件：${Object.entries(result.byKind).map(([k, v]) => `${k}×${v}`).join("、")}`,
    `- pass：${JSON.stringify(result.pass)}`,
    `- 两次回放一致：${result.deterministic}（fingerprint ${result.fingerprint}）`,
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