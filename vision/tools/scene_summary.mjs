/**
 * 六场景摘要复算：从 demo 导出的 scene-*.json 计算 min / median / max 与 2 s 窗摘要。
 *
 *   node vision/tools/scene_summary.mjs --dir members/wangjie/evidence
 *   node vision/tools/scene_summary.mjs --dir members/wangjie/evidence --json out.json
 *
 * 口径：
 *   - 每个样本的 `presence_ratio` / `mouth_active_ratio` 是 60 s 窗口比；
 *     `windows.short.*` 是 2 s 窗口比；
 *   - 跨样本取 min / median / max（median 对偶数长度取中间两数均值）；
 *   - 老构建导出没有 `quality` 分布字段时输出 null，不补 0；
 *   - `stale_age_s = (updated_at - presence_at) / 1000`，表示 presence_at 停更多久；
 *   - 所有数字只来自入库 JSON（样本摘要，不含画面/关键点/52 维原值）。
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function round3(value) {
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null;
}

export function statRange(values) {
  const nums = values.filter((value) => Number.isFinite(value));
  if (!nums.length) return null;
  return {
    min: round3(Math.min(...nums)),
    median: round3(median(nums)),
    max: round3(Math.max(...nums)),
  };
}

export function summarizeSamples(doc) {
  const samples = Array.isArray(doc?.samples) ? doc.samples : [];
  const first = samples[0] ?? null;
  const last = samples.at(-1) ?? null;
  const pick = (fn) => samples.map(fn);
  const quality = samples.some((s) => s && s.quality && typeof s.quality === "object");
  const lastShort = last?.windows?.short ?? {};
  const sources = [...new Set(samples.map((s) => s?.gaze_source ?? null).map((v) => (v === null ? "null" : String(v))))].sort();
  return {
    exported_at: doc?.exported_at ?? null,
    samples: samples.length,
    span_s: first && last && Number.isFinite(first.updated_at) && Number.isFinite(last.updated_at)
      ? round3((last.updated_at - first.updated_at) / 1000)
      : null,
    presence_60: statRange(pick((s) => s?.presence_ratio)),
    presence_2s: statRange(pick((s) => s?.windows?.short?.presence_ratio)),
    mouth_60: statRange(pick((s) => s?.mouth_active_ratio)),
    mouth_2s: statRange(pick((s) => s?.windows?.short?.mouth_active_ratio)),
    quality: quality
      ? {
          good: statRange(pick((s) => s?.quality?.good_ratio)),
          low: statRange(pick((s) => s?.quality?.low_ratio)),
          unavailable: statRange(pick((s) => s?.quality?.unavailable_ratio)),
        }
      : null,
    gaze_on_ratio: statRange(pick((s) => s?.gaze_on_ratio)),
    gaze_sources: sources,
    last: last
      ? {
          presence_60: round3(last.presence_ratio),
          presence_2s: round3(lastShort.presence_ratio),
          mouth_60: round3(last.mouth_active_ratio),
          presence_stale: last.presence_stale === true,
          stale_age_s: Number.isFinite(last.updated_at) && Number.isFinite(last.presence_at)
            ? round3((last.updated_at - last.presence_at) / 1000)
            : null,
        }
      : null,
  };
}

export function summarizeDir(dir) {
  const files = readdirSync(dir)
    .filter((name) => /^scene-\d+-.*\.json$/.test(name))
    .sort();
  const out = [];
  for (const file of files) {
    const doc = JSON.parse(readFileSync(join(dir, file), "utf8"));
    out.push({ file, ...summarizeSamples(doc) });
  }
  return out;
}

/** Markdown 表（文档直接粘贴，保证与 JSON 一致） */
export function toMarkdown(rows) {
  const fmt = (range) => (range ? `${range.min.toFixed(3)} / ${range.median.toFixed(3)} / ${range.max.toFixed(3)}` : "—");
  const lines = [
    "| 场景文件 | 样本/跨度 | 在场 60s min/中位/max | 在场 2s min/中位/max | 嘴动 60s 中位 | 质量 good/low/unavail 中位 | 末样本 60s/2s · stale |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const row of rows) {
    const q = row.quality
      ? `${row.quality.good.median.toFixed(3)} / ${row.quality.low.median.toFixed(3)} / ${row.quality.unavailable.median.toFixed(3)}`
      : "未导出";
    const name = row.file.replace(/^scene-\d+-/, "").replace(/\.json$/, "");
    const stale = row.last ? `${row.last.presence_60.toFixed(3)} / ${row.last.presence_2s.toFixed(3)} · ${row.last.presence_stale ? "true" : "false"} (${row.last.stale_age_s} s)` : "—";
    lines.push(`| ${name} | ${row.samples} / ${row.span_s} s | ${fmt(row.presence_60)} | ${fmt(row.presence_2s)} | ${row.mouth_60.median.toFixed(3)} | ${q} | ${stale} |`);
  }
  return lines.join("\n");
}

if (process.argv[1] && process.argv[1].endsWith("scene_summary.mjs")) {
  const args = process.argv.slice(2);
  const idx = args.indexOf("--dir");
  const dir = idx === -1 ? join(process.cwd(), "members", "wangjie", "evidence") : args[idx + 1];
  const rows = summarizeDir(dir);
  if (!rows.length) { console.error(`scene_summary: ${dir} 下没有 scene-*.json`); process.exit(1); }
  const jsonIdx = args.indexOf("--json");
  if (jsonIdx !== -1) writeFileSync(args[jsonIdx + 1], `${JSON.stringify(rows, null, 2)}\n`, "utf8");
  if (args.includes("--md")) console.log(toMarkdown(rows));
  else console.log(JSON.stringify(rows, null, 2));
}
