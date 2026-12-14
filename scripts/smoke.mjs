/**
 * SMOKE TEST BẰNG TRÌNH DUYỆT THẬT (puppeteer-core + Chrome có sẵn trên máy)
 *
 *   npm run test:smoke                  chạy toàn bộ, tự mở máy chủ tĩnh
 *   node scripts/smoke.mjs --only=tab   chỉ chạy các mục có chữ "tab"
 *   node scripts/smoke.mjs --ocr        chạy thêm OCR thật (cần mạng, chậm)
 *
 * Biến môi trường: CHROME_PATH (đường dẫn Chrome), SMOKE_URL (kiểm tra một địa chỉ có sẵn).
 * Không gọi máy chủ Google: mọi request Gemini đều bị chặn và trả lời giả.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const args = process.argv.slice(2);
const only = (args.find(a => a.startsWith("--only=")) || "").slice(7).toLowerCase();
const withRealOcr = args.includes("--ocr");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".geojson": "application/json; charset=utf-8",
  ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json"
};

async function startServer() {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = normalize(join(ROOT, path === "/" ? "index.html" : path));
    try {
      if (file !== ROOT && !file.startsWith(ROOT + sep)) throw new Error("outside");
      if (!(await stat(file)).isFile()) throw new Error("not a file");
      res.writeHead(200, { "Content-Type": MIME[extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(await readFile(file));
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("404");
    }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ].filter(Boolean);
  const found = candidates.find(existsSync);
  if (!found) throw new Error("Không tìm thấy Chrome. Đặt biến CHROME_PATH trỏ tới file chạy Chrome.");
  return found;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const server = process.env.SMOKE_URL ? null : await startServer();
const BASE = process.env.SMOKE_URL || server.url;
const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-first-run"]
});

let results = [];

/** Mở trang mới trong một phiên riêng (localStorage trống), ghi lại lỗi và request. */
async function openPage({ width = 1440, height = 900, storage = {}, gemini = "Trả lời thử" } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height });
  const log = { errors: [], gemini: [], requests: [] };
  page.on("pageerror", e => log.errors.push(String(e.message || e)));
  await page.setRequestInterception(true);
  page.on("request", req => {
    const url = req.url();
    log.requests.push(url);
    if (url.includes("generativelanguage.googleapis.com")) {
      const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
      if (req.method() === "OPTIONS") return req.respond({ status: 204, headers });
      log.gemini.push({ url, headers: req.headers() });
      return req.respond({
        status: 200, contentType: "application/json", headers,
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text: gemini }] } }] })
      });
    }
    // Nền bản đồ và font không ảnh hưởng tới các phép kiểm tra: chặn để chạy nhanh, không phụ thuộc mạng.
    if (/basemaps|tile|arcgisonline|openstreetmap|fonts\.g(oogleapis|static)/.test(url)) return req.abort();
    return req.continue();
  });
  await page.evaluateOnNewDocument(s => {
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, storage);
  await page.goto(BASE, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.AtlasEngine?.getMap?.() && window.ChartTrainer && window.GeoSmartAssistant, { timeout: 30000 });
  await sleep(900);
  return { page, log, close: () => ctx.close() };
}

async function check(name, opts, fn) {
  if (only && !name.toLowerCase().includes(only)) return;
  let env;
  try {
    env = await openPage(opts);
    const note = await fn(env.page, env.log);
    results.push({ name, ok: true });
    console.log(`  ✅ ${name}${note ? ` (${note})` : ""}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  ❌ ${name}\n       ${String(e.message || e).split("\n")[0]}`);
  } finally {
    await env?.close().catch(() => {});
  }
}

const clickTab = (page, id) => page.evaluate(t => document.querySelector(`[data-tab-target="${t}"]`).click(), id);
const visible = (page, id) => page.evaluate(i => { const e = document.getElementById(i); return !!e && e.offsetParent !== null; }, id);

console.log(`\n🌐 Smoke test: ${BASE}\n`);

// ─── Khung trang ────────────────────────────────────────────────────────────

await check("tab: cả 4 phân hệ hiện đủ ở mọi cỡ màn hình", {}, async page => {
  const bad = [];
  for (const w of [320, 360, 390, 768, 1023, 1024, 1280, 1366, 1440, 1536, 1600, 1760, 1920]) {
    await page.setViewport({ width: w, height: w < 768 ? 800 : 900 });
    await sleep(120);
    const r = await page.evaluate(() => [...document.querySelectorAll("[data-tab-target]")].map(b => {
      const { left, right, top, bottom } = b.getBoundingClientRect();
      const y = (top + bottom) / 2;
      const hit = x => { const e = document.elementFromPoint(x, y); return !!e && b.contains(e); };
      return hit(left + 5) && hit((left + right) / 2) && hit(right - 5);
    }));
    if (!r.every(Boolean)) bad.push(`${w}px: ${r.map(v => v ? "đủ" : "che").join("/")}`);
  }
  assert(!bad.length, bad.join("; "));
});

