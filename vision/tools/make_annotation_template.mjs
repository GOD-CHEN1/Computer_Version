/**
 * 生成人工标注模板（JSONL，一行一个时间窗）。
 *
 *   node vision/tools/make_annotation_template.mjs \
 *     --duration-ms 600000 --window 2000 --out labels-annotator-a.jsonl
 *
 * 字段全部先置 null（表示“未标”），标注者只填 0/1；label 填八类之一或 "unknown"。
 * 不要改 t_start_ms/t_end_ms，合并工具靠它对齐两位标注者。
 */
import { writeFileSync } from "node:fs";

export function buildTemplate({ durationMs, windowMs = 2000, startMs = 0 }) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error("durationMs 必须是正数");
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("windowMs 必须是正数");
  const rows = [];
  for (let t = startMs; t < startMs + durationMs; t += windowMs) {
    rows.push({
      t_start_ms: t,
      t_end_ms: Math.min(t + windowMs, startMs + durationMs),
      presence: null,
      gaze_on: null,
      head_turn: null,
      mouth_active: null,
      smile: null,
      brow: null,
      label: null,
      note: "",
    });
  }
  return rows;
}

if (process.argv[1] && process.argv[1].endsWith("make_annotation_template.mjs")) {
  const args = process.argv.slice(2);
  const arg = (name, fallback = null) => {
    const index = args.indexOf(name);
    return index === -1 ? fallback : args[index + 1];
  };
  const durationMs = Number(arg("--duration-ms"));
  const windowMs = Number(arg("--window", 2000));
  const out = arg("--out");
  if (!Number.isFinite(durationMs) || !out) {
    console.error("用法: node vision/tools/make_annotation_template.mjs --duration-ms 600000 [--window 2000] --out labels.jsonl");
    process.exit(2);
  }
  const rows = buildTemplate({ durationMs, windowMs });
  writeFileSync(out, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
  console.log(`wrote ${out} (${rows.length} windows @ ${windowMs} ms)`);
}