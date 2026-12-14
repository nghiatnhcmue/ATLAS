/**
 * Đối chiếu các nơi cùng ghi một dữ kiện lấy từ Atlat GD 2026, để sửa một nơi mà quên nơi khác thì test báo ngay.
 */
const fs = require("fs");
const assert = require("assert");

const read = (path) => fs.readFileSync(path, "utf-8").replace(/^\uFEFF/, "");
const readJson = (path) => JSON.parse(read(path));
const engine = read("js/atlas-engine.js");
const html = read("index.html");
const manifest = readJson("public/data/atlat_pages/manifest.json");

let failed = 0;
function check(title, fn) {
  try {
    fn();
    console.log(`[PASS] ${title}`);
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${title} -> ${err.message}`);
  }
}

/** Lấy một hằng đối tượng trong js/atlas-engine.js (các hằng này chỉ chứa dữ liệu thuần). */
function engineConst(name) {
  const start = engine.indexOf(`const ${name} = `);
  assert(start !== -1, `không thấy ${name}`);
  const open = engine.indexOf(engine.slice(start).match(/[[{]/)[0], start);
  const close = engine.indexOf(engine[open] === "{" ? "\n  };" : "\n  ];", open);
  return new Function(`return ${engine.slice(open, close + 4)}`)();
}

check("Tên trang Atlat giống nhau ở manifest, danh sách chọn, bản nhúng và script tách trang", () => {
  const embedded = engineConst("DEFAULT_ATLAT_PAGES_MANIFEST");
  const extractor = read("scripts/extract_atlat_pages.py");
  for (const { page, title } of manifest) {
    const option = html.match(new RegExp(`<option value="${page}"(?: selected)?>(Trang ${page}: [^<]*)<`));
    assert.strictEqual(option?.[1].replace(/&amp;/g, "&"), title, `index.html trang ${page}`);
    assert.strictEqual(embedded.find(p => p.page === page)?.title, title, `atlas-engine.js trang ${page}`);
    assert(extractor.includes(`"${title}"`), `extract_atlat_pages.py trang ${page}`);
  }
});

check("Mỗi trang quét có cẩm nang riêng", () => {
  const guide = engineConst("ATLAT_PAGE_STUDY_GUIDE");
  for (const { page } of manifest) {
    assert.strictEqual(guide[page]?.page, page, `trang ${page}`);
    assert(guide[page].keyFeatures.length >= 2, `trang ${page} thiếu nội dung`);
  }
});

check("GRDP trang 18: đủ 34 đơn vị, quy mô khớp giữa bảng tra và lớp Kinh tế", () => {
  const tiers = engineConst("GRDP_TIERS_34");
  const centers = readJson("public/data/industrial_centers.geojson").features.map(f => f.properties);
  assert.strictEqual(Object.keys(tiers).length, 34);
  for (const center of centers) {
    const name = center.province.replace(/^Thành phố /, "");
    assert(tiers[name], `thiếu ${name}`);
    assert.strictEqual(`tier_${tiers[name].scale}`, center.scale_tier, name);
  }
  const count = (key, value) => Object.values(tiers).filter(t => t[key] === value).length;
  assert.deepStrictEqual([1, 2, 3, 4].map(v => count("scale", v)), [2, 9, 16, 7]);
  assert.deepStrictEqual([1, 2, 3, 4].map(v => count("perCapita", v)), [6, 3, 13, 12]);
});

check("Cơ cấu GRDP mỗi đơn vị cộng lại đúng 100%", () => {
  for (const { properties: p } of readJson("public/data/industrial_centers.geojson").features) {
    assert.strictEqual(p.sectors.reduce((sum, s) => sum + s.share, 0), 100, p.province);
    assert(p.share_note.includes("≈"), `${p.province} chưa ghi rõ là số ước lượng`);
  }
});

check("Tỉnh cũ trong bảng chuyển đổi khớp với merged_from của dữ liệu 34 đơn vị", () => {
  const mergedInto = engineConst("MERGED_INTO");
  const plain = (name) => name.replace(/^(Thành phố|TP\.) /, "");
  const expected = {};
  for (const { properties: p } of readJson("public/data/vn_provinces_34.geojson").features) {
    // Thanh Hóa/Thanh Hoá, Thừa Thiên Huế/Huế chỉ đổi cách viết hoặc đổi tên, không sáp nhập
    if (!p.merged_from || p.merged_from.length < 2) continue;
    for (const old of p.merged_from) if (plain(old) !== plain(p.name)) expected[old] = plain(p.name);
  }
  const actual = Object.fromEntries(Object.entries(mergedInto).map(([old, now]) => [old, plain(now)]));
  assert.deepStrictEqual(actual, Object.fromEntries(Object.keys(actual).map(k => [k, expected[k]])));
  assert.strictEqual(Object.keys(actual).length, Object.keys(expected).length);
});

console.log(failed ? `\n${failed} mục chưa đạt` : "\nTất cả đều khớp");
process.exit(failed ? 1 : 0);
