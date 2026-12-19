import test from "node:test";
import assert from "node:assert/strict";

import { classifyTurn, summarizePairing } from "../tools/pairing_metrics.mjs";

const turn = (patch) => ({ turn_id: "t", type: "continuation", reference_ms: 10000, decision_ms: 10000, ...patch });

test("四列分类：提前/按时/超时/未接互斥", () => {
  assert.equal(classifyTurn(turn({ decision_ms: 9600 })), "early");
  assert.equal(classifyTurn(turn({ decision_ms: 9700 })), "onTime");
  assert.equal(classifyTurn(turn({ decision_ms: 10300 })), "onTime");
  assert.equal(classifyTurn(turn({ decision_ms: 10400 })), "late");
  assert.equal(classifyTurn(turn({ decision_ms: null })), "miss");
});

test("分母规则：抢话率只用续说段，未接率只用交棒段", () => {
  const turns = [
    turn({ turn_id: "c1", type: "continuation", decision_ms: 9000 }),   // early
    turn({ turn_id: "c2", type: "continuation", decision_ms: 10000 }),  // onTime
    turn({ turn_id: "c3", type: "continuation", decision_ms: null }),   // miss（计入四列，但抢话率分母不含）
    turn({ turn_id: "h1", type: "handoff", decision_ms: null }),        // miss
    turn({ turn_id: "h2", type: "handoff", decision_ms: 10500 }),       // late
  ];
  const result = summarizePairing(turns);
  assert.equal(result.counts.early, 1);
  assert.equal(result.counts.onTime, 1);
  assert.equal(result.counts.late, 1);
  assert.equal(result.counts.miss, 2);
  assert.equal(result.interruptionRate, 1 / 3);
  assert.equal(result.missRate, 1 / 2);
});

test("抢话率分子只算续说段的提前，不被交棒段提前污染（回归 #52 工具 S1）", () => {
  // A：2 个续说（1 提前）+ 2 个交棒（1 提前）→ 1/2，而不是 2/4 或 >1
  const a = summarizePairing([
    turn({ turn_id: "c1", type: "continuation", decision_ms: 9000 }),  // early
    turn({ turn_id: "c2", type: "continuation", decision_ms: 10000 }), // onTime
    turn({ turn_id: "h1", type: "handoff", decision_ms: 9000 }),       // early（交棒）
    turn({ turn_id: "h2", type: "handoff", decision_ms: 10000 }),      // onTime
  ]);
  assert.equal(a.byType.handoff.early, 1);
  assert.equal(a.interruptionRate, 1 / 2);

  // B：续说全按时，交棒多次提前 → 抢话率必须是 0，不能超过 1
  const b = summarizePairing([
    turn({ turn_id: "c1", type: "continuation", decision_ms: 10000 }),
    turn({ turn_id: "h1", type: "handoff", decision_ms: 8000 }),
    turn({ turn_id: "h2", type: "handoff", decision_ms: 8500 }),
  ]);
  assert.equal(b.interruptionRate, 0);
  assert.ok(b.interruptionRate <= 1);
});

test("没有续说段时抢话率为 null（不是 0，也没有分母）", () => {
  const result = summarizePairing([turn({ turn_id: "h1", type: "handoff", decision_ms: 9000 })]);
  assert.equal(result.interruptionRate, null);
});
