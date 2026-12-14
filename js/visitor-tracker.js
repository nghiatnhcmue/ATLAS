/**
 * GeoAtlas 2026 - Visitor Tracker & Student Attendance Engine
 * Điểm danh và nhật kí mở trang. Mọi dữ liệu chỉ nằm trên trình duyệt của máy này, không gửi đi đâu.
 * © 2026 Thầy Nghĩa - THPT Chuyên
 */

(function () {
  'use strict';

  const STORAGE_KEY_VISITS = 'geoatlas_local_visits';
  const STORAGE_KEY_LOGS = 'geoatlas_access_logs';
  const STORAGE_KEY_USER = 'geoatlas_current_user';
  const STORAGE_KEY_REQUIRE_AUTH = 'geoatlas_require_auth';
  const PRESENCE_CHANNEL_NAME = 'geoatlas_presence_v1';

  const sessionId = 'sess_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now();
  let presenceChannel = null;
  let activeHeartbeatTimer = null;
  let isPanelOpen = false;

  // Khởi tạo BroadcastChannel nếu trình duyệt hỗ trợ
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      presenceChannel = new BroadcastChannel(PRESENCE_CHANNEL_NAME);
    }
  } catch (e) {
    // Graceful fallback
  }

  function getDeviceType() {
    const ua = navigator.userAgent || '';
    if (/tablet|ipad|playbook|silk/i.test(ua)) return 'Máy tính bảng';
    if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle/i.test(ua)) return 'Điện thoại di động';
    return 'Máy tính để bàn';
  }

  function formatDateTimeVN(ts) {
    try {
      const d = new Date(ts);
      const hours = String(d.getHours()).padStart(2, '0');
      const mins = String(d.getMinutes()).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      return `${hours}:${mins} - ${day}/${month}`;
    } catch (e) {
      return '';
    }
  }

  const escapeHtml = (value) => window.GeoUtils.escapeHtml(value);

  // 1. Quản lý Đang online (Real-time active presence)
  function getActiveSessions() {
    try {
      const raw = localStorage.getItem('geoatlas_active_sessions');
      const map = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      const cleaned = {};
      for (const [id, time] of Object.entries(map)) {
        if (now - time < 45000) { // 45 giây timeout
          cleaned[id] = time;
        }
      }
      return cleaned;
    } catch (e) {
      return {};
    }
  }

  function heartbeat() {
    try {
      const sessions = getActiveSessions();
      sessions[sessionId] = Date.now();
      localStorage.setItem('geoatlas_active_sessions', JSON.stringify(sessions));

      if (presenceChannel) {
        presenceChannel.postMessage({ type: 'heartbeat', sessionId, time: Date.now() });
      }

      updateOnlineDisplay();
    } catch (e) {}
  }

  function updateOnlineDisplay() {
    const el = document.getElementById('visitor-pop-online');
    if (el) el.textContent = `${Math.max(1, Object.keys(getActiveSessions()).length)} tab`;
  }

  // 2. Số lần mở trang và nhật kí trên máy này
  function recordVisit() {
    let visits = 0;
    try {
      // Khóa cũ chứa số khởi điểm 2.468 không có thật
      localStorage.removeItem('geoatlas_total_visits');
      visits = parseInt(localStorage.getItem(STORAGE_KEY_VISITS), 10) || 0;
      if (!sessionStorage.getItem('geoatlas_session_recorded')) {
        visits += 1;
        sessionStorage.setItem('geoatlas_session_recorded', '1');
        localStorage.setItem(STORAGE_KEY_VISITS, String(visits));
        addLog(getCurrentUser()?.name || 'Khách vãng lai');
      }
    } catch (e) {}
    const el = document.getElementById('visitor-pop-total');
    if (el) el.textContent = `${window.GeoUtils.formatNumber(visits)} lượt`;
  }

  /** Thêm một dòng nhật kí, giữ 20 dòng gần nhất. */
  function addLog(userLabel) {
    try {
      let logs = [];
      try { logs = JSON.parse(localStorage.getItem(STORAGE_KEY_LOGS)) || []; } catch (e) {}
      logs.unshift({ id: sessionId, time: Date.now(), device: getDeviceType(), user: userLabel });
      localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(logs.slice(0, 20)));
    } catch (e) {}
  }

  // 3. Quản lý Người dùng & Điểm danh (User profile & Google Auth)
  function getCurrentUser() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_USER);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function setCurrentUser(user) {
    try {
      if (user) {
        localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_KEY_USER);
      }
      updateUserUI();
    } catch (e) {}
  }

  function updateUserUI() {
    const user = getCurrentUser();
    const badge = document.getElementById('visitor-user-badge');
    const userCard = document.getElementById('visitor-user-card');
    const guestForm = document.getElementById('visitor-guest-form');
    const authModal = document.getElementById('mandatory-auth-modal');

    if (user) {
      if (badge) {
        badge.classList.remove('hidden');
        badge.textContent = user.name.split(' ').pop();
        badge.title = `Đã điểm danh: ${user.name} (${user.class || 'Học viên'})`;
      }
      if (userCard) {
        userCard.classList.remove('hidden');
        document.getElementById('visitor-user-name').textContent = user.name;
        document.getElementById('visitor-user-sub').textContent = user.class ? `Lớp: ${user.class}` : (user.email || 'Học viên trực tuyến');
      }
      if (guestForm) guestForm.classList.add('hidden');
      if (authModal) authModal.classList.add('hidden');
    } else {
      if (badge) badge.classList.add('hidden');
      if (userCard) userCard.classList.add('hidden');
      if (guestForm) guestForm.classList.remove('hidden');
      
      // Nếu bật bắt buộc đăng nhập
      const isRequired = localStorage.getItem(STORAGE_KEY_REQUIRE_AUTH) === 'true';
      if (isRequired && authModal) {
        authModal.classList.remove('hidden');
      }
    }
  }

  function handleQuickAttendance(e) {
    if (e) e.preventDefault();
    const nameInput = document.getElementById('visitor-input-name');
    const classInput = document.getElementById('visitor-input-class');
    const name = (nameInput ? nameInput.value : '').trim();
    const userClass = (classInput ? classInput.value : '').trim();

    if (!name) {
      if (typeof window.showAppToast === 'function') {
        window.showAppToast('⚠️ Vui lòng nhập họ và tên của bạn để điểm danh!');
      }
      return;
    }

    const user = {
      name: name,
      class: userClass || 'Tự do',
      type: 'student',
      signedAt: Date.now()
    };
    setCurrentUser(user);

    // Ghi nhận vào log
    addLog(userClass ? `${name} (${userClass})` : name);
    renderRecentLogs();
  }

  function logout() {
    setCurrentUser(null);
    renderRecentLogs();
  }

  function renderRecentLogs() {
    const listEl = document.getElementById('visitor-recent-logs');
    if (!listEl) return;

    try {
      const raw = localStorage.getItem(STORAGE_KEY_LOGS);
      const logs = raw ? JSON.parse(raw) : [];
      if (!logs.length) {
        listEl.innerHTML = '<li class="text-slate-400 dark:text-slate-500 italic py-1">Chưa có nhật ký gần đây</li>';
        return;
      }
      listEl.innerHTML = logs.slice(0, 5).map(item => `
        <li class="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
          <div class="truncate max-w-[140px]">
            <span class="font-medium text-slate-800 dark:text-slate-200">${escapeHtml(item.user || 'Khách vãng lai')}</span>
            <span class="block text-[11px] text-slate-400">${escapeHtml(item.device)}</span>
          </div>
          <span class="text-[11px] text-slate-400 font-mono shrink-0">${formatDateTimeVN(item.time)}</span>
        </li>
      `).join('');
    } catch (e) {}
  }

  function togglePanel() {
    const pop = document.getElementById('visitor-popover');
    const pill = document.getElementById('visitor-pill');
    if (!pop) return;
    isPanelOpen = !isPanelOpen;
    if (pill) pill.setAttribute('aria-expanded', isPanelOpen ? 'true' : 'false');
    if (isPanelOpen) {
      pop.classList.remove('hidden');
      updateOnlineDisplay();
      renderRecentLogs();
      updateUserUI();
    } else {
      pop.classList.add('hidden');
    }
  }

  function toggleRequireAuth(enabled) {
    localStorage.setItem(STORAGE_KEY_REQUIRE_AUTH, enabled ? 'true' : 'false');
    updateUserUI();
  }

  // Khởi chạy khi DOM sẵn sàng
  function init() {
    recordVisit();
    heartbeat();
    activeHeartbeatTimer = setInterval(heartbeat, 15000);

    // Lắng nghe channel presence giữa các tab
    if (presenceChannel) {
      presenceChannel.onmessage = () => {
        updateOnlineDisplay();
      };
    }

    // Đóng popover khi click ra ngoài
    document.addEventListener('click', (e) => {
      const widget = document.getElementById('visitor-stat-widget');
      const pop = document.getElementById('visitor-popover');
      if (widget && !widget.contains(e.target) && pop && !pop.classList.contains('hidden')) {
        pop.classList.add('hidden');
        isPanelOpen = false;
        const pill = document.getElementById('visitor-pill');
        if (pill) pill.setAttribute('aria-expanded', 'false');
      }
    });

    // Cleanup khi đóng tab
    window.addEventListener('beforeunload', () => {
      try {
        const sessions = getActiveSessions();
        delete sessions[sessionId];
        localStorage.setItem('geoatlas_active_sessions', JSON.stringify(sessions));
      } catch (e) {}
    });

    updateUserUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Xuất API toàn cục để giao diện và Thầy Nghĩa dễ gọi
  window.AtlasVisitorTracker = {
    togglePanel,
    handleQuickAttendance,
    logout,
    toggleRequireAuth,
    getCurrentUser,
    setCurrentUser
  };
})();

