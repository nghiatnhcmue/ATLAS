/**
 * GeoAtlas Interactive - Chart Trainer & Pedagogical Feedback Engine v2.5 (Phân hệ 2)
 * Tích hợp toàn diện 6 Quy tắc Nhận dạng Biểu đồ Sư phạm (Trích từ biểu đồ.docx)
 * 
 * 6 Dạng Biểu Đồ Chuẩn THPT & GDPT 2018:
 * 1. pie (Tròn, cơ cấu trong 1-2 năm)
 * 2. stacked_area (Miền chồng, cơ cấu qua chuỗi từ 3 năm)
 * 3. line (Đường xu hướng & tốc độ tăng trưởng, mốc gốc 100%)
 * 4. bar (Cột Đơn / Ghép / Thanh ngang so sánh quy mô & biến động)
 * 5. bar_stacked (Cột chồng quy mô và cơ cấu theo tỉ lệ % tuyệt đối)
 * 6. combo_bar_line (Kết hợp Cột + Đường 2 trục tung khác đơn vị)
 * 
 * Các Tính Năng Cốt Lõi:
 * - 6 Nút chọn Biểu đồ Responsive kết nối trực tiếp Apache ECharts
 * - Tự động Highlight Từ Khóa Vàng trong yêu cầu đề bài
 * - Bảng Phân Tích Đề Bài 3 Bước (Số mốc năm -> Số loại đơn vị -> Tổng = 100% không)
 * - Cơ chế Thử & Sai: Phản biện sư phạm chuẩn xác theo vi phạm hình học/tỉ xích từ biểu đồ.docx
 * - Cẩm Nang 6 Quy Tắc Vàng, Bẫy Nhận Dạng & Ví Dụ Minh Họa
 */

