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
    // Giữ nguyên công thức $…$ để KaTeX xử lí, phần còn lại mới đổi **đậm**, *nghiêng*, `mã`
    return text.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$)/).map((part, i) => {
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

  /**
   * Đổi Markdown đơn giản (tiêu đề, danh sách, đậm, nghiêng, mã, công thức) thành HTML.
   * Mọi thẻ HTML trong nguồn đều hiện dạng chữ; không tạo liên kết hay ảnh.
   */
  function renderMarkdown(source) {
    const out = [];
    const open = []; // các danh sách đang mở: { tag, indent }
    const closeTo = indent => {
      while (open.length && open[open.length - 1].indent > indent) out.push(`</${open.pop().tag}>`);
    };
    for (const raw of String(source ?? "").replace(/\r/g, "").split("\n")) {
      const line = raw.trim();
      if (!line) continue;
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
