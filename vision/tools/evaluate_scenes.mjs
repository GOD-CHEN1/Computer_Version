/**
 * 场景级核对：给定“脚本已知的分段”与一段录像，统计每段内系统表现。
 *
 *   node vision/tools/evaluate_scenes.mjs \
 *     --recording rec.jsonl --scenes scenes.json --json out.json
 *
 * scenes.json（两种形态都接受）：
 *   [{"name":"rest","t_start_ms":0,"t_end_ms":60000,"expect":{"smile":0,"mouth":0,"head":0}}]
 *   {"recording":"...","scenes":[{...}]}   // 与入库证据 JSON（如 2026-12-17-scenes-b-result.json）同构
 * 其它结构直接报错并非零退出，避免静默输出 0 个场景。
 *
 * coverage 口径：按录像**实际帧间隔**（usable 帧相邻时间差的中位数）估算该段应有帧数
 * `expectedFrames = durationMs / frameIntervalMs`，`coverage = frames / expectedFrames`；
 * 不再假设固定帧率。帧数不足 2 帧时无法估计间隔，expectedFrames/coverage 为 null。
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

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 解析 scenes 文件内容：数组或 {scenes:[...]}；结构非法直接抛错。 */
export function parseScenes(input) {
  let data = input;
  if (typeof input === "string") {
    try {
      data = JSON.parse(input);
    } catch (error) {
      throw new Error(`scenes JSON 解析失败: ${error.message}`);
    }
  }
  let list;
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === "object" && Array.isArray(data.scenes)) list = data.scenes;
  else throw new Error("scenes 文件必须是场景数组，或包含 scenes 数组的对象（如 {recording, scenes}）");
  if (list.length === 0) throw new Error("scenes 列表为空");
  list.forEach((scene, index) => {
    if (!scene || typeof scene !== "object") throw new Error(`scenes[${index}] 不是对象`);
    if (typeof scene.name !== "string" || !scene.name) throw new Error(`scenes[${index}] 缺少 name`);
    if (!Number.isFinite(scene.t_start_ms) || !Number.isFinite(scene.t_end_ms)) {
      throw new Error(`scenes[${index}] (${scene.name}) 需要有限数值 t_start_ms / t_end_ms`);
    }
    if (scene.t_end_ms <= scene.t_start_ms) {
      throw new Error(`scenes[${index}] (${scene.name}) t_end_ms 必须大于 t_start_ms`);
    }
  });
  return list;
}

/** 录像实际帧间隔（usable 帧相邻正时间差的中位数，毫秒） */
export function frameIntervalMs(frames) {
  const times = frames
    .filter((frame) => frame?.values && typeof frame.t_ms === "number")
    .map((frame) => frame.t_ms)
    .sort((a, b) => a - b);
  const deltas = [];
  for (let i = 1; i < times.length; i += 1) {
    const delta = times[i] - times[i - 1];
    if (delta > 0) deltas.push(delta);
  }
  return median(deltas);
}

function inWindow(event, scene) {
  const at = event.start_ms ?? event.announce_ms ?? 0;
  return at >= scene.t_start_ms && at < scene.t_end_ms;
}

export function evaluateScenes(frames, scenes) {
  const usable = frames.filter((frame) => frame?.values && typeof frame.t_ms === "number");
  const metrics = computeMetrics(frames);
  const events = metrics.eventList ?? [];
  const intervalMs = frameIntervalMs(frames);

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
    const durationMs = scene.t_end_ms - scene.t_start_ms;
    const expectedFrames = intervalMs && intervalMs > 0 && durationMs > 0 ? durationMs / intervalMs : null;
    return {
      name: scene.name,
      t_start_ms: scene.t_start_ms,
      t_end_ms: scene.t_end_ms,
      frames: list.length,
      expectedFrames,
      frameIntervalMs: intervalMs,
      coverage: expectedFrames ? list.length / expectedFrames : null,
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
  let scenes;
  try {
    scenes = parseScenes(readFileSync(scenesPath, "utf8"));
  } catch (error) {
    console.error(`evaluate_scenes: ${error.message}`);
    process.exit(1);
  }
  const result = { recording, scenes: evaluateScenes(readJsonl(recording), scenes) };
  console.log(JSON.stringify(result, null, 2));
  const out = arg("--json");
  if (out) writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}