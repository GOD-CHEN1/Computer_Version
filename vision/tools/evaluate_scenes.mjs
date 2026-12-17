/**
 * 场景级核对：给定“脚本已知的分段”与一段录像，统计每段内系统表现。
 *
 *   node vision/tools/evaluate_scenes.mjs \
 *     --recording rec.jsonl --scenes scenes.json --json out.json
 *
 * scenes.json：
 *   [{"name":"rest","t_start_ms":0,"t_end_ms":60000,"expect":{"smile":0,"mouth":0,"head":0}}]
 *
 * 注意：这是**场景级**核对（每段是否出现/不出现某类动作），不是逐窗准确率；
 * 逐窗准确率必须有人工逐窗标注（需要视频）。
 */
import { readFileSync, writeFileSync } from "node:fs";

import { computeMetrics } from "../runtime/metrics.js";

export function readJsonl(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => JSON.parse(line));
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function inWindow(event, scene) {
  const at = event.start_ms ?? event.announce_ms ?? 0;
  return at >= scene.t_start_ms && at < scene.t_end_ms;
}

export function evaluateScenes(frames, scenes) {
  const usable = frames.filter((frame) => frame?.values && typeof frame.t_ms === "number");
  const metrics = computeMetrics(frames);
  const events = metrics.eventList ?? [];

  return scenes.map((scene) => {
    const list = usable.filter((frame) => frame.t_ms >= scene.t_start_ms && frame.t_ms < scene.t_end_ms);
    const values = (key) => list.map((frame) => frame.values[key] ?? 0);
    const smile = list.map((frame) => (((frame.values.mouthSmileLeft ?? 0) + (frame.values.mouthSmileRight ?? 0)) / 2));
    const yaw = list.map((frame) => Math.abs((frame.head?.yaw ?? 0)));
    const counts = {};
    for (const event of events) {
      if (!inWindow(event, scene)) continue;
      if (event.state !== "start") continue;
      counts[event.kind] = (counts[event.kind] ?? 0) + 1;
    }
    return {
      name: scene.name,
      t_start_ms: scene.t_start_ms,
      t_end_ms: scene.t_end_ms,
      frames: list.length,
      coverage: scene.t_end_ms > scene.t_start_ms ? list.length / ((scene.t_end_ms - scene.t_start_ms) / 1000 * 11.5) : 0,
      jawMean: mean(values("jawOpen")),
      smileMean: mean(smile),
      browMean: mean(values("browInnerUp")),
      yawMean: mean(yaw),
      events: counts,
      expect: scene.expect ?? {},
    };
  });
}

if (process.argv[1] && process.argv[1].endsWith("evaluate_scenes.mjs")) {
  const args = process.argv.slice(2);
  const arg = (name) => {
    const index = args.indexOf(name);
    return index === -1 ? null : args[index + 1];
  };
  const recording = arg("--recording");
  const scenesPath = arg("--scenes");
  if (!recording || !scenesPath) {
    console.error("用法: node vision/tools/evaluate_scenes.mjs --recording rec.jsonl --scenes scenes.json [--json out.json]");
    process.exit(2);
  }
  const result = { recording, scenes: evaluateScenes(readJsonl(recording), readFileSync(scenesPath, "utf8").trim().startsWith("[") ? JSON.parse(readFileSync(scenesPath, "utf8")) : []) };
  console.log(JSON.stringify(result, null, 2));
  const out = arg("--json");
  if (out) writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}