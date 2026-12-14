# GeoAtlas Interactive 2026 🇻🇳
### Bản Đồ Số & Hệ Thống Nhận Dạng Biểu Đồ, Trắc Nghiệm Địa Lý Việt Nam

Hệ thống số hóa Địa lý học tập và ôn luyện thi tốt nghiệp THPT chuẩn Chương trình Giáo dục phổ thông (GDPT 2018), đối chiếu theo Atlat Địa lý Việt Nam (NXB Giáo Dục & NXB ĐHQG Hà Nội).

---

## 🌟 Tính Năng Nổi Bật

1. **Phân hệ 1: Bản Đồ Atlat Tương Tác Đa Tầng**
   - Ranh giới hành chính 34 tỉnh/thành phố (sau sáp nhập 2025–2026) và 63 tỉnh truyền thống.
   - 6 Vùng kinh tế - xã hội chuẩn Atlat Giáo Dục trang 18.
   - Thể hiện đầy đủ và nổi bật chủ quyền thiêng liêng đối với hai quần đảo **Hoàng Sa** (TP. Đà Nẵng) và **Trường Sa** (Tỉnh Khánh Hoà) kèm đường cơ sở A1–A11.
   - 7 Lớp chuyên đề: Địa hình - Sông ngòi, Khoáng sản, Khí hậu - Thủy văn, Thủy điện & Năng lượng, Trung tâm công nghiệp & GRDP, Nông - Lâm - Thủy sản, Giao thông vận tải.

2. **Phân hệ 2: Nhận Dạng & Chấm Điểm Biểu Đồ Tự Động**
   - 30 câu hỏi luyện tập nhận dạng dạng biểu đồ thực chiến (Cột, Đường, Miền, Tròn, Kết hợp).
   - Đánh giá sư phạm chi tiết: giải thích vì sao đúng, vì sao các dạng khác chưa tối ưu.
   - Thuật toán phân tích bảng số liệu độc lập nhận diện từ khóa (cơ cấu, tốc độ tăng trưởng, quy mô...) và ma trận đơn vị.

3. **Phân hệ 3: Máy Tính & Công Thức Địa Lý Tự Động**
   - Tính mật độ dân số, cơ cấu tỉ trọng, tốc độ tăng trưởng, năng suất, bình quân đầu người...
   - Kèm bảng số liệu mẫu chuẩn xác từ Atlat và số liệu thống kê.

---

## 🚀 Triển Khai Nhanh

Trang web tĩnh (HTML, JavaScript thuần, CSS), không cần máy chủ riêng.

- **Chạy trên máy:** `python server.py` rồi mở địa chỉ hiện ra.
- **Thư viện:** Leaflet, ECharts, KaTeX nằm sẵn trong `vendor/`, không tải từ CDN. Còn cần mạng cho phông chữ Google Fonts, quét ảnh (Tesseract) và trợ lí Gemini.
- **Triển khai:** Cloudflare Workers đọc `wrangler.jsonc`. File không đưa lên web khai báo trong `.assetsignore`.

### Khi sửa mã nguồn

| Đã sửa | Việc cần làm |
|:--|:--|
| Class Tailwind trong `index.html` hoặc `js/` | `npm run build:css` để sinh lại `css/tailwind.css` |
| `index.html` | `cp index.html 200.html` |
| File JS hoặc CSS | Tăng số `?v=` trong `index.html` và số phiên bản trong hộp Điểm danh |
| Dữ liệu gốc | `npm run build:data`, không sửa tay file được sinh ra |

Chạy `npm ci` một lần, sau đó `npm test` trước khi đẩy mã.

---

## 📜 Bản Quyền & Trích Dẫn Nguồn
- Dữ liệu địa giới và thống kê: Đối chiếu chính xác theo Atlat Địa lý Việt Nam (Lê Huỳnh - Đặng Vũ Khắc, NXB Giáo Dục) và Atlat NXB ĐHQG Hà Nội.
- Rà soát và sửa lỗi liên tục: toàn bộ lỗi đã xác minh được liệt kê và theo dõi tại [`docs/PROJECT_ANALYSIS.md`](docs/PROJECT_ANALYSIS.md) và [`docs/FIX_UPGRADE_PLAN.md`](docs/FIX_UPGRADE_PLAN.md) kèm kiểm chứng runtime.
- Quy trình dữ liệu một nguồn: `scripts/rebuild_all.py` sinh `public/data/dataset.json` → `js/atlat-data.js` → `js/fallback-store.js`.
- Kiểm thử (`npm test`): các bộ test tĩnh `scripts/test_*.js`, kiểm tra dữ liệu `rebuild_all.py --check` và smoke test bằng Chrome thật `scripts/smoke.mjs`.
