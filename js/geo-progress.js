/**
 * GeoAtlas Interactive - Hệ thống Theo dõi Tiến độ Học tập & Sao lưu Dữ liệu
 * Lưu trữ cục bộ trên trình duyệt (localStorage), hỗ trợ Xuất/Nhập JSON an toàn.
 */
window.GeoProgress = (function () {
  "use strict";

  const STORAGE_KEY = "geoatlas_progress_v1";
  const TOTAL_CHARTS = 30;
  const TOTAL_FORMULAS = 10;
  const TOTAL_PROVINCES = 34;
  const VALID_GAME_MODES = ["speed", "silhouette", "symbols", "noatlat"];

  const esc = v => (window.GeoUtils?.escapeHtml ? window.GeoUtils.escapeHtml(v) : String(v ?? ""));
  const fmtNum = (v, d = 1) => Number(v || 0).toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });

  let confirmResetPending = false;
  let confirmResetTimer = null;

  function createDefaultState() {
    return {
      version: 1,
      streak: { count: 0, lastDate: "" },
      charts: { attempted: {}, tfCompleted: {} },
      calc: { usedFormulas: {}, totalRuns: 0 },
      atlas: {
        viewedProvinces: [],
        miniGameBest: { speed: 0, silhouette: 0, symbols: 0, noatlat: 0 },
        miniGameCorrect: 0,
        miniGameTotal: 0,
        quizCorrect: 0,
        quizTotal: 0
      },
      exams: []
    };
  }

  function sanitizeState(raw) {
    const def = createDefaultState();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;

    if (raw.streak && typeof raw.streak === "object") {
      def.streak.count = Math.max(0, Math.floor(Number(raw.streak.count) || 0));
      def.streak.lastDate = typeof raw.streak.lastDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.streak.lastDate)
        ? raw.streak.lastDate : "";
    }

    if (raw.charts && typeof raw.charts === "object") {
      if (raw.charts.attempted && typeof raw.charts.attempted === "object" && !Array.isArray(raw.charts.attempted)) {
        for (const [k, v] of Object.entries(raw.charts.attempted)) {
          if (v && typeof v === "object") {
            def.charts.attempted[String(k)] = {
              correct: Boolean(v.correct),
              lastChoice: String(v.lastChoice || ""),
              topic: String(v.topic || ""),
              attempts: Math.max(1, Math.floor(Number(v.attempts) || 1)),
              updatedAt: Number(v.updatedAt) || Date.now()
            };
          }
        }
      }
      if (raw.charts.tfCompleted && typeof raw.charts.tfCompleted === "object" && !Array.isArray(raw.charts.tfCompleted)) {
        for (const [k, v] of Object.entries(raw.charts.tfCompleted)) {
          if (v && typeof v === "object") {
            def.charts.tfCompleted[String(k)] = {
              score: Math.max(0, Math.floor(Number(v.score) || 0)),
              total: Math.max(1, Math.floor(Number(v.total) || 4)),
              updatedAt: Number(v.updatedAt) || Date.now()
            };
          }
        }
      }
    }

    if (raw.calc && typeof raw.calc === "object") {
      if (raw.calc.usedFormulas && typeof raw.calc.usedFormulas === "object" && !Array.isArray(raw.calc.usedFormulas)) {
        for (const [k, v] of Object.entries(raw.calc.usedFormulas)) {
          def.calc.usedFormulas[String(k)] = Math.max(1, Math.floor(Number(v) || 1));
        }
      }
      def.calc.totalRuns = Math.max(0, Math.floor(Number(raw.calc.totalRuns) || 0));
    }

    if (raw.atlas && typeof raw.atlas === "object") {
      if (Array.isArray(raw.atlas.viewedProvinces)) {
        const uniq = new Set(raw.atlas.viewedProvinces.filter(x => typeof x === "string" && x.trim()).map(x => x.trim()));
        def.atlas.viewedProvinces = [...uniq].slice(0, 120);
      }
      if (raw.atlas.miniGameBest && typeof raw.atlas.miniGameBest === "object") {
        VALID_GAME_MODES.forEach(m => {
          def.atlas.miniGameBest[m] = Math.max(0, Math.floor(Number(raw.atlas.miniGameBest[m]) || 0));
        });
      }
      def.atlas.miniGameCorrect = Math.max(0, Math.floor(Number(raw.atlas.miniGameCorrect) || 0));
      def.atlas.miniGameTotal = Math.max(0, Math.floor(Number(raw.atlas.miniGameTotal) || 0));
      def.atlas.quizCorrect = Math.max(0, Math.floor(Number(raw.atlas.quizCorrect) || 0));
      def.atlas.quizTotal = Math.max(0, Math.floor(Number(raw.atlas.quizTotal) || 0));
    }

    if (Array.isArray(raw.exams)) {
      def.exams = raw.exams
        .filter(e => e && typeof e === "object" && Number.isFinite(Number(e.score)))
        .slice(0, 20)
        .map(e => ({
          id: String(e.id || Date.now()),
          date: String(e.date || new Date().toISOString()),
          mode: String(e.mode || "standard"),
          noAtlat: Boolean(e.noAtlat),
          score: Math.max(0, Math.min(10, Number(e.score) || 0)),
          rawScore: Number(e.rawScore ?? e.score) || 0,
          maxScore: Math.max(1, Number(e.maxScore) || 10),
          durationSec: Math.max(0, Math.floor(Number(e.durationSec) || 0)),
          p1: Number(e.p1) || 0,
          p2: Number(e.p2) || 0,
          p3: Number(e.p3) || 0,
          weakTopics: Array.isArray(e.weakTopics) ? e.weakTopics.filter(t => typeof t === "string").slice(0, 6) : []
        }));
    }

    return def;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return sanitizeState(JSON.parse(raw));
    } catch (_) {
      return createDefaultState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (_) {
      return false;
    }
  }

  function getLocalDateStr(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function getYesterdayStr() {
    const dt = new Date();
    dt.setDate(dt.getDate() - 1);
    return getLocalDateStr(dt);
  }

  function touchStreak(state) {
    const today = getLocalDateStr();
    const yesterday = getYesterdayStr();
    if (state.streak.lastDate === today) return;
    if (state.streak.lastDate === yesterday) {
      state.streak.count = Math.max(1, state.streak.count + 1);
    } else {
      state.streak.count = 1;
    }
    state.streak.lastDate = today;
  }

  function mutate(fn) {
    const state = loadState();
    touchStreak(state);
    fn(state);
    saveState(state);
    updateHeaderBadge(state);
    refreshModalIfOpen();
  }

  function recordChartAttempt(qId, isCorrect, chosenType, topic) {
    if (!qId) return;
    mutate(s => {
      const prev = s.charts.attempted[qId];
      s.charts.attempted[qId] = {
        correct: Boolean(isCorrect) || Boolean(prev?.correct),
        lastChoice: String(chosenType || ""),
        topic: String(topic || prev?.topic || ""),
        attempts: (prev?.attempts || 0) + 1,
        updatedAt: Date.now()
      };
    });
  }

  function recordChartTF(qId, score, total) {
    if (!qId) return;
    mutate(s => {
      const prev = s.charts.tfCompleted[qId];
      const sc = Math.max(0, Number(score) || 0);
      const tot = Math.max(1, Number(total) || 4);
      s.charts.tfCompleted[qId] = {
        score: prev ? Math.max(prev.score, sc) : sc,
        total: tot,
        updatedAt: Date.now()
      };
    });
  }

  function recordCalcRun(formulaId) {
    if (!formulaId) return;
    mutate(s => {
      s.calc.usedFormulas[formulaId] = (s.calc.usedFormulas[formulaId] || 0) + 1;
      s.calc.totalRuns = (s.calc.totalRuns || 0) + 1;
    });
  }

  function recordProvinceView(provinceName) {
    const name = String(provinceName || "").trim();
    if (!name) return;
    mutate(s => {
      if (!s.atlas.viewedProvinces.includes(name)) {
        s.atlas.viewedProvinces.push(name);
      }
    });
  }

  function recordMiniGame(mode, isCorrect, currentScore) {
    const m = VALID_GAME_MODES.includes(mode) ? mode : "speed";
    mutate(s => {
      const sc = Math.max(0, Math.floor(Number(currentScore) || 0));
      s.atlas.miniGameBest[m] = Math.max(s.atlas.miniGameBest[m] || 0, sc);
      s.atlas.miniGameTotal = (s.atlas.miniGameTotal || 0) + 1;
      if (isCorrect) s.atlas.miniGameCorrect = (s.atlas.miniGameCorrect || 0) + 1;
    });
  }

  function recordAssistantQuiz(isCorrect) {
    mutate(s => {
      s.atlas.quizTotal = (s.atlas.quizTotal || 0) + 1;
      if (isCorrect) s.atlas.quizCorrect = (s.atlas.quizCorrect || 0) + 1;
    });
  }

  function recordExamResult(summary) {
    if (!summary || typeof summary !== "object") return;
    mutate(s => {
      s.exams.unshift({
        id: String(summary.id || `exam_${Date.now()}`),
        date: String(summary.date || new Date().toISOString()),
        mode: String(summary.mode || "standard"),
        noAtlat: Boolean(summary.noAtlat),
        score: Math.max(0, Math.min(10, Number(summary.score) || 0)),
        rawScore: Number(summary.rawScore ?? summary.score) || 0,
        maxScore: Math.max(1, Number(summary.maxScore) || 10),
        durationSec: Math.max(0, Math.floor(Number(summary.durationSec) || 0)),
        p1: Number(summary.p1) || 0,
        p2: Number(summary.p2) || 0,
        p3: Number(summary.p3) || 0,
        weakTopics: Array.isArray(summary.weakTopics) ? summary.weakTopics.slice(0, 6) : []
      });
      if (s.exams.length > 20) s.exams = s.exams.slice(0, 20);
    });
  }

  function getEffectiveStreak(state) {
    const today = getLocalDateStr();
    const yesterday = getYesterdayStr();
    if (state.streak.lastDate === today || state.streak.lastDate === yesterday) {
      return state.streak.count;
    }
    return 0;
  }

  function getSummary(state = loadState()) {
    const attemptedEntries = Object.values(state.charts.attempted);
    const chartAttempted = attemptedEntries.length;
    const chartSolved = attemptedEntries.filter(x => x.correct).length;
    const calcUsed = Object.keys(state.calc.usedFormulas).length;
    const provincesViewed = Math.min(TOTAL_PROVINCES, state.atlas.viewedProvinces.length);

    const exams = state.exams || [];
    const examCount = exams.length;
    const bestExamScore = examCount ? Math.max(...exams.map(e => Number(e.score) || 0)) : 0;
    const avgExamScore = examCount ? exams.reduce((sum, e) => sum + (Number(e.score) || 0), 0) / examCount : 0;

    // Tính mức sẵn sàng tổng hợp từ 4 trụ cột (0..100%)
    const chartPct = Math.min(1, chartSolved / TOTAL_CHARTS);
    const calcPct = Math.min(1, calcUsed / TOTAL_FORMULAS);
    const atlasPct = Math.min(1, provincesViewed / TOTAL_PROVINCES);
    const examPct = examCount ? Math.min(1, bestExamScore / 10) : 0;
    const readinessPct = Math.round((chartPct * 0.3 + calcPct * 0.2 + atlasPct * 0.2 + examPct * 0.3) * 100);

    // Tổng hợp chủ đề cần ôn thêm từ các lần thi thử + biểu đồ làm sai
    const weakCountMap = {};
    exams.slice(0, 8).forEach(e => {
      (e.weakTopics || []).forEach(t => {
        weakCountMap[t] = (weakCountMap[t] || 0) + 1;
      });
    });
    const chartWrong = attemptedEntries.filter(x => !x.correct).length;
    if (chartWrong > 0) {
      weakCountMap["Kỹ năng Biểu đồ & Bảng số liệu"] = (weakCountMap["Kỹ năng Biểu đồ & Bảng số liệu"] || 0) + chartWrong;
    }
    const weakTopics = Object.entries(weakCountMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([topic, count]) => ({ topic, count }));

    return {
      streakDays: getEffectiveStreak(state),
      chartSolved,
      chartAttempted,
      chartTotal: TOTAL_CHARTS,
      calcUsed,
      calcTotal: TOTAL_FORMULAS,
      calcTotalRuns: state.calc.totalRuns || 0,
      provincesViewed,
      provincesTotal: TOTAL_PROVINCES,
      miniGameBest: { ...state.atlas.miniGameBest },
      miniGameCorrect: state.atlas.miniGameCorrect || 0,
      miniGameTotal: state.atlas.miniGameTotal || 0,
      quizCorrect: state.atlas.quizCorrect || 0,
      quizTotal: state.atlas.quizTotal || 0,
      examCount,
      bestExamScore,
      avgExamScore,
      readinessPct,
      weakTopics,
      recentExams: exams.slice(0, 10)
    };
  }

  function updateHeaderBadge(state) {
    const badge = document.getElementById("progress-streak-badge");
    if (!badge) return;
    const sum = getSummary(state);
    if (sum.streakDays > 0) {
      badge.textContent = `${sum.streakDays}d`;
      badge.classList.remove("hidden");
    } else if (sum.readinessPct > 0) {
      badge.textContent = `${sum.readinessPct}%`;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}p${String(rem).padStart(2, "0")}s`;
  }

  function formatShortDate(iso) {
    try {
      const dt = new Date(iso);
      if (isNaN(dt.getTime())) return "--";
      return dt.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch (_) {
      return "--";
    }
  }

  function switchToTab(targetId, subAction) {
    closeModal();
    const btn = document.querySelector(`[data-tab-target="${targetId}"]`);
    if (btn) btn.click();
    if (typeof subAction === "function") setTimeout(subAction, 80);
  }

  function renderModalContent() {
    const modal = document.getElementById("progress-modal");
    if (!modal) return;
    const body = document.getElementById("progress-modal-body");
    if (!body) return;

    const s = getSummary();
    const chartPct = Math.round((s.chartSolved / s.chartTotal) * 100);
    const calcPct = Math.round((s.calcUsed / s.calcTotal) * 100);
    const atlasPct = Math.round((s.provincesViewed / s.provincesTotal) * 100);

    const examRowsHtml = s.recentExams.length
      ? s.recentExams.map(e => {
          const modeLabel = e.mode === "standard" ? "Đề 28 câu" : (e.mode === "quick" ? "Đề nhanh 10 câu" : "Chuyên đề");
          const lockTag = e.noAtlat ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[11px] font-bold">Không Atlat</span>' : "";
          return `
            <tr class="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40">
              <td class="py-2 px-2.5 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">${esc(formatShortDate(e.date))}</td>
              <td class="py-2 px-2.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200">${esc(modeLabel)}${lockTag}</td>
              <td class="py-2 px-2.5 text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400">${fmtNum(e.score, 2)} / 10</td>
              <td class="py-2 px-2.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 hidden sm:table-cell">${fmtNum(e.p1, 2)} / ${fmtNum(e.p2, 2)} / ${fmtNum(e.p3, 2)}</td>
              <td class="py-2 px-2.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">${esc(formatDuration(e.durationSec))}</td>
            </tr>
          `;
        }).join("")
      : `<tr><td colspan="5" class="py-4 text-center text-xs text-slate-500 dark:text-slate-400">Chưa có lượt thi thử nào. Hãy mở tab <strong>4. Thi Thử</strong> để làm bài đầu tiên!</td></tr>`;

    const weakHtml = s.weakTopics.length
      ? s.weakTopics.map(w => `
          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50">
            <div class="min-w-0">
              <div class="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">${esc(w.topic)}</div>
              <div class="text-[11px] text-amber-700 dark:text-amber-300">Cần củng cố thêm (${w.count} lần vướng)</div>
            </div>
            <button type="button" data-practice-topic="${esc(w.topic)}" class="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition">
              Ôn ngay →
            </button>
          </div>
        `).join("")
      : `<div class="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 text-xs text-emerald-700 dark:text-emerald-300">Chưa phát hiện chuyên đề yếu. Tiếp tục luyện đều ở cả 4 phân hệ!</div>`;

    body.innerHTML = `
      <!-- 4 KPI cards -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div class="p-3 rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50">
          <div class="text-[11px] font-bold text-orange-700 dark:text-orange-400">🔥 Chuỗi ngày học</div>
          <div class="text-xl font-black font-mono text-slate-900 dark:text-white mt-0.5">${s.streakDays} ngày</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400">Sẵn sàng: ${s.readinessPct}%</div>
        </div>
        <div class="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50">
          <div class="text-[11px] font-bold text-blue-700 dark:text-blue-400">📊 Biểu đồ đúng</div>
          <div class="text-xl font-black font-mono text-slate-900 dark:text-white mt-0.5">${s.chartSolved}/${s.chartTotal}</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400">Đã thử ${s.chartAttempted} câu</div>
        </div>
        <div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
          <div class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">🧮 Công thức đã dùng</div>
          <div class="text-xl font-black font-mono text-slate-900 dark:text-white mt-0.5">${s.calcUsed}/${s.calcTotal}</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400">${s.calcTotalRuns} lượt tính</div>
        </div>
        <div class="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/50">
          <div class="text-[11px] font-bold text-indigo-700 dark:text-indigo-400">📝 Thi thử cao nhất</div>
          <div class="text-xl font-black font-mono text-slate-900 dark:text-white mt-0.5">${s.examCount ? fmtNum(s.bestExamScore, 2) : "--"}/10</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400">${s.examCount} lượt thi</div>
        </div>
      </div>

      <!-- Tiến độ từng phân hệ & Đấu trường -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
          <h4 class="text-xs font-bold text-slate-800 dark:text-slate-200">Tiến độ theo phân hệ</h4>
          <div class="space-y-2 text-[11px]">
            <div>
              <div class="flex justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                <span>🗺️ Khám phá 34 Tỉnh/TP</span><span class="font-mono">${s.provincesViewed}/${s.provincesTotal} (${atlasPct}%)</span>
              </div>
              <div class="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full bg-emerald-500 rounded-full" style="width:${atlasPct}%"></div></div>
            </div>
            <div>
              <div class="flex justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                <span>📊 Ngân hàng Biểu đồ</span><span class="font-mono">${s.chartSolved}/${s.chartTotal} (${chartPct}%)</span>
              </div>
              <div class="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full bg-blue-600 rounded-full" style="width:${chartPct}%"></div></div>
            </div>
            <div>
              <div class="flex justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                <span>🧮 Bộ 10 Công thức Địa lí</span><span class="font-mono">${s.calcUsed}/${s.calcTotal} (${calcPct}%)</span>
              </div>
              <div class="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full bg-indigo-500 rounded-full" style="width:${calcPct}%"></div></div>
            </div>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-bold text-slate-800 dark:text-slate-200">🏆 Kỷ lục Đấu Trường & Trắc nghiệm</h4>
            <span class="text-[11px] text-slate-500 dark:text-slate-400">AI Quiz: ${s.quizCorrect}/${s.quizTotal}</span>
          </div>
          <div class="grid grid-cols-2 gap-2 text-[11px]">
            <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex justify-between">
              <span>⚡ Định vị 15s</span><strong class="font-mono text-amber-600 dark:text-amber-400">${s.miniGameBest.speed || 0}</strong>
            </div>
            <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex justify-between">
              <span>👥 Đoán bóng</span><strong class="font-mono text-amber-600 dark:text-amber-400">${s.miniGameBest.silhouette || 0}</strong>
            </div>
            <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex justify-between">
              <span>💎 Ký hiệu mỏ</span><strong class="font-mono text-amber-600 dark:text-amber-400">${s.miniGameBest.symbols || 0}</strong>
            </div>
            <div class="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex justify-between">
              <span>🧠 Không Atlat</span><strong class="font-mono text-rose-600 dark:text-rose-400">${s.miniGameBest.noatlat || 0}</strong>
            </div>
          </div>
        </div>
      </div>

      <!-- Chủ đề cần ôn thêm -->
      <div class="space-y-2">
        <h4 class="text-xs font-bold text-slate-800 dark:text-slate-200">🎯 Chủ đề cần ôn thêm</h4>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${weakHtml}</div>
      </div>

      <!-- Lịch sử thi thử -->
      <div class="space-y-2">
        <h4 class="text-xs font-bold text-slate-800 dark:text-slate-200">📜 Lịch sử Thi thử gần đây (trên máy này)</h4>
        <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table class="w-full text-left border-collapse">
            <thead class="bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <tr>
                <th class="py-2 px-2.5">Thời gian</th>
                <th class="py-2 px-2.5">Chế độ</th>
                <th class="py-2 px-2.5">Điểm</th>
                <th class="py-2 px-2.5 hidden sm:table-cell">P.I / P.II / P.III</th>
                <th class="py-2 px-2.5">Làm bài</th>
              </tr>
            </thead>
            <tbody>${examRowsHtml}</tbody>
          </table>
        </div>
      </div>

      <!-- Sao lưu & Khôi phục -->
      <div class="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="progress-export-btn" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-sm">
            ⬇️ Xuất sao lưu (.json)
          </button>
          <label class="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer transition">
            ⬆️ Nhập sao lưu
            <input type="file" id="progress-import-input" accept=".json,application/json" class="sr-only">
          </label>
        </div>
        <button type="button" id="progress-reset-btn" class="px-3 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold transition">
          ${confirmResetPending ? "⚠️ Bấm lại lần nữa để xóa sạch" : "🗑️ Đặt lại tiến độ"}
        </button>
      </div>
    `;

    body.querySelectorAll("[data-practice-topic]").forEach(btn => {
      btn.addEventListener("click", () => {
        const topic = btn.getAttribute("data-practice-topic");
        if (topic && topic.includes("Biểu đồ") && !window.GeoExam?.hasTopic?.(topic)) {
          switchToTab("mode-charts");
        } else {
          switchToTab("mode-exam", () => window.GeoExam?.startTopicDrill?.(topic));
        }
      });
    });

    document.getElementById("progress-export-btn")?.addEventListener("click", exportBackup);
    document.getElementById("progress-import-input")?.addEventListener("change", handleImportFile);
    document.getElementById("progress-reset-btn")?.addEventListener("click", handleResetClick);
  }

  function exportBackup() {
    const data = loadState();
    const payload = {
      app: "GeoAtlas Interactive",
      exportedAt: new Date().toISOString(),
      progress: data
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `geoatlas-progress-${getLocalDateStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    window.showAppToast?.("📦 Đã tải tệp sao lưu tiến độ học tập.");
  }

  function handleImportFile(e) {
    const file = e.target?.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      window.showAppToast?.("⚠️ Tệp sao lưu quá lớn (tối đa 2 MB).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        const candidate = parsed?.progress && typeof parsed.progress === "object" ? parsed.progress : parsed;
        if (!candidate || typeof candidate !== "object" || (!candidate.charts && !candidate.calc && !candidate.atlas && !candidate.exams)) {
          throw new Error("Tệp không đúng định dạng GeoAtlas.");
        }
        const clean = sanitizeState(candidate);
        saveState(clean);
        updateHeaderBadge(clean);
        renderModalContent();
        window.showAppToast?.("✅ Đã khôi phục tiến độ học tập từ tệp sao lưu!");
      } catch (err) {
        window.showAppToast?.(`❌ Không thể nhập tệp sao lưu: ${err.message || "JSON không hợp lệ"}`);
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function handleResetClick() {
    if (!confirmResetPending) {
      confirmResetPending = true;
      if (confirmResetTimer) clearTimeout(confirmResetTimer);
      confirmResetTimer = setTimeout(() => {
        confirmResetPending = false;
        refreshModalIfOpen();
      }, 4500);
      renderModalContent();
      return;
    }
    confirmResetPending = false;
    if (confirmResetTimer) clearTimeout(confirmResetTimer);
    const fresh = createDefaultState();
    saveState(fresh);
    updateHeaderBadge(fresh);
    renderModalContent();
    window.showAppToast?.("🧹 Đã đặt lại toàn bộ tiến độ học tập trên máy này.");
  }

  function refreshModalIfOpen() {
    const modal = document.getElementById("progress-modal");
    if (modal && !modal.classList.contains("hidden")) {
      renderModalContent();
    }
  }

  function openModal() {
    const modal = document.getElementById("progress-modal");
    if (!modal) return;
    confirmResetPending = false;
    renderModalContent();
    modal.classList.remove("hidden");
  }

  function closeModal() {
    const modal = document.getElementById("progress-modal");
    if (!modal || modal.classList.contains("hidden")) return false;
    confirmResetPending = false;
    modal.classList.add("hidden");
    return true;
  }

  function init() {
    updateHeaderBadge(loadState());
    const modal = document.getElementById("progress-modal");
    if (modal && !modal.dataset.boundBackdrop) {
      modal.dataset.boundBackdrop = "1";
      modal.addEventListener("click", e => {
        if (e.target === modal) closeModal();
      });
    }
  }

  return {
    init,
    loadState,
    getSummary,
    recordChartAttempt,
    recordChartTF,
    recordCalcRun,
    recordProvinceView,
    recordMiniGame,
    recordAssistantQuiz,
    recordExamResult,
    updateHeaderBadge,
    openModal,
    closeModal
  };
})();
