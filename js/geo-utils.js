/**
 * GeoAtlas Interactive - Tiện ích dùng chung cho mọi phân hệ.
 * Nạp trước các file JS khác.
 */
window.GeoUtils = (function () {
  "use strict";

  const HTML_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  /** Đưa chữ do người dùng nhập, đọc từ ảnh hoặc do AI trả về vào innerHTML một cách an toàn. */
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => HTML_ENTITIES[c]);
  }

  /** Chữ thường, bỏ dấu tiếng Việt: để so khớp không phụ thuộc lỗi dấu khi gõ hoặc khi đọc từ ảnh. */
  function stripAccents(value) {
    return String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  }

  /** Số theo cách ghi của Việt Nam: 1.234,5 */
  function formatNumber(value, maxDecimals = 2) {
    return Number(value).toLocaleString("vi-VN", { maximumFractionDigits: maxDecimals });
  }

  function renderInline(text) {
    // Giữ nguyên công thức $…$ để KaTeX xử lí, tránh nhận nhầm giá tiền ($100 ... $200) là công thức
    return String(text ?? "").split(/(\$\$[^$]+\$\$|\$(?!\s|\d+(?:[.,]\d+)?(?:\s|$))[^$\n]+?(?<!\s)\$)/).map((part, i) => {
      if (i % 2) return renderMath(part);
      return escapeHtml(part)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    }).join("");
  }

  function renderMath(source) {
    const display = source.startsWith("$$");
    const tex = source.replace(/^\$+|\$+$/g, "").trim();
    try {
      if (window.katex) return window.katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: "ignore" });
    } catch (_) { /* công thức hỏng: hiện nguyên văn */ }
    return escapeHtml(tex);
  }

  function splitTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    return trimmed.split("|").map(cell => cell.trim());
  }

  function isTableSeparator(line) {
    const cells = splitTableRow(line);
    return cells.length > 0 && cells.every(c => /^:?-{3,}:?$/.test(c));
  }

  /**
   * Đổi Markdown đơn giản (tiêu đề, danh sách, bảng, khối mã, đậm, nghiêng, mã, công thức) thành HTML.
   * Mọi thẻ HTML trong nguồn đều hiện dạng chữ; không tạo liên kết hay ảnh.
   */
  function renderMarkdown(source) {
    const out = [];
    const open = []; // các danh sách đang mở: { tag, indent }
    const closeTo = indent => {
      while (open.length && open[open.length - 1].indent > indent) out.push(`</${open.pop().tag}>`);
    };
    const lines = String(source ?? "").replace(/\r/g, "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = raw.trim();

      // Khối mã ```...```
      if (line.startsWith("```")) {
        closeTo(-1);
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        out.push(`<pre class="p-2.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        continue;
      }

      if (!line) continue;

      // Bảng Markdown | a | b |
      if (line.includes("|") && i + 1 < lines.length && lines[i + 1].includes("|") && isTableSeparator(lines[i + 1])) {
        closeTo(-1);
        const headers = splitTableRow(line);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().includes("|")) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }
        i--;
        const ths = headers.map(h => `<th class="px-2.5 py-1.5 text-left font-bold border-b border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">${renderInline(h)}</th>`).join("");
        const trs = bodyRows.map(r => `<tr>${headers.map((_, c) => `<td class="px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800">${renderInline(r[c] ?? "")}</td>`).join("")}</tr>`).join("");
        out.push(`<div class="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700"><table class="w-full border-collapse text-[11px]"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`);
        continue;
      }

      const indent = raw.length - raw.trimStart().length;
      const heading = line.match(/^#{1,6}\s+(.*)$/);
      const item = line.match(/^(?:([-*•])|(\d+)[.)])\s+(.*)$/);
      if (item) {
        const tag = item[1] ? "ul" : "ol";
        closeTo(indent);
        const top = open[open.length - 1];
        if (!top || top.indent < indent || top.tag !== tag) {
          if (top && top.indent === indent) out.push(`</${open.pop().tag}>`);
          const start = item[2] && item[2] !== "1" ? ` start="${item[2]}"` : "";
          out.push(tag === "ul" ? '<ul class="list-disc pl-5 space-y-1">' : `<ol class="list-decimal pl-5 space-y-1"${start}>`);
          open.push({ tag, indent });
        }
        out.push(`<li>${renderInline(item[3])}</li>`);
        continue;
      }
      closeTo(-1);
      if (heading) out.push(`<p class="font-bold">${renderInline(heading[1])}</p>`);
      else if (!/^-{3,}$/.test(line)) out.push(`<p>${renderInline(line)}</p>`);
    }
    closeTo(-1);
    return `<div class="space-y-2">${out.join("")}</div>`;
  }

  return { escapeHtml, stripAccents, formatNumber, renderMarkdown, renderInline };
})();
