import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

const SKIP_DIRS = new Set([
  ".git", "node_modules", ".venv", ".audit-tmp", ".audit-tools",
  "pytest-of-Winston", "deploy-pr53", "deploy-pr52", "__pycache__",
]);
const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".ico", ".pdf", ".docx", ".zip",
  ".wav", ".mp3", ".mp4", ".webm", ".onnx", ".bin", ".woff", ".woff2", ".ttf",
]);
// C0 控制字符会把关键字/命令吞掉（如 \x0crame.lk 原本是 frame.lk），除 \t \n \r 一律禁止
const ALLOWED = new Set([0x09, 0x0a, 0x0d]);

function scan(dir, hits) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      scan(join(dir, entry.name), hits);
      continue;
    }
    if (!entry.isFile()) continue;
    if (BINARY_EXT.has(extname(entry.name).toLowerCase())) continue;
    const file = join(dir, entry.name);
    if (statSync(file).size > 2 * 1024 * 1024) continue;
    const data = readFileSync(file);
    if (data.subarray(0, 4096).includes(0)) continue;
    let line = 1;
    for (const byte of data) {
      if (byte === 0x0a) { line += 1; continue; }
      if (byte < 0x20 && !ALLOWED.has(byte)) {
        hits.push(`${relative(root, file).replace(/\\/g, "/")}:${line} (0x${byte.toString(16).padStart(2, "0")})`);
      }
    }
  }
}

test("仓库文本文件不得含 C0 控制字符（除 \\t / \\n / \\r）", () => {
  const hits = [];
  scan(root, hits);
  assert.deepEqual(hits, [], `发现 C0 控制字符（会吞掉关键字）：\n${hits.join("\n")}`);
});
