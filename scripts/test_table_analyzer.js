/**
 * Kiểm tra bộ đọc bảng và luật chọn biểu đồ.
 * Chạy trên CHÍNH mã trong js/chart-trainer.js, không phải một bản chép lại.
 */
const assert = require("assert");
const { loadModules } = require("./lib/load-modules");

const { ChartTrainer } = loadModules("js/geo-utils.js", "js/chart-trainer.js");
const bank = require("../public/data/chart_questions.json");

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`[PASS] ${name}`); }
  catch (e) { failed++; console.error(`[FAIL] ${name}\n       ${e.message.split("\n").slice(0, 6).join("\n       ")}`); }
}
const plain = x => JSON.parse(JSON.stringify(x)); // bỏ khác biệt prototype giữa hai ngữ cảnh vm
const values = text => plain(ChartTrainer.parsePastedTable(text).rows.map(r => r.values));
const analyze = (text, prompt = "") => ChartTrainer.evaluateChartRules(ChartTrainer.parsePastedTable(text), prompt);
const Y4 = "Năm\t2015\t2018\t2021\t2024\n";

// ─── So với đáp án trong ngân hàng câu hỏi ──────────────────────────────────
// Ngoại lệ đã biết: đề cho cơ cấu 2 năm nhưng đáp án là Cột chồng. Cần giáo viên xác nhận trước khi đổi.
const KNOWN_EXCEPTIONS = { DOCX_CHART_06: "pie" };
for (const q of bank.questions) {
  check(`ngân hàng ${q.id}`, () => {
    const got = ChartTrainer.evaluateChartRules(q.data_table, q.raw_prompt).optimal_chart;
    const want = KNOWN_EXCEPTIONS[q.id] || q.optimal_chart.replace(/^bar_(single|grouped|horizontal)$/, "bar");
    assert.strictEqual(got, want, `${q.raw_prompt} → ${got}, đáp án ${want}`);
  });
}

// ─── Luật chọn biểu đồ ──────────────────────────────────────────────────────
const RULES = [
  ["tốc độ tăng trưởng, khác đơn vị → Đường", "line", "Thể hiện tốc độ tăng trưởng sản lượng than, dầu và điện",
    Y4 + "Than (triệu tấn)\t41,7\t42,4\t48,3\t44,7\nDầu (triệu tấn)\t18,7\t14\t10,9\t9,8\nĐiện (tỉ kWh)\t157\t209\t244\t293"],
  ["tốc độ tăng trưởng diện tích và sản lượng → vẫn là Đường", "line", "thể hiện tốc độ tăng trưởng diện tích và sản lượng lúa",
    Y4 + "Diện tích (nghìn ha)\t7828\t7570\t7238\t7130\nSản lượng (nghìn tấn)\t45091\t44046\t43852\t43460"],
  ["quy mô và tốc độ tăng trưởng → Kết hợp", "combo_bar_line", "thể hiện quy mô và tốc độ tăng trưởng GDP nước ta",
    Y4 + "GDP (nghìn tỉ đồng)\t5191\t7009\t8487\t11511"],
  ["năm gốc 100%, không có đề bài → Đường", "line", "", Y4 + "Than (%)\t100\t101,7\t115,8\t107,2\nDầu (%)\t100\t74,9\t58,3\t52,4"],
  ["cơ cấu 4 năm → Miền", "stacked_area", "thể hiện sự chuyển dịch cơ cấu GDP", Y4 + "Nông (%)\t17\t15,5\t13,2\t11,8\nCông (%)\t36,7\t37,2\t38,1\t37,6\nDịch vụ (%)\t46,3\t47,3\t48,7\t50,6"],
  ["cơ cấu 3 năm → Miền", "stacked_area", "thể hiện cơ cấu lao động", "Năm\t2015\t2020\t2024\nA (%)\t40\t35\t30\nB (%)\t60\t65\t70"],
  ["cơ cấu 2 năm → Tròn", "pie", "thể hiện cơ cấu lao động", "Năm\t2015\t2024\nA (%)\t40\t30\nB (%)\t60\t70"],
  ["bảng xoay (năm nằm ở dòng) → Miền", "stacked_area", "thể hiện sự thay đổi cơ cấu dân số", "Năm\tThành thị (%)\tNông thôn (%)\n2010\t30,5\t69,5\n2015\t33,5\t66,5\n2020\t36,8\t63,2\n2024\t38,2\t61,8"],
  ["cơ cấu của 4 vùng trong một năm → không phải Miền", "bar_stacked", "thể hiện cơ cấu lao động phân theo vùng năm 2024",
    "Vùng\tĐBSH\tĐBSCL\tTây Nguyên\tĐông Nam Bộ\nNông (%)\t15\t40\t65\t10\nCông (%)\t42\t25\t12\t48\nDịch vụ (%)\t43\t35\t23\t42"],
  ["tên dòng có ngoặc không phải đơn vị → vẫn là Miền", "stacked_area", "thể hiện thay đổi cơ cấu GDP", Y4 + "Nông nghiệp (Khu vực I)\t17\t15,5\t13,2\t11,8\nCông nghiệp (Khu vực II)\t36,7\t37,2\t38,1\t37,6\nDịch vụ (Khu vực III)\t46,3\t47,3\t48,7\t50,6"],
  ["quy mô và cơ cấu 2 năm → Tròn", "pie", "thể hiện quy mô và cơ cấu giá trị sản xuất", "Năm\t2015\t2024\nA (nghìn tỉ đồng)\t680,5\t1085,6\nB (nghìn tỉ đồng)\t35,2\t76,8"],
  ["quy mô và cơ cấu 4 năm → Cột chồng", "bar_stacked", "thể hiện quy mô và cơ cấu dân số", Y4 + "Thành thị (triệu người)\t31\t33\t36\t38\nNông thôn (triệu người)\t60\t61\t62\t62"],
  ["hai đơn vị, không hỏi tốc độ → Kết hợp", "combo_bar_line", "thể hiện số dân và tỉ lệ dân thành thị", Y4 + "Số dân (triệu người)\t92\t95\t98\t101\nTỉ lệ dân thành thị (%)\t34\t35\t37\t38"],
  ["hai đơn vị nằm ở tên cột → Kết hợp", "combo_bar_line", "thể hiện diện tích và sản lượng lúa các vùng năm 2024", "Vùng\tDiện tích (nghìn ha)\tSản lượng (nghìn tấn)\nĐBSH\t950\t5900\nĐBSCL\t3800\t24000"],
  ["so sánh sản lượng → Cột", "bar", "so sánh sản lượng thủy sản các năm", Y4 + "Khai thác (nghìn tấn)\t3036\t3602\t3937\t3838\nNuôi trồng (nghìn tấn)\t3532\t4162\t4855\t5755"]
];
for (const [name, want, prompt, text] of RULES) {
  check(name, () => assert.strictEqual(analyze(text, prompt).optimal_chart, want));
}

