/**
 * 三条件视觉回放（§11 表 12）：同一段输入，只改视觉。
 *
 *   node vision/tools/replay_conditions.mjs \
 *     --input vision/tests/fixtures/replay-demo.jsonl \
 *     --withdraw-at 4000 --json out.json
 *
 * 条件：
 *   off      关闭视觉（视觉侧不提供任何事件/摘要）
 *   normal   正常视觉
 *   withdraw 低质/撤回（withdrawAt 之后无脸，模拟关镜/遮挡）
 *
 * 输出每个条件的事件序列、时间、是否被采用与理由；不修改对话侧决策。
 */
import { readFileSync, writeFileSync } from "node:fs";

import { computeMetrics } from "../runtime/metrics.js";

export function readFrames(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => JSON.parse(line));
}

function summarizeCondition(name, frames) {
  const metrics = computeMetrics(frames);
  const events = (metrics.eventList ?? []).map((event) => ({
    kind: event.kind,
    state: event.state,
    start_ms: event.start_ms ?? null,
    end_ms: event.end_ms ?? null,
    at_ms: event.announce_ms ?? null,
  }));
  return {
    condition: name,
    frames: frames.length,
    events,
    eventCount: events.length,
    pass: metrics.pass,
    measured: metrics.measured,
    latency: {
      startP95: metrics.events?.startLatencySamples?.length
        ? percentile(metrics.events.startLatencySamples) : null,
      endP95: metrics.events?.endLatencySamples?.length
        ? percentile(metrics.events.endLatencySamples) : null,
    },
    flipsWorst2s: metrics.labels?.flipsWorst2s ?? null,
  };
}

function percentile(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.round((sorted.length - 1) * 0.95))];
}

/** 撤回条件：withdrawAt 之后移除人脸与 blendshape，quality=unavailable */
export function withdrawAfter(frames, withdrawAtMs) {
  return frames.map((frame) => {
    if (frame.type === "stop" || !(frame.t_ms >= withdrawAtMs)) return frame;
    return { t_ms: frame.t_ms, quality: "unavailable", brightness: frame.brightness ?? 0 };
  });
}

/** 视觉是否“被采用”：只有正常条件且事件与指标都可用才算 */
export function adoptionOf(condition, result) {
  if (condition === "off") return { adopted: false, reason: "vision_disabled" };
  if (condition === "withdraw") return { adopted: false, reason: "vision_withdrawn" };
  const ok = (result.events ?? []).length > 0 && result.pass?.latency === true;
  return ok
    ? { adopted: true, reason: "vision_available" }
    : { adopted: false, reason: "vision_unavailable" };
}

if (process.argv[1] && process.argv[1].endsWith("replay_conditions.mjs")) {
  const args = process.argv.slice(2);
  const arg = (name, fallback = null) => {
    const index = args.indexOf(name);
    return index === -1 ? fallback : args[index + 1];
  };
  const input = arg("--input");
  if (!input) {
    console.error("用法: node vision/tools/replay_conditions.mjs --input <frames.jsonl> [--withdraw-at 4000] [--json out.json]");
    process.exit(2);
  }
  const frames = readFrames(input);
  const withdrawAt = Number(arg("--withdraw-at", 4000));

  const conditions = {
    off: summarizeCondition("off", []),
    normal: summarizeCondition("normal", frames),
    withdraw: summarizeCondition("withdraw", withdrawAfter(frames, withdrawAt)),
  };
  for (const [name, result] of Object.entries(conditions)) {
    result.adoption = adoptionOf(name, result);
  }

  const report = { input, withdrawAt, conditions };
  console.log(JSON.stringify(report, null, 2));
  const out = arg("--json");
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}