const ChartTrainer = (function () {
  let questionsData = [];
  let keywordGuide = [];
  let currentIndex = 0;
  let showHighlight = true;
  let activeChartType = null;
  let echartInstance = null;
  let activeTab = "trainer"; // 'trainer' | 'guide' | 'custom'

  // Trạng thái AI Table Analyzer (Phân tích bảng tự do) & Image OCR Scanner
  let customQuestion = null;
  let customActiveChartType = null;
  let customAnalysisData = null;
  let currentUploadedImageSrc = null;
  let currentScanningStatus = null;

  // Trạng thái trắc nghiệm Đúng/Sai cho câu hiện tại: { a: null, b: null, c: null, d: null }
  let tfUserAnswers = {};
  let tfChecked = false;

  // Danh mục 6 Dạng Biểu Đồ Trọng Tâm theo biểu đồ.docx
  const CORE_6_CHART_TYPES = [
    { key: "pie", label: "Tròn", sublabel: "Cơ cấu (1-2 năm)", icon: "🥧" },
    { key: "stacked_area", label: "Miền", sublabel: "Cơ cấu (≥ 3 năm)", icon: "🏔️" },
    { key: "line", label: "Đường", sublabel: "Tốc độ tăng trưởng", icon: "📈" },
    { key: "bar", label: "Cột Đơn / Ghép", sublabel: "Biến động / So sánh", icon: "📊" },
    { key: "bar_stacked", label: "Cột Chồng", sublabel: "Quy mô & cơ cấu", icon: "🥞" },
    { key: "combo_bar_line", label: "Kết Hợp", sublabel: "2 trục tung khác đv", icon: "📉📊" }
  ];

  // Danh sách từ khóa tín hiệu sư phạm trích từ biểu đồ.docx
  const SIGNAL_KEYWORDS = [
    "thay đổi cơ cấu",
    "chuyển dịch cơ cấu",
    "tốc độ tăng trưởng",
    "tốc độ phát triển",
    "quy mô và cơ cấu",
    "quy mô và tốc độ tăng trưởng",
    "diện tích và sản lượng",
    "sự biến động của một đối tượng qua nhiều năm",
    "so sánh các đối tượng khi có cùng đơn vị trong một năm",
    "sự biến động",
    "tình hình phát triển",
    "khối lượng",
    "cơ cấu",
    "tỷ trọng",
    "tỉ trọng",
    "tỷ lệ",
    "kết cấu",
    "biến động",
    "sự thay đổi",
    "phát triển",
    "diễn biến",
    "tăng trưởng",
    "tình hình",
    "so sánh",
    "quy mô",
    "sản lượng",
    "giá trị"
  ];

  function normalizeRows(rawRows) {
    if (!Array.isArray(rawRows)) return [];
    // null là "không có số liệu" và được giữ nguyên để biểu đồ để trống, không vẽ thành 0
    const toNumber = v => {
      if (typeof v === "number" || v === null) return v;
      const num = parseFloat(String(v ?? "").replace(",", ".").replace("%", "").trim());
      return Number.isNaN(num) ? null : num;
    };
    return rawRows.map(r => Array.isArray(r)
      ? { name: String(r[0] || ""), unit: "", values: r.slice(1).map(toNumber) }
      : { name: r?.name || "", unit: r?.unit || "", values: (r?.values || []).map(toNumber) });
  }

  function isMatchOptimal(btnKey, optimalChart) {
    if (!optimalChart) return false;
    if (btnKey === optimalChart) return true;
    if (btnKey === "bar" && ["bar", "bar_single", "bar_grouped", "bar_horizontal"].includes(optimalChart)) {
      return true;
    }
    return false;
  }

  function isSelectedType(btnKey, currentType) {
    if (!currentType) return false;
    if (btnKey === currentType) return true;
    if (btnKey === "bar" && ["bar", "bar_single", "bar_grouped", "bar_horizontal"].includes(currentType)) {
      return true;
    }
    return false;
  }

  async function init() {
    // 1. Nạp trực tiếp từ Master Atlat Data (100% offline, zero network latency)
    if (window.ATLAT_DATA && Array.isArray(window.ATLAT_DATA.chart_exercises) && window.ATLAT_DATA.chart_exercises.length > 0) {
      questionsData = window.ATLAT_DATA.chart_exercises;
      keywordGuide = window.ATLAT_DATA.keyword_guide || window.GEO_ATLAS_FALLBACK_DATA?.chartQuestions?.keyword_guide || [];
      renderQuestion(0);
      attachClipboardPaste();
      return;
    }

    try {
      const res = await fetch("./public/data/chart_questions.json");
      if (!res.ok) throw new Error("HTTP response not OK: " + res.status);
      const data = await res.json();
      questionsData = data.questions || [];
      keywordGuide = data.keyword_guide || [];
      renderQuestion(0);
      attachClipboardPaste();
    } catch (err) {
      console.warn("[ChartTrainer] Fetch thất bại. Kích hoạt TẦNG 3 Dữ liệu Hạt giống:", err);
      if (window.GEO_ATLAS_FALLBACK_DATA && window.GEO_ATLAS_FALLBACK_DATA.chartQuestions) {
        const fb = window.GEO_ATLAS_FALLBACK_DATA.chartQuestions;
        questionsData = fb.questions || [];
        keywordGuide = fb.keyword_guide || [];
        renderQuestion(0);
        attachClipboardPaste();
        if (typeof window.showOfflineToast === 'function') {
          window.showOfflineToast();
        }
      } else {
        console.error("[ChartTrainer] Không tìm thấy dữ liệu dự phòng!", err);
      }
    }
  }

  function setTab(tab) {
    activeTab = tab;
    const btnTrainer = document.getElementById("tab-btn-trainer");
    const btnGuide = document.getElementById("tab-btn-guide");
    const btnCustom = document.getElementById("tab-btn-custom");
    const trainerView = document.getElementById("chart-trainer-view");
    const guideView = document.getElementById("chart-guide-view");
    const customView = document.getElementById("chart-custom-view");
    const navArrows = document.getElementById("trainer-nav-arrows");

    const activeBtnClass = "px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold transition bg-blue-600 text-white shadow-sm";
    const inactiveBtnClass = "px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700";

    if (btnTrainer) btnTrainer.className = activeTab === "trainer" ? activeBtnClass : inactiveBtnClass;
    if (btnGuide) btnGuide.className = activeTab === "guide" ? activeBtnClass : inactiveBtnClass;
    if (btnCustom) btnCustom.className = `${activeTab === "custom" ? activeBtnClass : inactiveBtnClass} flex items-center space-x-1`;

    if (trainerView) trainerView.classList.toggle("hidden", activeTab !== "trainer");
    if (guideView) guideView.classList.toggle("hidden", activeTab !== "guide");
    if (customView) customView.classList.toggle("hidden", activeTab !== "custom");
    if (navArrows) navArrows.classList.toggle("hidden", activeTab !== "trainer");

    if (activeTab === "trainer") {
      const q = questionsData[currentIndex];
      if (q) renderECharts(q, activeChartType); // null: chỉ hiện khung chờ, không lộ đáp án
    } else if (activeTab === "guide") {
      renderKeywordGuide();
    } else if (activeTab === "custom") {
      renderCustomTableView();
      if (customQuestion) {
        renderECharts(customQuestion, customActiveChartType || customQuestion.optimal_chart);
      } else {
        loadCustomSample(1);
      }
    }

    setTimeout(() => {
      if (echartInstance) echartInstance.resize();
    }, 50);
  }

  function renderQuestion(index) {
    if (!questionsData || questionsData.length === 0) return;
    if (index < 0) index = 0;
    if (index >= questionsData.length) index = questionsData.length - 1;
    currentIndex = index;

    const q = questionsData[currentIndex];
    if (!q) return;
    activeChartType = null; // BUG-11: Không lộ đáp án trước khi học sinh chọn

    // Reset trạng thái trả lời Đúng/Sai
    tfUserAnswers = {};
    tfChecked = false;

    // Render bảng điều khiển
    renderControlPanel(q);

    // Vẽ biểu đồ hoặc hiển thị placeholder lên canvas
    setTimeout(() => {
      renderECharts(q, activeChartType);
    }, 50);
  }

  const { escapeHtml, stripAccents, formatNumber } = window.GeoUtils;

  function highlightPromptText(rawPrompt, questionKeywords = []) {
    if (!rawPrompt) return "";
    const safePrompt = escapeHtml(rawPrompt);
    if (!showHighlight) return safePrompt;

    const allKeywords = [...new Set([...(questionKeywords || []), ...SIGNAL_KEYWORDS])]
      .filter(k => k && k.trim().length > 1)
      .sort((a, b) => b.length - a.length);

    if (allKeywords.length === 0) return safePrompt;

    const pattern = `(${allKeywords.map(k => escapeHtml(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`;
    const regex = new RegExp(pattern, "gi");

    return safePrompt.replace(regex, `<span class="keyword-highlight">$1</span>`);
  }

  function analyzeQuestionData(q) {
    const t = describeTable(q?.data_table);
    const numYears = t.years.length;

    // 1. Số mốc thời gian: 1-2 năm dùng Tròn, từ 3 năm trở lên dùng Miền
    let timeLabel = "";
    let timeDetail = "";
    if (numYears === 1) {
      timeLabel = `1 năm duy nhất (${t.years[0]})`;
      timeDetail = `Mục 1 biểu đồ.docx: Tối ưu Biểu đồ Tròn (cơ cấu) hoặc Cột (so sánh quy mô)`;
    } else if (numYears === 2) {
      timeLabel = `2 mốc năm (${t.years.join(", ")})`;
      timeDetail = `Mục 1 & 6 biểu đồ.docx: 1-2 năm ưu tiên Biểu đồ Tròn (cơ cấu) hoặc Cột chồng (quy mô và cơ cấu)`;
    } else if (numYears >= 3) {
      timeLabel = `${numYears} mốc năm (${t.years[0]} - ${t.years[numYears - 1]})`;
      timeDetail = `Mục 4 biểu đồ.docx: Từ 3 năm trở lên dùng Biểu đồ Miền (thay đổi cơ cấu) hoặc Đường (tốc độ)`;
    } else if (t.categories.length) {
      timeLabel = `Không có chuỗi năm (${t.categories.length} cột)`;
      timeDetail = `So sánh tại một thời điểm: dùng Cột, Tròn hoặc Cột chồng, không dùng Miền hay Đường`;
    } else {
      timeLabel = `Không xác định`;
      timeDetail = `Kiểm tra lại cột dữ liệu`;
    }

    // 2. Số loại đơn vị tính
    const promptHasStructure = /cơ cấu|tỷ trọng|tỉ trọng|kết cấu/i.test(q?.raw_prompt || "");
    let unitLabel = "";
    let unitDetail = "";
    if (t.units.length > 1) {
      unitLabel = `${t.units.length} đơn vị khác nhau (${t.units.join(", ")})`;
      unitDetail = `Mục 5 biểu đồ.docx: Khác đơn vị thì dùng Biểu đồ Kết Hợp (2 trục tung), trừ khi đề hỏi tốc độ tăng trưởng`;
    } else if (t.units.length === 1) {
      unitLabel = `1 đơn vị duy nhất (${t.units[0]})`;
      unitDetail = `Cùng hệ quy chiếu: Phù hợp Tròn, Miền, Đường, Cột`;
    } else {
      unitLabel = promptHasStructure || /%/.test(q?.raw_prompt || "") ? "1 đơn vị (%)" : "1 đơn vị đồng nhất";
      unitDetail = `Cùng hệ quy chiếu đo lường`;
    }

    // 3. Tổng có bằng 100% không
    let sumLabel = "";
    let sumDetail = "";
    if (t.isSum100) {
      sumLabel = "Tổng = 100% (Chuẩn cơ cấu)";
      sumDetail = numYears >= 3 ? "Từ 3 năm trở lên: vẽ Biểu đồ Miền (Mục 4)"
        : (numYears || t.categories.length <= 2) ? "1-2 năm: Tối ưu vẽ Biểu đồ Tròn (Mục 1)"
        : "Nhiều đối tượng trong cùng thời điểm: vẽ Cột chồng 100%";
    } else if (promptHasStructure) {
      sumLabel = "Dạng cơ cấu / tỷ trọng (%)";
      sumDetail = "Cần thể hiện phần trăm cấu thành";
    } else {
      sumLabel = "Không bằng 100% (Số tuyệt đối)";
      sumDetail = "Thể hiện quy mô, tốc độ hoặc so sánh độ lớn";
    }

    return {
      numYears,
      timeLabel: escapeHtml(timeLabel),
      timeDetail,
      unitsCount: t.units.length,
      unitLabel: escapeHtml(unitLabel),
      unitDetail,
      isSum100: t.isSum100,
      sumLabel,
      sumDetail
    };
  }

  function renderAnalysisStepsHtml(q) {
    const analysis = analyzeQuestionData(q);

    return `
      <div class="bg-indigo-50/70 dark:bg-slate-800/80 p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/60 space-y-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center space-x-1.5 font-bold text-xs text-indigo-900 dark:text-indigo-300">
            <span>🔍</span>
            <span>Phân Tích Đề Bài 3 Bước (Chuẩn Sư Phạm Địa Lí):</span>
          </div>
          <span class="text-[11px] px-2 py-0.5 rounded-full font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            Cẩm nang biểu đồ
          </span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <!-- Bước 1: Mốc Năm -->
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-700 shadow-sm space-y-1">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              1. Số Mốc Năm
            </div>
            <div class="font-bold text-[11px] leading-snug text-slate-800 dark:text-slate-100">
              ${analysis.timeLabel}
            </div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
              ${analysis.timeDetail}
            </div>
          </div>

          <!-- Bước 2: Đơn Vị Tính -->
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-700 shadow-sm space-y-1">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              2. Đơn Vị Tính
            </div>
            <div class="font-bold text-[11px] leading-snug text-slate-800 dark:text-slate-100">
              ${analysis.unitLabel}
            </div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
              ${analysis.unitDetail}
            </div>
          </div>

          <!-- Bước 3: Tổng 100% -->
          <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-700 shadow-sm space-y-1">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              3. Tổng Thành Phần
            </div>
            <div class="font-bold text-[11px] leading-snug text-slate-800 dark:text-slate-100">
              ${analysis.sumLabel}
            </div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
              ${analysis.sumDetail}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderControlPanel(q) {
    const container = document.getElementById("chart-control-panel");
    if (!container || !q) return;

    // Highlight từ khóa
    const promptDisplay = highlightPromptText(q.raw_prompt || "", q.keywords);

    const headers = q?.data_table?.headers || [];
    const rows = normalizeRows(q?.data_table?.rows);

    const headersHtml = headers.map(h => `<th class="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-center whitespace-nowrap">${escapeHtml(h)}</th>`).join("");
    const rowsHtml = rows.map(r => {
      const cells = (r.values || []).map(v => `<td class="px-3 py-2 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 text-center whitespace-nowrap">${v === null ? '…' : formatNumber(v, 3)}</td>`).join("");
      return `<tr><td class="px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 min-w-[130px] max-w-[200px] whitespace-normal">${escapeHtml(r.name)} ${r.unit ? `<span class="text-[11px] text-slate-500 dark:text-slate-400 font-normal">(${escapeHtml(r.unit)})</span>` : ''}</td>${cells}</tr>`;
    }).join("");

    // Phân nhánh giao diện: Câu hỏi trắc nghiệm Đúng/Sai 4 mệnh đề vs Chọn biểu đồ đơn
    const isTrueFalse = q.type === "true_false" && Array.isArray(q.propositions);

    let interactionHtml = "";
    if (isTrueFalse) {
      interactionHtml = renderTrueFalseInteraction(q);
    } else {
      interactionHtml = renderMultipleChoiceInteraction(q);
    }

    const typeBadge = isTrueFalse 
      ? `<span class="px-2 py-0.5 text-[11px] font-bold rounded-full whitespace-nowrap shrink-0 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Format 2026: Đúng/Sai 4 Ý</span>`
      : `<span class="px-2 py-0.5 text-[11px] font-bold rounded-full whitespace-nowrap shrink-0 bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">6 dạng trọng tâm</span>`;

    container.innerHTML = `
      <div class="space-y-4">
        <!-- Sub-Nav chuyển đổi Luyện tập / Cẩm nang / Tự phân tích -->
        <div class="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-700">
          <div class="flex items-center space-x-1 sm:space-x-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
            <button id="tab-btn-trainer" onclick="ChartTrainer.setTab('trainer')" class="px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold ${activeTab === 'trainer' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}">
              📊 Luyện Tập
            </button>
            <button id="tab-btn-guide" onclick="ChartTrainer.setTab('guide')" class="px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold ${activeTab === 'guide' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}">
              📖 Cẩm Nang
            </button>
            <button id="tab-btn-custom" onclick="ChartTrainer.setTab('custom')" class="px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1 ${activeTab === 'custom' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}" title="Tải ảnh bảng biểu đề bài lên để nhận diện hoặc dán số liệu">
              <span>📷</span>
              <span>Tải Ảnh / Nhập Bảng</span>
            </button>
          </div>
          <div id="trainer-nav-arrows" class="flex items-center space-x-1 shrink-0 ${activeTab === 'trainer' ? '' : 'hidden'}">
            <button onclick="ChartTrainer.prev()" title="Câu trước" class="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700">←</button>
            <span class="text-xs font-bold text-slate-700 dark:text-slate-300 px-1">${currentIndex + 1}/${questionsData.length}</span>
            <button onclick="ChartTrainer.next()" title="Câu kế tiếp" class="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700">→</button>
          </div>
        </div>

        <!-- Khung Nội Dung Luyện Tập -->
        <div id="chart-trainer-view" class="${activeTab === 'trainer' ? '' : 'hidden'} space-y-3.5">
          <!-- Header câu hỏi -->
          <div class="flex items-center justify-between">
            <div class="flex items-center space-x-2 truncate">
              <span class="px-2.5 py-1 text-xs font-bold rounded-full bg-blue-600 text-white shrink-0">
                Câu ${currentIndex + 1}
              </span>
              <span class="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">${escapeHtml(q.title || '')}</span>
            </div>
            ${typeBadge}
          </div>

          <!-- Yêu cầu Đề Bài & Gợi ý bóc tách -->
          <div class="bg-blue-50/70 dark:bg-blue-950/40 p-3 rounded-xl border border-blue-200 dark:border-blue-800 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">Yêu Cầu Đề Bài</span>
              <label class="flex items-center space-x-1.5 cursor-pointer text-xs font-semibold text-blue-800 dark:text-blue-200">
                <input type="checkbox" id="chk-toggle-highlight" ${showHighlight ? 'checked' : ''} onchange="ChartTrainer.toggleHighlight(this.checked)" class="rounded text-blue-600 focus:ring-blue-500">
                <span>Gợi ý từ khóa</span>
              </label>
            </div>
            <p class="text-xs leading-relaxed text-slate-900 dark:text-slate-100 font-medium">
              ${promptDisplay}
            </p>
          </div>

          <!-- Bảng Phân Tích Đề Bài 3 Bước (Từ biểu đồ.docx) -->
          ${renderAnalysisStepsHtml(q)}

          <!-- Bảng số liệu thu gọn có bọc thẻ overflow-x-auto -->
          <div class="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 shadow-sm max-h-36">
            <table class="w-full border-collapse">
              <thead><tr>${headersHtml}</tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>

          <!-- Vùng tương tác theo dạng câu hỏi (6 Nút Chọn & Phản Biện Sư Phạm) -->
          ${interactionHtml}
        </div>

        <!-- Khung Cẩm Nang Nhận Dạng Biểu Đồ (Tab 2) -->
        <div id="chart-guide-view" class="${activeTab === 'guide' ? '' : 'hidden'} space-y-3">
          <!-- Rendered by renderKeywordGuide() -->
        </div>

        <!-- Khung AI Table Analyzer - Tự Phân Tích Bảng (Tab 3) -->
        <div id="chart-custom-view" class="${activeTab === 'custom' ? '' : 'hidden'} space-y-3.5">
          <!-- Rendered by renderCustomTableView() -->
        </div>
      </div>
    `;

    if (activeTab === "guide") {
      renderKeywordGuide();
    } else if (activeTab === "custom") {
      renderCustomTableView();
    }
  }

  // Giao diện trắc nghiệm 6 Nút Biểu Đồ Chuẩn từ biểu đồ.docx
  function renderMultipleChoiceInteraction(q) {
    const buttonsHtml = CORE_6_CHART_TYPES.map(c => {
      const isSelected = isSelectedType(c.key, activeChartType);

      let badgeHtml = "";
      let buttonStyle = "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800";

      if (activeChartType !== null) {
        if (isSelected) {
          const isOptimal = isMatchOptimal(c.key, q.optimal_chart);
          const isAmbiguous = checkAmbiguousCase(q, c.key).isAmbiguous;
          if (isOptimal) {
            buttonStyle = "border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 ring-2 ring-emerald-500/20 shadow-sm";
            badgeHtml = `<span class="choice-tag text-[11px] px-1.5 py-0.5 rounded-full font-bold shrink-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">Chuẩn</span>`;
          } else if (isAmbiguous) {
            buttonStyle = "border-amber-600 bg-amber-50/80 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 ring-2 ring-amber-500/20 shadow-sm";
            badgeHtml = `<span class="choice-tag text-[11px] px-1.5 py-0.5 rounded-full font-bold shrink-0 bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">Hợp lệ</span>`;
          } else {
            buttonStyle = "border-rose-600 bg-rose-50/80 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 ring-2 ring-rose-500/20 shadow-sm";
            badgeHtml = `<span class="choice-tag text-[11px] px-1.5 py-0.5 rounded-full font-bold shrink-0 bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200">Chưa chuẩn</span>`;
          }
        } else {
          badgeHtml = `<span class="choice-tag text-[11px] px-1.5 py-0.5 rounded-full font-medium shrink-0 bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">Thử</span>`;
        }
      } else {
        // BUG-11: Chưa chọn -> Không lộ đáp án trước khi học sinh chọn
        badgeHtml = `<span class="choice-tag text-[11px] px-1.5 py-0.5 rounded-full font-medium shrink-0 bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">Chọn</span>`;
      }

      return `
        <button 
          onclick="ChartTrainer.selectChartType('${c.key}')"
          id="btn-choice-${c.key}"
          class="chart-choice-btn p-2.5 rounded-xl border text-xs font-semibold transition flex flex-col justify-between ${buttonStyle}"
        >
          <div class="flex items-center justify-between w-full">
            <span class="flex items-center space-x-1.5 font-bold min-w-0">
              <span class="text-sm">${c.icon}</span>
              <span class="text-left leading-tight">${c.label}</span>
            </span>
            ${badgeHtml}
          </div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate text-left font-normal">
            ${c.sublabel}
          </div>
        </button>
      `;
    }).join("");

    const feedbackHtml = (activeChartType !== null)
      ? renderFeedbackHtml(q, activeChartType)
      : `
        <div class="card-pedagogical-guidance p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 space-y-1.5 shadow-sm">
          <div class="flex items-center space-x-2 text-blue-700 dark:text-blue-300 font-bold text-xs">
            <span class="text-base">💡</span>
            <h4>Hướng Dẫn Luyện Tập:</h4>
          </div>
          <p class="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            Hãy đọc kĩ <strong>Yêu Cầu Đề Bài</strong> và <strong>Bảng Phân Tích 3 Bước</strong> ở trên, sau đó bấm chọn 1 trong 6 dạng biểu đồ để kiểm tra trực quan và nhận phản biện sư phạm tức thì.
          </p>
        </div>
      `;

    return `
      <div id="chart-multiple-choice-container" class="space-y-3">
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-700 dark:text-slate-300">
              Chọn 1 trong 6 dạng biểu đồ (Bấm để vẽ thử & phản biện):
            </span>
            <span class="text-[11px] text-blue-600 dark:text-blue-400 font-semibold">
              Thử & Sai Trực Quan
            </span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            ${buttonsHtml}
          </div>
        </div>

        <!-- Hộp Đánh Giá Sư Phạm Phản Hồi Tức Thì -->
        <div id="pedagogical-feedback-card" class="mt-3">
          ${feedbackHtml}
        </div>
      </div>
    `;
  }

  // Giao diện Format Mới: Trắc nghiệm Đúng/Sai 4 Mệnh Đề (Chuẩn 2025 - 2026)
  function renderTrueFalseInteraction(q) {
    const props = q.propositions || [];
    
    let rowsHtml = props.map(prop => {
      const userChoice = tfUserAnswers[prop.id];
      const isSelectedTrue = userChoice === true;
      const isSelectedFalse = userChoice === false;
      
      let feedbackHtml = "";
      let cardBorderClass = "border-slate-200 dark:border-slate-700";

      if (tfChecked) {
        const isUserCorrect = userChoice === prop.is_correct;
        cardBorderClass = isUserCorrect 
          ? "border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20" 
          : "border-rose-500 bg-rose-50/40 dark:bg-rose-950/20";
        
        feedbackHtml = `
          <div class="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-700 text-[11px] leading-relaxed">
            <div class="flex items-center space-x-1 font-bold ${isUserCorrect ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">
              <span>${isUserCorrect ? '✅ Bạn đã trả lời đúng' : '❌ Bạn đã trả lời sai'}</span>
              <span>• Đáp án: <strong>${prop.is_correct ? 'ĐÚNG' : 'SAI'}</strong></span>
            </div>
            <p class="text-slate-600 dark:text-slate-300 mt-1">${escapeHtml(prop.explanation || '')}</p>
          </div>
        `;
      }

      return `
        <div class="p-3 rounded-xl border ${cardBorderClass} bg-white dark:bg-slate-900 transition space-y-2">
          <div class="flex items-start justify-between gap-3">
            <div class="text-xs text-slate-800 dark:text-slate-200 font-medium leading-relaxed flex-1">
              <span class="font-bold text-blue-600 dark:text-blue-400 mr-1">${escapeHtml(prop.id)})</span>
              ${escapeHtml(prop.statement)}
            </div>
            <div class="flex items-center space-x-1 shrink-0">
              <button 
                onclick="ChartTrainer.selectTfOption('${prop.id}', true)"
                class="px-2.5 py-1 rounded-lg text-xs font-bold transition border ${
                  isSelectedTrue 
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm' 
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }"
              >
                Đúng
              </button>
              <button 
                onclick="ChartTrainer.selectTfOption('${prop.id}', false)"
                class="px-2.5 py-1 rounded-lg text-xs font-bold transition border ${
                  isSelectedFalse 
                    ? 'bg-amber-600 text-white border-amber-600 shadow-sm' 
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }"
              >
                Sai
              </button>
            </div>
          </div>
          ${feedbackHtml}
        </div>
      `;
    }).join("");

    let scoreBadge = "";
    if (tfChecked) {
      let correctCount = 0;
      props.forEach(p => {
        if (tfUserAnswers[p.id] === p.is_correct) correctCount++;
      });
      let points = "0.0";
      if (correctCount === 1) points = "0.1";
      else if (correctCount === 2) points = "0.25";
      else if (correctCount === 3) points = "0.5";
      else if (correctCount === 4) points = "1.0";

      scoreBadge = `
        <div class="p-3 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-slate-800 dark:to-slate-800/80 border border-blue-200 dark:border-slate-700 flex items-center justify-between">
          <div class="text-xs font-bold text-slate-800 dark:text-slate-100">
            🎯 Kết quả: Đúng ${correctCount}/4 mệnh đề
          </div>
          <div class="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-mono font-bold text-xs">
            +${points} điểm THPT
          </div>
        </div>
      `;
    }

    return `
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-slate-700 dark:text-slate-300">
            Xét tính Đúng/Sai của 4 mệnh đề dưới đây:
          </span>
          <button 
            onclick="ChartTrainer.checkTrueFalseAnswers()"
            class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition flex items-center space-x-1"
          >
            <span>Kiểm Tra Đáp Án</span>
          </button>
        </div>

        <div class="space-y-2">
          ${rowsHtml}
        </div>

        ${scoreBadge}
      </div>
    `;
  }

  function selectTfOption(propId, val) {
    tfUserAnswers[propId] = val;
    renderControlPanel(questionsData[currentIndex]);
  }

  function checkTrueFalseAnswers() {
    tfChecked = true;
    const q = questionsData[currentIndex];
    const props = q?.true_false_quiz || [];
    if (q?.id && props.length) {
      let correctCount = 0;
      props.forEach(p => {
        if (tfUserAnswers[p.id] === p.is_correct) correctCount++;
      });
      window.GeoProgress?.recordChartTF?.(q.id, correctCount, props.length);
    }
    renderControlPanel(q);
  }

  function getDetailedCritique(q, selectedType) {
    // 1. Nếu câu hỏi đã có sẵn phản biện cụ thể trong counter_factual
    if (q?.counter_factual?.[selectedType]) {
      return q.counter_factual[selectedType];
    }

    const { years, units, categories } = describeTable(q?.data_table);
    const numYears = years.length;

    if (!numYears && (selectedType === "stacked_area" || selectedType === "line")) {
      return `Biểu đồ ${selectedType === "line" ? "Đường" : "Miền"} cần một chuỗi thời gian liên tục. Bảng này so sánh ${categories.length} cột tại cùng một thời điểm, nối chúng bằng đường là sai về bản chất vì giữa các cột không có sự chuyển tiếp.`;
    }

    // 2. Phản biện động theo chuẩn 6 quy tắc của biểu đồ.docx
    if (selectedType === "pie") {
      if (numYears >= 3) {
        return `Quy tắc Atlat & GDPT 2018: Chuỗi số liệu có từ 3 năm trở lên (${numYears} năm) KHÔNG nên vẽ biểu đồ Tròn. Việc vẽ từ 3 hình tròn trở lên làm phân tán thị giác và khó so sánh động thái chuyển dịch. Chuẩn thi THPT quy định: Nếu chỉ có cơ cấu (%) chuyển sang Biểu đồ Miền; nếu có quy mô và cơ cấu chuyển sang Biểu đồ Cột Chồng!`;
      }
      if (units.length > 1) {
        return `Biểu đồ Tròn chỉ thể hiện cơ cấu thành phần (%) của một tổng thể 100% cùng loại đơn vị. Bảng số liệu có ${units.length} đơn vị khác nhau (${units.join(", ")}) nên không thể vẽ biểu đồ Tròn!`;
      }
      return `Biểu đồ Tròn chỉ tối ưu khi đề bài yêu cầu thể hiện "cơ cấu / tỷ trọng" tại 1 hoặc tối đa 2 mốc năm. Câu hỏi này không phù hợp với biểu đồ Tròn.`;
    }

    if (selectedType === "stacked_area") {
      if (numYears <= 2) {
        return `Quy tắc Atlat & GDPT 2018: Biểu đồ Miền chỉ áp dụng cho chuỗi thời gian từ 3 năm trở lên (≥ 3 năm) để tạo thành các diện tích biến động liên tục. Với chỉ ${numYears} mốc năm, các dải miền sẽ cụt lủn và thô cứng, làm sai lệch trực quan. Trường hợp 1-2 năm này bắt buộc phải chọn Biểu đồ Tròn!`;
      }
      return `Biểu đồ Miền chỉ dùng khi thể hiện "sự thay đổi cơ cấu" / "chuyển dịch cơ cấu" qua chuỗi thời gian dài mà các thành phần có quan hệ tổng thể 100%. Bảng số liệu này không đáp ứng điều kiện đó.`;
    }

    if (selectedType === "line") {
      if (/cơ cấu|tỷ trọng|tỉ trọng/i.test(q.raw_prompt || "")) {
        return `Biểu đồ Đường biểu diễn xu hướng và tốc độ tăng trưởng qua các năm (gốc 100%). Khi đề bài nhấn mạnh "cơ cấu" hay "tỷ trọng", biểu đồ Đường không thể hiện được tính trực quan của tỉ lệ các thành phần trong 100%.`;
      }
      return `Biểu đồ Đường thích hợp nhất khi thể hiện "tốc độ tăng trưởng", "tốc độ phát triển" qua chuỗi thời gian dài. Với yêu cầu so sánh quy mô hoặc số liệu ít năm, biểu đồ Cột sẽ trực quan hơn.`;
    }

    if (selectedType === "bar") {
      if (units.length > 1) {
        return `Quy tắc biểu đồ chuẩn: Bảng số liệu có ${units.length} đơn vị đo lường khác nhau (${units.join(", ")}). Nếu vẽ trên biểu đồ Cột thông thường chỉ có 1 trục tung, các đại lượng sẽ bị lẫn lộn thang đo tỉ xích. Trường hợp này bắt buộc phải dùng Biểu đồ Kết Hợp (Combo Cột + Đường) với 2 trục tung riêng biệt!`;
      }
      if (/thay đổi cơ cấu|chuyển dịch cơ cấu/i.test(q.raw_prompt || "")) {
        return `Đề bài yêu cầu thể hiện "thay đổi cơ cấu" qua chuỗi thời gian. Biểu đồ Cột đơn/ghép dùng để so sánh quy mô độ lớn, không trực quan hóa được tỉ trọng từng thành phần trong tổng thể 100% như Biểu đồ Miền.`;
      }
      if (/tốc độ tăng trưởng/i.test(q.raw_prompt || "")) {
        return `Đề bài yêu cầu thể hiện "tốc độ tăng trưởng". Biểu đồ Đường là lựa chọn chuẩn xác nhất vì thể hiện được gia tốc và đường xu hướng, trong khi Biểu đồ Cột chỉ so sánh rời rạc từng năm.`;
      }
      return `Biểu đồ Cột đơn/ghép không phải là dạng tối ưu cho yêu cầu nhận thức và từ khóa của đề bài này.`;
    }

    if (selectedType === "bar_stacked") {
      return `Biểu đồ Cột chồng chỉ dùng khi thể hiện đồng thời cả "quy mô và cơ cấu" của các thành phần có cùng đơn vị tính và cộng lại bằng tổng thể. Không thể dùng cột chồng khi các đối tượng độc lập hoặc không có quan hệ tổng thể - bộ phận.`;
    }

    if (selectedType === "combo_bar_line") {
      if (units.length <= 1) {
        return `Biểu đồ Kết Hợp Cột + Đường (2 trục tung) chỉ dùng khi có từ 2 đối tượng khác nhau về đơn vị đo lường (ví dụ: sản lượng và giá trị). Bảng số liệu này chỉ có 1 đơn vị tính thống nhất, việc dùng 2 trục tung là sai quy chuẩn kỹ thuật biểu đồ Địa lí THPT.`;
      }
      return `Biểu đồ Kết Hợp chưa phù hợp với mục tiêu sư phạm của câu hỏi này.`;
    }

    return "Dạng biểu đồ này chưa phù hợp với yêu cầu của bảng số liệu.";
  }

  // Đánh giá 4 điểm mơ hồ theo biểu đồ.docx (Phụ lục B.3)
  function checkAmbiguousCase(q, selectedType) {
    if (!q) return { isAmbiguous: false };
    const prompt = (q.raw_prompt || "").toLowerCase();
    const { years, parts, units } = describeTable(q.data_table);
    const numYears = years.length;
    const numRows = parts.length;

    // Điểm 1: Đường vs Kết hợp khi khác đơn vị hoặc tốc độ tăng trưởng
    if ((selectedType === "line" && q.optimal_chart === "combo_bar_line") ||
        (selectedType === "combo_bar_line" && q.optimal_chart === "line")) {
      if (prompt.includes("tốc độ") || prompt.includes("tăng trưởng") || units.length > 1) {
        return {
          isAmbiguous: true,
          title: "Chấp nhận được (Tài liệu chưa phân định)",
          explanation: `Theo Mục 2 & Mục 5 tài liệu biểu đồ.docx: Khi các đối tượng khác đơn vị hoặc có yêu cầu thể hiện tốc độ tăng trưởng, cả Biểu đồ Đường (xử lý về số tương đối %) và Biểu đồ Kết Hợp (2 trục tung) đều là phương án sư phạm chấp nhận được.`
        };
      }
    }

    // Điểm 2: Tròn vs Cột chồng khi yêu cầu "quy mô và cơ cấu" qua 1-2 năm (BUG-05)
    if ((selectedType === "pie" && q.optimal_chart === "bar_stacked") ||
        (selectedType === "bar_stacked" && q.optimal_chart === "pie")) {
      if (numYears <= 2 && (prompt.includes("quy mô") || prompt.includes("cơ cấu"))) {
        return {
          isAmbiguous: true,
          title: "Chấp nhận được (Tài liệu chưa phân định)",
          explanation: `Theo Mục 1 & Mục 6 tài liệu biểu đồ.docx: Khi đề bài có 1-2 năm và yêu cầu thể hiện quy mô lẫn cơ cấu, học sinh có thể vẽ Biểu đồ Tròn (với bán kính R khác nhau) hoặc Biểu đồ Cột chồng (tỉ lệ % tuyệt đối). Cả hai đều được chấp nhận trong chấm thi THPT.`
        };
      }
    }

    // Điểm 3: Miền có từ 4 nhóm đối tượng trở lên (tài liệu BD chỉ ghi "hai hoặc ba nhóm") (BUG-05)
    if (selectedType === "stacked_area" || q.optimal_chart === "stacked_area") {
      if (numRows >= 4 && numYears >= 3 && (selectedType === "bar_stacked" || selectedType === "stacked_area")) {
        return {
          isAmbiguous: true,
          title: "Chấp nhận được (Tài liệu chưa phân định)",
          explanation: `Theo Mục 4 tài liệu biểu đồ.docx: Văn bản chỉ nêu quy tắc cho 'hai hoặc ba nhóm đối tượng'. Với ≥ 4 nhóm qua ≥ 3 năm, cả Biểu đồ Miền và Biểu đồ Cột chồng đều là giải pháp trực quan hợp lệ.`
        };
      }
    }

    // Điểm 4: Cột ghép vs Đường khi so sánh diễn biến nhiều năm cùng 1 đơn vị
    if ((selectedType === "bar" && q.optimal_chart === "line") ||
        (selectedType === "line" && q.optimal_chart === "bar")) {
      if (units.length <= 1 && numYears >= 3 && numYears <= 4 && !prompt.includes("tốc độ tăng trưởng")) {
        return {
          isAmbiguous: true,
          title: "Chấp nhận được (Tài liệu chưa phân định)",
          explanation: `Theo Mục 2 & Mục 3 tài liệu biểu đồ.docx: Với mốc 3-4 năm cùng đơn vị, Biểu đồ Cột (so sánh sự biến động độ lớn) và Biểu đồ Đường (diễn biến liên tục) đều được xem xét chấm điểm tùy thuộc trọng tâm câu hỏi.`
        };
      }
    }

    return { isAmbiguous: false };
  }

  function formatPedagogicalExplanation(exp) {
    if (!exp) return "";
    if (typeof exp === "string") return escapeHtml(exp);
    if (typeof exp === "object") {
      const parts = [exp.why_optimal, exp.pitfall_warnings].map(v => String(v || "").trim()).filter(Boolean);
      return escapeHtml(parts.join(" Lưu ý: "));
    }
    return escapeHtml(String(exp));
  }

  function renderFeedbackHtml(q, selectedType) {
    if (!q) return "";
    const isOptimal = isMatchOptimal(selectedType, q.optimal_chart);

    if (isOptimal) {
      const explanationText = formatPedagogicalExplanation(q.pedagogical_explanation || q.pedagogical_feedback) ||
        "Lựa chọn hoàn toàn phù hợp với yêu cầu từ khóa đề bài và cấu trúc bảng số liệu.";
      return `
        <div class="card-pedagogical-optimal p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 space-y-2 shadow-sm">
          <div class="flex items-center space-x-2">
            <span class="text-base">✅</span>
            <h4 class="font-bold text-xs text-emerald-800 dark:text-emerald-300">
              ${escapeHtml(q.optimal_chart_name || getChartLabel(selectedType))} là lựa chọn TỐI ƯU NHẤT!
            </h4>
          </div>
          <p class="text-xs leading-relaxed bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 text-slate-800 dark:text-slate-200 font-medium">
            ${explanationText}
          </p>
          <div class="flex items-center justify-between text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold px-1">
            <span>💡 Chuẩn kiến thức: Trích dẫn quy tắc cẩm nang Biểu đồ Địa lí THPT</span>
            <span class="font-mono bg-emerald-200/60 dark:bg-emerald-900/60 px-1.5 py-0.5 rounded">Đúng quy chuẩn</span>
          </div>
        </div>
      `;
    } else {
      const ambig = checkAmbiguousCase(q, selectedType);
      if (ambig.isAmbiguous) {
        return `
          <div class="card-pedagogical-ambiguous p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 space-y-2 shadow-sm">
            <div class="flex items-center justify-between">
              <div class="flex items-center space-x-2">
                <span class="text-base">⚖️</span>
                <h4 class="font-bold text-xs text-amber-800 dark:text-amber-300">
                  ${getChartLabel(selectedType)}: ${ambig.title}
                </h4>
              </div>
              <span class="text-[11px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                Chấp nhận được
              </span>
            </div>
            <p class="text-xs leading-relaxed bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-lg border border-amber-200 dark:border-amber-900 text-slate-800 dark:text-slate-200 font-medium">
              ${ambig.explanation}
            </p>
            <div class="flex items-center justify-between text-[11px] text-amber-800 dark:text-amber-400 font-semibold px-1">
              <span>💡 Căn cứ: Tài liệu biểu đồ.docx & Thực tế chấm thi tốt nghiệp THPT</span>
              <span class="font-mono bg-amber-200/60 dark:bg-amber-900/60 px-1.5 py-0.5 rounded">Điểm bảo lưu</span>
            </div>
          </div>
        `;
      }

      const critique = getDetailedCritique(q, selectedType);
      return `
        <div class="card-pedagogical-critique p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 space-y-2 shadow-sm">
          <div class="flex items-center justify-between">
            <div class="flex items-center space-x-2">
              <span class="text-base">⚠️</span>
              <h4 class="font-bold text-xs text-rose-700 dark:text-rose-300">
                ${getChartLabel(selectedType)}: Chưa tối ưu hoặc Sai quy tắc vẽ!
              </h4>
            </div>
            <span class="text-[11px] px-2 py-0.5 rounded-full font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-300">
              Cần sửa đổi
            </span>
          </div>
          <p class="text-xs leading-relaxed bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-lg border border-rose-200 dark:border-rose-900 text-slate-800 dark:text-slate-200 font-medium">
            ${critique}
          </p>
          <div class="text-[11px] text-rose-800 dark:text-rose-300 font-medium flex items-center space-x-1.5 pt-0.5">
            <span>👉</span>
            <span>Hãy nhìn biểu đồ vừa vẽ bên trái để thấy rõ sự bất hợp lý về mặt hình học và tỉ xích!</span>
          </div>
        </div>
      `;
    }
  }

  function selectChartType(chartType) {
    activeChartType = chartType;
    const q = questionsData[currentIndex];
    if (q?.id) {
      const ambig = checkAmbiguousCase(q, chartType);
      const isOk = chartType === q.optimal_chart || Boolean(ambig?.isAmbiguous);
      window.GeoProgress?.recordChartAttempt?.(q.id, isOk, chartType, q.topic || q.optimal_chart);
    }

    // Cập nhật lại khung tương tác chọn biểu đồ (cập nhật visual buttons & feedback card)
    const container = document.getElementById("chart-multiple-choice-container");
    if (container) {
      container.outerHTML = renderMultipleChoiceInteraction(q);
    } else {
      const feedbackCard = document.getElementById("pedagogical-feedback-card");
      if (feedbackCard) feedbackCard.innerHTML = renderFeedbackHtml(q, chartType);
    }

    // Vẽ ngay lập tức trên ECharts
    renderECharts(q, chartType);
  }

  function toggleHighlight(isChecked) {
    showHighlight = isChecked;
    renderControlPanel(questionsData[currentIndex]);
  }

  /** Số liệu đã xử lí để vẽ một dạng biểu đồ: bỏ dòng tổng, xoay bảng, đổi ra % khi dạng đó cần %. */
  function getChartSeries(q, chartType) {
    const t = describeTable(q?.data_table);
    let { categories } = t;
    let rows = ["pie", "stacked_area", "bar_stacked"].includes(chartType) ? t.parts : t.rows;

    if (t.columnUnits.length > 1 && chartType === "combo_bar_line") {
      // Mỗi cột là một đại lượng có đơn vị riêng: mỗi đại lượng phải thành một chuỗi
      const turned = transposeTable(t.headers, t.parts);
      return { categories: turned.headers.slice(1), rows: turned.rows };
    }
    if (t.columnUnits.length > 1 && chartType === "pie") {
      const keep = Math.max(0, categories.findIndex(c => splitUnit(c).unit === "%"));
      categories = [categories[keep]];
      rows = rows.map(r => ({ ...r, values: [r.values[keep]] }));
    }
    if (chartType === "stacked_area" && !t.sums.every(s => Math.abs(s - 100) <= 2.5)) {
      rows = rows.map(r => ({ ...r, unit: "%", values: r.values.map((v, i) => v === null || !t.sums[i] ? null : Math.round(v / t.sums[i] * 1000) / 10) }));
    }
    if (chartType === "line" && q?.needs_index) {
      rows = rows.map(r => ({ ...r, unit: "%", values: r.values.map(v => v === null || !r.values[0] ? null : Math.round(v / r.values[0] * 1000) / 10) }));
    }
    return { categories, rows };
  }

  // Khung Trái: Apache ECharts Engine cho cả 6 Dạng Biểu Đồ
  function renderECharts(q, chartType) {
    const canvas = document.getElementById("chart-visual-canvas");
    if (!canvas || !q) return;

    if (!chartType) {
      if (echartInstance) {
        echartInstance.dispose();
        echartInstance = null;
      }
      canvas.innerHTML = `
        <div class="h-full min-h-[300px] flex flex-col items-center justify-center p-6 text-center space-y-3 bg-slate-50/50 dark:bg-slate-800/20 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
          <div class="w-14 h-14 rounded-2xl bg-blue-100 dark:bg-blue-950/60 flex items-center justify-center text-3xl shadow-sm">
            📊
          </div>
          <div class="space-y-1">
            <h4 class="font-bold text-sm text-slate-800 dark:text-slate-200">Khung Vẽ Biểu Đồ Trực Quan</h4>
            <p class="text-xs text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
              Hãy phân tích bảng số liệu và bấm chọn 1 trong 6 dạng biểu đồ bên phải để đối chiếu hình học.
            </p>
          </div>
        </div>
      `;
      return;
    }

    if (echartInstance) {
      echartInstance.dispose();
    }
    echartInstance = echarts.init(canvas);

    const isDark = document.documentElement.classList.contains("dark");
    const textColor = isDark ? "#E2E8F0" : "#334155";
    const axisLineColor = isDark ? "#475569" : "#CBD5E1";
    const splitLineColor = isDark ? "#1E293B" : "#F1F5F9";

    const { categories, rows } = getChartSeries(q, chartType);

    const modernColors = ['#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#EF4444', '#14B8A6'];
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
    // Nhãn hình quạt: một hình thì ghi tên và phần trăm; nhiều hình thì chỉ ghi phần trăm (tên đã có ở chú giải), tránh bị cắt chữ
    const pieLabel = showName => ({
      formatter: p => `${showName ? p.name + "\n" : ""}${formatNumber(p.percent, 1)}%`,
      lineHeight: 15, fontSize: showName ? 11 : 12, fontWeight: showName ? "normal" : "bold", fontFamily: 'Be Vietnam Pro', color: textColor
    });

    let option = {
      color: modernColors,
      title: {
        text: `${q.title || 'Biểu đồ'} - [Dạng: ${getChartLabel(chartType)}]`,
        left: "center",
        top: 6,
        textStyle: { fontSize: isMobile ? 11 : 13, fontWeight: "bold", fontFamily: 'Be Vietnam Pro', color: textColor }
      },
      toolbox: {
        show: !isMobile,
        right: 15,
        top: 6,
        itemSize: 13,
        iconStyle: { borderColor: textColor },
        emphasis: { iconStyle: { borderColor: "#3B82F6" } },
        feature: {
          saveAsImage: {
            title: "Tải ảnh PNG",
            pixelRatio: 2,
            name: (q.title || "bieu_do_dia_ly").replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9]/g, "_")
          },
          dataZoom: {
            yAxisIndex: "none",
            title: { zoom: "Phóng to vùng", back: "Khôi phục" }
          },
          dataView: {
            title: "Bảng số liệu",
            readOnly: true,
            backgroundColor: isDark ? "#0F172A" : "#FFFFFF",
            textareaColor: isDark ? "#1E293B" : "#F8FAFC",
            textareaBorderColor: isDark ? "#334155" : "#CBD5E1",
            textColor: textColor,
            buttonColor: "#2563EB",
            buttonTextColor: "#FFFFFF",
            lang: ["Bảng số liệu chi tiết", "Đóng", "Làm mới"]
          },
          restore: { title: "Đặt lại góc nhìn" }
        }
      },
      tooltip: {
        trigger: (chartType === "pie") ? "item" : "axis",
        backgroundColor: isDark ? "rgba(15, 23, 42, 0.96)" : "rgba(255, 255, 255, 0.96)",
        borderColor: isDark ? "#334155" : "#E2E8F0",
        textStyle: { fontFamily: 'Be Vietnam Pro', fontSize: 12, color: textColor }
      },
      legend: {
        top: isMobile ? 46 : 36,
        type: "scroll",
        pageIconColor: textColor,
        pageIconInactiveColor: axisLineColor,
        pageTextStyle: { color: textColor, fontSize: 11 },
        textStyle: { fontSize: 11, fontFamily: 'Be Vietnam Pro', color: textColor }
      },
      grid: {
        top: isMobile ? 86 : 76,
        right: isMobile ? 20 : 60,
        bottom: isMobile ? 40 : 60,
        left: isMobile ? 20 : 60,
        containLabel: true
      }
    };

    // 1. Biểu đồ Đường (line)
    if (chartType === "line") {
      option.xAxis = { 
        type: "category", 
        data: categories, 
        boundaryGap: false,
        axisLine: { lineStyle: { color: axisLineColor } },
        axisLabel: { color: textColor, hideOverlap: true, interval: 0, rotate: 15, fontFamily: 'Be Vietnam Pro' }
      };
      option.yAxis = { 
        type: "value",
        axisLine: { lineStyle: { color: axisLineColor } },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor }
      };
      option.series = rows.map(r => ({
        name: r.name,
        type: "line",
        data: r.values,
        smooth: false,
        symbolSize: 8,
        lineStyle: { width: 3 }
      }));
    }
    // 2. Biểu đồ Cột Đơn / Cột ghép / Thanh Ngang (bar)
    else if (chartType === "bar" || chartType === "bar_single" || chartType === "bar_grouped" || chartType === "bar_horizontal") {
      const isHorizontalTarget = q.optimal_chart === "bar_horizontal" || chartType === "bar_horizontal" || q.render_orientation === "horizontal";

      if (isHorizontalTarget) {
        // Vẽ dạng Thanh Ngang
        option.xAxis = { 
          type: "value",
          axisLine: { lineStyle: { color: axisLineColor } },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor }
        };
        option.yAxis = { 
          type: "category", 
          data: rows.map(r => r.name),
          axisLine: { lineStyle: { color: axisLineColor } },
          axisLabel: { color: textColor, fontFamily: 'Be Vietnam Pro' }
        };
        option.series = categories.map((cat, cIdx) => ({
          name: cat,
          type: "bar",
          data: rows.map(r => r.values[cIdx] || 0),
          barMaxWidth: 24
        }));
      } else {
        // Vẽ dạng Cột Đứng
        option.xAxis = { 
          type: "category", 
          data: categories,
          axisLine: { lineStyle: { color: axisLineColor } },
          axisLabel: { color: textColor, hideOverlap: true, interval: 0, rotate: 15, fontFamily: 'Be Vietnam Pro' }
        };
        option.yAxis = { 
          type: "value",
          axisLine: { lineStyle: { color: axisLineColor } },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor }
        };
        option.series = rows.map(r => ({
          name: r.name,
          type: "bar",
          data: r.values,
          barMaxWidth: rows.length > 2 ? 24 : 36,
          barGap: '15%'
        }));
      }
    }
    // 3. Biểu đồ Cột Chồng (bar_stacked)
    else if (chartType === "bar_stacked") {
      option.xAxis = { 
        type: "category", 
        data: categories,
        axisLine: { lineStyle: { color: axisLineColor } },
        axisLabel: { color: textColor, hideOverlap: true, interval: 0, rotate: 15, fontFamily: 'Be Vietnam Pro' }
      };
      option.yAxis = { 
        type: "value",
        axisLine: { lineStyle: { color: axisLineColor } },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor }
      };
      option.series = rows.map(r => ({
        name: r.name,
        type: "bar",
        stack: "Total",
        data: r.values,
        barMaxWidth: 38
      }));
    }
    // 4. Biểu đồ Miền Chồng (stacked_area)
    else if (chartType === "stacked_area") {
      option.xAxis = { 
        type: "category", 
        data: categories, 
        boundaryGap: false,
        axisLine: { lineStyle: { color: axisLineColor } },
        axisLabel: { color: textColor, hideOverlap: true, interval: 0, rotate: 15, fontFamily: 'Be Vietnam Pro' }
      };
      option.yAxis = { 
        type: "value", 
        max: 100,
        axisLine: { lineStyle: { color: axisLineColor } },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, formatter: '{value}%' }
      };
      option.series = rows.map(r => ({
        name: r.name,
        type: "line",
        stack: "Total",
        smooth: false,
        areaStyle: { opacity: 0.8 },
        data: r.values
      }));
    }
    // 5. Biểu đồ Tròn (pie) - Bố cục Chuẩn Sư phạm Địa lí (Không đè chữ, Legend dưới đáy)
    else if (chartType === "pie") {
      delete option.grid;
      const numYears = categories.length;

      // Đưa Chú giải (Legend) xuống đáy biểu đồ để tiêu đề và nhãn năm thoáng đạt
      option.legend = {
        bottom: 8,
        left: "center",
        type: "scroll",
        itemGap: 16,
        textStyle: { fontSize: isMobile ? 10 : 11, fontFamily: 'Be Vietnam Pro', color: textColor }
      };

      const baseTitle = {
        text: `${q.title || 'Biểu đồ'} - [Dạng: ${getChartLabel(chartType)}]`,
        left: "center",
        top: 8,
        textStyle: { fontSize: isMobile ? 11 : 13, fontWeight: "bold", fontFamily: 'Be Vietnam Pro', color: textColor }
      };

      const formatYearLabel = (raw) => {
        const str = String(raw || "").trim();
        return /^(19|20)\d{2}/.test(str) ? `Năm ${str}` : str;
      };

      if (numYears <= 1) {
        option.title = [
          baseTitle,
          {
            text: categories[0] ? formatYearLabel(categories[0]) : "Cơ cấu",
            left: "50%",
            top: isMobile ? "78%" : "82%",
            textAlign: "center",
            textStyle: { fontSize: 12, fontWeight: "bold", color: textColor, fontFamily: 'Be Vietnam Pro' }
          }
        ];
        option.series = [{
          name: categories[0] || "Cơ cấu",
          type: "pie",
          radius: isMobile ? "44%" : "48%",
          center: ["50%", "47%"],
          avoidLabelOverlap: true,
          labelLine: { length: 8, length2: 12 },
          data: rows.map(r => ({ name: r.name, value: r.values[0] || 0 })),
          label: pieLabel(true)
        }];
      } else if (numYears === 2) {
        // Số liệu gốc: bán kính tỉ lệ với căn bậc hai của quy mô. Số liệu %: không biết quy mô nên vẽ bằng nhau.
        const totals = [0, 1].map(i => Math.max(0, rows.reduce((s, r) => s + (r.values[i] || 0), 0)));
        const largest = Math.max(...totals, 1);
        const maxRadius = isMobile ? 26 : 32;
        const radius = totals.map(s => `${Math.max(maxRadius * 0.35, maxRadius * Math.sqrt(Math.max(0, s) / largest)).toFixed(1)}%`);
        option.title = [
          baseTitle,
          {
            text: formatYearLabel(categories[0]),
            left: "28%",
            top: isMobile ? "78%" : "80%",
            textAlign: "center",
            textStyle: { fontSize: 12, fontWeight: "bold", color: textColor, fontFamily: 'Be Vietnam Pro' }
          },
          {
            text: formatYearLabel(categories[1]),
            left: "72%",
            top: isMobile ? "78%" : "80%",
            textAlign: "center",
            textStyle: { fontSize: 12, fontWeight: "bold", color: textColor, fontFamily: 'Be Vietnam Pro' }
          }
        ];
        option.series = [
          {
            name: categories[0],
            type: "pie",
            radius: radius[0],
            center: ["28%", "46%"],
            avoidLabelOverlap: true,
            labelLine: { length: 6, length2: 10 },
            data: rows.map(r => ({ name: r.name, value: r.values[0] || 0 })),
            label: pieLabel(false)
          },
          {
            name: categories[1],
            type: "pie",
            radius: radius[1],
            center: ["72%", "46%"],
            avoidLabelOverlap: true,
            labelLine: { length: 6, length2: 10 },
            data: rows.map(r => ({ name: r.name, value: r.values[1] || 0 })),
            label: pieLabel(false)
          }
        ];
      } else if (numYears === 3) {
        option.title = [
          baseTitle,
          {
            text: formatYearLabel(categories[0]),
            left: "18%",
            top: isMobile ? "76%" : "78%",
            textAlign: "center",
            textStyle: { fontSize: 11, fontWeight: "bold", color: textColor, fontFamily: 'Be Vietnam Pro' }
          },
          {
            text: formatYearLabel(categories[1]),
            left: "50%",
            top: isMobile ? "76%" : "78%",
            textAlign: "center",
            textStyle: { fontSize: 11, fontWeight: "bold", color: textColor, fontFamily: 'Be Vietnam Pro' }
          },
          {
            text: formatYearLabel(categories[2]),
            left: "82%",
            top: isMobile ? "76%" : "78%",
            textAlign: "center",
            textStyle: { fontSize: 11, fontWeight: "bold", color: textColor, fontFamily: 'Be Vietnam Pro' }
          }
        ];
        option.series = [
          {
            name: categories[0],
            type: "pie",
            radius: isMobile ? "16%" : "19%",
            center: ["18%", "46%"],
            avoidLabelOverlap: true,
            labelLine: { length: 4, length2: 8 },
            data: rows.map(r => ({ name: r.name, value: r.values[0] || 0 })),
            label: { formatter: p => `${formatNumber(p.percent, 1)}%`, fontSize: 11, color: textColor }
          },
          {
            name: categories[1],
            type: "pie",
            radius: isMobile ? "18%" : "21%",
            center: ["50%", "46%"],
            avoidLabelOverlap: true,
            labelLine: { length: 4, length2: 8 },
            data: rows.map(r => ({ name: r.name, value: r.values[1] || 0 })),
            label: { formatter: p => `${formatNumber(p.percent, 1)}%`, fontSize: 11, color: textColor }
          },
          {
            name: categories[2],
            type: "pie",
            radius: isMobile ? "20%" : "23%",
            center: ["82%", "46%"],
            avoidLabelOverlap: true,
            labelLine: { length: 4, length2: 8 },
            data: rows.map(r => ({ name: r.name, value: r.values[2] || 0 })),
            label: { formatter: p => `${formatNumber(p.percent, 1)}%`, fontSize: 11, color: textColor }
          }
        ];
      } else {
        // >= 4 năm (Trường hợp phản biện: chia lưới đều để các hình tròn không đè lên nhau)
        const cols = Math.ceil(Math.sqrt(numYears));
        const gridRows = Math.ceil(numYears / cols);
        const rPct = Math.max(9, Math.round(28 / Math.max(cols, gridRows)));
        option.title = [
          baseTitle,
          {
            text: "⚠️ Từ 3 mốc năm trở lên nên dùng biểu đồ Miền, không dùng nhiều hình tròn.",
            left: "center",
            bottom: 24,
            textStyle: { fontSize: 11, color: "#EF4444", fontWeight: "bold", fontFamily: 'Be Vietnam Pro' }
          }
        ];
        option.series = categories.map((cat, idx) => {
          const row = Math.floor(idx / cols);
          const col = idx % cols;
          const xPct = Math.round(((col + 0.5) / cols) * 80 + 10);
          const yPct = Math.round(((row + 0.5) / gridRows) * 56 + 22);
          return {
            name: cat,
            type: "pie",
            radius: `${rPct}%`,
            center: [`${xPct}%`, `${yPct}%`],
            data: rows.map(r => ({ name: r.name, value: Math.max(0, r.values[idx] || 0) })),
            label: { formatter: p => `${formatNumber(p.percent, 1)}%`, fontSize: 11, color: textColor }
          };
        });
      }
    }
    // 6. Biểu đồ Kết Hợp (combo_bar_line - 2 Trục Tung)
    else if (chartType === "combo_bar_line") {
      option.xAxis = { 
        type: "category", 
        data: categories,
        axisLine: { lineStyle: { color: axisLineColor } },
        axisLabel: { color: textColor, hideOverlap: true, interval: 0, rotate: 15, fontFamily: 'Be Vietnam Pro' }
      };

      // Trục trái: đơn vị của dòng đầu. Trục phải: đơn vị khác đầu tiên gặp được.
      const unit0 = rows[0]?.unit || "";
      const unit1 = rows.map(r => r.unit || "").find(u => u && u !== unit0) || unit0;
      const hasTwoUnits = !!unit0 && unit1 !== unit0;

      option.yAxis = [
        { 
          type: "value", 
          name: unit0,
          axisLine: { lineStyle: { color: axisLineColor } },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor }
        },
        { 
          type: "value", 
          name: unit1,
          axisLine: { lineStyle: { color: axisLineColor } },
          splitLine: { show: false },
          axisLabel: { color: textColor }
        }
      ];

      if (rows.length >= 2) {
        option.series = rows.map((r, i) => {
          const asBar = i === 0 || (hasTwoUnits && (r.unit || "") === unit0);
          return asBar
            ? { name: r.name, type: "bar", data: r.values, barMaxWidth: 30 }
            : {
                name: r.name,
                type: "line",
                yAxisIndex: hasTwoUnits ? 1 : 0,
                data: r.values,
                lineStyle: { width: 3 },
                symbolSize: 8
              };
        });
      } else if (rows.length === 1) {
        option.yAxis = [option.yAxis[0]];
        option.series = [
          {
            name: rows[0].name,
            type: "bar",
            data: rows[0].values,
            barMaxWidth: 30
          }
        ];
      }
    }

    // Số trên trục và chú thích ghi theo kiểu Việt Nam; tên trục đủ đậm để đọc được
    for (const axis of [option.xAxis, option.yAxis].flat()) {
      if (axis?.type !== "value") continue;
      axis.nameTextStyle = { color: textColor, fontFamily: 'Be Vietnam Pro' };
      axis.axisLabel.formatter ??= v => formatNumber(v);
    }
    option.tooltip.valueFormatter = v => v === null || v === undefined ? "không có số liệu" : formatNumber(v, 3);

    // Tiêu đề dài không được đè lên thanh công cụ ở góc phải
    const mainTitle = Array.isArray(option.title) ? option.title[0] : option.title;
    mainTitle.left = 12;
    Object.assign(mainTitle.textStyle, { width: Math.max(160, canvas.clientWidth - (isMobile ? 24 : 170)), overflow: "truncate" });

    echartInstance.setOption(option);
  }

  // Render Cẩm Nang 6 Dạng Biểu Đồ Trọng Tâm (Tab 2)
  function renderKeywordGuide() {
    const container = document.getElementById("chart-guide-view");
    if (!container) return;

    if (!keywordGuide || keywordGuide.length === 0) {
      if (window.ATLAT_DATA?.keyword_guide && window.ATLAT_DATA.keyword_guide.length > 0) {
        keywordGuide = window.ATLAT_DATA.keyword_guide;
      } else {
        container.innerHTML = `<div class="p-4 text-center text-slate-400">Đang tải cẩm nang...</div>`;
        return;
      }
    }

    const cardsHtml = keywordGuide.map(item => {
      const kws = (item.golden_keywords || []).map(k => `
        <span class="inline-block px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 mr-1 mb-1 border border-blue-200 dark:border-blue-800">
          "${escapeHtml(k)}"
        </span>
      `).join("");

      return `
        <div class="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5">
          <div class="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
            <h4 class="font-bold text-xs text-slate-900 dark:text-white flex items-center space-x-1.5">
              <span class="text-base">${getChartIcon(item.chart_type)}</span>
              <span>${escapeHtml(item.chart_name)}</span>
            </h4>
            <span class="text-[11px] px-2 py-0.5 rounded-full font-bold bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
              ${escapeHtml(item.time_rule)}
            </span>
          </div>

          <div>
            <span class="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 block mb-1">Từ Khóa Vàng Nhận Dạng:</span>
            <div class="flex flex-wrap">${kws}</div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div class="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
              <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">Đơn vị thường gặp:</span>
              <span class="text-slate-700 dark:text-slate-200 font-medium">${escapeHtml((item.typical_units || []).join(", ") || "N/A")}</span>
            </div>
            <div class="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
              <span class="text-[11px] font-bold text-amber-700 dark:text-amber-400 block">Bẫy THPT cần tránh:</span>
              <span class="text-amber-900 dark:text-amber-200 font-medium text-[11px] leading-tight block">${escapeHtml(item.critical_traps)}</span>
            </div>
          </div>

          ${item.example_prompt ? `
            <div class="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
              <span class="font-bold text-slate-800 dark:text-slate-200">Ví dụ chuẩn SGK & Atlat: </span>
              ${escapeHtml(item.example_prompt)}
            </div>
          ` : ''}
        </div>
      `;
    }).join("");

    container.innerHTML = `
      <div class="space-y-3">
        <div class="bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-3.5 rounded-xl shadow-sm space-y-1">
          <h3 class="font-bold text-xs flex items-center space-x-1.5">
            <span>📖</span>
            <span>Cẩm Nang Bóc Tách Từ Khóa & 6 Dạng Biểu Đồ Trọng Tâm (Chuẩn GDPT 2018)</span>
          </h3>
          <p class="text-[11px] text-blue-100 leading-relaxed">
            Học sinh chỉ cần đối chiếu 3 bước: <strong>(1) Số mốc năm</strong> → <strong>(2) Số loại đơn vị tính</strong> → <strong>(3) Tổng có bằng 100% không</strong> để chọn chính xác 100% trong 5 giây!
          </p>
        </div>
        <div class="space-y-3">
          ${cardsHtml}
        </div>
      </div>
    `;
  }

  function getChartLabel(t) {
    const map = {
      pie: "Biểu đồ Tròn (Pie)",
      stacked_area: "Biểu đồ Miền (Stacked Area)",
      line: "Biểu đồ Đường (Line)",
      bar: "Biểu đồ Cột Đơn/Ghép (Bar)",
      bar_single: "Biểu đồ Cột Đơn",
      bar_grouped: "Biểu đồ Cột Ghép",
      bar_stacked: "Biểu đồ Cột Chồng (Stacked Bar)",
      combo_bar_line: "Biểu đồ Kết Hợp Cột + Đường (Combo)",
      bar_horizontal: "Biểu đồ Thanh Ngang"
    };
    return map[t] || t;
  }

  function getChartIcon(t) {
    const map = {
      pie: "🥧",
      stacked_area: "🏔️",
      line: "📈",
      bar: "📊",
      bar_single: "📊",
      bar_grouped: "📶",
      bar_stacked: "🥞",
      combo_bar_line: "📉📊",
      bar_horizontal: "📋"
    };
    return map[t] || "📊";
  }

  // ===========================================================================
  // AI TABLE ANALYZER & CUSTOM DATA INTERACTION (Tab 3)
  // ===========================================================================
  const CUSTOM_SAMPLES = [
    {
      id: 1,
      title: "Chuyển dịch cơ cấu GDP 4 năm (%)",
      prompt: "Theo bảng số liệu, để thể hiện sự chuyển dịch cơ cấu GDP phân theo khu vực kinh tế nước ta giai đoạn 2015 - 2024, dạng biểu đồ nào sau đây thích hợp nhất?",
      text: "Năm\t2015\t2018\t2021\t2024\nNông, lâm, thủy sản (%)\t17.0\t15.5\t13.2\t11.8\nCông nghiệp và xây dựng (%)\t36.7\t37.2\t38.1\t37.6\nDịch vụ (%)\t46.3\t47.3\t48.7\t50.6"
    },
    {
      id: 2,
      title: "Tốc độ tăng trưởng than, dầu, khí (%)",
      prompt: "Theo bảng số liệu, để thể hiện tốc độ tăng trưởng sản lượng các sản phẩm năng lượng nước ta giai đoạn 2015 - 2024, dạng biểu đồ nào sau đây thích hợp nhất?",
      text: "Năm\t2015\t2018\t2021\t2024\nThan sạch (%)\t100.0\t93.5\t108.4\t115.2\nDầu thô (%)\t100.0\t125.8\t65.2\t54.6\nKhí tự nhiên (%)\t100.0\t112.4\t102.8\t88.5"
    },
    {
      id: 3,
      title: "Quy mô và cơ cấu 2 năm",
      prompt: "Theo bảng số liệu, để thể hiện quy mô và cơ cấu giá trị sản xuất nông, lâm, thủy sản nước ta năm 2015 và 2024, dạng biểu đồ nào sau đây thích hợp nhất?",
      text: "Năm\t2015\t2024\nNông nghiệp (Nghìn tỉ đồng)\t680.5\t1085.6\nLâm nghiệp (Nghìn tỉ đồng)\t35.2\t76.8\nThủy sản (Nghìn tỉ đồng)\t220.4\t428.5"
    },
    {
      id: 4,
      title: "Sản lượng & Giá trị khác đơn vị",
      prompt: "Theo bảng số liệu, để thể hiện sản lượng lúa và giá trị sản xuất ngành trồng trọt nước ta giai đoạn 2015 - 2024, dạng biểu đồ nào sau đây thích hợp nhất?",
      text: "Năm\t2015\t2018\t2021\t2024\nSản lượng lúa (Triệu tấn)\t44.0\t43.9\t43.8\t43.5\nGiá trị sản xuất (Nghìn tỉ đồng)\t480.2\t530.5\t580.1\t640.8"
    }
  ];

  // ---------------------------------------------------------------------------
  // ĐỌC BẢNG SỐ LIỆU
  // ---------------------------------------------------------------------------
  const YEAR_LABEL = /^(?:năm\s*)?(?:19|20)\d{2}(?:\s*[-–]\s*(?:19|20)\d{2})?\s*\(?\**\)?$/i;
  const isYearLabel = label => YEAR_LABEL.test(String(label ?? "").trim());

  // Chữ trong ngoặc chỉ được coi là đơn vị khi mọi từ đều thuộc danh sách này.
  // Nhờ vậy "Dịch vụ (Khu vực III)" hay "Quy mô GDP (giá hiện hành)" không bị hiểu nhầm là đơn vị.
  const UNIT_WORDS = new Set(stripAccents("% ‰ trăm nghìn ngàn vạn triệu tỉ tỷ tấn tạ yến kg g ha hecta héc-ta km km2 km² m m2 m² m3 m³ mm cm " +
    "người lượt khách hành hộ thuê bao đồng vnd usd đô la mỹ kw kwh mw mwh gw gwh con cái chiếc bộ đôi lít thùng quả cây cuốn " +
    "trang bao viên sản phẩm mét khối vuông °c oc calo kcal tkm giờ ngày tháng năm lần điểm lao động").split(" "));
  const NOT_UNIT_ALONE = new Set(stripAccents("năm tháng ngày lao động").split(" "));

  function asUnit(text) {
    const unit = String(text || "").trim().replace(/^(đơn vị( tính)?|đvt?)\s*[:.]?\s*/i, "").trim();
    const words = stripAccents(unit).split(/[\s/.*·]+/).filter(Boolean);
    if (!words.length || !words.every(w => UNIT_WORDS.has(w)) || words.every(w => NOT_UNIT_ALONE.has(w))) return "";
    return unit;
  }

  function splitUnit(label) {
    const text = String(label ?? "").trim();
    for (const m of text.matchAll(/\(([^()]*)\)/g)) {
      const unit = asUnit(m[1]);
      if (unit) return { name: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim() || text, unit };
    }
    return { name: text, unit: "" };
  }

  const isMissingCell = s => /^([-–—]|…|\.{2,3}|n\/?a)?$/i.test(s);
  const cleanNumber = raw => String(raw ?? "").replace(/[\s\u00a0\u202f%‰*]/g, "").replace(/^[−–—](?=\d)/, "-");

  /**
   * Đổi các ô chữ thành số theo cách ghi của Việt Nam (dấu phẩy là dấu thập phân), đồng thời chấp nhận dấu chấm.
   * "1.234.567" là 1 234 567. Ô "8.044" chỉ là 8,044 khi những ô khác cho thấy bảng dùng dấu chấm thập phân.
   */
  function parseNumbers(grid) {
    const cells = grid.flat().map(cleanNumber);
    const dotDecimal = cells.some(c => /^-?\d+\.(\d{1,2}|\d{4,})$/.test(c)) && !cells.some(c => /^-?\d+,\d+$/.test(c) && !/,\d{3}$/.test(c));
    return grid.map(row => row.map(raw => {
      let s = cleanNumber(raw);
      if (isMissingCell(s)) return null;
      const dots = s.split(".").length - 1, commas = s.split(",").length - 1;
      if (dots && commas) {
        s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
      } else if (dots > 1 || commas > 1) {
        s = s.replace(/[.,]/g, "");
      } else if (dots && /^-?[1-9]\d{0,2}\.\d{3}$/.test(s) && !dotDecimal) {
        s = s.replace(".", "");
      } else if (commas) {
        s = dotDecimal && /^-?[1-9]\d{0,2},\d{3}$/.test(s) ? s.replace(",", "") : s.replace(",", ".");
      }
      return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
    }));
  }

  // Một "từ" có dạng số hoặc ký hiệu trống, dùng để tách bảng chỉ cách nhau bằng dấu cách (chữ đọc từ ảnh)
  const isNumberToken = t => /^[-−–]?\d[\d.,]*[%‰]?$/.test(t) || /^([-–—…]|\.{2,3})$/.test(t);

  function splitLooseRow(line, columnCount) {
    const tokens = line.split(/\s+/);
    let start = tokens.length;
    while (start > 0 && isNumberToken(tokens[start - 1])) start--;
    if (start === tokens.length) return null;
    let numbers = tokens.slice(start);
    let name = tokens.slice(0, start);
    if (!name.length && isYearLabel(numbers[0])) name = [numbers.shift()];
    // "1 085,6" bị tách thành hai từ: ghép lại khi số ô đang nhiều hơn số cột
    for (let i = numbers.length - 1; i > 0 && columnCount && numbers.length > columnCount; i--) {
      if (/^\d{3}([.,]\d+)?$/.test(numbers[i]) && /^-?\d{1,3}$/.test(numbers[i - 1])) numbers.splice(i - 1, 2, numbers[i - 1] + numbers[i]);
    }
    while (columnCount && numbers.length > columnCount) name.push(numbers.shift());
    return [name.join(" "), ...numbers];
  }

  function parseLooseTable(lines, warnings) {
    const headTokens = lines[0].split(/\s+/);
    let first = headTokens.length;
    while (first > 0 && isYearLabel(headTokens[first - 1])) first--;
    let headers;
    if (first < headTokens.length) {
      headers = [headTokens.slice(0, first).join(" ") || "Năm", ...headTokens.slice(first)];
    } else {
      const counts = lines.slice(1).map(l => splitLooseRow(l)).filter(Boolean).map(r => r.length - 1);
      const n = counts.sort((a, b) => counts.filter(c => c === b).length - counts.filter(c => c === a).length)[0];
      if (!n) return null;
      if (headTokens.length === n + 1) headers = headTokens;
      else {
        headers = [headTokens[0], ...Array.from({ length: n }, (_, i) => `Cột ${i + 1}`)];
        warnings.push("Không tách được tên các cột. Hãy sửa dòng đầu, mỗi cột cách nhau một phím Tab.");
      }
    }
    const rows = lines.slice(1).map(l => splitLooseRow(l, headers.length - 1)).filter(Boolean);
    return [headers, ...rows];
  }

  /** Trả về { headers, rows: [{ name, unit, values }], warnings } hoặc null khi không có bảng. Ô trống là null, không phải 0. */
  function parsePastedTable(rawText) {
    const warnings = [];
    let defaultUnit = "";
    const lines = String(rawText || "").normalize("NFC").split(/\r?\n/).map(l => l.trimEnd()).filter(l => {
      if (!l.trim() || /^[\s|:+-]+$/.test(l)) return false;
      const caption = l.trim().match(/^\(?\s*đơn vị[^:]*:\s*([^)]+)\)?$/i);
      if (caption && !/\t/.test(l)) { defaultUnit = asUnit(caption[1]) || defaultUnit; return false; }
      return true;
    });
    if (lines.length < 2) return null;

    const head = lines[0];
    let delimiter = null;
    if (head.includes("\t")) delimiter = /\t/;
    else if (head.includes("|")) delimiter = /\|/;
    else if (head.includes(";")) delimiter = /;/;
    else if (/\S\s{2,}\S/.test(head)) delimiter = /\s{2,}/;
    else if (head.split(",").length > 2) delimiter = /,/;

    const tidy = c => c.trim().replace(/^['"]|['"]$/g, "").trim();
    const grid = delimiter
      ? lines.map(l => (String(delimiter) === "/\\|/" ? l.trim().replace(/^\||\|$/g, "") : l).split(delimiter).map(tidy))
      : parseLooseTable(lines.map(l => l.trim()), warnings);
    if (!grid) return null;

    const headers = grid[0];
    while (headers.length > 2 && !headers[headers.length - 1]) headers.pop();
    if (headers.length < 2) return null;
    if (!headers[0]) headers[0] = "Chỉ tiêu";
    const width = headers.length - 1;

    const body = grid.slice(1).filter(r => r.length > 1 && r.slice(1).some(c => /\d/.test(c)));
    if (!body.length) return null;
    const cells = body.map(r => {
      const values = r.slice(1);
      if (values.slice(width).some(Boolean)) warnings.push(`Dòng "${r[0]}" có nhiều ô hơn số cột, phần thừa bị bỏ.`);
      return Array.from({ length: width }, (_, i) => values[i] ?? "");
    });
    const numbers = parseNumbers(cells);

    const rows = body.map((r, i) => {
      const { name, unit } = splitUnit(r[0]);
      const gaps = [];
      const values = numbers[i].map((v, c) => {
        if (v !== null && !Number.isNaN(v)) return v;
        gaps.push(`${headers[c + 1]}${Number.isNaN(v) ? ` ("${cells[i][c]}")` : ""}`);
        return null;
      });
      if (gaps.length) warnings.push(`Dòng "${name}" thiếu hoặc không đọc được số ở cột ${gaps.join(", ")}.`);
      return { name, unit: unit || defaultUnit, values };
    });
    return { headers, rows, warnings };
  }

  // ---------------------------------------------------------------------------
  // MÔ TẢ BẢNG: dùng chung cho phân tích đề, phản biện và vẽ biểu đồ
  // ---------------------------------------------------------------------------
  /** Các đơn vị khác nhau, không phân biệt hoa thường và lỗi dấu ("Triệu tấn" và "triêu tấn" là một). */
  const uniqUnits = list => [...new Map(list.filter(Boolean).map(u => [stripAccents(u).replace(/ty/g, "ti"), u])).values()];

  function transposeTable(headers, rows) {
    const rowUnit = uniqUnits(rows.map(r => asUnit(r.unit)));
    return {
      headers: [headers[0], ...rows.map(r => r.name)],
      rows: headers.slice(1).map((label, i) => {
        const { name, unit } = splitUnit(label);
        return { name, unit: unit || (rowUnit.length === 1 ? rowUnit[0] : ""), values: rows.map(r => r.values[i] ?? null) };
      })
    };
  }

  /** Bỏ dòng tổng: "Tổng số", hoặc dòng "Tổng …", "Cả nước" có giá trị đúng bằng tổng các dòng còn lại. */
  function withoutTotals(rows) {
    const parts = rows.filter(r => {
      const name = r.name.trim();
      if (/^tổng\s*(số|cộng)?$/i.test(name)) return false;
      if (!/^(tổng\s|cả nước|toàn quốc)/i.test(name) || rows.length < 3) return true;
      const others = rows.filter(o => o !== r && !/^tổng\s*(số|cộng)?$/i.test(o.name.trim()));
      return !r.values.every((v, i) => {
        const sum = others.reduce((s, o) => s + (o.values[i] || 0), 0);
        return v !== null && sum > 0 && Math.abs(sum - v) <= Math.abs(v) * 0.015;
      });
    });
    return parts.length ? parts : rows;
  }

  function describeTable(table) {
    let headers = (table?.headers || []).map(h => String(h ?? ""));
    let rows = normalizeRows(table?.rows);
    const columnsAreYears = headers.length > 1 && headers.slice(1).every(isYearLabel);
    const rowsAreYears = !columnsAreYears && rows.length > 0 && rows.every(r => isYearLabel(r.name));
    if (rowsAreYears) ({ headers, rows } = transposeTable(headers, rows));

    const categories = headers.slice(1);
    const years = columnsAreYears || rowsAreYears ? categories : [];
    const parts = withoutTotals(rows);
    const rowUnits = uniqUnits(parts.map(r => asUnit(r.unit)));
    const columnUnits = years.length ? [] : uniqUnits(categories.map(c => splitUnit(c).unit));
    const units = columnUnits.length > rowUnits.length ? columnUnits : rowUnits;
    const sums = categories.map((_, i) => parts.reduce((s, r) => s + (r.values[i] || 0), 0));
    const percentOnly = units.every(u => u === "%");
    return {
      headers, rows, categories, years, parts, units, columnUnits, sums,
      isTransposed: rowsAreYears,
      isSum100: parts.length > 1 && percentOnly && sums.length > 0 && sums.every(s => Math.abs(s - 100) <= 2.5),
      isBase100: years.length >= 3 && percentOnly && parts.every(r => Math.abs((r.values[0] || 0) - 100) <= 0.5)
    };
  }

  // ---------------------------------------------------------------------------
  // LUẬT CHỌN BIỂU ĐỒ
  // ---------------------------------------------------------------------------
  const CHART_NAMES = {
    pie: "Biểu đồ Tròn (Pie Chart)",
    pie_scaled: "Biểu đồ Tròn bán kính khác nhau (Multi-Pie)",
    stacked_area: "Biểu đồ Miền (Stacked Area)",
    line: "Biểu đồ Đường (Line Chart)",
    bar: "Biểu đồ Cột (Bar Chart)",
    bar_stacked: "Biểu đồ Cột Chồng (Stacked Bar)",
    combo_bar_line: "Biểu đồ Kết Hợp Cột + Đường (2 Trục Tung)"
  };

  const SCALE_WORD = /quy mo|san luong|dien tich|so dan|dan so|gia tri|kim ngach|so luong|khoi luong|gdp|grdp/;

  function readPrompt(promptText) {
    const p = stripAccents(promptText);
    const growth = /toc do\s+(tang|phat trien|gia tang)|tang truong|dong thai phat trien/.test(p);
    const scale = p.match(SCALE_WORD);
    // "Quy mô … và tốc độ …": đại lượng đứng trước, tốc độ đứng sau. "Tốc độ tăng trưởng diện tích và sản lượng" thì không phải.
    const scaleAndGrowth = growth && !!scale && !/toc do|tang truong/.test(p.slice(0, scale.index)) && /\sv(a|oi)\s+(toc do|tang truong)/.test(p.slice(scale.index));
    return {
      growth, scaleAndGrowth,
      structure: /co cau|t[iy] trong|ket cau/.test(p),
      structureStrict: /co cau|ket cau/.test(p),
      scaleAndStructure: /quy mo[^.;]*?(\sva|,)\s+co cau|co cau[^.;]*?\sva\s+quy mo/.test(p),
      empty: !p.trim()
    };
  }

  function evaluateChartRules(parsed, promptText) {
    const t = describeTable(parsed);
    const p = readPrompt(promptText);
    const n = t.years.length;
    const unitList = t.units.join(", ");
    const pick = (type, explanation, fromPrompt, name) => ({ type, explanation, fromPrompt, name: CHART_NAMES[name || type] });
    let r;

    if (p.scaleAndGrowth) {
      r = pick("combo_bar_line", "Đề bài yêu cầu thể hiện đồng thời quy mô và tốc độ tăng trưởng. Cột thể hiện quy mô, đường thể hiện tốc độ, mỗi đại lượng dùng một trục tung riêng.", true);
    } else if ((p.growth || t.isBase100) && n >= 3) {
      const convert = t.units.length > 1
        ? ` Các đối tượng có đơn vị khác nhau (${unitList}) nên phải đổi hết về %, lấy năm đầu bằng 100%, rồi mới vẽ chung một hệ trục.`
        : (t.isBase100 ? " Bảng đã lấy năm đầu bằng 100%." : " Nếu bảng cho số liệu gốc, cần đổi về % với năm đầu bằng 100%.");
      r = pick("line", `${p.growth ? "Đề bài yêu cầu thể hiện tốc độ tăng trưởng" : "Mọi đối tượng đều xuất phát từ 100% ở năm đầu, tức là bảng tốc độ tăng trưởng"} qua ${n} mốc năm nên chọn biểu đồ Đường.${convert}`, p.growth);
    } else if (p.scaleAndStructure) {
      r = n >= 3 || (!n && t.categories.length > 2)
        ? pick("bar_stacked", `Đề bài yêu cầu thể hiện cả quy mô và cơ cấu ${n ? `qua ${n} mốc năm (từ 3 năm trở lên)` : `của ${t.categories.length} đối tượng`}. Chiều cao cột cho biết quy mô, các đoạn trong cột cho biết cơ cấu.`, true)
        : pick("pie", `Đề bài yêu cầu thể hiện quy mô và cơ cấu ${n ? `trong ${n} mốc năm (không quá 2 năm)` : "tại một thời điểm"}. Vẽ hình tròn có bán kính khác nhau theo quy mô tổng số.`, true, "pie_scaled");
    } else if ((p.structure && (t.units.length <= 1 || p.structureStrict || !n)) || t.isSum100) {
      const why = p.structure ? "Đề bài yêu cầu thể hiện cơ cấu" : "Các thành phần cộng lại bằng 100%, tức là bảng cơ cấu";
      if (n >= 3) {
        r = pick("stacked_area", `${why} qua ${n} mốc năm (từ 3 năm trở lên) nên chọn biểu đồ Miền.${t.isSum100 ? "" : " Nếu bảng cho số liệu gốc, cần tính tỉ trọng % trước khi vẽ."}`, p.structure);
      } else if (n || t.categories.length <= 2) {
        r = pick("pie", `${why} ${n ? `trong ${n} mốc năm (không quá 2 năm)` : "tại một thời điểm"} nên chọn biểu đồ Tròn.`, p.structure);
      } else {
        r = pick("bar_stacked", `${why} của ${t.categories.length} đối tượng trong cùng một thời điểm. Bảng không có chuỗi năm nên không vẽ được biểu đồ Miền; dùng Cột chồng 100% để so sánh các đối tượng.`, p.structure);
      }
    } else if (t.units.length > 2 && n >= 3) {
      r = pick("line", `Bảng có ${t.units.length} đơn vị khác nhau (${unitList}). Biểu đồ Kết hợp chỉ có 2 trục tung nên không đủ; cần đổi về % (năm đầu bằng 100%) và vẽ biểu đồ Đường.`, false);
    } else if (t.units.length > 1) {
      r = pick("combo_bar_line", `Bảng số liệu có ${t.units.length} đơn vị khác nhau (${unitList}) nên cần 2 trục tung: một đại lượng vẽ cột, một đại lượng vẽ đường.`, !p.empty);
    } else {
      r = pick("bar", `Đề bài so sánh độ lớn${n > 1 ? " hoặc sự thay đổi qua các năm" : ""}, các số liệu có cùng đơn vị${p.growth ? " (chỉ có 2 mốc năm nên vẽ cột so sánh độ lớn, chưa cần vẽ đường)" : " và không yêu cầu cơ cấu hay tốc độ tăng trưởng"}. Biểu đồ Cột là phù hợp.`, !p.empty);
    }

    // Quy mô và tốc độ nhưng bảng chỉ có một đại lượng: tính thêm đường tốc độ từ chính số liệu đó
    let table = { headers: t.headers, rows: t.rows };
    const only = t.parts.length === 1 ? t.parts[0] : null;
    if (p.scaleAndGrowth && only && n >= 2 && only.values[0] > 0) {
      table = {
        headers: t.headers,
        rows: [only, { name: "Tốc độ tăng trưởng (tính từ bảng, năm đầu = 100%)", unit: "%", values: only.values.map(v => v === null ? null : Math.round(v / only.values[0] * 1000) / 10) }]
      };
    }

    const warnings = parsed.warnings || [];
    return {
      table, warnings,
      numYears: n,
      categories: t.categories,
      units: t.units,
      colSums: t.sums.map(s => Math.round(s * 10) / 10),
      isSum100: t.isSum100,
      isBase100: t.isBase100,
      needsIndex: r.type === "line" && !t.isBase100 && (p.growth || t.units.length > 1),
      optimal_chart: r.type,
      chart_name: r.name,
      basis: p.empty ? "Chỉ dựa vào bảng số liệu, chưa có yêu cầu đề bài"
        : !r.fromPrompt ? "Suy ra từ bảng số liệu, nên đối chiếu lại đề"
        : warnings.length ? "Có từ khóa trong đề, nhưng bảng còn ô cần kiểm tra"
        : "Từ khóa trong đề khớp với bảng số liệu",
      explanation: r.explanation
    };
  }

  function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = String(text || '').split(' ');
    let line = '';
    for (let n = 0; n < words.length; n++) {
      const testLine = line + words[n] + ' ';
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxWidth && n > 0) {
        ctx.fillText(line, x, y);
        line = words[n] + ' ';
        y += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, x, y);
  }

  function generateExamTableCanvasImage(sample) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const width = 620;
    const height = 310;
    canvas.width = width * 2;
    canvas.height = height * 2;
    ctx.scale(2, 2);

    // Nền giấy thi sáng
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    // Khung viền đề thi
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, width - 16, height - 16);

    // Tiêu đề kỳ thi
    ctx.fillStyle = "#475569";
    ctx.font = "bold 9.5px 'Be Vietnam Pro', sans-serif";
    ctx.fillText("GEOATLAS • ĐỀ MẪU TỰ SOẠN, SỐ LIỆU MINH HỌA", 20, 26);
    ctx.font = "9.5px 'Be Vietnam Pro', sans-serif";
    ctx.fillText("MÔN: ĐỊA LÍ 12", width - 100, 26);

    ctx.strokeStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.moveTo(20, 32);
    ctx.lineTo(width - 20, 32);
    ctx.stroke();

    // Tiêu đề bảng số liệu
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 11px 'Be Vietnam Pro', sans-serif";
    ctx.fillText("BẢNG SỐ LIỆU: " + sample.title.toUpperCase(), 20, 50);

    // Vẽ bảng số liệu
    const parsed = parsePastedTable(sample.text);
    if (parsed) {
      const tableX = 20;
      const tableY = 60;
      const tableW = width - 40;
      const numCols = parsed.headers.length;
      const colW1 = 175;
      const otherColW = (tableW - colW1) / Math.max(1, numCols - 1);
      const rowH = 24;
      const numRows = parsed.rows.length + 1;

      // Nền tiêu đề cột
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(tableX, tableY, tableW, rowH);

      // Kẻ viền bảng
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 0.8;
      ctx.strokeRect(tableX, tableY, tableW, rowH * numRows);

      // Đường kẻ ngang
      for (let r = 1; r < numRows; r++) {
        ctx.beginPath();
        ctx.moveTo(tableX, tableY + r * rowH);
        ctx.lineTo(tableX + tableW, tableY + r * rowH);
        ctx.stroke();
      }

      // Đường kẻ dọc
      ctx.beginPath();
      ctx.moveTo(tableX + colW1, tableY);
      ctx.lineTo(tableX + colW1, tableY + numRows * rowH);
      ctx.stroke();
      for (let c = 1; c < numCols - 1; c++) {
        const cx = tableX + colW1 + c * otherColW;
        ctx.beginPath();
        ctx.moveTo(cx, tableY);
        ctx.lineTo(cx, tableY + numRows * rowH);
        ctx.stroke();
      }

      // Tiêu đề cột
      ctx.fillStyle = "#1e293b";
      ctx.font = "bold 10px 'Be Vietnam Pro', sans-serif";
      ctx.fillText(parsed.headers[0], tableX + 8, tableY + 16);
      for (let c = 1; c < numCols; c++) {
        const tx = tableX + colW1 + (c - 1) * otherColW + otherColW / 2;
        ctx.textAlign = "center";
        ctx.fillText(parsed.headers[c], tx, tableY + 16);
      }
      ctx.textAlign = "left";

      // Hàng số liệu
      parsed.rows.forEach((row, rIdx) => {
        const ry = tableY + (rIdx + 1) * rowH;
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 9.5px 'Be Vietnam Pro', sans-serif";
        ctx.fillText(row.name + (row.unit ? ` (${row.unit})` : ""), tableX + 8, ry + 16);

        ctx.font = "500 10px 'JetBrains Mono', monospace";
        row.values.forEach((val, vIdx) => {
          const vx = tableX + colW1 + vIdx * otherColW + otherColW / 2;
          ctx.textAlign = "center";
          ctx.fillText(val === null ? "…" : val.toFixed(1).replace(".", ","), vx, ry + 16);
        });
        ctx.textAlign = "left";
      });

      // Câu hỏi đề thi
      const promptY = tableY + numRows * rowH + 18;
      ctx.fillStyle = "#1e293b";
      ctx.font = "bold 10px 'Be Vietnam Pro', sans-serif";
      wrapCanvasText(ctx, "Câu hỏi: " + sample.prompt, 20, promptY, width - 40, 15);

      // 4 Phương án A, B, C, D
      const optY = promptY + 32;
      ctx.font = "9.5px 'Be Vietnam Pro', sans-serif";
      ctx.fillStyle = "#334155";
      ctx.fillText("A. Biểu đồ đường.       B. Biểu đồ tròn.       C. Biểu đồ miền.       D. Biểu đồ kết hợp.", 20, optY);
    }

    return canvas.toDataURL("image/png");
  }

  function renderCustomTableView() {
    const container = document.getElementById("chart-custom-view");
    if (!container) return;

    // Vẽ lại form không được làm mất nội dung đang có trong hai ô nhập
    const keepPrompt = document.getElementById("custom-table-prompt")?.value || "";
    const keepData = document.getElementById("custom-table-data")?.value || "";
    const hasImage = !!currentUploadedImageSrc;

    container.innerHTML = `
      <div class="space-y-3.5">
        <!-- Banner AI Image & Table Analyzer -->
        <div class="bg-gradient-to-r from-emerald-600 via-teal-600 to-blue-600 text-white p-3.5 rounded-xl shadow-sm space-y-1">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-xs flex items-center space-x-1.5">
              <span>📷</span>
              <span>Tải Ảnh Bảng Số Liệu & Gợi Ý Dạng Biểu Đồ</span>
            </h3>
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/20 text-white border border-white/30">
              Sư Phạm THPT 2026
            </span>
          </div>
          <p class="text-[11px] text-emerald-100 leading-relaxed">
            Chụp hoặc tải ảnh đề bài, bảng số liệu (kéo thả hoặc nhấn <kbd class="px-1.5 py-0.5 bg-white/20 rounded font-mono text-[11px] font-bold">Ctrl+V</kbd> để dán ảnh chụp màn hình). Máy đọc chữ ngay trên trình duyệt, cần có mạng ở lần đầu. Nhớ so lại số liệu với ảnh trước khi dùng.
          </p>
        </div>

        <!-- Khung Kéo Thả & Tải Ảnh (Image Upload Box) -->
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center space-x-1.5">
              <span>🖼️</span>
              <span>Tải Lên Hoặc Dán Ảnh Chụp Đề Bài / Bảng Số Liệu:</span>
            </span>
            <span class="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">Ctrl+V Dán Nhanh</span>
          </div>

          <!-- Dropzone -->
          <div 
            id="table-image-dropzone" 
            tabindex="0"
            role="button"
            aria-label="Chọn ảnh hoặc kéo thả ảnh chụp bảng số liệu"
            class="upload-dropzone p-4 text-center space-y-2 border-2 border-dashed rounded-xl cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500"
            onclick="document.getElementById('table-image-file-input').click()"
            onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();document.getElementById('table-image-file-input').click();}"
          >
            <input 
              type="file" 
              id="table-image-file-input" 
              aria-label="Chọn ảnh chụp bảng số liệu"
              accept="image/*" 
              class="hidden" 
              onchange="ChartTrainer.handleImageInputChange(this)" 
            />
            <div class="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto text-lg shadow-sm">
              📷
            </div>
            <div>
              <div class="text-xs font-bold text-slate-800 dark:text-slate-200">
                Bấm để chọn ảnh từ máy / điện thoại, hoặc kéo thả vào đây
              </div>
              <p class="text-[11px] text-slate-400 mt-0.5">
                Hỗ trợ PNG, JPG, WebP hoặc Chụp ảnh trực tiếp từ Camera điện thoại
              </p>
            </div>
          </div>
        </div>

        <!-- 4 đề mẫu tự soạn: số liệu có sẵn, không qua OCR -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-bold uppercase text-slate-400">Thử Nhanh Với Đề Mẫu Tự Soạn:</span>
            <span class="text-[11px] text-slate-400">Số liệu minh họa</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
            <button onclick="ChartTrainer.loadExamImagePreset(1)" class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 text-left transition shadow-sm flex flex-col justify-between">
              <span class="font-bold text-emerald-600 dark:text-emerald-400">📷 Đề 1</span>
              <span class="truncate">Cơ cấu 4 năm</span>
              <span class="text-[11px] text-slate-400">→ Biểu đồ Miền</span>
            </button>
            <button onclick="ChartTrainer.loadExamImagePreset(2)" class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 text-left transition shadow-sm flex flex-col justify-between">
              <span class="font-bold text-blue-600 dark:text-blue-400">📷 Đề 2</span>
              <span class="truncate">Tốc độ tăng trưởng</span>
              <span class="text-[11px] text-slate-400">→ Biểu đồ Đường</span>
            </button>
            <button onclick="ChartTrainer.loadExamImagePreset(3)" class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 text-left transition shadow-sm flex flex-col justify-between">
              <span class="font-bold text-amber-600 dark:text-amber-400">📷 Đề 3</span>
              <span class="truncate">Quy mô & cơ cấu 2 năm</span>
              <span class="text-[11px] text-slate-400">→ Biểu đồ Tròn</span>
            </button>
            <button onclick="ChartTrainer.loadExamImagePreset(4)" class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 text-left transition shadow-sm flex flex-col justify-between">
              <span class="font-bold text-purple-600 dark:text-purple-400">📷 Đề 4</span>
              <span class="truncate">Khác 2 đơn vị</span>
              <span class="text-[11px] text-slate-400">→ Kết Hợp</span>
            </button>
          </div>
        </div>

        <!-- Khung Hiển Thị Ảnh Đã Nạp & Trạng Thái Quét (Chỉ hiện khi có ảnh) -->
        ${hasImage ? `
          <div class="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900 p-2.5 shadow-sm space-y-2">
            <div class="flex items-center justify-between text-xs text-slate-200 pb-1.5 border-b border-slate-800">
              <span class="font-bold flex items-center space-x-1.5 text-[11px]">
                <span class="w-2.5 h-2.5 rounded-full bg-emerald-400 scanning-pulse shrink-0"></span>
                <span id="ocr-status-badge" role="status" class="text-emerald-300">${escapeHtml(currentScanningStatus || 'Đã nạp ảnh.')}</span>
              </span>
              <button onclick="ChartTrainer.clearUploadedImage()" title="Đổi ảnh khác" class="text-slate-300 hover:text-white px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-bold transition shrink-0">
                ✕ Đổi ảnh khác
              </button>
            </div>
            <div class="max-h-60 overflow-auto rounded-lg bg-black/50 flex items-center justify-center p-1 border border-slate-800">
              <img id="current-table-preview-img" src="${currentUploadedImageSrc}" alt="Ảnh bảng biểu tải lên" class="max-h-56 w-auto object-contain rounded select-none shadow-md" />
            </div>
          </div>
        ` : ''}

        <!-- Ô nhập yêu cầu đề bài (Từ khóa nhận biết) -->
        <div class="space-y-1">
          <label for="custom-table-prompt" class="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
            <span>Yêu cầu đề bài (Từ khóa nhận biết bóc tách từ ảnh):</span>
            <span class="text-[11px] text-slate-400 font-normal">Có thể chỉnh sửa</span>
          </label>
          <input 
            type="text" 
            id="custom-table-prompt" 
            placeholder="Ví dụ: Theo bảng số liệu, để thể hiện sự chuyển dịch cơ cấu GDP nước ta..."
            class="w-full p-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-inner"
          />
        </div>

        <!-- Ô dán bảng dữ liệu (Bóc tách từ ảnh hoặc copy từ Word / Excel) -->
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <label for="custom-table-data" class="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Nội dung bảng số liệu trích xuất:
            </label>
            <span class="text-[11px] text-slate-400">Hỗ trợ Tab, Phẩy, Khoảng trắng</span>
          </div>
          <textarea 
            id="custom-table-data" 
            rows="5"
            placeholder="Năm&#9;2015&#9;2018&#9;2021&#9;2024&#10;Nông nghiệp (%)&#9;17,0&#9;15,5&#9;13,2&#9;11,8&#10;Công nghiệp (%)&#9;36,7&#9;37,2&#9;38,1&#9;37,6&#10;Dịch vụ (%)&#9;46,3&#9;47,3&#9;48,7&#9;50,6"
            class="w-full p-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-inner"
          ></textarea>
        </div>

        <!-- Nút hành động -->
        <div class="flex items-center space-x-2">
          <button 
            onclick="ChartTrainer.analyzeCustomTable()"
            class="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition flex items-center justify-center space-x-1.5"
          >
            <span>🚀</span>
            <span>Phân Tích Bảng & Đề Xuất Dạng Biểu Đồ</span>
          </button>
          <button 
            onclick="ChartTrainer.clearCustomTable()"
            title="Xóa trắng nội dung"
            aria-label="Xóa trắng nội dung"
            class="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 transition"
          >
            ✕
          </button>
        </div>

        <!-- Khung hiển thị kết quả phân tích: SẼ RA BIỂU ĐỒ NÀO? -->
        <div id="custom-analysis-result" class="space-y-3"></div>
      </div>
    `;

    document.getElementById("custom-table-prompt").value = keepPrompt;
    document.getElementById("custom-table-data").value = keepData;

    // Thiết lập kéo thả file vào Dropzone
    setupImageDropzone();

    if (customQuestion) {
      renderCustomAnalysisResult();
    }
  }

  function setupImageDropzone() {
    const dropzone = document.getElementById("table-image-dropzone");
    if (!dropzone) return;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(evtName => {
      dropzone.addEventListener(evtName, e => {
        e.preventDefault();
        e.stopPropagation();
      }, false);
    });

    ['dragenter', 'dragover'].forEach(evtName => {
      dropzone.addEventListener(evtName, () => {
        dropzone.classList.add("is-dragover");
      }, false);
    });

    ['dragleave', 'drop'].forEach(evtName => {
      dropzone.addEventListener(evtName, () => {
        dropzone.classList.remove("is-dragover");
      }, false);
    });

    dropzone.addEventListener("drop", e => {
      const dt = e.dataTransfer;
      const files = dt?.files;
      if (files && files.length > 0) {
        handleUploadedImage(files[0]);
      }
    });
  }

  function openImageUploader() {
    setTab("custom");
    const fileInput = document.getElementById("table-image-file-input");
    if (fileInput) {
      fileInput.click();
    }
  }

  function handleImageInputChange(input) {
    if (input && input.files && input.files[0]) {
      handleUploadedImage(input.files[0]);
      input.value = "";
    }
  }

  function handleUploadedImage(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      window.showAppToast?.("⚠️ Vui lòng chọn đúng định dạng tệp ảnh (PNG, JPG, WebP).");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      window.showAppToast?.("⚠️ Ảnh quá lớn (> 15 MB). Vui lòng chọn ảnh gọn hơn.");
      return;
    }
    const reader = new FileReader();
    reader.onload = async function (e) {
      const dataUrl = e.target.result;
      clearCustomTable(); // không để kết quả của bảng trước đứng cạnh ảnh mới
      currentUploadedImageSrc = dataUrl;
      currentScanningStatus = "🔍 Đang chuẩn bị đọc chữ trong ảnh...";
      renderCustomTableView();
      await processTableImage(dataUrl);
    };
    reader.readAsDataURL(file);
  }

  function loadExamImagePreset(id) {
    const s = CUSTOM_SAMPLES.find(x => x.id === id) || CUSTOM_SAMPLES[0];
    scanToken++; // bỏ lần quét ảnh đang chạy dở, nếu có
    currentUploadedImageSrc = generateExamTableCanvasImage(s);
    currentScanningStatus = `📄 Đề mẫu tự soạn: ${s.title}`;
    
    activeTab = "custom";
    renderCustomTableView();

    const promptInput = document.getElementById("custom-table-prompt");
    const dataArea = document.getElementById("custom-table-data");
    if (promptInput) promptInput.value = s.prompt;
    if (dataArea) dataArea.value = s.text;

    analyzeCustomTable();

    if (typeof window.showAppToast === "function") {
      window.showAppToast(`📄 Đã mở đề mẫu: ${s.title}`);
    }
  }

  function clearUploadedImage() {
    scanToken++;
    currentUploadedImageSrc = null;
    currentScanningStatus = null;
    clearCustomTable();
    renderCustomTableView();
    if (typeof window.showAppToast === "function") {
      window.showAppToast("Đã xóa ảnh bảng biểu. Bạn có thể chọn ảnh mới.");
    }
  }

  // Thư viện đọc chữ khoảng vài MB nên chỉ tải khi thầy cô, học sinh thật sự quét ảnh
  const TESSERACT = {
    url: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
    integrity: "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F"
  };
  let tesseractLoading = null;

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    tesseractLoading ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = TESSERACT.url;
      script.integrity = TESSERACT.integrity;
      script.crossOrigin = "anonymous";
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => { tesseractLoading = null; script.remove(); reject(new Error("Không tải được thư viện đọc chữ")); };
      document.head.appendChild(script);
    });
    return tesseractLoading;
  }

  function withTimeout(promise, ms) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Quá thời gian chờ")), ms); });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
  }

  let scanToken = 0; // tăng mỗi lần quét hoặc xóa ảnh, để bỏ kết quả của lần quét cũ về muộn

  function setScanStatus(text) {
    currentScanningStatus = text;
    const badge = document.getElementById("ocr-status-badge");
    if (badge) badge.textContent = text;
  }

  async function processTableImage(dataUrl) {
    const token = ++scanToken;
    const isStale = () => token !== scanToken;
    let read = { prompt: "", table: "" };
    let failure = "";
    let worker = null;

    try {
      const tesseract = await withTimeout(loadTesseract().catch(e => { tesseractLoading = null; throw e; }), 30000);
      const workerPromise = tesseract.createWorker("vie", 1, {
        logger: m => {
          if (isStale()) return;
          if (m.status === "recognizing text") setScanStatus(`🔍 Đang đọc chữ trong ảnh (${Math.round(m.progress * 100)}%)...`);
          else setScanStatus("🔍 Đang tải bộ đọc chữ tiếng Việt, lần đầu có thể mất một phút...");
        }
      });
      workerPromise.then(w => { if (isStale()) w?.terminate?.(); }).catch(() => {});
      worker = await withTimeout(workerPromise, 90000);
      // Chế độ dàn trang mặc định đọc bảng theo từng cột. 6 (một khối chữ) giữ đúng từng hàng; 4 dùng khi 6 không ra bảng.
      for (const mode of ["6", "4"]) {
        await worker.setParameters({ tessedit_pageseg_mode: mode });
        const res = await withTimeout(worker.recognize(dataUrl), 60000);
        if (isStale()) break;
        read = splitOcrText(res?.data?.text);
        if (read.table) break;
      }
    } catch (err) {
      console.warn("[ChartTrainer OCR]", err);
      failure = "Không tải được hoặc không chạy được bộ đọc chữ (cần có mạng).";
    } finally {
      worker?.terminate?.();
    }
    if (isStale()) return;

    const { prompt, table } = read;
    const parsed = parsePastedTable(table);
    const promptInput = document.getElementById("custom-table-prompt");
    const dataArea = document.getElementById("custom-table-data");
    if (promptInput && prompt) promptInput.value = prompt;

    if (!parsed) {
      setScanStatus(`⚠️ ${failure || "Chưa đọc được bảng số liệu trong ảnh này."} Hãy thử ảnh chụp thẳng, rõ, chỉ lấy phần bảng, hoặc nhập số liệu vào ô bên dưới.`);
      window.showAppToast?.("⚠️ Chưa đọc được bảng số liệu từ ảnh. Thầy cô và các em có thể nhập tay.");
      return;
    }

    if (dataArea) dataArea.value = table;
    setScanStatus(`✅ Đã đọc được ${parsed.rows.length} dòng, ${parsed.headers.length - 1} cột. Hãy so lại với ảnh vì máy có thể đọc nhầm số.`);
    analyzeCustomTable();
  }

  const PROMPT_LINE = /de the hien|theo bang|can cu|bieu do nao|thich hop nhat|cau\s*(hoi|\d+)/;
  const isPromptLine = line => PROMPT_LINE.test(stripAccents(line));
  const isOptionLine = line => /^[A-D]\s*[.)]/.test(line);
  const isSourceLine = line => /^\(?\s*nguon/.test(stripAccents(line));

  /** Tách chữ đọc từ ảnh thành câu hỏi và bảng (các cột cách nhau một phím Tab). Không tìm thấy bảng thì table là "". */
  function splitOcrText(ocrText) {
    const lines = String(ocrText || "").normalize("NFC").split(/\r?\n/)
      .map(l => l.replace(/[|[\]{}]/g, " ").replace(/\s+/g, " ").trim())
      .filter(l => l && !/bo giao duc|ky thi|ma de|thoi gian lam bai/.test(stripAccents(l)));

    const hasNumbers = l => !!l && !isPromptLine(l) && splitLooseRow(l) !== null;
    const yearsAtEnd = l => { const w = l.split(" "); let n = 0; while (n < w.length && isYearLabel(w[w.length - 1 - n])) n++; return n; };
    let head = lines.findIndex(l => !isPromptLine(l) && (yearsAtEnd(l) >= 2 || (/^nam\s/.test(stripAccents(l)) && yearsAtEnd(l) === 1)));
    if (head < 0) head = lines.findIndex((l, i) => !isPromptLine(l) && !hasNumbers(l) && hasNumbers(lines[i + 1]) && hasNumbers(lines[i + 2]));
    if (head < 0) return { prompt: lines.filter(isPromptLine).join(" "), table: "" };

    const tableLines = [lines[head]];
    let unitLine = "";
    let wrapped = "";
    let end = head + 1;
    for (; end < lines.length; end++) {
      const l = lines[end];
      if (isPromptLine(l) || isOptionLine(l) || isSourceLine(l)) break;
      if (!hasNumbers(l)) { wrapped = l; continue; }
      // Tên dòng dài bị xuống hàng: "Nông, lâm nghiệp và" / "thủy sản 17,0 15,5"
      const startsLower = l[0] === l[0].toLowerCase() && l[0] !== l[0].toUpperCase();
      tableLines.push(wrapped && startsLower ? `${wrapped} ${l}` : l);
      wrapped = "";
    }
    const before = lines.slice(0, head).filter(l => {
      const isUnit = /^\(?\s*don vi/.test(stripAccents(l));
      if (isUnit) unitLine = l;
      return !isUnit;
    });
    const after = lines.slice(end).filter(l => !isOptionLine(l) && !isSourceLine(l));
    const question = after.join(" ");
    const prompt = /the hien|bieu do/.test(stripAccents(question)) ? question : [...before, ...after].join(" ");

    const grid = tableLines.length > 1 ? parseLooseTable(tableLines, []) : null;
    const table = grid ? [...(unitLine ? [unitLine] : []), ...grid.map(r => r.join("\t"))].join("\n") : "";
    return { prompt: prompt.replace(/^c[âaầ]u\s*h[ỏo]i\s*:\s*/i, ""), table };
  }

  function attachClipboardPaste() {
    window.addEventListener("paste", (e) => {
      const modeCharts = document.getElementById("mode-charts");
      if (!modeCharts || modeCharts.classList.contains("hidden")) return;

      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith("image/")) {
          const file = items[i].getAsFile();
          if (file) {
            setTab("custom");
            handleUploadedImage(file);
            if (typeof window.showAppToast === "function") {
              window.showAppToast("📋 Đã dán ảnh từ Clipboard (Ctrl+V)!");
            }
            e.preventDefault();
            break;
          }
        }
      }
    });
  }

  function loadCustomSample(id) {
    loadExamImagePreset(id);
  }

  function clearCustomTable() {
    const promptInput = document.getElementById("custom-table-prompt");
    const dataArea = document.getElementById("custom-table-data");
    const resBox = document.getElementById("custom-analysis-result");
    if (promptInput) promptInput.value = "";
    if (dataArea) dataArea.value = "";
    if (resBox) resBox.innerHTML = "";
    customQuestion = null;
    customActiveChartType = null;
    if (echartInstance) {
      echartInstance.clear();
    }
  }

  function analyzeCustomTable() {
    const promptInput = document.getElementById("custom-table-prompt");
    const dataArea = document.getElementById("custom-table-data");
    const rawText = dataArea?.value || "";
    const promptText = promptInput?.value || "";

    const parsed = parsePastedTable(rawText);
    if (!parsed) {
      if (typeof window.showAppToast === "function") {
        window.showAppToast("⚠️ Vui lòng nhập đúng định dạng bảng số liệu (tối thiểu 1 dòng tiêu đề và 1 dòng dữ liệu).");
      }
      return;
    }

    const analysis = evaluateChartRules(parsed, promptText);
    customAnalysisData = analysis;

    const detectedKeywords = SIGNAL_KEYWORDS.filter(k => promptText.toLowerCase().includes(k.toLowerCase()));

    customQuestion = {
      id: "CUSTOM_" + Date.now(),
      title: promptText.slice(0, 70) || "Bảng Số Liệu Nhận Diện",
      raw_prompt: promptText || "Biểu đồ nào sau đây thích hợp nhất thể hiện bảng số liệu?",
      keywords: detectedKeywords,
      data_table: {
        headers: analysis.table.headers,
        rows: analysis.table.rows
      },
      needs_index: analysis.needsIndex,
      optimal_chart: analysis.optimal_chart,
      optimal_chart_name: analysis.chart_name,
      basis: analysis.basis,
      warnings: analysis.warnings,
      pedagogical_explanation: analysis.explanation,
      structural_analysis: {
        time_points: analysis.numYears,
        units: analysis.units,
        is_total_100: analysis.isSum100
      }
    };

    customActiveChartType = customQuestion.optimal_chart;
    renderECharts(customQuestion, customActiveChartType);
    renderCustomAnalysisResult();
  }

  function renderCustomAnalysisResult() {
    const resBox = document.getElementById("custom-analysis-result");
    if (!resBox || !customQuestion) return;

    const q = customQuestion;

    const buttonsHtml = CORE_6_CHART_TYPES.map(c => {
      const isSelected = isSelectedType(c.key, customActiveChartType);
      const isOptimal = isMatchOptimal(c.key, q.optimal_chart);

      return `
        <button 
          onclick="ChartTrainer.selectCustomChartType('${c.key}')"
          class="chart-choice-btn p-2 rounded-xl border text-xs font-semibold transition flex flex-col justify-between ${
            isSelected 
              ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 ring-2 ring-emerald-500/20 shadow-sm' 
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }"
        >
          <div class="flex items-center justify-between w-full">
            <span class="flex items-center space-x-1.5 font-bold min-w-0">
              <span>${c.icon}</span>
              <span class="text-left leading-tight">${c.label}</span>
            </span>
            <span class="text-[11px] px-1.5 py-0.5 rounded-full font-bold shrink-0 ${
              isOptimal 
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' 
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
            }">
              ${isOptimal ? 'Tối ưu' : 'Thử'}
            </span>
          </div>
          <div class="text-[11px] text-slate-400 mt-1 truncate text-left font-normal">
            ${c.sublabel}
          </div>
        </button>
      `;
    }).join("");

    resBox.innerHTML = `
      <div class="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
        <!-- ĐÁP ÁN: SẼ RA BIỂU ĐỒ NÀO? -->
        <div class="p-3.5 rounded-xl border border-emerald-400 dark:border-emerald-800 bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/60 dark:to-teal-950/60 space-y-2.5 shadow-sm">
          <div class="flex items-center justify-between">
            <div class="flex items-center space-x-1.5 font-bold text-xs text-emerald-900 dark:text-emerald-200">
              <span class="text-base">🏆</span>
              <span>GỢI Ý: ${q.optimal_chart_name.toUpperCase()}</span>
            </div>
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800">
              ${q.basis}
            </span>
          </div>
          <p class="text-xs leading-relaxed text-slate-800 dark:text-slate-200 bg-white/90 dark:bg-slate-900/90 p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 font-medium shadow-sm">
            ${q.pedagogical_explanation}
          </p>
          ${q.warnings.length ? `
            <ul class="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg p-2.5 space-y-1">
              ${q.warnings.map(w => `<li>⚠️ ${escapeHtml(w)}</li>`).join("")}
            </ul>` : ""}
        </div>

        <!-- Thẻ 3 Bước Bóc Tách Bảng Số Liệu -->
        ${renderAnalysisStepsHtml(q)}

        <!-- 6 Nút chuyển đổi thử nghiệm đồ thị ECharts -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-bold uppercase text-slate-400">Thử Vẽ & Đọc Phản Biện 6 Dạng Biểu Đồ:</span>
            <span class="text-[11px] text-slate-400">Bấm để xem đồ thị</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            ${buttonsHtml}
          </div>
        </div>

        <!-- Hộp phản biện sư phạm cho dạng vừa bấm -->
        <div class="mt-2">
          ${renderFeedbackHtml(q, customActiveChartType)}
        </div>
      </div>
    `;
  }

  function selectCustomChartType(type) {
    if (!customQuestion) return;
    customActiveChartType = type;
    renderECharts(customQuestion, customActiveChartType);
    renderCustomAnalysisResult();
  }
  function exportChartPng() {
    if (!echartInstance) return;
    const isDark = document.documentElement.classList.contains("dark");
    const url = echartInstance.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: isDark ? "#0f172a" : "#ffffff"
    });
    const q = (activeTab === "custom" && customQuestion) ? customQuestion : questionsData[currentIndex];
    const link = document.createElement("a");
    link.download = `${(q?.title || "bieu_do_dia_ly").slice(0, 40).replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9]/g, "_")}.png`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (typeof window.showAppToast === "function") {
      window.showAppToast("📸 Đã tải xuống ảnh biểu đồ PNG chất lượng cao (2x DPI)!");
    }
  }

  function resetChartZoom() {
    if (!echartInstance) return;
    echartInstance.dispatchAction({ type: "restore" });
    if (typeof window.showAppToast === "function") {
      window.showAppToast("🔄 Đã đặt lại góc nhìn và tỉ lệ biểu đồ!");
    }
  }

  function randomQuestion() {
    if (!questionsData || questionsData.length <= 1) return;
    let nextIdx;
    do {
      nextIdx = Math.floor(Math.random() * questionsData.length);
    } while (nextIdx === currentIndex);
    setTab("trainer");
    renderQuestion(nextIdx);
    if (typeof window.showAppToast === "function") {
      window.showAppToast(`🔀 Đã chuyển sang Câu hỏi ${nextIdx + 1}!`);
    }
  }

  return {
    init,
    setTab,
    selectChartType,
    toggleHighlight,
    selectTfOption,
    checkTrueFalseAnswers,
    next: () => renderQuestion(currentIndex + 1),
    prev: () => renderQuestion(currentIndex - 1),
    resize: () => {
      if (!echartInstance) return;
      const canvas = document.getElementById("chart-visual-canvas");
      if (canvas) {
        const isMobile = window.innerWidth < 640;
        const w = Math.max(160, canvas.clientWidth - (isMobile ? 24 : 170));
        try {
          const opt = echartInstance.getOption();
          if (opt && Array.isArray(opt.title) && opt.title[0]) {
            echartInstance.setOption({ title: [{ textStyle: { width: w, overflow: "truncate" } }] });
          }
        } catch (_) {}
      }
      echartInstance.resize();
    },
    syncTheme: () => {
      if (activeTab === "custom") {
        if (customQuestion && customActiveChartType) renderECharts(customQuestion, customActiveChartType);
        return;
      }
      const q = questionsData[currentIndex];
      if (q && activeChartType) renderECharts(q, activeChartType);
    },
    randomQuestion,
    exportChartPng,
    resetChartZoom,
    analyzeCustomTable,
    loadCustomSample,
    clearCustomTable,
    selectCustomChartType,
    parsePastedTable,
    evaluateChartRules,
    describeTable,
    splitOcrText,
    openImageUploader,
    handleImageInputChange,
    handleUploadedImage,
    loadExamImagePreset,
    clearUploadedImage,
    generateExamTableCanvasImage
  };
})();

window.ChartTrainer = ChartTrainer;