check("quy mô và tốc độ với một đại lượng: tính thêm đường tốc độ từ chính số liệu", () => {
  const { table } = analyze(Y4 + "GDP (nghìn tỉ đồng)\t100\t150\t200\t250", "thể hiện quy mô và tốc độ tăng trưởng GDP");
  assert.deepStrictEqual(plain(table.rows[1].values), [100, 150, 200, 250]);
  assert.strictEqual(table.rows[1].unit, "%");
});

// ─── Đọc số và ô trống ──────────────────────────────────────────────────────
check("dấu phẩy thập phân", () => assert.deepStrictEqual(values("Năm\t2015\t2024\nA\t17,0\t11,85"), [[17, 11.85]]));
check("dấu chấm thập phân", () => assert.deepStrictEqual(values("Năm\t2015\t2024\nA\t17.0\t11.8"), [[17, 11.8]]));
check("1.234.567 là hơn một triệu", () => assert.deepStrictEqual(values("Năm\t2015\t2024\nA\t1.234.567\t2.345.678"), [[1234567, 2345678]]));
check("1.234,5 và 1,234.5", () => {
  assert.deepStrictEqual(values("Năm\t2015\t2024\nA\t1.234,5\t2.345,6"), [[1234.5, 2345.6]]);
  assert.deepStrictEqual(values("Year\t2015\t2024\nA\t1,234.5\t2,345.6"), [[1234.5, 2345.6]]);
});
check("8.044 là nghìn khi bảng dùng dấu phẩy thập phân", () => assert.deepStrictEqual(values("Năm\t2015\t2024\nA\t8.044\t9.120\nB\t17,5\t18,2"), [[8044, 9120], [17.5, 18.2]]));
check("8.044 là tám phẩy khi bảng dùng dấu chấm thập phân", () => assert.deepStrictEqual(values("Năm\t2015\t2024\nA\t8.044\t9.12"), [[8.044, 9.12]]));
check("dấu cách hàng nghìn", () => assert.deepStrictEqual(values("Năm\t2015\t2024\nA\t1 085,6\t16 929,7"), [[1085.6, 16929.7]]));
check("số âm", () => assert.deepStrictEqual(values("Năm\t2015\t2024\nCán cân\t-3,5\t−12,4"), [[-3.5, -12.4]]));
check("ô '-', '…', trống là thiếu số liệu, không phải 0 và không làm lệch cột", () => {
  const t = ChartTrainer.parsePastedTable("Năm\t2015\t2018\t2021\t2024\nA\t10\t-\t\t40\nB\t1\t2\t…\t4");
  assert.deepStrictEqual(plain(t.rows.map(r => r.values)), [[10, null, null, 40], [1, 2, null, 4]]);
  assert.strictEqual(t.warnings.length, 2);
});
check("ô đọc sai chữ được báo rõ", () => {
  const t = ChartTrainer.parsePastedTable("Năm\t2015\t2024\nA\tl7,0\t11,8");
  assert.strictEqual(t.rows[0].values[0], null);
  assert.match(t.warnings[0], /2015 \("l7,0"\)/);
});
check("bảng dán từ Excel có ô góc trống", () => assert.deepStrictEqual(values("\t2015\t2024\nA\t1\t2"), [[1, 2]]));
check("bảng Markdown", () => assert.deepStrictEqual(values("| Năm | 2015 | 2024 |\n|---|---|---|\n| A | 1 | 2 |"), [[1, 2]]));
check("dòng chú thích đơn vị áp cho mọi dòng", () => assert.strictEqual(ChartTrainer.parsePastedTable("(Đơn vị: nghìn tấn)\nNăm\t2015\t2024\nA\t1\t2").rows[0].unit, "nghìn tấn"));
check("chữ thường không phải bảng", () => assert.strictEqual(ChartTrainer.parsePastedTable("xin chào\ncác em"), null));