await check("tab: không tràn ngang trên điện thoại", {}, async page => {
  const bad = [];
  for (const w of [360, 390]) {
    await page.setViewport({ width: w, height: 800 });
    for (const id of ["mode-atlas", "mode-charts", "mode-calc", "mode-exam"]) {
      await clickTab(page, id);
      await sleep(250);
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      if (sw > w) bad.push(`${id} ở ${w}px rộng ${sw}px`);
    }
  }
  assert(!bad.length, bad.join("; "));
});

await check("tab: mở cả 4 phân hệ không có lỗi JavaScript", {}, async (page, log) => {
  for (const id of ["mode-charts", "mode-calc", "mode-exam", "mode-atlas"]) {
    await clickTab(page, id);
    await sleep(350);
    assert(await visible(page, id), `${id} không hiện`);
  }
  assert(!log.errors.length, log.errors.slice(0, 3).join(" | "));
});

// ─── Bản đồ ─────────────────────────────────────────────────────────────────

const LAYER_COUNTS = { topography: 61, climate: 59, agriculture: 62, minerals_power: 87, industrial: 34, transportation: 22 };

/** Đếm ký hiệu và đường, vùng đang có trên bản đồ (không kể nhóm lớp, ảnh nền, lớp vẽ SVG). */
const countFeatures = page => page.evaluate(() => {
  let n = 0;
  AtlasEngine.getMap().eachLayer(l => { if (!l.getLayers && (l instanceof L.Marker || l instanceof L.Path)) n++; });
  return n;
});

await check("bản đồ: số đối tượng mỗi lớp không đổi", {}, async page => {
  const got = {};
  const base = await countFeatures(page);
  for (const name of Object.keys(LAYER_COUNTS)) {
    await page.evaluate(n => AtlasEngine.toggleLayer(n, true), name);
    await sleep(900);
    got[name] = (await countFeatures(page)) - base;
    await page.evaluate(n => AtlasEngine.toggleLayer(n, false), name);
    await sleep(250);
  }
  assert(same(got, LAYER_COUNTS), `nhận ${JSON.stringify(got)}`);
});

await check("bản đồ: bật rồi tắt lớp thật nhanh không để sót ký hiệu", {}, async page => {
  const base = await countFeatures(page);
  await page.evaluate(names => {
    for (const n of names) { AtlasEngine.toggleLayer(n, true); AtlasEngine.toggleLayer(n, false); }
  }, Object.keys(LAYER_COUNTS));
  await sleep(2500);
  const left = (await countFeatures(page)) - base;
  assert(left === 0, `còn sót ${left} đối tượng`);
});

await check("bản đồ: ô tìm tỉnh hiện mã HTML dạng chữ", {}, async page => {
  await page.evaluate(() => AtlasEngine.searchAndFlyTo('<img src=x onerror="window.__xss=1">'));
  await sleep(500);
  assert(!(await page.evaluate(() => window.__xss)), "mã HTML trong ô tìm kiếm đã chạy");
});

// ─── Atlat giấy ─────────────────────────────────────────────────────────────

await check("atlat: tiêu đề các trang quét đúng với bản in", {}, async page => {
  const want = { 6: "vũ trụ", 9: "biến đổi khí hậu", 21: "lâm nghiệp", 22: "công nghiệp chung", 23: "một số ngành công nghiệp" };
  const opts = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#atlat-book-page-select option")].map(o => [o.value, o.textContent.toLowerCase()])));
  const bad = Object.entries(want).filter(([p, t]) => !(opts[p] || "").includes(t)).map(([p]) => `trang ${p}: "${(opts[p] || "không có").trim()}"`);
  assert(!bad.length, bad.join("; "));
});

await check("atlat: trang chưa có bản quét không hiện ảnh của trang khác", {}, async page => {
  await page.evaluate(() => { AtlasEngine.setAtlasViewMode("book"); AtlasEngine.selectAtlatBookPage(8); });
  await sleep(900);
  await page.evaluate(() => AtlasEngine.selectAtlatBookPage(11));
  await sleep(900);
  const r = await page.evaluate(() => ({
    select: document.getElementById("atlat-book-page-select").value,
    img: [...document.querySelectorAll("#mode-atlas img")].filter(i => i.offsetParent && /page_\d+/.test(i.src)).map(i => i.src.match(/page_(\d+)/)[1]),
    title: (document.getElementById("atlat-book-page-title") || {}).textContent || "",
    toast: (document.getElementById("geoatlas-app-toast") || {}).textContent || ""
  }));
  assert(/chưa có bản quét/i.test(r.toast), `không báo thiếu bản quét: ${JSON.stringify(r)}`);
  assert(!/trang 11/i.test(r.title), `tiêu đề ghi "${r.title}" trong khi ảnh là trang ${r.img}`);
});

