/** Kiểm tra ngân hàng đề thi GDPT 2018 và hàm chấm điểm GeoExam.gradeExam(). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { loadModules, ROOT } = require("./lib/load-modules");

const bankPath = path.join(ROOT, "public", "data", "exam_bank.json");
const bank = JSON.parse(fs.readFileSync(bankPath, "utf8"));

assert(Array.isArray(bank.questions) && bank.questions.length >= 50, "Ngân hàng đề phải có ít nhất 50 câu");

const ids = new Set();
const p1 = bank.questions.filter(q => q.part === 1);
const p2 = bank.questions.filter(q => q.part === 2);
const p3 = bank.questions.filter(q => q.part === 3);

assert(p1.length >= 18, `Phần I thiếu câu (${p1.length} < 18)`);
assert(p2.length >= 4, `Phần II thiếu câu (${p2.length} < 4)`);
assert(p3.length >= 6, `Phần III thiếu câu (${p3.length} < 6)`);

for (const q of bank.questions) {
  assert(q.id && !ids.has(q.id), `Trùng hoặc thiếu id: ${q.id}`);
  ids.add(q.id);
  assert(typeof q.prompt === "string" && q.prompt.trim().length > 10, `Thiếu prompt ở ${q.id}`);
  assert(typeof q.topic === "string" && q.topic.trim().length > 0, `Thiếu topic ở ${q.id}`);
  assert(typeof q.atlat_hint === "string" && q.atlat_hint.trim().length > 0, `Thiếu atlat_hint ở ${q.id}`);
  assert(typeof q.explanation === "string" && q.explanation.trim().length > 0, `Thiếu explanation ở ${q.id}`);

  if (q.part === 1) {
    assert(Array.isArray(q.options) && q.options.length === 4, `Phần I ${q.id} phải có 4 phương án`);
    assert(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4, `Đáp án Phần I ${q.id} không hợp lệ`);
  } else if (q.part === 2) {
    assert(Array.isArray(q.statements) && q.statements.length === 4, `Phần II ${q.id} phải có 4 mệnh đề`);
    q.statements.forEach((s, idx) => {
      assert(typeof s.id === "string" && s.text && typeof s.answer === "boolean", `Mệnh đề ${idx} của ${q.id} sai định dạng`);
    });
  } else if (q.part === 3) {
    assert(typeof q.answer === "number" && Number.isFinite(q.answer), `Đáp án Phần III ${q.id} phải là số hữu hạn`);
    assert(typeof q.unit === "string" && q.unit.length > 0, `Thiếu đơn vị ở ${q.id}`);
  } else {
    assert.fail(`Phần thi không hợp lệ ở ${q.id}: ${q.part}`);
  }
}

const win = loadModules("js/geo-utils.js", "js/geo-exam.js");
const GeoExam = win.GeoExam;
assert(GeoExam && typeof GeoExam.gradeExam === "function", "Không nạp được GeoExam");

// Kiểm tra parse số chuẩn VN & quốc tế
assert.strictEqual(GeoExam.parseExamNumber("28,7"), 28.7);
assert.strictEqual(GeoExam.parseExamNumber("28.7"), 28.7);
assert.strictEqual(GeoExam.parseExamNumber("1.234,5"), 1234.5);
assert(Number.isNaN(GeoExam.parseExamNumber("abc")));

// Kiểm tra thang điểm chuẩn 28 câu = 10.0 điểm
const sample28 = [...p1.slice(0, 18), ...p2.slice(0, 4), ...p3.slice(0, 6)];
const fullAnswers = {};
sample28.forEach(q => {
  if (q.part === 1) fullAnswers[q.id] = q.answer;
  else if (q.part === 2) fullAnswers[q.id] = Object.fromEntries(q.statements.map(s => [s.id, s.answer]));
  else fullAnswers[q.id] = String(q.answer).replace(".", ",");
});
const fullGrade = GeoExam.gradeExam(sample28, fullAnswers);
assert.strictEqual(fullGrade.p1, 4.5);
assert.strictEqual(fullGrade.p2, 4.0);
assert.strictEqual(fullGrade.p3, 1.5);
assert.strictEqual(fullGrade.score10, 10.0);

// Kiểm tra bậc thang điểm Đúng/Sai: 0, 1, 2, 3, 4 ý đúng -> 0, 0.1, 0.25, 0.5, 1.0
const q2 = p2[0];
const expectedRubric = [0, 0.1, 0.25, 0.5, 1.0];
for (let k = 0; k <= 4; k++) {
  const ans = {};
  q2.statements.forEach((s, i) => { ans[s.id] = i < k ? s.answer : !s.answer; });
  const res = GeoExam.gradeExam([q2], { [q2.id]: ans });
  assert.strictEqual(res.p2, expectedRubric[k], `Đúng ${k}/4 ý phải được ${expectedRubric[k]}, nhận ${res.p2}`);
}

console.log(`OK: Đã kiểm tra ${bank.questions.length} câu (${p1.length} P.I, ${p2.length} P.II, ${p3.length} P.III) và thang điểm GDPT 2018`);
