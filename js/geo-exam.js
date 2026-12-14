/**
 * GeoAtlas Interactive - Phòng Thi Thử THPT (GDPT 2018)
 * Hỗ trợ cấu trúc 28 câu (18 Trắc nghiệm + 4 Đúng/Sai + 6 Trả lời ngắn),
 * chế độ Không Atlat (khóa Trợ lí & Sổ tay), đồng hồ đếm ngược và chấm điểm tự động.
 */
window.GeoExam = (function () {
  "use strict";

  const DATA_URL = "./public/data/exam_bank.json";
  const PART2_RUBRIC = [0, 0.1, 0.25, 0.5, 1.0];

  const esc = v => (window.GeoUtils?.escapeHtml ? window.GeoUtils.escapeHtml(v) : String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
  const fmtDec = (n, d = 2) => Number(n || 0).toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });

  let bankData = null;
  let loadError = null;
  let loadingPromise = null;

  let examState = "lobby"; // "lobby" | "running" | "result"
  let currentMode = "standard"; // "standard" | "quick" | "topic" | "retry_wrong"
  let currentTopic = "Tất cả";
  let noAtlatStrict = true;

  let activeQuestions = [];
  let userAnswers = {}; // qId -> number (Part I) | {a..d: boolean} (Part II) | string (Part III)
  let flaggedIds = new Set();
  let lastResult = null;

  let remainingSec = 0;
  let elapsedSec = 0;
  let timerInterval = null;
  let confirmSubmitPending = false;

  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function parseExamNumber(raw) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
    const str = String(raw ?? "").trim().replace(/\s+/g, "");
    if (!str) return NaN;
    // Hỗ trợ chuẩn Việt Nam (1.234,5 hoặc 28,7) và dấu chấm (28.7)
    let normalized = str;
    if (normalized.includes(",") && normalized.includes(".")) {
      normalized = normalized.lastIndexOf(",") > normalized.lastIndexOf(".")
        ? normalized.replace(/\./g, "").replace(",", ".")
        : normalized.replace(/,/g, "");
    } else if (normalized.includes(",")) {
      normalized = normalized.replace(",", ".");
    }
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) return NaN;
    return Number(normalized);
  }

  /** Hàm thuần chấm điểm một bộ đề (dùng cả cho runtime và unit test). */
  function gradeExam(questions, answers) {
    let p1 = 0;
    let p2 = 0;
    let p3 = 0;
    let maxScore = 0;
    const topicStats = {};
    const details = [];

    (questions || []).forEach(q => {
      if (!topicStats[q.topic]) topicStats[q.topic] = { earned: 0, max: 0 };
      const ans = answers?.[q.id];

      if (q.part === 1) {
        maxScore += 0.25;
        topicStats[q.topic].max += 0.25;
        const ok = typeof ans === "number" && ans === q.answer;
        const earned = ok ? 0.25 : 0;
        p1 += earned;
        topicStats[q.topic].earned += earned;
        details.push({ q, earned, max: 0.25, isCorrect: ok, userAnswer: ans });
      } else if (q.part === 2) {
        maxScore += 1.0;
        topicStats[q.topic].max += 1.0;
        const stmts = q.statements || [];
        let k = 0;
        stmts.forEach(st => {
          if (ans && typeof ans === "object" && ans[st.id] === st.answer) k++;
        });
        const earned = PART2_RUBRIC[Math.min(4, k)] || 0;
        p2 += earned;
        topicStats[q.topic].earned += earned;
        details.push({ q, earned, max: 1.0, isCorrect: k === stmts.length, correctStatements: k, userAnswer: ans });
      } else if (q.part === 3) {
        maxScore += 0.25;
        topicStats[q.topic].max += 0.25;
        const parsed = parseExamNumber(ans);
        const tol = Number(q.tolerance ?? 0.05);
        const ok = Number.isFinite(parsed) && Math.abs(parsed - q.answer) <= tol + 1e-9;
        const earned = ok ? 0.25 : 0;
        p3 += earned;
        topicStats[q.topic].earned += earned;
        details.push({ q, earned, max: 0.25, isCorrect: ok, parsedNumber: parsed, userAnswer: ans });
      }
    });

    const round2 = x => Math.round(x * 100) / 100;
    const rawScore = round2(p1 + p2 + p3);
    const scale10 = maxScore > 0 ? round2((rawScore / maxScore) * 10) : 0;
    const weakTopics = Object.entries(topicStats)
      .filter(([, st]) => st.max > 0 && st.earned / st.max < 0.7)
      .map(([topic]) => topic);

    return {
      p1: round2(p1),
      p2: round2(p2),
      p3: round2(p3),
      rawScore,
      maxScore: round2(maxScore),
      score10: scale10,
      weakTopics,
      details
    };
  }

  async function ensureBankLoaded() {
    if (bankData) return bankData;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      try {
        const res = await fetch(DATA_URL, { cache: "no-cache" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!Array.isArray(json?.questions) || json.questions.length === 0) {
          throw new Error("Ngân hàng đề trống.");
        }
        bankData = json;
        loadError = null;
        return bankData;
      } catch (err) {
        loadError = err?.message || "Không tải được ngân hàng đề thi.";
        throw err;
      } finally {
        loadingPromise = null;
      }
    })();
    return loadingPromise;
  }

  function buildQuestionSet(mode, topic) {
    const all = bankData?.questions || [];
    const p1 = shuffle(all.filter(q => q.part === 1));
    const p2 = shuffle(all.filter(q => q.part === 2));
    const p3 = shuffle(all.filter(q => q.part === 3));

    if (mode === "standard") {
      return [...p1.slice(0, 18), ...p2.slice(0, 4), ...p3.slice(0, 6)];
    }
    if (mode === "quick") {
      return [...p1.slice(0, 6), ...p2.slice(0, 2), ...p3.slice(0, 2)];
    }
    if (mode === "topic" && topic && topic !== "Tất cả") {
      return all.filter(q => q.topic === topic);
    }
    if (mode === "retry_wrong" && lastResult) {
      const missed = lastResult.details.filter(d => !d.isCorrect).map(d => d.q);
      if (missed.length) return missed;
    }
    return [...p1.slice(0, 18), ...p2.slice(0, 4), ...p3.slice(0, 6)];
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer(totalSec) {
    stopTimer();
    remainingSec = totalSec;
    elapsedSec = 0;
    timerInterval = setInterval(() => {
      elapsedSec++;
      if (totalSec > 0) {
        remainingSec = Math.max(0, remainingSec - 1);
        updateTimerDom();
        if (remainingSec === 0) {
          stopTimer();
          window.showAppToast?.("⏰ Đã hết thời gian làm bài! Hệ thống tự động nộp bài.");
          submitExam(true);
        }
      } else {
        updateTimerDom();
      }
    }, 1000);
  }

  function formatClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function updateTimerDom() {
    const el = document.getElementById("exam-timer-clock");
    if (!el) return;
    if (currentMode === "standard" || currentMode === "quick") {
      el.textContent = formatClock(remainingSec);
      el.classList.toggle("text-rose-600", remainingSec <= 300);
      el.classList.toggle("dark:text-rose-400", remainingSec <= 300);
      el.classList.toggle("animate-pulse", remainingSec <= 60);
    } else {
      el.textContent = formatClock(elapsedSec);
    }
  }

  function countAnswered() {
    return activeQuestions.reduce((acc, q) => {
      const a = userAnswers[q.id];
      if (q.part === 1) return acc + (typeof a === "number" ? 1 : 0);
      if (q.part === 2) return acc + (a && Object.keys(a).length === (q.statements || []).length ? 1 : 0);
      if (q.part === 3) return acc + (String(a ?? "").trim() !== "" ? 1 : 0);
      return acc;
    }, 0);
  }

  async function startExam(mode = "standard", topic = currentTopic) {
    try {
      await ensureBankLoaded();
    } catch (_) {
      render();
      return;
    }

    currentMode = mode;
    if (topic) currentTopic = topic;
    activeQuestions = buildQuestionSet(mode, topic);
    if (!activeQuestions.length) {
      window.showAppToast?.("⚠️ Không tìm thấy câu hỏi phù hợp cho chế độ này.");
      return;
    }

    userAnswers = {};
    flaggedIds = new Set();
    confirmSubmitPending = false;
    examState = "running";

    const duration = mode === "standard" ? 3000 : (mode === "quick" ? 900 : 0);
    startTimer(duration);
    render();
    document.getElementById("mode-exam")?.scrollTo?.({ top: 0, behavior: "smooth" });
  }

  function startTopicDrill(topic) {
    currentTopic = topic || "Tất cả";
    startExam("topic", currentTopic);
  }

  function returnToLobby() {
    stopTimer();
    examState = "lobby";
    confirmSubmitPending = false;
    render();
  }

  function submitExam(force = false) {
    if (examState !== "running") return;
    const total = activeQuestions.length;
    const answered = countAnswered();
    if (!force && answered < total && !confirmSubmitPending) {
      confirmSubmitPending = true;
      updateSubmitButtonDom();
      window.showAppToast?.(`Còn ${total - answered} câu chưa hoàn thành — bấm "Xác nhận nộp" nếu bạn muốn nộp ngay.`);
      return;
    }

    stopTimer();
    confirmSubmitPending = false;
    const graded = gradeExam(activeQuestions, userAnswers);
    lastResult = {
      ...graded,
      mode: currentMode,
      noAtlat: noAtlatStrict,
      durationSec: elapsedSec,
      date: new Date().toISOString()
    };
    examState = "result";

    if (currentMode === "standard" || currentMode === "quick" || currentMode === "topic") {
      window.GeoProgress?.recordExamResult?.({
        id: `exam_${Date.now()}`,
        date: lastResult.date,
        mode: currentMode,
        noAtlat: noAtlatStrict,
        score: graded.score10,
        rawScore: graded.rawScore,
        maxScore: graded.maxScore,
        durationSec: elapsedSec,
        p1: graded.p1,
        p2: graded.p2,
        p3: graded.p3,
        weakTopics: graded.weakTopics
      });
    }

    render();
    document.getElementById("mode-exam")?.scrollTo?.({ top: 0, behavior: "smooth" });
  }

  function isStrictExamRunning() {
    return examState === "running" && noAtlatStrict;
  }

  function hasTopic(topicName) {
    if (!bankData?.questions) return false;
    return bankData.questions.some(q => q.topic === topicName);
  }

  function getTopics() {
    const set = new Set((bankData?.questions || []).map(q => q.topic).filter(Boolean));
    return [...set];
  }

  function updateSubmitButtonDom() {
    const btn = document.getElementById("exam-submit-btn");
    if (!btn) return;
    if (confirmSubmitPending) {
      btn.textContent = "Xác nhận nộp ngay";
      btn.classList.remove("bg-blue-600", "hover:bg-blue-700");
      btn.classList.add("bg-rose-600", "hover:bg-rose-700");
    } else {
      btn.textContent = "Nộp bài & Chấm điểm";
      btn.classList.remove("bg-rose-600", "hover:bg-rose-700");
      btn.classList.add("bg-blue-600", "hover:bg-blue-700");
    }
  }

  function updateNavPills() {
    const counter = document.getElementById("exam-answered-count");
    if (counter) counter.textContent = `${countAnswered()}/${activeQuestions.length}`;

    activeQuestions.forEach(q => {
      const navBtn = document.getElementById(`exam-nav-${q.id}`);
      if (!navBtn) return;
      const a = userAnswers[q.id];
      const isDone = q.part === 1
        ? typeof a === "number"
        : (q.part === 2 ? Boolean(a && Object.keys(a).length === (q.statements || []).length) : String(a ?? "").trim() !== "");
      const isFlagged = flaggedIds.has(q.id);

      navBtn.className = "w-8 h-8 rounded-lg text-[11px] font-mono font-bold border transition flex items-center justify-center";
      if (isFlagged) {
        navBtn.classList.add("bg-amber-100", "dark:bg-amber-950/60", "border-amber-400", "text-amber-800", "dark:text-amber-300");
      } else if (isDone) {
        navBtn.classList.add("bg-blue-600", "border-blue-600", "text-white");
      } else {
        navBtn.classList.add("bg-white", "dark:bg-slate-800", "border-slate-200", "dark:border-slate-700", "text-slate-600", "dark:text-slate-300", "hover:bg-slate-100", "dark:hover:bg-slate-700");
      }
    });
  }

  function renderTableHtml(table) {
    if (!table) return "";
    return `
      <div class="my-2 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
        ${table.title ? `<div class="px-3 py-1.5 text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">${esc(table.title)}</div>` : ""}
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
              ${(table.headers || []).map(h => `<th class="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-700 font-bold whitespace-nowrap">${esc(h)}</th>`).join("")}
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
            ${(table.rows || []).map(r => `
              <tr>${r.map((cell, idx) => `<td class="px-2.5 py-1.5 ${idx === 0 ? "font-medium text-slate-800 dark:text-slate-200" : "font-mono text-slate-700 dark:text-slate-300"}">${esc(cell)}</td>`).join("")}</tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderLobby(root) {
    const sum = window.GeoProgress?.getSummary?.() || { examCount: 0, bestExamScore: 0, avgExamScore: 0, weakTopics: [] };
    const topics = getTopics();
    const qList = bankData?.questions || [];
    const p1c = qList.filter(q => q.part === 1).length;
    const p2c = qList.filter(q => q.part === 2).length;
    const p3c = qList.filter(q => q.part === 3).length;

    root.innerHTML = `
      <div class="max-w-5xl mx-auto w-full space-y-4 pb-8">
        <!-- Hero Banner -->
        <div class="bg-gradient-to-br from-blue-600 via-indigo-600 to-indigo-700 text-white rounded-2xl p-5 sm:p-6 shadow-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div class="space-y-1.5">
            <div class="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold">
              <span>🎓</span><span>Chuẩn cấu trúc Bộ GD&amp;ĐT 2025+ (GDPT 2018)</span>
            </div>
            <h2 class="text-lg sm:text-xl font-black tracking-tight">Phòng Thi Thử Địa Lí THPT Quốc Gia</h2>
            <p class="text-xs sm:text-sm text-blue-100 max-w-2xl">
              28 câu / 50 phút (18 Trắc nghiệm • 4 Đúng/Sai • 6 Trả lời ngắn), chấm điểm tự động thang 10,0 và phân tích chuyên đề yếu.
            </p>
          </div>
          <div class="grid grid-cols-2 gap-2 shrink-0 text-center">
            <div class="px-3.5 py-2.5 rounded-xl bg-white/15 backdrop-blur-sm">
              <div class="text-[11px] text-blue-100">Điểm cao nhất</div>
              <div class="text-lg font-black font-mono">${sum.examCount ? fmtDec(sum.bestExamScore, 2) : "--"}/10</div>
            </div>
            <div class="px-3.5 py-2.5 rounded-xl bg-white/15 backdrop-blur-sm">
              <div class="text-[11px] text-blue-100">Ngân hàng đề</div>
              <div class="text-lg font-black font-mono">${qList.length || 56} câu</div>
            </div>
          </div>
        </div>

        ${loadError ? `
          <div class="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
            <span>⚠️ ${esc(loadError)}</span>
            <button type="button" id="exam-retry-load-btn" class="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">Tải lại ngân hàng đề</button>
          </div>
        ` : ""}

        <!-- Tùy chọn Phòng thi Không Atlat -->
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="space-y-0.5">
            <div class="text-xs font-bold text-slate-900 dark:text-white flex items-center space-x-1.5">
              <span>🔒</span><span>Chế độ Phòng Thi Thật (Không Atlat — Khóa Trợ lí &amp; Sổ tay)</span>
            </div>
            <p class="text-[11px] text-slate-500 dark:text-slate-400">
              Từ kì thi THPT 2025 (GDPT 2018), thí sinh không còn được mang Atlat vào phòng thi. Bật tùy chọn này để ẩn gợi ý Atlat và khóa tra cứu trong lúc làm bài.
            </p>
          </div>
          <label class="inline-flex items-center space-x-2 cursor-pointer shrink-0 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <input type="checkbox" id="exam-strict-toggle" ${noAtlatStrict ? "checked" : ""} class="rounded text-rose-600 focus:ring-rose-500">
            <span class="text-xs font-bold text-slate-800 dark:text-slate-200">Bật Không Atlat</span>
          </label>
        </div>

        <!-- 3 Mode Cards -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border-2 border-blue-500/80 dark:border-blue-600/70 shadow-sm flex flex-col justify-between space-y-3">
            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-[11px] font-bold">Đề chuẩn</span>
                <span class="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">50 phút</span>
              </div>
              <h3 class="text-sm font-black text-slate-900 dark:text-white">Đề Chuẩn 28 Câu THPT</h3>
              <p class="text-xs text-slate-600 dark:text-slate-400">
                18 câu Trắc nghiệm (4,5đ) + 4 câu Đúng/Sai (4,0đ) + 6 câu Trả lời ngắn (1,5đ).
              </p>
            </div>
            <button type="button" id="btn-start-standard-exam" class="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition">
              🚀 Bắt đầu thi thử (28 câu)
            </button>
          </div>

          <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-3">
            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">Ôn nhanh</span>
                <span class="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">15 phút</span>
              </div>
              <h3 class="text-sm font-black text-slate-900 dark:text-white">Đề Nhanh 10 Câu</h3>
              <p class="text-xs text-slate-600 dark:text-slate-400">
                6 Trắc nghiệm + 2 Đúng/Sai + 2 Trả lời ngắn, quy đổi điểm về thang 10,0.
              </p>
            </div>
            <button type="button" id="btn-start-quick-exam" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition">
              ⚡ Luyện nhanh (10 câu)
            </button>
          </div>

          <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-3">
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <span class="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 text-[11px] font-bold">Theo chủ đề</span>
                <span class="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">Không giới hạn</span>
              </div>
              <h3 class="text-sm font-black text-slate-900 dark:text-white">Luyện Theo Chuyên Đề</h3>
              <select id="exam-topic-select" aria-label="Chọn chuyên đề ôn luyện" class="w-full text-xs p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100">
                ${topics.map(t => `<option value="${esc(t)}" ${t === currentTopic ? "selected" : ""}>${esc(t)}</option>`).join("")}
              </select>
            </div>
            <button type="button" id="btn-start-topic-exam" class="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition">
              🎯 Luyện chuyên đề
            </button>
          </div>
        </div>

        <!-- Thông tin cơ cấu ngân hàng đề -->
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          <div>
            📚 Kho câu hỏi hiện có: <strong>${p1c}</strong> Trắc nghiệm &bull; <strong>${p2c}</strong> Đúng/Sai &bull; <strong>${p3c}</strong> Trả lời ngắn (tất cả đều kèm giải thích chi tiết).
          </div>
          <button type="button" id="exam-open-progress-btn" class="text-blue-600 dark:text-blue-400 font-bold hover:underline">
            📈 Xem lịch sử thi &amp; điểm yếu →
          </button>
        </div>
      </div>
    `;

    document.getElementById("exam-retry-load-btn")?.addEventListener("click", () => ensureBankLoaded().then(render).catch(render));
    document.getElementById("exam-strict-toggle")?.addEventListener("change", e => {
      noAtlatStrict = Boolean(e.target.checked);
    });
    document.getElementById("btn-start-standard-exam")?.addEventListener("click", () => startExam("standard"));
    document.getElementById("btn-start-quick-exam")?.addEventListener("click", () => startExam("quick"));
    document.getElementById("btn-start-topic-exam")?.addEventListener("click", () => {
      const sel = document.getElementById("exam-topic-select");
      startExam("topic", sel?.value || currentTopic);
    });
    document.getElementById("exam-open-progress-btn")?.addEventListener("click", () => window.GeoProgress?.openModal?.());
  }

  function renderRunning(root) {
    const modeTitle = currentMode === "standard" ? "Đề Chuẩn THPT (28 câu)" : (currentMode === "quick" ? "Đề Nhanh (10 câu)" : (currentMode === "retry_wrong" ? "Làm lại câu sai" : `Chuyên đề: ${currentTopic}`));
    const isTimed = currentMode === "standard" || currentMode === "quick";

    const questionsHtml = activeQuestions.map((q, idx) => {
      const n = idx + 1;
      const isFlagged = flaggedIds.has(q.id);
      const ans = userAnswers[q.id];
      const partLabel = q.part === 1 ? "Phần I • Trắc nghiệm (0,25đ)" : (q.part === 2 ? "Phần II • Đúng / Sai (tối đa 1,0đ)" : "Phần III • Trả lời ngắn (0,25đ)");

      let bodyHtml = "";
      if (q.part === 1) {
        const letters = ["A", "B", "C", "D"];
        bodyHtml = `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5">
            ${(q.options || []).map((opt, oi) => {
              const selected = ans === oi;
              return `
                <button type="button" data-q-id="${esc(q.id)}" data-opt-idx="${oi}" class="exam-p1-opt text-left p-2.5 rounded-xl border text-xs transition flex items-start space-x-2 ${selected ? "bg-blue-600 text-white border-blue-600 shadow-sm font-semibold" : "bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800"}">
                  <span class="font-mono font-bold shrink-0">${letters[oi]}.</span>
                  <span>${esc(opt)}</span>
                </button>
              `;
            }).join("")}
          </div>
        `;
      } else if (q.part === 2) {
        bodyHtml = `
          ${renderTableHtml(q.table)}
          <div class="space-y-2 mt-2.5">
            ${(q.statements || []).map(st => {
              const cur = ans?.[st.id];
              return `
                <div class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div class="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                    <span class="font-bold text-blue-600 dark:text-blue-400 mr-1">${esc(st.id)})</span>${esc(st.text)}
                  </div>
                  <div class="flex items-center space-x-1.5 shrink-0">
                    <button type="button" data-q-id="${esc(q.id)}" data-stmt-id="${esc(st.id)}" data-stmt-val="true" class="exam-p2-opt px-3 py-1 rounded-lg text-xs font-bold border transition ${cur === true ? "bg-blue-600 text-white border-blue-600" : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"}">Đúng</button>
                    <button type="button" data-q-id="${esc(q.id)}" data-stmt-id="${esc(st.id)}" data-stmt-val="false" class="exam-p2-opt px-3 py-1 rounded-lg text-xs font-bold border transition ${cur === false ? "bg-amber-600 text-white border-amber-600" : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"}">Sai</button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      } else if (q.part === 3) {
        bodyHtml = `
          ${renderTableHtml(q.table)}
          <div class="mt-2.5 flex flex-wrap items-center gap-2">
            <label for="exam-p3-${esc(q.id)}" class="text-xs font-semibold text-slate-700 dark:text-slate-300">Đáp số:</label>
            <input type="text" inputmode="decimal" id="exam-p3-${esc(q.id)}" data-q-id="${esc(q.id)}" value="${esc(ans ?? "")}" placeholder="Ví dụ: 28,7" class="exam-p3-input w-40 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">${esc(q.unit || "")}</span>
            ${q.round_hint ? `<span class="text-[11px] text-slate-500 dark:text-slate-400">(${esc(q.round_hint)})</span>` : ""}
          </div>
        `;
      }

      return `
        <article id="exam-q-${esc(q.id)}" class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded-lg bg-blue-600 text-white font-mono font-bold text-xs">Câu ${n}</span>
              <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">${partLabel}</span>
              <span class="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold">${esc(q.topic)}</span>
            </div>
            <button type="button" data-flag-id="${esc(q.id)}" class="exam-flag-btn px-2 py-1 rounded-lg text-[11px] font-bold border transition ${isFlagged ? "bg-amber-100 dark:bg-amber-950/60 border-amber-400 text-amber-800 dark:text-amber-300" : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"}">
              ${isFlagged ? "🚩 Đã đánh dấu" : "🏳️ Xem lại"}
            </button>
          </div>
          <p class="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">${esc(q.prompt)}</p>
          ${bodyHtml}
          ${!noAtlatStrict && q.atlat_hint ? `<div class="pt-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">💡 Gợi ý: ${esc(q.atlat_hint)}</div>` : ""}
        </article>
      `;
    }).join("");

    root.innerHTML = `
      <div class="max-w-6xl mx-auto w-full space-y-3 pb-10">
        <!-- Sticky Top Exam Bar -->
        <div class="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-md flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center space-x-2">
            <button type="button" id="exam-exit-btn" class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">← Thoát</button>
            <div>
              <div class="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>${esc(modeTitle)}</span>
                ${noAtlatStrict ? '<span class="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[11px] font-bold">🔒 Không Atlat</span>' : ""}
              </div>
              <div class="text-[11px] text-slate-500 dark:text-slate-400">Đã làm: <strong id="exam-answered-count" class="font-mono text-blue-600 dark:text-blue-400">${countAnswered()}/${activeQuestions.length}</strong></div>
            </div>
          </div>
          <div class="flex items-center space-x-2.5">
            <div class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-black text-slate-800 dark:text-slate-100">
              ${isTimed ? "⏱️ Còn:" : "⏱️"} <span id="exam-timer-clock">${isTimed ? formatClock(remainingSec) : formatClock(elapsedSec)}</span>
            </div>
            <button type="button" id="exam-submit-btn" class="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition">
              Nộp bài &amp; Chấm điểm
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          <div class="lg:col-span-9 space-y-3">${questionsHtml}</div>

          <!-- Bảng điều hướng câu hỏi -->
          <aside class="lg:col-span-3 lg:sticky lg:top-20 bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5">
            <div class="text-xs font-bold text-slate-800 dark:text-slate-200">Phiếu trả lời (${activeQuestions.length} câu)</div>
            <div class="grid grid-cols-7 sm:grid-cols-9 lg:grid-cols-5 gap-1.5">
              ${activeQuestions.map((q, idx) => `
                <button type="button" id="exam-nav-${esc(q.id)}" data-jump-id="exam-q-${esc(q.id)}" class="w-8 h-8 rounded-lg text-[11px] font-mono font-bold border border-slate-200 dark:border-slate-700">${idx + 1}</button>
              `).join("")}
            </div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div><span class="inline-block w-2.5 h-2.5 rounded bg-blue-600 mr-1"></span>Đã làm &bull; <span class="inline-block w-2.5 h-2.5 rounded bg-amber-300 mr-1"></span>Đánh dấu</div>
            </div>
          </aside>
        </div>
      </div>
    `;

    updateNavPills();
    updateTimerDom();
    updateSubmitButtonDom();

    root.querySelector("#exam-exit-btn")?.addEventListener("click", returnToLobby);
    root.querySelector("#exam-submit-btn")?.addEventListener("click", () => submitExam(false));

    root.querySelectorAll(".exam-p1-opt").forEach(btn => {
      btn.addEventListener("click", () => {
        const qId = btn.getAttribute("data-q-id");
        const oi = Number(btn.getAttribute("data-opt-idx"));
        userAnswers[qId] = oi;
        confirmSubmitPending = false;
        updateSubmitButtonDom();
        // Cập nhật giao diện 4 nút của câu này không cần render lại toàn trang
        root.querySelectorAll(`.exam-p1-opt[data-q-id="${CSS.escape(qId)}"]`).forEach(b => {
          const active = Number(b.getAttribute("data-opt-idx")) === oi;
          b.className = `exam-p1-opt text-left p-2.5 rounded-xl border text-xs transition flex items-start space-x-2 ${active ? "bg-blue-600 text-white border-blue-600 shadow-sm font-semibold" : "bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800"}`;
        });
        updateNavPills();
      });
    });

    root.querySelectorAll(".exam-p2-opt").forEach(btn => {
      btn.addEventListener("click", () => {
        const qId = btn.getAttribute("data-q-id");
        const stmtId = btn.getAttribute("data-stmt-id");
        const val = btn.getAttribute("data-stmt-val") === "true";
        if (!userAnswers[qId] || typeof userAnswers[qId] !== "object") userAnswers[qId] = {};
        userAnswers[qId][stmtId] = val;
        confirmSubmitPending = false;
        updateSubmitButtonDom();
        root.querySelectorAll(`.exam-p2-opt[data-q-id="${CSS.escape(qId)}"][data-stmt-id="${CSS.escape(stmtId)}"]`).forEach(b => {
          const bVal = b.getAttribute("data-stmt-val") === "true";
          const selected = bVal === val;
          const activeColor = val ? "bg-blue-600 text-white border-blue-600" : "bg-amber-600 text-white border-amber-600";
          b.className = `exam-p2-opt px-3 py-1 rounded-lg text-xs font-bold border transition ${selected ? activeColor : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"}`;
        });
        updateNavPills();
      });
    });

    root.querySelectorAll(".exam-p3-input").forEach(inp => {
      inp.addEventListener("input", () => {
        const qId = inp.getAttribute("data-q-id");
        userAnswers[qId] = inp.value;
        confirmSubmitPending = false;
        updateSubmitButtonDom();
        updateNavPills();
      });
    });

    root.querySelectorAll(".exam-flag-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const qId = btn.getAttribute("data-flag-id");
        if (flaggedIds.has(qId)) flaggedIds.delete(qId);
        else flaggedIds.add(qId);
        const on = flaggedIds.has(qId);
        btn.textContent = on ? "🚩 Đã đánh dấu" : "🏳️ Xem lại";
        btn.className = `exam-flag-btn px-2 py-1 rounded-lg text-[11px] font-bold border transition ${on ? "bg-amber-100 dark:bg-amber-950/60 border-amber-400 text-amber-800 dark:text-amber-300" : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"}`;
        updateNavPills();
      });
    });

    root.querySelectorAll("[data-jump-id]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.getAttribute("data-jump-id"));
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  function renderResult(root) {
    if (!lastResult) {
      renderLobby(root);
      return;
    }
    const r = lastResult;
    const missedCount = r.details.filter(d => !d.isCorrect).length;
    const badge = r.score10 >= 8.5 ? "Xuất sắc 🏆" : (r.score10 >= 7 ? "Khá giỏi 🎯" : (r.score10 >= 5 ? "Đạt yêu cầu 📘" : "Cần ôn thêm 💪"));

    const reviewHtml = r.details.map((d, idx) => {
      const q = d.q;
      const statusBorder = d.isCorrect ? "border-emerald-300 dark:border-emerald-800" : (d.earned > 0 ? "border-amber-300 dark:border-amber-800" : "border-rose-300 dark:border-rose-800");
      const statusBadge = d.isCorrect
        ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">+${fmtDec(d.earned, 2)}đ</span>`
        : `<span class="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[11px] font-bold">+${fmtDec(d.earned, 2)}đ / ${fmtDec(d.max, 2)}đ</span>`;

      let detailBody = "";
      if (q.part === 1) {
        const letters = ["A", "B", "C", "D"];
        detailBody = `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            ${(q.options || []).map((opt, oi) => {
              let cls = "bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300";
              if (oi === q.answer) cls = "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-800 dark:text-emerald-200 font-bold";
              else if (oi === d.userAnswer && oi !== q.answer) cls = "bg-rose-50 dark:bg-rose-950/50 border-rose-400 text-rose-800 dark:text-rose-200 line-through";
              return `<div class="p-2 rounded-lg border ${cls}"><strong>${letters[oi]}.</strong> ${esc(opt)}</div>`;
            }).join("")}
          </div>
        `;
      } else if (q.part === 2) {
        detailBody = `
          ${renderTableHtml(q.table)}
          <div class="space-y-1 text-xs">
            ${(q.statements || []).map(st => {
              const ua = d.userAnswer?.[st.id];
              const ok = ua === st.answer;
              return `
                <div class="p-2 rounded-lg border ${ok ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20" : "border-rose-200 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20"} flex flex-wrap justify-between gap-2">
                  <span><strong>${esc(st.id)})</strong> ${esc(st.text)}</span>
                  <span class="font-bold shrink-0">Bạn: ${ua === undefined ? "--" : (ua ? "Đúng" : "Sai")} • Đáp án: ${st.answer ? "ĐÚNG" : "SAI"}</span>
                </div>
              `;
            }).join("")}
          </div>
        `;
      } else {
        detailBody = `
          <div class="text-xs flex flex-wrap gap-3 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <span>Bạn nhập: <strong class="font-mono">${esc(d.userAnswer || "(bỏ trống)")}</strong></span>
            <span>Đáp án chuẩn: <strong class="font-mono text-emerald-600 dark:text-emerald-400">${fmtDec(q.answer, q.answer % 1 === 0 ? 0 : 2)} ${esc(q.unit || "")}</strong></span>
          </div>
        `;
      }

      return `
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border ${statusBorder} shadow-sm space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="font-mono font-bold text-xs px-2 py-0.5 rounded bg-slate-800 text-white">Câu ${idx + 1}</span>
              <span class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">${esc(q.topic)}</span>
            </div>
            ${statusBadge}
          </div>
          <p class="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">${esc(q.prompt)}</p>
          ${detailBody}
          <div class="p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-xs text-slate-700 dark:text-slate-300 space-y-1">
            <div><strong>Giải thích:</strong> ${esc(q.explanation)}</div>
            ${q.atlat_hint ? `<div class="text-[11px] text-indigo-600 dark:text-indigo-400">📖 ${esc(q.atlat_hint)}</div>` : ""}
          </div>
        </div>
      `;
    }).join("");

    root.innerHTML = `
      <div class="max-w-5xl mx-auto w-full space-y-4 pb-10">
        <!-- Score Card -->
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-md space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div class="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">${esc(badge)}</div>
              <h2 class="text-2xl font-black font-mono text-slate-900 dark:text-white mt-0.5">
                ${fmtDec(r.score10, 2)} / 10,00 điểm
              </h2>
              <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Điểm gốc: ${fmtDec(r.rawScore, 2)}/${fmtDec(r.maxScore, 2)} &bull; Thời gian: ${formatClock(r.durationSec)} ${r.noAtlat ? "&bull; 🔒 Phòng thi Không Atlat" : ""}
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              ${missedCount > 0 ? `<button type="button" id="exam-retry-wrong-btn" class="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition">🔁 Làm lại ${missedCount} câu sai</button>` : ""}
              <button type="button" id="exam-new-btn" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition">📝 Thi đề mới</button>
              <button type="button" id="exam-lobby-btn" class="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition">← Sảnh thi</button>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2.5 text-center text-xs">
            <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <div class="text-slate-500 dark:text-slate-400 text-[11px]">Phần I (Trắc nghiệm)</div>
              <div class="font-mono font-black text-slate-900 dark:text-white text-sm mt-0.5">${fmtDec(r.p1, 2)} đ</div>
            </div>
            <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <div class="text-slate-500 dark:text-slate-400 text-[11px]">Phần II (Đúng/Sai)</div>
              <div class="font-mono font-black text-slate-900 dark:text-white text-sm mt-0.5">${fmtDec(r.p2, 2)} đ</div>
            </div>
            <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <div class="text-slate-500 dark:text-slate-400 text-[11px]">Phần III (Trả lời ngắn)</div>
              <div class="font-mono font-black text-slate-900 dark:text-white text-sm mt-0.5">${fmtDec(r.p3, 2)} đ</div>
            </div>
          </div>

          ${r.weakTopics.length ? `
            <div class="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300">
              <strong>🎯 Chuyên đề cần củng cố (đạt dưới 70%):</strong> ${r.weakTopics.map(esc).join(", ")}
            </div>
          ` : ""}
        </div>

        <!-- Chi tiết từng câu -->
        <div class="space-y-3">${reviewHtml}</div>
      </div>
    `;

    root.querySelector("#exam-retry-wrong-btn")?.addEventListener("click", () => startExam("retry_wrong"));
    root.querySelector("#exam-new-btn")?.addEventListener("click", () => startExam(r.mode === "retry_wrong" ? "standard" : r.mode, currentTopic));
    root.querySelector("#exam-lobby-btn")?.addEventListener("click", returnToLobby);
  }

  function render() {
    const root = document.getElementById("mode-exam");
    if (!root) return;
    if (examState === "running") renderRunning(root);
    else if (examState === "result") renderResult(root);
    else renderLobby(root);
  }

  async function init() {
    render();
    try {
      await ensureBankLoaded();
      if (examState === "lobby") render();
    } catch (_) {
      if (examState === "lobby") render();
    }
  }

  return {
    init,
    startExam,
    startTopicDrill,
    submitExam,
    returnToLobby,
    isStrictExamRunning,
    hasTopic,
    parseExamNumber,
    gradeExam,
    getState: () => ({ examState, currentMode, noAtlatStrict, questionCount: activeQuestions.length })
  };
})();