await check("atlat: phím mũi tên không lật trang khi đang ở phân hệ khác", {}, async page => {
  await page.evaluate(() => { AtlasEngine.setAtlasViewMode("book"); AtlasEngine.selectAtlatBookPage(8); });
  await sleep(900);
  await clickTab(page, "mode-calc");
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("ArrowRight");
  await sleep(900);
  const v = await page.evaluate(() => document.getElementById("atlat-book-page-select").value);
  assert(v === "8", `trang nhảy sang ${v}`);
});

// ─── Biểu đồ: phân tích bảng và quét ảnh ────────────────────────────────────

const OCR_TEXT = `Câu 1. Cho bảng số liệu:
Năm 2015 2018 2021 2024
Nông, lâm, thủy sản (%) 17,0 15,5 13,2 11,8
Công nghiệp và xây dựng (%) 36,7 37,2 38,1 37,6
Dịch vụ (%) 46,3 47,3 48,7 50,6
Theo bảng số liệu, để thể hiện sự chuyển dịch cơ cấu GDP nước ta, dạng biểu đồ nào sau đây thích hợp nhất?`;

/** Tải một ảnh lên ô quét; Tesseract được thay bằng `fake` (chuỗi trả về hoặc "error"). */
async function uploadImage(page, fake) {
  await clickTab(page, "mode-charts");
  await page.evaluate(async f => {
    if (f !== null) {
      const recognize = async () => { if (f === "error") throw new Error("OCR hỏng"); return { data: { text: f } }; };
      const stub = { createWorker: async () => ({ setParameters: async () => {}, recognize, terminate: async () => {} }) };
      Object.defineProperty(window, "Tesseract", { configurable: true, get: () => stub, set: () => {} });
    }
    ChartTrainer.setTab("custom");
    const c = document.createElement("canvas");
    c.width = 400; c.height = 200;
    c.getContext("2d").fillStyle = "#fff";
    c.getContext("2d").fillRect(0, 0, 400, 200);
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    ChartTrainer.handleUploadedImage(new File([blob], "de.png", { type: "image/png" }));
  }, fake);
  await sleep(1500);
  return readCustom(page);
}

const readCustom = page => page.evaluate(() => ({
  prompt: document.getElementById("custom-table-prompt")?.value || "",
  data: document.getElementById("custom-table-data")?.value || "",
  result: (document.getElementById("custom-analysis-result")?.textContent || "").replace(/\s+/g, " ").trim(),
  status: (document.getElementById("ocr-status-badge")?.textContent || "").trim(),
  toast: document.getElementById("geoatlas-app-toast")?.textContent || ""
}));

await check("quét ảnh: đọc được chữ thì có đề bài, bảng và kết quả", {}, async page => {
  const r = await uploadImage(page, OCR_TEXT);
  assert(/chuyển dịch cơ cấu/.test(r.prompt), "ô đề bài rỗng");
  assert(/2015/.test(r.data), "ô bảng số liệu rỗng");
  assert(/MIỀN/i.test(r.result), `kết quả: "${r.result.slice(0, 80)}"`);
});

for (const [label, fake] of [["ảnh trắng", ""], ["OCR lỗi", "error"]]) {
  await check(`quét ảnh: ${label} thì báo lỗi, không bịa số liệu`, {}, async page => {
    const r = await uploadImage(page, fake);
    assert(!r.data && !r.result, `vẫn điền số liệu: "${(r.data || r.result).slice(0, 60)}"`);
    assert(/không đọc được|chưa đọc được/i.test(r.status + r.toast), `thông báo: "${r.status}" / "${r.toast}"`);
  });
}

await check("quét ảnh: 4 đề mẫu ra đúng dạng biểu đồ", {}, async page => {
  await clickTab(page, "mode-charts");
  const want = { 1: /MIỀN/, 2: /ĐƯỜNG/, 3: /TRÒN/, 4: /KẾT HỢP/ };
  for (const [id, re] of Object.entries(want)) {
    await page.evaluate(i => ChartTrainer.loadExamImagePreset(Number(i)), id);
    await sleep(250);
    const r = await readCustom(page);
    assert(re.test(r.result), `đề ${id}: "${r.result.slice(0, 80)}"`);
  }
});

