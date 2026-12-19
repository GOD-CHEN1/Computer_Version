import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { statRange, summarizeSamples, summarizeDir, toMarkdown } from "../tools/scene_summary.mjs";

const ROOT = join(fileURLToPath(new URL("../..", import.meta.url)));
const EVIDENCE = join(ROOT, "members", "wangjie", "evidence");

test("statRange: min/median/max 对奇数与偶数长度取中位", () => {
  assert.deepEqual(statRange([3, 1, 2]), { min: 1, median: 2, max: 3 });
  assert.deepEqual(statRange([4, 1, 3, 2]), { min: 1, median: 2.5, max: 4 });
  assert.equal(statRange([null, undefined, NaN]), null);
});

test("老构建没有 quality 字段时输出 null，不补 0", () => {
  const doc = {
    exported_at: "2026-12-17T08:16:56.000Z",
    samples: [
      { updated_at: 1000, presence_ratio: 0.95, mouth_active_ratio: 0.8, windows: { short: { presence_ratio: 0.9, mouth_active_ratio: 0.7 } }, gaze_on_ratio: 0 },
      { updated_at: 2000, presence_ratio: 0.9, mouth_active_ratio: 0.6, windows: { short: { presence_ratio: 0.85, mouth_active_ratio: 0.5 } }, gaze_on_ratio: 0, gaze_source: "blendshape" },
    ],
  };
  const row = summarizeSamples(doc);
  assert.equal(row.samples, 2);
  assert.equal(row.span_s, 1);
  assert.equal(row.quality, null);
  assert.deepEqual(row.gaze_sources, ["blendshape", "null"]);
  assert.equal(row.last.stale_age_s, null);
  const md = toMarkdown([{ file: "scene-2-talk.json", ...row }]);
  assert.match(md, /未导出/);
});

test("入库六场景 JSON 复算结果锁定（与 six-scenes.md / acceptance.md 一致）", () => {
  const rows = summarizeDir(EVIDENCE);
  const byName = Object.fromEntries(rows.map((row) => [row.file.replace(/^scene-\d+-/, "").replace(/\.json$/, ""), row]));

  // scene 1 静坐：60s min 0.950、2s min 0.947、unavailable max 0.050
  assert.equal(byName.rest.samples, 33);
  assert.equal(byName.rest.presence_60.min, 0.95);
  assert.equal(byName.rest.presence_2s.min, 0.947);
  assert.equal(byName.rest.quality.unavailable.max, 0.05);

  // scene 2 说话：老构建无 quality；嘴动 60s 中位 0.811
  assert.equal(byName.talk.quality, null);
  assert.equal(byName.talk.mouth_60.median, 0.811);
  assert.equal(byName.talk.presence_60.min, 0.952);

  // scene 3 转头：60s min 0.649、2s min 0.348；low max 0.359；unavailable max 0.351
  assert.equal(byName.turn.presence_60.min, 0.649);
  assert.equal(byName.turn.presence_2s.min, 0.348);
  assert.equal(byName.turn.quality.low.max, 0.359);
  assert.equal(byName.turn.quality.unavailable.max, 0.351);

  // scene 4 离屏：老构建无 quality；前 32 样本在场景文件内另测
  assert.equal(byName.away.quality, null);

  // scene 5 遮挡：unavailable 中位 0.365 / max 0.765；low 全 0；presence_at 停更 13.362 s
  assert.equal(byName.occlud.quality.unavailable.median, 0.365);
  assert.equal(byName.occlud.quality.unavailable.max, 0.761);
  assert.equal(byName.occlud.quality.low.max, 0);
  assert.equal(byName.occlud.last.stale_age_s, 13.362);

  // scene 6 关镜：末样本 presence=0、stale=true、stale_age 1.633 s
  assert.equal(byName.close.last.presence_60, 0);
  assert.equal(byName.close.last.presence_stale, true);
  assert.equal(byName.close.last.stale_age_s, 1.633);
  assert.equal(byName.close.quality.unavailable.max, 0.05);

  // 六场景 Gaze 均不可用：gaze_on_ratio 全 0
  for (const row of rows) assert.equal(row.gaze_on_ratio.max, 0);
});

test("CLI --md 输出数值与文档行一致，空目录退出码非 0", () => {
  const out = execFileSync(process.execPath, [join(ROOT, "vision", "tools", "scene_summary.mjs"), "--dir", EVIDENCE, "--md"], { encoding: "utf8" });
  assert.match(out, /\| turn \| 30 \/ 15\.908 s \| 0\.649 \/ 1\.000 \/ 1\.000 \| 0\.348 \/ 1\.000 \/ 1\.000 \| 0\.202 \|/);
  assert.match(out, /\| close \| 10 \/ 5\.645 s \| .* 0\.000 \/ 0\.714 · true \(1\.633 s\) \|/);

  const empty = mkdtempSync(join(tmpdir(), "scene-summary-"));
  try {
    assert.throws(() => execFileSync(process.execPath, [join(ROOT, "vision", "tools", "scene_summary.mjs"), "--dir", empty], { encoding: "utf8", stdio: "pipe" }));
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
