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
