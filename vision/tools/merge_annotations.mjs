/**
 * 合并两位标注者的 JSONL，算一致性并列出分歧。
 *
 *   node vision/tools/merge_annotations.mjs \
 *     --a labels-a.jsonl --b labels-b.jsonl \
 *     --merged labels-merged.jsonl --report agreement.json
 *
 * 规则：
 *   - 以 t_start_ms 对齐；只比较两边都非 null 的 0/1 字段；
 *   - 每个字段报 Cohen's κ（二分类）与一致率；
 *   - label 报一致率（不报 κ，类别多、样本少）；
 *   - 分歧行写入 merged 的 conflicts 字段，值为 {a,b}，由第三人裁定后手改。
 */
import { readFileSync, writeFileSync } from "node:fs";

const BINARY_FIELDS = ["presence", "gaze_on", "head_turn", "mouth_active", "smile", "brow"];

export function readJsonl(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => JSON.parse(line));
}

function cohenKappa(pairs) {
  // pairs: [[a,b], ...] 只含 0/1
  const n = pairs.length;
  if (!n) return null;
  let agree = 0; let a1 = 0; let b1 = 0;
  for (const [a, b] of pairs) {
    if (a === b) agree += 1;
    if (a === 1) a1 += 1;
    if (b === 1) b1 += 1;
  }
  const po = agree / n;
  const pe = (a1 / n) * (b1 / n) + (1 - a1 / n) * (1 - b1 / n);
  if (pe === 1) return po === 1 ? 1 : 0;
  return (po - pe) / (1 - pe);
}

export function mergeAnnotations(aRows, bRows) {
  const bByStart = new Map(bRows.map((row) => [row.t_start_ms, row]));
  const merged = [];
  const conflicts = [];
  const perField = Object.fromEntries(BINARY_FIELDS.map((field) => [field, []]));
  let labelPairs = 0;
  let labelAgree = 0;

  for (const a of aRows) {
    const b = bByStart.get(a.t_start_ms);
    if (!b) continue;
    const row = { ...a, conflicts: {} };
    for (const field of BINARY_FIELDS) {
      if (a[field] === null || b[field] === null) continue;
      perField[field].push([Number(a[field]), Number(b[field])]);
      if (Number(a[field]) !== Number(b[field])) row.conflicts[field] = { a: a[field], b: b[field] };
    }
    if (a.label && b.label && a.label !== "unknown" && b.label !== "unknown") {
      labelPairs += 1;
      if (a.label === b.label) labelAgree += 1;
      else row.conflicts.label = { a: a.label, b: b.label };
    }
    if (Object.keys(row.conflicts).length) conflicts.push(row);
    merged.push(row);
  }

  const agreement = {};
  for (const field of BINARY_FIELDS) {
    const pairs = perField[field];
    const n = pairs.length;
    const agree = pairs.filter(([x, y]) => x === y).length;
    agreement[field] = {
      n,
      agreeRate: n ? agree / n : null,
      kappa: cohenKappa(pairs),
    };
  }
  agreement.label = { n: labelPairs, agreeRate: labelPairs ? labelAgree / labelPairs : null };

  return { merged, conflicts, agreement, windows: merged.length };
}

if (process.argv[1] && process.argv[1].endsWith("merge_annotations.mjs")) {
  const args = process.argv.slice(2);
  const arg = (name) => {
    const index = args.indexOf(name);
    return index === -1 ? null : args[index + 1];
  };
  const aPath = arg("--a");
  const bPath = arg("--b");
  if (!aPath || !bPath) {
    console.error("用法: node vision/tools/merge_annotations.mjs --a labels-a.jsonl --b labels-b.jsonl [--merged out.jsonl] [--report agreement.json]");
    process.exit(2);
  }
  const result = mergeAnnotations(readJsonl(aPath), readJsonl(bPath));
  console.log(JSON.stringify(result.agreement, null, 2));
  const mergedPath = arg("--merged");
  if (mergedPath) writeFileSync(mergedPath, `${result.merged.map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
  const reportPath = arg("--report");
  if (reportPath) {
    writeFileSync(reportPath, `${JSON.stringify({ agreement: result.agreement, conflicts: result.conflicts.length }, null, 2)}\n`, "utf8");
  }
}