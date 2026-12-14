/**
 * Chạy mọi file scripts/test_*.js (kiểm tra tĩnh, không cần trình duyệt) và báo kết quả chung.
 * Vài bộ test cũ chỉ in ra "[FAIL]" mà không trả mã lỗi, nên ở đây soát cả nội dung in ra.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const files = fs.readdirSync(__dirname).filter(f => /^test_.*\.js$/.test(f)).sort();
const failed = [];

for (const file of files) {
  const run = spawnSync(process.execPath, [path.join("scripts", file)], { cwd: ROOT, encoding: "utf8" });
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  const ok = run.status === 0 && !/\[FAIL\]|Assertion failed/.test(output);
  console.log(`${ok ? "✅" : "❌"} ${file}`);
  if (!ok) {
    failed.push(file);
    console.log(output.trim().split(/\r?\n/).slice(-40).map(line => `     ${line}`).join("\n"));
  }
}

console.log(failed.length ? `\n❌ ${failed.length}/${files.length} bộ test hỏng: ${failed.join(", ")}` : `\n✅ ${files.length}/${files.length} bộ test đạt`);
process.exit(failed.length ? 1 : 0);
