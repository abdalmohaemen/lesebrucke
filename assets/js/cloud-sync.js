/* LeseBrücke V12.0 Private Free Cloud Sync Engine (GitHub Secret Gist over HTTPS)
   - Credentials (PAT + Gist ID) stored STRICTLY locally in separate localStorage key (ZERO leak into JSON backups, AI Dossier, or Clean-Share HTML!)
   - Automatic Secret Gist Discovery across devices (paste PAT once on Laptop & Phone -> auto-links!)
   - Supports >1MB Gists cleanly via raw_url fallback when truncated === true
   - Smart Conflict-Safe Two-Way Sync (protects against overwriting cloud from a fresh/empty device!)
   - 100% Offline-First: queues changes offline and syncs automatically upon reconnect */
window.LBCloudSync = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const AUTH_KEY = "lesebruecke_cloud_auth_v1" + _NS;
  const GIST_FILENAME = "lesebruecke-cloud-sync-v1.json";
  const GIST_DESC = "LeseBrücke Private Cloud Sync (Secret Backup)";
  const API_BASE = "https://api.github.com";

  let syncing = false;
  let pendingAutoPush = false;
  let debounceTimer = null;

  const defaultConfig = () => ({
    token: "",
    gistId: "",
    userLogin: "",
    autoSync: true,
    syncOnOpen: true,
    syncOnSession: true,
    includeCovers: true,
    lastSyncAt: 0,
    lastSyncDir: "",   // "push" | "pull" | "up_to_date"
    lastError: ""
  });

  function loadConfig() {
    try {
      const raw = localStorage.getItem(AUTH_KEY);
      if (!raw) return defaultConfig();
      return Object.assign(defaultConfig(), JSON.parse(raw) || {});
    } catch (e) {
      return defaultConfig();
    }
  }

  let cfg = loadConfig();

  function saveConfig() {
    try {
      localStorage.setItem(AUTH_KEY, JSON.stringify(cfg));
    } catch (e) {}
  }

  function isConfigured() {
    return !!(cfg.token && cfg.token.trim().length >= 10);
  }

  function formatSyncTime(ts) {
    if (!ts) return "لم تتم المزامنة بعد";
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    let h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, "0");
    const ap = h >= 12 ? "م" : "ص";
    h = h % 12 || 12;
    const tStr = `${String(h).padStart(2, "0")}:${m} ${ap}`;
    return sameDay ? `اليوم ${tStr}` : `${d.toISOString().slice(0, 10)} • ${tStr}`;
  }

  function hasMeaningfulLocalData(st) {
    if (!st) return false;
    return (
      (st.customStories && st.customStories.length > 0) ||
      (st.completedStories && st.completedStories.length > 0) ||
      Object.keys(st.vocab || {}).length > 0 ||
      Object.keys(st.customVocab || {}).length > 0 ||
      (st.phrases && st.phrases.length > 0) ||
      (st.studyStats && st.studyStats.totalSeconds > 15) ||
      (st.ankiStats && st.ankiStats.totalReviews > 0)
    );
  }

  function buildCloudPayload() {
    const rawState = window.LBStorage.buildPortableStateSnapshot
      ? window.LBStorage.buildPortableStateSnapshot({ includeCovers: cfg.includeCovers !== false })
      : JSON.parse(JSON.stringify(window.LBStorage.getState()));
    const now = Date.now();
    if (!rawState.lastUpdatedAt) rawState.lastUpdatedAt = now;
    return {
      schema: "lesebruecke-cloud-v1",
      appVersion: "12.0",
      syncedAt: rawState.lastUpdatedAt,
      uploadedAt: now,
      state: rawState
    };
  }

  async function ghFetch(url, opts = {}) {
    const token = (cfg.token || "").trim();
    if (!token) throw new Error("يرجى إدخال رمز GitHub (Personal Access Token) أولاً.");

    const headers = Object.assign({
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28"
    }, opts.headers || {});

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 18000);
    try {
      const res = await fetch(url, Object.assign({}, opts, { headers, signal: controller.signal }));
      clearTimeout(timeoutId);
      if (res.status === 401) throw new Error("الرمز (Token) غير صالح أو منتهي الصلاحية — تأكد من نسخه بشكل صحيح.");
      if (res.status === 403) throw new Error("الرمز لا يملك صلاحية gist — تأكد من تفعيل خيار gist عند إنشاء التوكن.");
      if (res.status === 404) {
        const err = new Error("ملف المزامنة غير موجود على GitHub.");
        err.status = 404;
        throw err;
      }
      if (!res.ok) throw new Error(`خطأ من GitHub (HTTP ${res.status})`);
      return res;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err && err.name === "AbortError") throw new Error("انتهت مهلة الاتصال بـ GitHub — تحقّق من سرعة الإنترنت.");
      throw err;
    }
  }

  async function verifyUserAndAutoDiscoverGist() {
    // 1. Verify token & fetch username
    const userRes = await ghFetch(`${API_BASE}/user`);
    const userJson = await userRes.json();
    cfg.userLogin = (userJson && userJson.login) || "";

    // 2. If gistId already saved, check if it still exists
    if (cfg.gistId) {
      try {
        const checkRes = await ghFetch(`${API_BASE}/gists/${encodeURIComponent(cfg.gistId)}`);
        const checkJson = await checkRes.json();
        if (checkJson && checkJson.id) {
          saveConfig();
          return checkJson;
        }
      } catch (e) {
        if (e && e.status === 404) {
          cfg.gistId = "";
        } else {
          throw e;
        }
      }
    }

    // 3. Auto-discover existing Secret Gist across user's gists (so Device #2 links automatically with ONLY the Token!)
    const listRes = await ghFetch(`${API_BASE}/gists?per_page=100`);
    const gists = await listRes.json();
    if (Array.isArray(gists)) {
      const found = gists.find((g) => g && g.files && g.files[GIST_FILENAME]);
      if (found) {
        cfg.gistId = found.id;
        saveConfig();
        const fullRes = await ghFetch(`${API_BASE}/gists/${encodeURIComponent(found.id)}`);
        return await fullRes.json();
      }
    }

    saveConfig();
    return null; // Not created yet
  }

  async function readPayloadFromGistObject(gistObj) {
    if (!gistObj || !gistObj.files || !gistObj.files[GIST_FILENAME]) return null;
    const fileObj = gistObj.files[GIST_FILENAME];
    let rawText = fileObj.content || "";
    // Critical: GitHub truncates Gist files > 1 MB in API JSON -> fetch full raw_url!
    if (fileObj.truncated && fileObj.raw_url) {
      const rawRes = await fetch(fileObj.raw_url);
      if (!rawRes.ok) throw new Error("تعذّر قراءة ملف المزامنة الكبير من raw_url.");
      rawText = await rawRes.text();
    }
    if (!rawText.trim()) return null;
    const parsed = JSON.parse(rawText);
    if (parsed && parsed.state && typeof parsed.state === "object") return parsed;
    if (parsed && parsed.settings) return { syncedAt: parsed.lastUpdatedAt || 0, state: parsed };
    return null;
  }

  async function pushToGist(existingGistId) {
    const payload = buildCloudPayload();
    const contentStr = JSON.stringify(payload);
    const body = JSON.stringify({
      description: GIST_DESC,
      public: false,
      files: {
        [GIST_FILENAME]: { content: contentStr }
      }
    });

    let res;
    if (existingGistId) {
      res = await ghFetch(`${API_BASE}/gists/${encodeURIComponent(existingGistId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body
      });
    } else {
      res = await ghFetch(`${API_BASE}/gists`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body
      });
    }

    const saved = await res.json();
    if (saved && saved.id) cfg.gistId = saved.id;
    cfg.lastSyncAt = Date.now();
    cfg.lastSyncDir = "push";
    cfg.lastError = "";
    pendingAutoPush = false;
    saveConfig();
    return { action: "push", bytes: contentStr.length, gistId: cfg.gistId };
  }

  async function applyRemotePayload(remotePayload) {
    if (!remotePayload || !remotePayload.state) throw new Error("ملف السحابة فارغ أو غير صالح.");
    const incoming = remotePayload.state;
    // Preserve exact remote timestamp so next sync recognizes equality!
    const remoteTs = Number(remotePayload.syncedAt || incoming.lastUpdatedAt || Date.now());
    incoming.lastUpdatedAt = remoteTs;

    // Keep local customCovers if remote excluded them
    if (!cfg.includeCovers && (!incoming.customCovers || Object.keys(incoming.customCovers).length === 0)) {
      const localCovers = (window.LBStorage.getState() || {}).customCovers || {};
      if (Object.keys(localCovers).length > 0) incoming.customCovers = localCovers;
    }

    await window.LBStorage.importJSON(JSON.stringify(incoming), { preserveTimestamp: remoteTs });

    cfg.lastSyncAt = Date.now();
    cfg.lastSyncDir = "pull";
    cfg.lastError = "";
    pendingAutoPush = false;
    saveConfig();

    // Refresh entire app UI seamlessly!
    window.LBApp.applySettings();
    window.LBApp.renderLibrary();
    window.LBApp.refreshCounters();
    if (window.LBVault) window.LBVault.render();
    if (window.LBAnki) window.LBAnki.render();
    if (window.LBAiSync) window.LBAiSync.render();
    if (window.LBInsights) window.LBInsights.renderFullInsightsPage();
    return { action: "pull", remoteTs };
  }

  /**
   * Smart Two-Way Cloud Sync
   * direction: "smart" | "force_push" | "force_pull"
   */
  async function syncNow(opts = {}) {
    const silent = !!opts.silent;
    const direction = opts.direction || "smart";

    if (!isConfigured()) {
      if (!silent) {
        openCloudModal();
        window.LBApp.showToast("أضف رمز GitHub (Token) أولاً لتفعيل المزامنة السحابية ☁️");
      }
      return { ok: false, reason: "unconfigured" };
    }

    if (!navigator.onLine) {
      pendingAutoPush = true;
      cfg.lastError = "أوفلاين — ستتزامن تلقائياً فور عودة الإنترنت";
      updateAllCloudUI();
      if (!silent) window.LBApp.showToast("📡 لا يوجد اتصال بالإنترنت حالياً — ستتزامن المنصة تلقائياً فور عودته.");
      return { ok: false, reason: "offline" };
    }

    if (syncing) return { ok: false, reason: "busy" };
    syncing = true;
    cfg.lastError = "";
    updateAllCloudUI();

    try {
      const gistObj = await verifyUserAndAutoDiscoverGist();
      const remotePayload = gistObj ? await readPayloadFromGistObject(gistObj) : null;

      if (direction === "force_push") {
        const res = await pushToGist(cfg.gistId);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`☁️ تم رفع نسختك إلى GitHub Gist بنجاح (${Math.round(res.bytes / 1024)} KB) ✓`);
        }
        return { ok: true, action: "push" };
      }

      if (direction === "force_pull") {
        if (!remotePayload) throw new Error("لا توجد بيانات محفوظة على السحابة لسحبها بعد.");
        await applyRemotePayload(remotePayload);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast("☁️ تم سحب أحدث نسخة من السحابة وتحديث المنصة ✓");
        }
        return { ok: true, action: "pull" };
      }

      // SMART 2-WAY RESOLUTION
      const localState = window.LBStorage.getState();
      const localHasData = hasMeaningfulLocalData(localState);
      const localTs = Number(localState.lastUpdatedAt || 0);
      const remoteTs = remotePayload ? Number(remotePayload.syncedAt || (remotePayload.state && remotePayload.state.lastUpdatedAt) || 0) : 0;

      // Case 1: No remote gist yet -> create Secret Gist & push!
      if (!remotePayload) {
        const res = await pushToGist(cfg.gistId);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`☁️ تم إنشاء Secret Gist خاص ورفع بياناتك (${Math.round(res.bytes / 1024)} KB) ✓`);
        }
        return { ok: true, action: "push" };
      }

      // Case 2: Brand-new/empty device linking to existing cloud -> ALWAYS PULL!
      if (!localHasData && remotePayload) {
        await applyRemotePayload(remotePayload);
        if (window.LBSfx) window.LBSfx.playCorrect();
        window.LBApp.showToast("☁️ تم استيراد تقدمك وقصصك من السحابة بنجاح ✓");
        return { ok: true, action: "pull" };
      }

      // Case 3: Remote is strictly newer (>2s delta) -> PULL!
      if (remoteTs > localTs + 2000) {
        await applyRemotePayload(remotePayload);
        if (window.LBSfx) window.LBSfx.playCorrect();
        window.LBApp.showToast("☁️ تم سحب أحدث تحديث من جهازك الآخر تلقائياً ✓");
        return { ok: true, action: "pull" };
      }

      // Case 4: Local is strictly newer (>2s delta) or pending push -> PUSH!
      if (localTs > remoteTs + 2000 || pendingAutoPush) {
        const res = await pushToGist(cfg.gistId);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`☁️ تم رفع أحدث تقدمك إلى السحابة (${Math.round(res.bytes / 1024)} KB) ✓`);
        }
        return { ok: true, action: "push" };
      }

      // Case 5: Identical timestamps -> Already up-to-date!
      cfg.lastSyncAt = Date.now();
      cfg.lastSyncDir = "up_to_date";
      cfg.lastError = "";
      saveConfig();
      if (!silent) window.LBApp.showToast("☁️ بياناتك متزامنة ومُحدّثة بالفعل بين أجهزتك ✓");
      return { ok: true, action: "up_to_date" };
    } catch (err) {
      cfg.lastError = (err && err.message) || "تعذّرت المزامنة";
      saveConfig();
      if (!silent) window.LBApp.showToast("⚠️ " + cfg.lastError);
      return { ok: false, error: cfg.lastError };
    } finally {
      syncing = false;
      updateAllCloudUI();
    }
  }

  // Called silently when sessions/stories/progress change significantly
  function notifyDataChanged() {
    if (!isConfigured() || !cfg.autoSync || !cfg.syncOnSession) return;
    if (!navigator.onLine) {
      pendingAutoPush = true;
      updateAllCloudUI();
      return;
    }
    pendingAutoPush = true;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (!syncing && navigator.onLine) {
        syncNow({ silent: true, direction: "smart" });
      }
    }, 3200);
  }

  function updateAllCloudUI() {
    const configured = isConfigured();
    const online = navigator.onLine;

    // 1. Header Cloud Button state
    const hdrBtn = document.getElementById("headerCloudSyncBtn");
    if (hdrBtn) {
      hdrBtn.classList.toggle("cloud-connected", configured && !cfg.lastError && online);
      hdrBtn.classList.toggle("cloud-syncing", syncing);
      hdrBtn.classList.toggle("cloud-warn", configured && (!online || !!cfg.lastError || pendingAutoPush));
      hdrBtn.title = !configured
        ? "المزامنة السحابية عبر GitHub Gist (غير مفعّلة)"
        : (syncing
          ? "جارٍ المزامنة السحابية..."
          : `المزامنة السحابية (${cfg.userLogin ? "@" + cfg.userLogin : "متصل"} • آخر مزامنة: ${formatSyncTime(cfg.lastSyncAt)})`);
    }

    // 2. Sync status badge inside #view-sync panel & #settingsModal
    const statusText = !configured
      ? "غير مربوط بعد — أضف GitHub Token مجاني مرة واحدة للمزامنة بين الموبايل واللاب"
      : (syncing
        ? "⏳ جارٍ المزامنة عبر اتصال HTTPS مشفّر..."
        : (!online
          ? "📡 أوفلاين حالياً — ستتزامن المنصة تلقائياً فور عودة الإنترنت"
          : (cfg.lastError
            ? `⚠️ ${cfg.lastError}`
            : `✅ متصل (${cfg.userLogin ? "@" + cfg.userLogin : "GitHub Secret Gist"}) • آخر مزامنة: ${formatSyncTime(cfg.lastSyncAt)}`)));

    const panelStatus = document.getElementById("cloudPanelStatusText");
    if (panelStatus) panelStatus.textContent = statusText;

    const modalStatus = document.getElementById("cloudModalStatusBox");
    if (modalStatus) {
      modalStatus.textContent = statusText;
      modalStatus.className = `cloud-status-banner ${syncing ? "is-syncing" : (cfg.lastError ? "is-err" : (configured && online ? "is-ok" : ""))}`;
    }

    const settingsSub = document.getElementById("settingsCloudSubText");
    if (settingsSub) {
      settingsSub.textContent = configured
        ? `متصل (${cfg.userLogin ? "@" + cfg.userLogin : "Secret Gist"}) • ${formatSyncTime(cfg.lastSyncAt)}`
        : "غير مربوط بعد — مزامنة مجانية وسرية بين الموبايل واللاب";
    }

    const gistIdLabel = document.getElementById("cloudGistIdDisplay");
    if (gistIdLabel) {
      gistIdLabel.textContent = cfg.gistId ? `Secret Gist ID: ${cfg.gistId}` : "سيُنشأ أو يُكتشف تلقائياً عند أول مزامنة";
    }

    const disconnectBtn = document.getElementById("cloudDisconnectBtn");
    if (disconnectBtn) disconnectBtn.style.display = configured ? "inline-flex" : "none";

    ["cloudSyncNowBtn", "cloudModalSyncNowBtn", "cloudForcePushBtn", "cloudForcePullBtn"].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = syncing;
    });
  }

  function populateModalFields() {
    const tokEl = document.getElementById("cloudTokenInput");
    if (tokEl) tokEl.value = cfg.token || "";
    const gistEl = document.getElementById("cloudGistIdInput");
    if (gistEl) gistEl.value = cfg.gistId || "";
    const autoEl = document.getElementById("optCloudAutoSync");
    if (autoEl) autoEl.checked = cfg.autoSync !== false;
    const openEl = document.getElementById("optCloudSyncOnOpen");
    if (openEl) openEl.checked = cfg.syncOnOpen !== false;
    const sessEl = document.getElementById("optCloudSyncOnSession");
    if (sessEl) sessEl.checked = cfg.syncOnSession !== false;
    const covEl = document.getElementById("optCloudIncludeCovers");
    if (covEl) covEl.checked = cfg.includeCovers !== false;
    updateAllCloudUI();
  }

  function saveFieldsFromModal() {
    const tokEl = document.getElementById("cloudTokenInput");
    const gistEl = document.getElementById("cloudGistIdInput");
    if (tokEl) cfg.token = tokEl.value.trim();
    if (gistEl) cfg.gistId = gistEl.value.trim();
    cfg.autoSync = document.getElementById("optCloudAutoSync")?.checked !== false;
    cfg.syncOnOpen = document.getElementById("optCloudSyncOnOpen")?.checked !== false;
    cfg.syncOnSession = document.getElementById("optCloudSyncOnSession")?.checked !== false;
    cfg.includeCovers = document.getElementById("optCloudIncludeCovers")?.checked !== false;
    saveConfig();
    updateAllCloudUI();
  }

  function openCloudModal() {
    populateModalFields();
    const modal = document.getElementById("cloudSyncModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("cloudSyncModal");
    }
  }

  function closeCloudModal(fromHistory = false) {
    const modal = document.getElementById("cloudSyncModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) {
      window.LBHistory.popOverlay("cloudSyncModal");
    }
  }

  function disconnectCloud() {
    if (!confirm("هل تريد فصل حساب GitHub وحذف التوكن من هذا الجهاز؟ (لن تُحذف بياناتك المحلية أو ملف الـ Gist على GitHub)")) return;
    cfg = defaultConfig();
    pendingAutoPush = false;
    try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
    populateModalFields();
    window.LBApp.showToast("تم فصل المزامنة السحابية وحذف التوكن من هذا الجهاز.");
  }

  function init() {
    // Header button -> opens Cloud Sync modal (instant status + 1-tap Sync Now!)
    const hdrBtn = document.getElementById("headerCloudSyncBtn");
    if (hdrBtn) hdrBtn.addEventListener("click", openCloudModal);

    // Quick buttons inside AI & Export view (#view-sync) and Settings modal
    const panelSyncBtn = document.getElementById("cloudSyncNowBtn");
    if (panelSyncBtn) panelSyncBtn.addEventListener("click", () => syncNow({ silent: false, direction: "smart" }));

    const panelCfgBtn = document.getElementById("cloudOpenConfigBtn");
    if (panelCfgBtn) panelCfgBtn.addEventListener("click", openCloudModal);

    const settingsCloudBtn = document.getElementById("settingsOpenCloudBtn");
    if (settingsCloudBtn) {
      settingsCloudBtn.addEventListener("click", () => {
        const closeSet = document.getElementById("closeSettingsBtn");
        if (closeSet) closeSet.click();
        setTimeout(openCloudModal, 60);
      });
    }

    // Modal wires
    const modal = document.getElementById("cloudSyncModal");
    if (modal) {
      document.getElementById("closeCloudModalBtn").addEventListener("click", () => closeCloudModal(false));
      modal.addEventListener("click", (e) => { if (e.target === modal) closeCloudModal(false); });

      const toggleVisBtn = document.getElementById("cloudToggleTokenVisBtn");
      const tokInp = document.getElementById("cloudTokenInput");
      if (toggleVisBtn && tokInp) {
        toggleVisBtn.addEventListener("click", () => {
          const isPwd = tokInp.type === "password";
          tokInp.type = isPwd ? "text" : "password";
          toggleVisBtn.textContent = isPwd ? "🙈" : "👁️";
        });
      }

      document.getElementById("cloudModalSyncNowBtn").addEventListener("click", () => {
        saveFieldsFromModal();
        syncNow({ silent: false, direction: "smart" });
      });

      document.getElementById("cloudForcePushBtn").addEventListener("click", () => {
        saveFieldsFromModal();
        if (!confirm("رفع نسختك الحالية سيستبدل النسخة المحفوظة على GitHub Gist. هل تريد المتابعة؟")) return;
        syncNow({ silent: false, direction: "force_push" });
      });

      document.getElementById("cloudForcePullBtn").addEventListener("click", () => {
        saveFieldsFromModal();
        if (!confirm("سحب نسخة السحابة سيستبدل بيانات هذا الجهاز بنسخة GitHub Gist. هل تريد المتابعة؟")) return;
        syncNow({ silent: false, direction: "force_pull" });
      });

      document.getElementById("cloudDisconnectBtn").addEventListener("click", disconnectCloud);

      ["optCloudAutoSync", "optCloudSyncOnOpen", "optCloudSyncOnSession", "optCloudIncludeCovers"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("change", saveFieldsFromModal);
      });

      const guideToggle = document.getElementById("cloudGuideToggleBtn");
      const guideBody = document.getElementById("cloudGuideBody");
      if (guideToggle && guideBody) {
        guideToggle.addEventListener("click", () => {
          const open = guideBody.style.display === "none";
          guideBody.style.display = open ? "block" : "none";
          guideToggle.textContent = open ? "📖 خطوات إنشاء رمز GitHub المجاني (إخفاء ▴)" : "📖 خطوات إنشاء رمز GitHub المجاني في دقيقتين ▾";
        });
      }
    }

    // Online / Offline seamless auto-reconnect sync!
    window.addEventListener("online", () => {
      updateAllCloudUI();
      if (isConfigured() && cfg.autoSync && (pendingAutoPush || cfg.syncOnOpen)) {
        setTimeout(() => syncNow({ silent: true, direction: "smart" }), 1800);
      }
    });
    window.addEventListener("offline", updateAllCloudUI);

    updateAllCloudUI();

    // Auto-sync gently on startup AFTER IndexedDB hydration completes!
    if (isConfigured() && cfg.autoSync && cfg.syncOnOpen && navigator.onLine) {
      const triggerOpenSync = () => {
        setTimeout(() => syncNow({ silent: true, direction: "smart" }), 1200);
      };
      if (window.LBStorage && window.LBStorage.ready) {
        window.LBStorage.ready().then(triggerOpenSync).catch(triggerOpenSync);
      } else {
        triggerOpenSync();
      }
    }
  }

  return {
    init,
    syncNow,
    notifyDataChanged,
    openCloudModal,
    closeCloudModal,
    updateAllCloudUI,
    isConfigured
  };
})();
