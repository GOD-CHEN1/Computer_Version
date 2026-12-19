import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { evaluateScenes, frameIntervalMs, parseScenes } from "../tools/evaluate_scenes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const tool = join(here, "..", "tools", "evaluate_scenes.mjs");
const recordingFixture = join(here, "fixtures", "replay-demo.jsonl");
const evidenceScenes = join(repoRoot, "members", "wangjie", "evidence", "2026-12-17-scenes-b-result.json");

function frame(t, patch = {}) {
  return {
    t_ms: t,
    quality: "good",
    values: {
      jawOpen: 0.03,
      mouthSmileLeft: 0.0,
      mouthSmileRight: 0.0,
      browInnerUp: 0.2,
      ...patch,
    },
  };
}

test("场景核对：静息段 jaw/smile 均值低，覆盖帧数正确", () => {
  const frames = Array.from({ length: 10 }, (_, i) => frame(i * 100));
  const [scene] = evaluateScenes(frames, [{ name: "rest", t_start_ms: 0, t_end_ms: 1000 }]);
  assert.equal(scene.frames, 10);
  assert.ok(scene.jawMean < 0.05);
  assert.ok(scene.smileMean < 0.01);
});

test("场景核对：微笑段 smile 均值高；转向段 yaw 均值高", () => {
  const frames = [
    ...Array.from({ length: 10 }, (_, i) => frame(i * 100, { mouthSmileLeft: 0.8, mouthSmileRight: 0.8 })),
    ...Array.from({ length: 10 }, (_, i) => frame(1000 + i * 100)),
  ];
  frames[15].head = { yaw: 12 };
  const [smile, turn] = evaluateScenes(frames, [
    { name: "smile", t_start_ms: 0, t_end_ms: 1000 },
    { name: "turn", t_start_ms: 1000, t_end_ms: 2000 },
  ]);
  assert.ok(smile.smileMean > 0.5);
  assert.ok(turn.yawMean > 1);
});

test("场景核对：只统计落在窗口内的帧", () => {
  const frames = [frame(0), frame(1000), frame(2000)];
  const [scene] = evaluateScenes(frames, [{ name: "one", t_start_ms: 0, t_end_ms: 1100 }]);
  assert.equal(scene.frames, 2);
});
test("场景核对：coverage 按实际帧间隔计算，不再写死固定 fps", () => {
  // 10 Hz 采样、场景 1 s：10 帧 / (1000/100) = 1.0（旧口径除以 11.5 会得到 0.87）
  const frames = Array.from({ length: 10 }, (_, i) => frame(i * 100));
  assert.equal(frameIntervalMs(frames), 100);
  const [scene] = evaluateScenes(frames, [{ name: "one", t_start_ms: 0, t_end_ms: 1000 }]);
  assert.equal(scene.frames, 10);
  assert.equal(scene.expectedFrames, 10);
  assert.equal(scene.coverage, 1);
});

test("场景核对：中间断帧会按时间戳间隔如实降低 coverage", () => {
  // 100 ms 间隔，但 400–700 ms 之间缺帧：8 帧 / 10 帧 = 0.8
  const times = [0, 100, 200, 300, 400, 700, 800, 900];
  const frames = times.map((t) => frame(t));
  assert.equal(frameIntervalMs(frames), 100);
  const [scene] = evaluateScenes(frames, [{ name: "gap", t_start_ms: 0, t_end_ms: 1000 }]);
  assert.equal(scene.frames, 8);
  assert.equal(scene.expectedFrames, 10);
  assert.equal(scene.coverage, 0.8);
  // 帧不足 2 帧时无法估计间隔，不做假覆盖率
  const [single] = evaluateScenes([frame(0)], [{ name: "one", t_start_ms: 0, t_end_ms: 1000 }]);
  assert.equal(single.coverage, null);
  assert.equal(single.expectedFrames, null);
});

test("parseScenes：接受数组与 {recording, scenes}，直接兼容入库证据 JSON（6 个场景）", () => {
  assert.equal(parseScenes([{ name: "a", t_start_ms: 0, t_end_ms: 10 }]).length, 1);
  assert.equal(parseScenes({ recording: "x", scenes: [{ name: "b", t_start_ms: 0, t_end_ms: 10 }] }).length, 1);
  const evidence = parseScenes(readFileSync(evidenceScenes, "utf8"));
  assert.equal(evidence.length, 6);
  assert.deepEqual(evidence.map((s) => s.name), [
    "rest-0-60", "talk-60-210", "smile-210-270", "turn-270-360", "brow-570-630", "end-690-750",
  ]);
  const rows = evaluateScenes(readFileSync(recordingFixture, "utf8").trim().split(/\r?\n/).map((line) => JSON.parse(line)), evidence);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map((row) => row.name), evidence.map((s) => s.name));
});

test("evaluate_scenes CLI：证据 JSON 作 --scenes 输出 6 场景；非法结构非零退出", () => {
  const ok = spawnSync(process.execPath, [tool, "--recording", recordingFixture, "--scenes", evidenceScenes], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  const parsed = JSON.parse(ok.stdout);
  assert.equal(parsed.scenes.length, 6);

  const dir = mkdtempSync(join(tmpdir(), "eval-scenes-"));
  try {
    const bad = join(dir, "bad.json");
    writeFileSync(bad, JSON.stringify({ recording: "x", foo: 1 }), "utf8");
    const fail = spawnSync(process.execPath, [tool, "--recording", recordingFixture, "--scenes", bad], { encoding: "utf8" });
    assert.notEqual(fail.status, 0);
    assert.match(fail.stderr, /scenes 文件必须/);

    const empty = join(dir, "empty.json");
    writeFileSync(empty, "[]", "utf8");
    const failEmpty = spawnSync(process.execPath, [tool, "--recording", recordingFixture, "--scenes", empty], { encoding: "utf8" });
    assert.notEqual(failEmpty.status, 0);
    assert.match(failEmpty.stderr, /scenes 列表为空/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
