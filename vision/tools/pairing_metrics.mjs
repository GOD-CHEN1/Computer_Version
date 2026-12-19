/**
 * 配对四列评估：提前 / 按时 / 超时 / 未接（互斥）。
 *
 *   node vision/tools/pairing_metrics.mjs --input turns.jsonl --window 300
 *
 * 输入一行一个“决策”：
 *   {"turn_id":"c1","type":"continuation","reference_ms":10000,"decision_ms":9700}
 *   - type: continuation（续说段）或 handoff（交棒段）
 *   - reference_ms: 该段“应该开口”的参考时刻（续说=停顿结束；交棒=对方说完）
 *   - decision_ms: 系统实际决策/开口时刻；null 表示未接
 *
 * 分母规则（文档 §04/§11）：
 *   - 抢话率只用 continuation 段作分母（early / continuation）；
 *   - 未接率只用 handoff 段作分母（miss / handoff）；
 *   - 四列互斥，一条决策只落一列。
 */
import { readFileSync } from "node:fs";

export const COLUMNS = ["early", "onTime", "late", "miss"];

export function classifyTurn(turn, { windowMs = 300 } = {}) {
  if (turn.decision_ms === null || turn.decision_ms === undefined) return "miss";
  const delta = turn.decision_ms - turn.reference_ms;
  if (delta < -windowMs) return "early";
  if (delta > windowMs) return "late";
  return "onTime";
}

export function summarizePairing(turns, { windowMs = 300 } = {}) {
  const counts = Object.fromEntries(COLUMNS.map((column) => [column, 0]));
  const byType = { continuation: {}, handoff: {} };
  for (const turn of turns) {
    const column = classifyTurn(turn, { windowMs });
    counts[column] += 1;
    const type = turn.type === "handoff" ? "handoff" : "continuation";
    byType[type][column] = (byType[type][column] ?? 0) + 1;
  }
  const continuation = turns.filter((turn) => turn.type !== "handoff").length;
  const handoff = turns.filter((turn) => turn.type === "handoff").length;
  return {
    windowMs,
    turns: turns.length,
    counts,
    byType,
    // 抢话率：分子分母都只用续说段（交棒段的提前不算抢话）
    interruptionRate: continuation ? (byType.continuation.early ?? 0) / continuation : null,
    // 未接率：只用交棒段
    missRate: handoff ? (byType.handoff.miss ?? 0) / handoff : null,
  };
}

export function readTurns(path) {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => JSON.parse(line));
}

if (process.argv[1] && process.argv[1].endsWith("pairing_metrics.mjs")) {
  const args = process.argv.slice(2);
  const arg = (name, fallback = null) => {
    const index = args.indexOf(name);
    return index === -1 ? fallback : args[index + 1];
  };
  const input = arg("--input");
  if (!input) {
    console.error("用法: node vision/tools/pairing_metrics.mjs --input turns.jsonl [--window 300]");
    process.exit(2);
  }
  const result = summarizePairing(readTurns(input), { windowMs: Number(arg("--window", 300)) });
  console.log(JSON.stringify(result, null, 2));
}