if (withRealOcr) {
  await check("quét ảnh: OCR thật đọc được ảnh đề mẫu", {}, async page => {
    await clickTab(page, "mode-charts");
    await page.evaluate(async () => {
      ChartTrainer.setTab("custom");
      const url = ChartTrainer.generateExamTableCanvasImage({
        id: 1, title: "Cơ cấu GDP",
        prompt: "Theo bảng số liệu, để thể hiện sự chuyển dịch cơ cấu GDP nước ta giai đoạn 2015 - 2024, dạng biểu đồ nào sau đây thích hợp nhất?",
        text: "Năm\t2015\t2018\t2021\t2024\nNông nghiệp (%)\t17.0\t15.5\t13.2\t11.8\nCông nghiệp (%)\t36.7\t37.2\t38.1\t37.6\nDịch vụ (%)\t46.3\t47.3\t48.7\t50.6"
      });
      const blob = await (await fetch(url)).blob();
      ChartTrainer.handleUploadedImage(new File([blob], "de.png", { type: "image/png" }));
    });
    let r;
    for (let i = 0; i < 90; i++) {
      await sleep(1000);
      r = await readCustom(page);
      if (r.result || /không đọc được|chưa đọc được/i.test(r.status)) break;
    }
    assert(/MIỀN/i.test(r.result), JSON.stringify(r).slice(0, 300));
    return `bảng đọc được: ${r.data.split("\n").length} dòng`;
  });
}

// ─── Trợ lí ─────────────────────────────────────────────────────────────────

for (const from of ["mode-charts", "mode-calc", "sách"]) {
  await check(`trợ lí: "Bay tới" từ ${from} chuyển đúng chỗ và bật lớp`, {}, async (page, log) => {
    if (from === "sách") await page.evaluate(() => AtlasEngine.setAtlasViewMode("book"));
    else await clickTab(page, from);
    await sleep(500);
    await page.evaluate(() => {
      const g = GeoSmartAssistant.analyzeQuery("thủy điện Hòa Bình").geoEntities[0];
      window.__g = g;
      GeoSmartAssistant.flyToGeo(g.lat, g.lng, g.name, g.layerKey);
    });
    await sleep(3200);
    const r = await page.evaluate(() => {
      const c = AtlasEngine.getMap().getCenter();
      return { tab: !document.getElementById("mode-atlas").classList.contains("hidden"), mode: AtlasEngine.getAtlasViewMode(),
        near: Math.abs(c.lat - __g.lat) < 0.2 && Math.abs(c.lng - __g.lng) < 0.2, layer: AtlasEngine.isLayerActive?.(__g.layerKey) };
    });
    assert(!log.errors.length, log.errors[0]);
    assert(r.tab && r.mode === "gis" && r.near && r.layer, JSON.stringify(r));
  });
}

await check("trợ lí: \"Lật trang\" từ máy tính mở đúng trang Atlat", {}, async page => {
  await clickTab(page, "mode-calc");
  await page.evaluate(() => GeoSmartAssistant.flipToAtlatPage(13));
  await sleep(1400);
  const r = await page.evaluate(() => ({ tab: !document.getElementById("mode-atlas").classList.contains("hidden"), mode: AtlasEngine.getAtlasViewMode(), page: document.getElementById("atlat-book-page-select").value }));
  assert(same(r, { tab: true, mode: "book", page: "13" }), JSON.stringify(r));
});

