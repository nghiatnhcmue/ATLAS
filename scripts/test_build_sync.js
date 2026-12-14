/** Kiểm tra các file phải khớp nhau: 200.html, số phiên bản, CSS Tailwind đã build, file mà index.html trỏ tới. */
const assert = require("assert");
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
const html = read("index.html");

assert.strictEqual(read("200.html"), html, "200.html phải giống hệt index.html (chạy: cp index.html 200.html)");

const versions = new Set([...html.matchAll(/\.(?:js|css)\?v=([\d.]+)"/g)].map(m => m[1]));
assert.strictEqual(versions.size, 1, `index.html dùng nhiều số phiên bản: ${[...versions].join(", ")}`);
assert(html.includes(`>v${[...versions][0]}<`), "Số phiên bản hiện trên trang khác với ?v= của JS, CSS");

for (const [, url] of html.matchAll(/(?:src|href)="(\.\/[^"?#]+)/g)) {
  assert(fs.existsSync(path.join(ROOT, url)), `index.html trỏ tới file không có: ${url}`);
}

const cli = path.join(ROOT, "node_modules", "tailwindcss", "lib", "cli.js");
if (fs.existsSync(cli)) {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "geoatlas-")), "tailwind.css");
  const run = spawnSync(process.execPath, [cli, "-c", "tailwind.config.js", "-i", "css/tailwind-input.css", "-o", out, "--minify"], { cwd: ROOT, encoding: "utf8" });
  assert.strictEqual(run.status, 0, run.stderr);
  const fresh = fs.readFileSync(out, "utf8").replace(/\r\n/g, "\n").trim();
  fs.rmSync(path.dirname(out), { recursive: true, force: true });
  assert(fresh === read("css/tailwind.css").trim(), "css/tailwind.css đã cũ, chạy: npm run build:css");
} else {
  console.log("Bỏ qua kiểm tra css/tailwind.css vì chưa chạy npm ci");
}
console.log("OK: 200.html, số phiên bản, đường dẫn và css/tailwind.css đều khớp");
