/** Nạp các file JS của trang vào một ngữ cảnh giả lập để kiểm tra hàm thật bằng Node. Trả về `window`. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..", "..");

function loadModules(...files) {
  const node = () => ({ innerHTML: "", style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => true }, appendChild() {}, addEventListener() {} });
  const window = { addEventListener() {}, removeEventListener() {} };
  const context = vm.createContext({
    window, console, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { readyState: "complete", head: node(), body: node(), documentElement: node(), addEventListener() {}, createElement: node, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] }
  });
  for (const file of files) {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8").replace(/^﻿/, "");
    vm.runInContext(code, context, { filename: file });
  }
  return window;
}

module.exports = { loadModules, ROOT };