await check("trợ lí: câu hỏi và câu trả lời mẫu không còn ký hiệu thô", {}, async page => {
  const bad = [];
  for (const q of ["quy mô và cơ cấu từ năm 2018 đến 2024", "thể hiện tốc độ tăng trưởng lúa qua 4 năm", "tại sao Tây Nguyên trồng cà phê"]) {
    await page.evaluate(s => GeoSmartAssistant.openModal(s), q);
    await sleep(500);
    const t = await page.evaluate(() => {
      const c = document.getElementById("assistant-results-container").cloneNode(true);
      c.querySelectorAll(".katex").forEach(e => e.remove());
      return c.textContent;
    });
    const raw = t.match(/\*\*|###|\$[^$]+\$|\\(rightarrow|frac|times|le|ge)\b/);
    if (raw) bad.push(`"${q}": ${raw[0].slice(0, 30)}`);
  }
  await page.evaluate(() => GeoSmartAssistant.triggerTableHelper());
  if (/\*\*|###/.test(await page.evaluate(() => document.getElementById("assistant-results-container").textContent))) bad.push("hướng dẫn nhận xét");
  assert(!bad.length, bad.join("; "));
});

await check("trợ lí: Esc đóng hộp kể cả khi không đứng ở ô nhập", {}, async page => {
  await page.evaluate(() => GeoSmartAssistant.openModal("bôxit"));
  await sleep(200);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("Escape");
  await sleep(100);
  assert(await page.evaluate(() => document.getElementById("smart-assistant-modal").classList.contains("hidden")), "hộp vẫn mở");
});

await check("trợ lí: thông báo nổi trên hộp trợ lí", {}, async page => {
  await page.evaluate(() => { GeoSmartAssistant.openModal("bôxit"); showAppToast("Kiểm tra"); });
  await sleep(200);
  const on = await page.evaluate(() => {
    const t = document.getElementById("geoatlas-app-toast"), r = t.getBoundingClientRect();
    return t.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  assert(on, "thông báo bị che");
});

const GEMINI = { geoatlas_ai_mode: "gemini", geoatlas_gemini_key: "KHOA-GIA", geoatlas_gemini_model: "gemini-1.5-flash" };

await check("gemini: gõ không gửi request, Enter mới gửi đúng một lần", { storage: GEMINI }, async (page, log) => {
  await page.evaluate(() => GeoSmartAssistant.openModal());
  await sleep(200);
  await page.type("#assistant-modal-input", "vì sao mưa nhiều");
  await sleep(400);
  assert(log.gemini.length === 0, `đã gửi ${log.gemini.length} request khi đang gõ`);
  await page.keyboard.press("Enter");
  await sleep(500);
  assert(log.gemini.length === 1, `Enter gửi ${log.gemini.length} request`);
  const { url, headers } = log.gemini[0];
  assert(!url.includes("KHOA-GIA"), "khóa API nằm trong URL");
  assert(headers["x-goog-api-key"] === "KHOA-GIA", "thiếu khóa trong header");
  assert(!/gemini-(1\.5|2\.5)-/.test(url), `model cũ: ${url}`);
});

await check("gemini: mã HTML trong câu trả lời và câu hỏi hiện dạng chữ", { storage: GEMINI, gemini: '**Đậm** <img src=x onerror="window.__xss=1"> $\\rightarrow$ [x](javascript:window.__xss=1)' }, async page => {
  await page.evaluate(() => GeoSmartAssistant.openModal());
  await page.evaluate(() => GeoSmartAssistant.askDeepAI('<img src=x onerror="window.__xss=2">'));
  await sleep(600);
  const r = await page.evaluate(() => {
    const c = document.getElementById("assistant-results-container");
    return { xss: window.__xss, img: c.querySelectorAll("img").length, js: c.querySelectorAll('a[href^="javascript"]').length, bold: !!c.querySelector("strong"), text: c.textContent.includes("<img") };
  });
  assert(!r.xss && !r.img && !r.js, `mã đã chạy: ${JSON.stringify(r)}`);
  assert(r.bold && r.text, JSON.stringify(r));
  await page.evaluate(() => { GeoSmartAssistant.setAIMode("offline"); GeoSmartAssistant.handleSearch('zzz <img src=x onerror="window.__xss=3">'); });
  await sleep(400);
  assert(!(await page.evaluate(() => window.__xss)), "mã HTML trong câu hỏi đã chạy");
});

// ─── Máy tính ───────────────────────────────────────────────────────────────

await check("máy tính: mọi công thức tính được và dùng dấu phẩy thập phân", {}, async (page, log) => {
  await clickTab(page, "mode-calc");
  const ids = await page.evaluate(() => [...document.querySelectorAll("#calc-formula-select option")].map(o => o.value).filter(Boolean));
  assert(ids.length >= 5, `chỉ có ${ids.length} công thức`);
  const bad = [];
  for (const id of ids) {
    await page.evaluate(i => { const s = document.getElementById("calc-formula-select"); s.value = i; s.dispatchEvent(new Event("change", { bubbles: true })); GeoCalculator.selectFormula(i); GeoCalculator.calculate?.(); }, id);
    await sleep(120);
    const t = await page.evaluate(() => document.getElementById("calc-result-display")?.textContent.replace(/\s+/g, " ").trim() || "");
    if (!/\d/.test(t) || /NaN|undefined|Infinity/.test(t)) bad.push(`${id}: "${t.slice(0, 40)}"`);
    else if (/\d\.\d{1,2}(?!\d)/.test(t)) bad.push(`${id}: dấu chấm thập phân "${t.slice(0, 40)}"`);
  }
  assert(!bad.length, bad.join("; "));
  assert(!log.errors.length, log.errors[0]);
  return `${ids.length} công thức`;
});

// ─── Nền tảng ───────────────────────────────────────────────────────────────

await check("nền tảng: không tải thư viện từ CDN, không tải ảnh đang ẩn", {}, async (page, log) => {
  const cdn = [...new Set(log.requests.filter(u => /unpkg|jsdelivr|cdnjs|tailwindcss\.com|counterapi/.test(u)).map(u => new URL(u).host))];
  assert(!cdn.length, `còn gọi ${cdn.join(", ")}`);
  const scans = log.requests.filter(u => /atlat_pages\/page_\d+\.jpg/.test(u));
  assert(!scans.length, `tải sẵn ${scans.length} ảnh Atlat`);
});

await check("nền tảng: ô nhập có nhãn, nút có tên, trang có tiêu đề chính", {}, async page => {
  const r = await page.evaluate(() => {
    const named = e => !!(e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || e.title || e.labels?.length);
    return {
      inputs: [...document.querySelectorAll("input:not([type=hidden]),select,textarea")].filter(e => !named(e)).map(e => e.id || e.name || e.outerHTML.slice(0, 60)),
      buttons: [...document.querySelectorAll("button")].filter(b => !b.textContent.trim() && !named(b)).map(b => b.id || b.outerHTML.slice(0, 60)),
      h1: document.querySelectorAll("h1").length
    };
  });
  assert(!r.inputs.length, `thiếu nhãn: ${r.inputs.join(", ")}`);
  assert(!r.buttons.length, `nút không tên: ${r.buttons.join(", ")}`);
  assert(r.h1 === 1, `${r.h1} thẻ h1`);
});

await check("nền tảng: không còn chữ hiển thị dưới 11px", {}, async page => {
  const bad = new Map();
  for (const id of ["mode-atlas", "mode-charts", "mode-calc"]) {
    await clickTab(page, id);
    await sleep(300);
    for (const s of await page.evaluate(() => {
      const out = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const e = w.currentNode.parentElement;
        if (!w.currentNode.data.trim() || !e.offsetParent || e.closest(".katex, .leaflet-container, svg, script, style")) continue;
        const px = parseFloat(getComputedStyle(e).fontSize);
        if (px < 11) out.push(`${px}px "${w.currentNode.data.trim().slice(0, 24)}"`);
      }
      return out;
    })) bad.set(s, id);
  }
  assert(!bad.size, `${bad.size} đoạn, ví dụ ${[...bad.keys()].slice(0, 3).join(", ")}`);
});

// ─── Kiểm thử bổ sung (chống tái phát các lỗi đã sửa) ───────────────────────

await check("biểu đồ: 30/30 bài không hiện [object Object], thanh ngang & nhiều hình tròn đúng", {}, async page => {
  await clickTab(page, "mode-charts");
  await sleep(250);
  const exercises = await page.evaluate(() => window.ATLAT_DATA?.chart_exercises || []);
  assert(exercises.length === 30, `kỳ vọng 30 bài, thực tế ${exercises.length}`);
  const bad = [];
  for (let i = 0; i < exercises.length; i++) {
    const q = exercises[i];
    if (i > 0) await page.evaluate(() => document.querySelector('#trainer-nav-arrows button[title="Câu kế tiếp"]')?.click());
    await sleep(60);
    if (q.type !== "true_false" && q.optimal_chart) {
      const btnKey = /^bar_(single|grouped|horizontal)$/.test(q.optimal_chart) ? "bar" : q.optimal_chart;
      await page.evaluate(k => ChartTrainer.selectChartType(k), btnKey);
      await sleep(60);
    }
    const text = await page.evaluate(() => document.getElementById("chart-control-panel")?.textContent || "");
    if (text.includes("[object Object]")) bad.push(`${q.id}: [object Object]`);
    if (q.id === "ATLAT_CHART_08") {
      const yType = await page.evaluate(() => echarts.getInstanceByDom(document.getElementById("chart-visual-canvas"))?.getOption()?.yAxis?.[0]?.type);
      assert(yType === "category", `ATLAT_CHART_08 phải vẽ thanh ngang, thực tế ${yType}`);
    }
    if (q.id === "DOCX_CHART_03") {
      await page.evaluate(() => ChartTrainer.selectChartType("pie"));
      await sleep(60);
      const centers = await page.evaluate(() => echarts.getInstanceByDom(document.getElementById("chart-visual-canvas"))?.getOption()?.series?.map(s => String(s.center)));
      assert(new Set(centers).size === centers.length, `hình tròn đè nhau: ${centers.join(" | ")}`);
    }
  }
  assert(!bad.length, bad.join("; "));
  await page.evaluate(() => ChartTrainer.setTab("guide"));
  await sleep(100);
  const guideText = await page.evaluate(() => document.getElementById("chart-guide-view")?.textContent || "");
  assert(!guideText.includes("$\\rightarrow$"), "cẩm nang còn LaTeX thô");
  await page.evaluate(() => {
    ChartTrainer.setTab("custom");
    ChartTrainer.loadExamImagePreset(1);
    ChartTrainer.clearCustomTable();
    ChartTrainer.syncTheme();
  });
  await sleep(100);
  const seriesCount = await page.evaluate(() => echarts.getInstanceByDom(document.getElementById("chart-visual-canvas"))?.getOption()?.series?.length || 0);
  assert(seriesCount === 0, `đổi theme sau khi xoá bảng tự nhập lại vẽ đè bài cũ (${seriesCount} series)`);
});

await check("máy tính: 0 lỗi KaTeX, đúng đơn vị GRDP, Bắc Ninh 744, múi giờ hoạt động", {}, async page => {
  await clickTab(page, "mode-calc");
  const ids = await page.evaluate(() => [...document.querySelectorAll("#calc-formula-select option")].map(o => o.value).filter(Boolean));
  for (const id of ids) {
    await page.evaluate(i => GeoCalculator.selectFormula(i), id);
    await sleep(80);
    const errCount = await page.evaluate(() => document.querySelectorAll("#mode-calc .katex-error").length);
    assert(errCount === 0, `${id} có ${errCount} lỗi KaTeX`);
  }
  const checkCalc = await page.evaluate(() => {
    GeoCalculator.selectFormula("density");
    document.querySelectorAll("#calc-table-display tbody tr")[3]?.click();
    const bnRes = document.getElementById("calc-result-display")?.textContent || "";

    GeoCalculator.selectFormula("per_capita");
    const grdpRow = [...document.querySelectorAll("#calc-table-display tbody tr")].find(tr => tr.textContent.includes("GRDP - Cả nước"));
    grdpRow?.click();
    const grdpRes = document.getElementById("calc-result-display")?.textContent || "";

    GeoCalculator.selectFormula("map_scale_timezone");
    const londonRow = [...document.querySelectorAll("#calc-table-display tbody tr")].find(tr => tr.textContent.includes("Luân Đôn"));
    londonRow?.click();
    const tzRes = document.getElementById("calc-result-display")?.textContent || "";

    return {
      bnRes,
      grdpRes,
      tzRes,
      parsedCommaDot: GeoCalculator.parseVNNumber("1,234.5")
    };
  });
  assert(checkCalc.bnRes.includes("744"), `Bắc Ninh sai: ${checkCalc.bnRes}`);
  assert(checkCalc.grdpRes.includes("USD/người/năm"), `GRDP sai đơn vị: ${checkCalc.grdpRes}`);
  assert(checkCalc.tzRes.includes("05h00"), `múi giờ Luân Đôn sai: ${checkCalc.tzRes}`);
  assert(checkCalc.parsedCommaDot === 1234.5, `parseVNNumber('1,234.5') = ${checkCalc.parsedCommaDot}`);
});

await check("trợ lí & bản đồ: Quick Tag #2, Sơn La boundary, toggleLayer, nhãn núi, tìm sân bay", {}, async page => {
  await clickTab(page, "mode-atlas");
  const assistRes = await page.evaluate(() => {
    const q2 = GeoSmartAssistant.analyzeQuery("quy mô và cơ cấu từ năm 2018 đến 2024");
    const truongSon = GeoSmartAssistant.analyzeQuery("dãy Trường Sơn là ranh giới khí hậu");
    return {
      q2Type: q2?.chart?.type,
      q2Calc: q2?.chart?.calcFormulaId,
      falseSonLa: (truongSon?.geoEntities || []).some(g => g.id === "son_la_hydro")
    };
  });
  assert(assistRes.q2Type === "bar_stacked", `Quick Tag #2 ra ${assistRes.q2Type}`);
  assert(assistRes.q2Calc === "structure_share", `calcFormulaId ra ${assistRes.q2Calc}`);
  assert(assistRes.falseSonLa === false, "khớp nhầm Sơn La");

  await page.evaluate(() => AtlasEngine.toggleLayer("provinces", false));
  await sleep(100);
  assert((await page.evaluate(() => document.getElementById("layer-chk-provinces")?.checked)) === false, "tắt lớp 1 không bỏ tick checkbox");
  await page.evaluate(() => AtlasEngine.toggleLayer("provinces", true));
  await sleep(100);
  assert((await page.evaluate(() => document.getElementById("layer-chk-provinces")?.checked)) === true, "bật lớp 1 không tick checkbox");

  await page.evaluate(() => AtlasEngine.toggleLayer("topography", true));
  await sleep(300);
  const mountainLabels = await page.evaluate(() => document.querySelectorAll(".carto-mountain-label").length);
  assert(mountainLabels > 0, `nhãn dãy núi = ${mountainLabels}`);

  await page.evaluate(() => AtlasEngine.searchAndFlyTo("Nội Bài"));
  await sleep(300);
  const cardText = await page.evaluate(() => document.getElementById("atlas-info-card")?.textContent || "");
  assert(cardText.includes("Nội Bài"), `tìm Nội Bài thất bại: ${cardText.slice(0, 80)}`);
});

await check("tiến độ: ghi nhận học tập, hiển thị modal và giữ sau khi tải lại", {}, async page => {
  await clickTab(page, "mode-charts");
  await sleep(200);
  await page.evaluate(() => {
    GeoProgress.recordChartAttempt("DOCX_CHART_01", true, "stacked_area", "Cơ cấu");
    GeoProgress.recordCalcRun("density");
    GeoProgress.recordProvinceView("Lâm Đồng");
  });
  await page.evaluate(() => GeoProgress.openModal());
  await sleep(200);
  const modalBody = await page.evaluate(() => document.getElementById("progress-modal-body")?.textContent || "");
  assert(modalBody.includes("1/30") && modalBody.includes("1/10"), `modal tiến độ thiếu số liệu: ${modalBody.slice(0, 120)}`);
  await page.evaluate(() => GeoProgress.closeModal());

  // Kiểm tra giữ nguyên sau reload (tắt evaluateOnNewDocument bằng chính localStorage của context)
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.GeoProgress && window.AtlasEngine?.getMap?.(), { timeout: 25000 });
  const after = await page.evaluate(() => GeoProgress.getSummary());
  assert(after.chartSolved >= 1 && after.calcUsed >= 1 && after.provincesViewed >= 1, `mất tiến độ sau reload: ${JSON.stringify(after)}`);
});

await check("thi thử: mở đề 28 câu, khóa trợ lí khi bật Không Atlat, chấm điểm thang 10", {}, async page => {
  await clickTab(page, "mode-exam");
  await sleep(400);
  await page.evaluate(() => GeoExam.startExam("standard"));
  await sleep(500);

  const running = await page.evaluate(() => ({
    state: GeoExam.getState(),
    strict: GeoExam.isStrictExamRunning(),
    qCount: document.querySelectorAll("#mode-exam article").length
  }));
  assert(running.qCount === 28, `số câu đề chuẩn = ${running.qCount}`);
  assert(running.strict === true, "chưa bật khóa Không Atlat");

  // Khóa trợ lí & sổ tay trong khi thi
  await page.evaluate(() => GeoSmartAssistant.openModal());
  await sleep(150);
  const toastText = await page.evaluate(() => document.getElementById("geoatlas-app-toast")?.textContent || "");
  assert(toastText.includes("Không Atlat"), `không chặn Trợ lí khi đang thi: ${toastText}`);

  // Thử tương tác trả lời 1 câu trắc nghiệm, 1 câu đúng/sai, 1 câu trả lời ngắn có dấu phẩy
  await page.evaluate(() => {
    document.querySelector(".exam-p1-opt")?.click();
    document.querySelectorAll(".exam-p2-opt").forEach((b, i) => { if (i < 4) b.click(); });
    const p3 = document.querySelector(".exam-p3-input");
    if (p3) {
      p3.value = "28,7";
      p3.dispatchEvent(new Event("input", { bubbles: true }));
    }
    GeoExam.submitExam(true);
  });
  await sleep(300);

  const resultInfo = await page.evaluate(() => ({
    state: GeoExam.getState().examState,
    text: document.getElementById("mode-exam")?.textContent || "",
    savedExams: GeoProgress.getSummary().examCount
  }));
  assert(resultInfo.state === "result", `chưa chuyển sang trang kết quả: ${resultInfo.state}`);
  assert(resultInfo.text.includes("/ 10,00 điểm"), "không hiển thị điểm thang 10");
  assert(resultInfo.savedExams >= 1, "chưa lưu kết quả thi vào GeoProgress");
});

await check("không atlat: ẩn nhãn tỉnh & chặn Atlat giấy khi bật", {}, async page => {
  await clickTab(page, "mode-atlas");
  await sleep(300);
  await page.evaluate(() => AtlasEngine.toggleNoAtlatMode(true));
  await sleep(200);
  await page.evaluate(() => AtlasEngine.setAtlasViewMode("book"));
  await sleep(150);
  const res = await page.evaluate(() => ({
    isNoAtlat: AtlasEngine.isNoAtlatMode(),
    viewMode: AtlasEngine.getAtlasViewMode(),
    bannerVisible: !document.getElementById("no-atlat-banner")?.classList.contains("hidden"),
    toast: document.getElementById("geoatlas-app-toast")?.textContent || ""
  }));
  assert(res.isNoAtlat === true && res.bannerVisible, "chưa kích hoạt biểu ngữ Không Atlat");
  assert(res.viewMode === "gis", `để lọt sang chế độ ${res.viewMode}`);
  assert(res.toast.includes("Không Atlat"), "không thông báo chặn Atlat giấy");
  await page.evaluate(() => AtlasEngine.toggleNoAtlatMode(false));
});

await check("pwa: manifest.webmanifest và sw.js tải hợp lệ, không lỗi JS", {}, async (page, log) => {
  const pwaCheck = await page.evaluate(async () => {
    const mfRes = await fetch("./manifest.webmanifest");
    const mf = await mfRes.json();
    const swRes = await fetch("./sw.js");
    const swText = await swRes.text();
    const iconRes = await fetch("./public/icons/icon-192.png");
    return {
      mfOk: mfRes.ok && mf.short_name === "GeoAtlas" && Array.isArray(mf.icons) && mf.icons.length >= 2,
      swOk: swRes.ok && swText.includes("CACHE_NAME") && swText.includes("exam_bank.json"),
      iconOk: iconRes.ok
    };
  });
  assert(pwaCheck.mfOk, "manifest.webmanifest không hợp lệ");
  assert(pwaCheck.swOk, "sw.js không hợp lệ");
  assert(pwaCheck.iconOk, "thiếu PNG icon PWA");
  assert(!log.errors.length, `có pageerror: ${log.errors.join(" | ")}`);
});

await browser.close();
server?.close();

const failed = results.filter(r => !r.ok);
console.log(`\n${failed.length ? "❌" : "✅"} ${results.length - failed.length}/${results.length} mục đạt\n`);
process.exit(failed.length ? 1 : 0);