// ─── Chữ đọc từ ảnh ─────────────────────────────────────────────────────────
check("OCR: tách đề bài và bảng cách nhau một dấu cách", () => {
  const { prompt, table } = ChartTrainer.splitOcrText(`GEOATLAS MÃ ĐỀ 01
BẢNG SỐ LIỆU: CƠ CẤU GDP
Năm 2015 2018 2021 2024
Nông, lâm nghiệp và
thủy sản (%) 17,0 15,5 13,2 11,8
| Công nghiệp (%) | 36,7 | 37,2 | 38,1 | 37,6 |
Dịch vụ (%) 46,3 47,3 48,7 50,6
Câu hỏi: Theo bảng số liệu, để thể hiện sự chuyển dịch cơ cấu GDP nước ta giai đoạn
2015 - 2024, dạng biểu đồ nào sau đây thích hợp nhất?
A. Biểu đồ đường. B. Biểu đồ tròn.`);
  const t = ChartTrainer.parsePastedTable(table);
  assert.deepStrictEqual(plain(t.rows.map(r => [r.name, r.unit, ...r.values])), [
    ["Nông, lâm nghiệp và thủy sản", "%", 17, 15.5, 13.2, 11.8],
    ["Công nghiệp", "%", 36.7, 37.2, 38.1, 37.6],
    ["Dịch vụ", "%", 46.3, 47.3, 48.7, 50.6]
  ]);
  assert.match(prompt, /chuyển dịch cơ cấu GDP .* thích hợp nhất/);
  assert.doesNotMatch(prompt, /Biểu đồ tròn/);
});
check("OCR: số có dấu cách hàng nghìn", () => {
  const { table } = ChartTrainer.splitOcrText("Năm 2010 2024\nCông nghiệp (nghìn tỉ đồng) 3 045,6 16 929,7\nKhu vực 1 12,5 13,5");
  assert.deepStrictEqual(plain(ChartTrainer.parsePastedTable(table).rows.map(r => [r.name, ...r.values])), [["Công nghiệp", 3045.6, 16929.7], ["Khu vực 1", 12.5, 13.5]]);
});
check("OCR đọc sai dấu: vẫn nhận ra đề bài, từ khóa và đơn vị", () => {
  // Chữ thật do Tesseract đọc từ ảnh đề mẫu
  const { prompt, table } = ChartTrainer.splitOcrText(`BANG SỐ LIEU: SAN LƯỢNG & GIÁ TRI

Năm 2015 2018 2021 2024

Sén lượng lúa (Triêu tấn) | 44,0 43,9 | 43,8 43,5

Giá trị sản xuất (Nghin tỉ đông) | 480,2 539,5 | 580,1 640,8
Câu hỏi: Theo bang số liệu, dé thé hién sản lượng lúa và gid trị sản xuất ngành trồng trọt, dạng biểu do nào thích
hợp nhất?
A.Biểuđồ đường. B.Biểuđổtròn C.Biểuđồ miền. D.Biểu đồ kết hợp.`);
  const r = analyze(table, prompt);
  assert.strictEqual(r.optimal_chart, "combo_bar_line");
  assert.strictEqual(r.units.length, 2);
  assert.doesNotMatch(prompt, /kết hợp/);
  assert.strictEqual(analyze(Y4 + "A (%)\t40\t38\t35\t30\nB (%)\t60\t62\t65\t70", "dé thé hiện sự chuyển dich cơ cau GDP").optimal_chart, "stacked_area");
});
check("OCR: ảnh không có bảng thì không bịa bảng", () => {
  for (const text of ["", "  \n ", "Ảnh chụp phong cảnh\nHà Nội 2024", "Câu 5. Biểu đồ nào thích hợp nhất?"]) {
    assert.strictEqual(ChartTrainer.splitOcrText(text).table, "", JSON.stringify(text));
  }
});

console.log(`\nBộ phân tích bảng: ${passed}/${passed + failed} đạt`);
process.exit(failed ? 1 : 0);
