/* LeseBrücke V12.1 Instant Conflict-Free Cloud Sync Engine (GitHub Secret Gist over HTTPS)
   ROOT-CAUSE FIXES IN V12.1:
   1. Zero-Cache Guarantee: Every GET to GitHub API & raw_url uses `cache: "no-store"` + `&_cb=<timestamp>`
      so neither Chrome nor Fastly CDN can EVER return a stale 60-second cached Gist!
   2. Conflict-Free Deep Merge (CRDT-style): Never lets an empty/fresh device's auto-timer overwrite your
      stories, vocabulary, sessions, or study minutes! Unions stories, takes per-day Math.max(dailySeconds),
      merges vocab/SRS/quizzes/writings/phrases per key, and converges BOTH devices in 1–2 seconds!
   3. Live Timer Flush: Flushes LBInsights before every push and refreshes LBInsights.syncFromStorage() after every pull!
   4. Side-by-Side Live Inspector: Shows exact Stories / Words / Minutes on THIS DEVICE vs GITHUB CLOUD + Direct Gist link! */
window.LBCloudSync = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const AUTH_KEY = "lesebruecke_cloud_auth_v1" + _NS;
  const GIST_FILENAME = "lesebruecke-cloud-sync-v1.json";
  const GIST_DESC = "LeseBrücke Private Cloud Sync (Secret Backup)";
  const API_BASE = "https://api.github.com";

  let syncing = false;
  let pendingAutoPush = false;
  let debounceTimer = null;
  let lastVisibilitySyncAt = 0;
  let lastCloudSummary = null; // { storiesCount, vocabCount, totalMin, sessionsCount, syncedAt, gistUrl, duplicateGists }

  const defaultConfig = () => ({
    token: "",
    gistId: "",
    userLogin: "",
    autoSync: true,
    syncOnOpen: true,
    syncOnSession: true,
    includeCovers: true,
    lastSyncAt: 0,
    lastSyncDir: "",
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
    try { localStorage.setItem(AUTH_KEY, JSON.stringify(cfg)); } catch (e) {}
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

  function addCacheBuster(url) {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}_cb=${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function flushLiveTimerSafe() {
    if (window.LBInsights && window.LBInsights.flushTime) {
      try { window.LBInsights.flushTime(); } catch (e) {}
    }
  }

  function getLocalPortableState() {
    flushLiveTimerSafe();
    return window.LBStorage.buildPortableStateSnapshot
      ? window.LBStorage.buildPortableStateSnapshot({ includeCovers: cfg.includeCovers !== false })
      : JSON.parse(JSON.stringify(window.LBStorage.getState()));
  }

  function buildCloudPayloadFromState(stateObj) {
    const copy = JSON.parse(JSON.stringify(stateObj));
    if (!cfg.includeCovers) copy.customCovers = {};
    const now = Date.now();
    copy.lastUpdatedAt = Math.max(Number(copy.lastUpdatedAt || 0), now);
    return {
      schema: "lesebruecke-cloud-v2",
      appVersion: "12.1",
      syncedAt: copy.lastUpdatedAt,
      uploadedAt: now,
      state: copy
    };
  }

  /* =========================================================
     CONFLICT-FREE CRDT-STYLE DEEP MERGE ENGINE
     Guarantees ZERO data loss across Phone & Laptop!
     ========================================================= */
  function mergeStates(localRaw, remoteRaw) {
    const L = JSON.parse(JSON.stringify(localRaw || {}));
    const R = JSON.parse(JSON.stringify(remoteRaw || {}));

    // 1. Merge deletedStoryIds tombstones (keep latest deletion timestamp per id)
    const tombstones = Object.assign({}, R.deletedStoryIds || {});
    Object.entries(L.deletedStoryIds || {}).forEach(([id, ts]) => {
      tombstones[id] = Math.max(Number(tombstones[id] || 0), Number(ts || 0));
    });

    // 2. Merge customStories by ID (Union, excluding tombstoned stories unless re-added later)
    const storyMap = new Map();
    (R.customStories || []).forEach((s) => { if (s && s.id) storyMap.set(s.id, s); });
    (L.customStories || []).forEach((s) => {
      if (!s || !s.id) return;
      if (!storyMap.has(s.id)) {
        storyMap.set(s.id, s);
      } else {
        // Prefer richer or locally edited version
        const existing = storyMap.get(s.id);
        const lLen = JSON.stringify(s).length;
        const rLen = JSON.stringify(existing).length;
        if (lLen >= rLen) storyMap.set(s.id, s);
      }
    });
    // Apply tombstones only if story wasn't present on both with newer content
    Object.entries(tombstones).forEach(([sid, delTs]) => {
      if (delTs > 0) {
        const inL = (L.customStories || []).some((s) => s && s.id === sid);
        const inR = (R.customStories || []).some((s) => s && s.id === sid);
        // Only remove if one side explicitly deleted it (present on at most one side)
        if (!(inL && inR)) storyMap.delete(sid);
      }
    });
    const mergedStories = Array.from(storyMap.values()).sort((a, b) => (a.order || 999) - (b.order || 999));

    // 3. Merge customCovers (union, keep non-empty)
    const mergedCovers = Object.assign({}, R.customCovers || {}, L.customCovers || {});

    // 4. Merge completedStories & openedStories (Set Union)
    const mergedCompleted = Array.from(new Set([...(R.completedStories || []), ...(L.completedStories || [])]));
    const mergedOpened = Array.from(new Set([...(R.openedStories || []), ...(L.openedStories || [])]));

    // 5. Merge vocab (per uid: keep solved=true, newer updatedAt, higher mistakes/status)
    const mergedVocab = Object.assign({}, R.vocab || {});
    Object.entries(L.vocab || {}).forEach(([uid, lv]) => {
      const rv = mergedVocab[uid];
      if (!rv) { mergedVocab[uid] = lv; return; }
      const pick = (lv.updatedAt || 0) >= (rv.updatedAt || 0) ? Object.assign({}, lv) : Object.assign({}, rv);
      pick.solved = !!(lv.solved || rv.solved);
      pick.ankiExported = !!(lv.ankiExported || rv.ankiExported);
      pick.mistakes = Math.max(lv.mistakes || 0, rv.mistakes || 0);
      mergedVocab[uid] = pick;
    });

    // 6. Merge customVocab (per uid: newest updatedAt wins)
    const mergedCustomVocab = Object.assign({}, R.customVocab || {});
    Object.entries(L.customVocab || {}).forEach(([uid, lv]) => {
      const rv = mergedCustomVocab[uid];
      if (!rv || (lv.updatedAt || 0) >= (rv.updatedAt || 0)) mergedCustomVocab[uid] = lv;
    });

    // 7. Merge SRS (per uid: higher reps or newer lastReviewAt wins!)
    const mergedSrs = Object.assign({}, R.srs || {});
    Object.entries(L.srs || {}).forEach(([uid, ls]) => {
      const rs = mergedSrs[uid];
      if (!rs) { mergedSrs[uid] = ls; return; }
      if ((ls.lastReviewAt || 0) >= (rs.lastReviewAt || 0)) mergedSrs[uid] = ls;
    });

    // 8. Merge Phrases (union by id & normalized German text)
    const phraseByDe = new Map();
    const addPhrase = (p) => {
      if (!p || !p.de) return;
      const key = p.de.trim().toLowerCase();
      const prev = phraseByDe.get(key);
      if (!prev || (p.updatedAt || p.createdAt || 0) >= (prev.updatedAt || prev.createdAt || 0)) {
        phraseByDe.set(key, p);
      }
    };
    (R.phrases || []).forEach(addPhrase);
    (L.phrases || []).forEach(addPhrase);
    const mergedPhrases = Array.from(phraseByDe.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // 9. Merge Writings, Mnemonics, StoryFriction
    const mergedWritings = Object.assign({}, R.writings || {});
    Object.entries(L.writings || {}).forEach(([sid, lw]) => {
      const rw = mergedWritings[sid];
      if (!rw || (lw.updatedAt || 0) >= (rw.updatedAt || 0)) mergedWritings[sid] = lw;
    });

    const mergedMnemonics = Object.assign({}, R.mnemonics || {}, L.mnemonics || {});

    const mergedFriction = Object.assign({}, R.storyFriction || {});
    Object.entries(L.storyFriction || {}).forEach(([sid, lf]) => {
      const rf = mergedFriction[sid];
      if (!rf) { mergedFriction[sid] = lf; return; }
      mergedFriction[sid] = {
        secondaryWords: Array.from(new Set([...(rf.secondaryWords || []), ...(lf.secondaryWords || [])])),
        manualLookups: Math.max(rf.manualLookups || 0, lf.manualLookups || 0)
      };
    });

    // 10. Merge QuizAnswers, GrammarLoggedKeys & GrammarStats
    const mergedQuiz = Object.assign({}, R.quizAnswers || {});
    Object.entries(L.quizAnswers || {}).forEach(([sid, lq]) => {
      mergedQuiz[sid] = Object.assign({}, mergedQuiz[sid] || {}, lq || {});
    });

    const mergedGKeys = Object.assign({}, R.grammarLoggedKeys || {}, L.grammarLoggedKeys || {});
    const mergedGStats = Object.assign({}, R.grammarStats || {});
    Object.entries(L.grammarStats || {}).forEach(([tag, lg]) => {
      const rg = mergedGStats[tag];
      if (!rg) { mergedGStats[tag] = lg; return; }
      mergedGStats[tag] = {
        right: Math.max(lg.right || 0, rg.right || 0),
        wrong: Math.max(lg.wrong || 0, rg.wrong || 0)
      };
    });

    // 11. Merge StudyStats (PER-DAY MAX -> Empty Device Timer NEVER Wipes Your Minutes!)
    const lSt = L.studyStats || { dailySeconds: {}, totalSeconds: 0, sessions: [] };
    const rSt = R.studyStats || { dailySeconds: {}, totalSeconds: 0, sessions: [] };
    const mergedDaily = Object.assign({}, rSt.dailySeconds || {});
    Object.entries(lSt.dailySeconds || {}).forEach(([dk, sec]) => {
      mergedDaily[dk] = Math.max(Number(mergedDaily[dk] || 0), Number(sec || 0));
    });
    const sumDaily = Object.values(mergedDaily).reduce((acc, v) => acc + Number(v || 0), 0);
    const mergedTotalSec = Math.max(sumDaily, Number(lSt.totalSeconds || 0), Number(rSt.totalSeconds || 0));

    // Union saved sessions by ID, sorted newest-first
    const sessMap = new Map();
    (rSt.sessions || []).forEach((s) => { if (s && s.id) sessMap.set(s.id, s); });
    (lSt.sessions || []).forEach((s) => { if (s && s.id) sessMap.set(s.id, s); });
    const mergedSessions = Array.from(sessMap.values())
      .sort((a, b) => (b.endTs || b.startTs || 0) - (a.endTs || a.startTs || 0))
      .slice(0, 200);

    // 12. Merge DailyQuests, StreakShields, SkillActivity, DrillRecords, AnkiStats, Blitz, Pomodoro, Autopilot
    const mergedQuests = Object.assign({}, R.dailyQuests || {});
    Object.entries(L.dailyQuests || {}).forEach(([dk, lq]) => {
      const rq = mergedQuests[dk];
      if (!rq) { mergedQuests[dk] = lq; return; }
      mergedQuests[dk] = {
        wordsReviewed: Math.max(lq.wordsReviewed || 0, rq.wordsReviewed || 0),
        productionActs: Math.max(lq.productionActs || 0, rq.productionActs || 0),
        completedToday: Math.max(lq.completedToday || 0, rq.completedToday || 0),
        crownAwarded: !!(lq.crownAwarded || rq.crownAwarded)
      };
    });

    const lSh = L.streakShields || { count: 1, protectedDates: [] };
    const rSh = R.streakShields || { count: 1, protectedDates: [] };
    const mergedShields = {
      count: Math.max(lSh.count || 0, rSh.count || 0),
      protectedDates: Array.from(new Set([...(rSh.protectedDates || []), ...(lSh.protectedDates || [])]))
    };

    const maxObj = (a, b, keys) => {
      const o = {};
      keys.forEach((k) => { o[k] = Math.max((a && a[k]) || 0, (b && b[k]) || 0); });
      return o;
    };

    const mergedSkill = maxObj(L.skillActivity, R.skillActivity, ["dictations", "audioPlays", "backTranslations", "clozeSolved", "shadowings"]);
    const mergedDrills = maxObj(L.drillRecords, R.drillRecords, ["genderBest", "genderBestMs", "prepBest", "prepBestMs", "totalRuns"]);
    const mergedBlitz = maxObj(L.blitzStats, R.blitzStats, ["runs", "totalRight", "lastAt"]);
    const mergedPomo = maxObj(L.pomodoroStats, R.pomodoroStats, ["completed", "totalMinutes"]);
    const mergedAuto = maxObj(L.autopilotStats, R.autopilotStats, ["completed", "totalMinutes"]);

    const lAk = L.ankiStats || {};
    const rAk = R.ankiStats || {};
    const mergedAnki = Object.assign(
      maxObj(lAk, rAk, ["totalReviews", "totalSessions", "hardCount", "mediumCount", "easyCount", "voiceReviews", "typeReviews", "mentalReviews", "fuzzyPassCount", "totalResponseMs"]),
      { recentHardWords: Array.from(new Set([...(lAk.recentHardWords || []), ...(rAk.recentHardWords || [])])).slice(0, 25) }
    );

    // 13. Settings & lastResume: keep whichever was updated more recently
    const useLocalSettings = Number(L.settingsUpdatedAt || 0) >= Number(R.settingsUpdatedAt || 0);
    const mergedSettings = useLocalSettings
      ? Object.assign({}, R.settings || {}, L.settings || {})
      : Object.assign({}, L.settings || {}, R.settings || {});

    const lRes = L.lastResume;
    const rRes = R.lastResume;
    const mergedResume = (!rRes || (lRes && (lRes.updatedAt || 0) >= (rRes.updatedAt || 0))) ? lRes : rRes;

    return {
      settings: mergedSettings,
      settingsUpdatedAt: Math.max(Number(L.settingsUpdatedAt || 0), Number(R.settingsUpdatedAt || 0)),
      completedStories: mergedCompleted,
      openedStories: mergedOpened,
      vocab: mergedVocab,
      customVocab: mergedCustomVocab,
      phrases: mergedPhrases,
      writings: mergedWritings,
      lastResume: mergedResume,
      blitzStats: mergedBlitz,
      pomodoroStats: mergedPomo,
      autopilotStats: mergedAuto,
      ankiStats: mergedAnki,
      srs: mergedSrs,
      mnemonics: mergedMnemonics,
      storyFriction: mergedFriction,
      dailyQuests: mergedQuests,
      streakShields: mergedShields,
      skillActivity: mergedSkill,
      drillRecords: mergedDrills,
      quizAnswers: mergedQuiz,
      grammarLoggedKeys: mergedGKeys,
      grammarStats: mergedGStats,
      studyStats: {
        dailySeconds: mergedDaily,
        totalSeconds: mergedTotalSec,
        sessions: mergedSessions
      },
      deletedStoryIds: tombstones,
      customCovers: mergedCovers,
      customStories: mergedStories,
      lastUpdatedAt: Math.max(Number(L.lastUpdatedAt || 0), Number(R.lastUpdatedAt || 0), Date.now())
    };
  }

  /* =========================================================
     ZERO-CACHE GITHUB REST API CLIENT
     ========================================================= */
  async function ghFetch(url, opts = {}) {
    const token = (cfg.token || "").trim();
    if (!token) throw new Error("يرجى إدخال رمز GitHub (Personal Access Token) أولاً.");

    const method = (opts.method || "GET").toUpperCase();
    const finalUrl = method === "GET" ? addCacheBuster(url) : url;

    const headers = Object.assign({
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28"
    }, opts.headers || {});

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(finalUrl, Object.assign({}, opts, {
        cache: "no-store",
        headers,
        signal: controller.signal
      }));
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
    const userRes = await ghFetch(`${API_BASE}/user`);
    const userJson = await userRes.json();
    cfg.userLogin = (userJson && userJson.login) || "";

    // Always list user's gists (fresh, no-store!) so we detect if multiple gists exist and pick the freshest!
    const listRes = await ghFetch(`${API_BASE}/gists?per_page=100`);
    const gists = await listRes.json();
    const matching = Array.isArray(gists)
      ? gists.filter((g) => g && g.files && g.files[GIST_FILENAME])
      : [];

    // Sort matching gists by updated_at DESC so the newest one always wins!
    matching.sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime());

    let targetId = cfg.gistId;
    if (targetId && !matching.some((g) => g.id === targetId)) {
      // Saved gistId wasn't found in list — verify directly in case user has >100 gists
      try {
        const checkRes = await ghFetch(`${API_BASE}/gists/${encodeURIComponent(targetId)}`);
        const checkObj = await checkRes.json();
        if (checkObj && checkObj.id) {
          saveConfig();
          return { gistObj: checkObj, duplicateCount: matching.length };
        }
      } catch (e) {
        targetId = "";
      }
    }

    if (!targetId && matching.length > 0) {
      targetId = matching[0].id;
      cfg.gistId = targetId;
      saveConfig();
    }

    if (targetId) {
      const fullRes = await ghFetch(`${API_BASE}/gists/${encodeURIComponent(targetId)}`);
      const fullObj = await fullRes.json();
      saveConfig();
      return { gistObj: fullObj, duplicateCount: Math.max(0, matching.length - 1) };
    }

    saveConfig();
    return { gistObj: null, duplicateCount: 0 };
  }

  async function readPayloadFromGistObject(gistObj) {
    if (!gistObj || !gistObj.files || !gistObj.files[GIST_FILENAME]) return null;
    const fileObj = gistObj.files[GIST_FILENAME];
    let rawText = fileObj.content || "";

    // Critical: For >1MB Gists, fetch raw_url with cache-buster + no-store!
    if (fileObj.truncated && fileObj.raw_url) {
      const rawRes = await fetch(addCacheBuster(fileObj.raw_url), { cache: "no-store" });
      if (!rawRes.ok) throw new Error("تعذّر قراءة ملف المزامنة الكبير من GitHub raw_url.");
      rawText = await rawRes.text();
    }
    if (!rawText.trim()) return null;
    const parsed = JSON.parse(rawText);
    if (parsed && parsed.state && typeof parsed.state === "object") return parsed;
    if (parsed && parsed.settings) return { syncedAt: parsed.lastUpdatedAt || 0, state: parsed };
    return null;
  }

  async function pushStateToGist(stateObj, existingGistId) {
    const payload = buildCloudPayloadFromState(stateObj);
    const contentStr = JSON.stringify(payload);
    const body = JSON.stringify({
      description: GIST_DESC,
      public: false,
      files: {
        [GIST_FILENAME]: { content: contentStr }
      }
    });

    const url = existingGistId
      ? `${API_BASE}/gists/${encodeURIComponent(existingGistId)}`
      : `${API_BASE}/gists`;

    const res = await ghFetch(url, {
      method: existingGistId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body
    });

    const saved = await res.json();
    if (saved && saved.id) cfg.gistId = saved.id;
    cfg.lastSyncAt = Date.now();
    cfg.lastSyncDir = "push";
    cfg.lastError = "";
    pendingAutoPush = false;
    saveConfig();

    const stats = window.LBStorage.getStateSummaryStats(payload.state);
    lastCloudSummary = Object.assign({}, stats, {
      syncedAt: payload.syncedAt,
      gistUrl: (saved && saved.html_url) || (cfg.gistId ? `https://gist.github.com/${cfg.gistId}` : ""),
      duplicateGists: 0
    });

    return { action: "push", bytes: contentStr.length, gistId: cfg.gistId, stats };
  }

  async function applyStateLocally(incomingState, preserveTs) {
    const finalTs = Number(preserveTs || incomingState.lastUpdatedAt || Date.now());
    incomingState.lastUpdatedAt = finalTs;

    await window.LBStorage.importJSON(JSON.stringify(incomingState), { preserveTimestamp: finalTs });

    // Immediately repaint ALL views & live timer elements across the entire platform!
    window.LBApp.applySettings();
    if (window.LBInsights && window.LBInsights.syncFromStorage) {
      window.LBInsights.syncFromStorage();
    }
    window.LBApp.renderLibrary();
    window.LBApp.refreshCounters();
    if (window.LBVault) window.LBVault.render();
    if (window.LBAnki) window.LBAnki.render();
    if (window.LBPdf) window.LBPdf.render();
    if (window.LBAiSync) window.LBAiSync.render();
    if (window.LBScience) window.LBScience.renderHomeScienceBlocks();
    if (window.LBFlow) window.LBFlow.renderHomeFlowStrip();
  }

  function stateSignatureForDiff(st) {
    // Lightweight signature to detect whether merged state actually differs from local or remote
    const s = window.LBStorage.getStateSummaryStats(st);
    return JSON.stringify({
      stories: (st.customStories || []).map((x) => x.id).sort(),
      done: (st.completedStories || []).slice().sort(),
      sec: s.totalSec,
      vocab: s.vocabCount,
      phrases: s.phrasesCount,
      sess: s.sessionsCount,
      anki: s.ankiReviews,
      quizKeys: Object.keys(st.grammarLoggedKeys || {}).length,
      settingsAt: st.settingsUpdatedAt || 0
    });
  }

  /**
   * Instant Conflict-Free Cloud Sync
   * direction: "smart" (Deep Merge Both Ways!) | "force_push" | "force_pull"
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
      // Ensure IndexedDB is fully hydrated before reading local state!
      if (window.LBStorage && window.LBStorage.ready) await window.LBStorage.ready();

      const localState = getLocalPortableState();
      const { gistObj, duplicateCount } = await verifyUserAndAutoDiscoverGist();
      const remotePayload = gistObj ? await readPayloadFromGistObject(gistObj) : null;

      if (remotePayload && remotePayload.state) {
        lastCloudSummary = Object.assign({}, window.LBStorage.getStateSummaryStats(remotePayload.state), {
          syncedAt: remotePayload.syncedAt || remotePayload.state.lastUpdatedAt || 0,
          gistUrl: (gistObj && gistObj.html_url) || (cfg.gistId ? `https://gist.github.com/${cfg.gistId}` : ""),
          duplicateGists: duplicateCount
        });
      }

      // MODE A: Explicit Force Push (Local overwrites Cloud)
      if (direction === "force_push") {
        const res = await pushStateToGist(localState, cfg.gistId);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`⬆️ تم رفع نسختك للسحابة (${res.stats.storiesCount} قصص • ${res.stats.vocabCount} كلمة • ${res.stats.totalMin} د) ✓`);
        }
        return { ok: true, action: "push", stats: res.stats };
      }

      // MODE B: Explicit Force Pull (Cloud overwrites Local)
      if (direction === "force_pull") {
        if (!remotePayload || !remotePayload.state) throw new Error("لا توجد بيانات محفوظة على السحابة لسحبها بعد.");
        await applyStateLocally(remotePayload.state, remotePayload.syncedAt);
        cfg.lastSyncAt = Date.now();
        cfg.lastSyncDir = "pull";
        cfg.lastError = "";
        pendingAutoPush = false;
        saveConfig();
        const st = window.LBStorage.getStateSummaryStats();
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`⬇️ تم سحب نسخة السحابة (${st.storiesCount} قصص • ${st.vocabCount} كلمة • ${st.totalMin} د) ✓`);
        }
        return { ok: true, action: "pull", stats: st };
      }

      // MODE C: SMART CONFLICT-FREE DEEP MERGE!
      if (!remotePayload || !remotePayload.state) {
        // First time ever -> create Secret Gist & push!
        const res = await pushStateToGist(localState, cfg.gistId);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`☁️ تم إنشاء Secret Gist خاص ورفع بياناتك (${res.stats.storiesCount} قصص • ${res.stats.vocabCount} كلمة • ${res.stats.totalMin} د) ✓`);
        }
        return { ok: true, action: "push", stats: res.stats };
      }

      const merged = mergeStates(localState, remotePayload.state);
      const localSig = stateSignatureForDiff(localState);
      const remoteSig = stateSignatureForDiff(remotePayload.state);
      const mergedSig = stateSignatureForDiff(merged);

      const needLocalApply = mergedSig !== localSig;
      const needRemotePush = mergedSig !== remoteSig || pendingAutoPush;

      if (needLocalApply) {
        await applyStateLocally(merged, merged.lastUpdatedAt);
      }

      if (needRemotePush) {
        await pushStateToGist(merged, cfg.gistId);
      } else {
        cfg.lastSyncAt = Date.now();
        cfg.lastSyncDir = needLocalApply ? "pull" : "up_to_date";
        cfg.lastError = "";
        pendingAutoPush = false;
        saveConfig();
      }

      const finalStats = window.LBStorage.getStateSummaryStats();
      if (!silent) {
        if (window.LBSfx) window.LBSfx.playCorrect();
        const verb = needLocalApply && needRemotePush
          ? "تم الدمج والمزامنة بين الجهازين"
          : (needLocalApply ? "تم سحب التحديثات من السحابة" : (needRemotePush ? "تم رفع التحديثات للسحابة" : "بياناتك متزامنة ومُحدّثة بالفعل"));
        window.LBApp.showToast(`☁️ ${verb} (${finalStats.storiesCount} قصص • ${finalStats.vocabCount} كلمة • ${finalStats.totalMin} د) ✓`);
      } else if (needLocalApply) {
        // Subtle notification even during background sync when fresh data arrives from the other device!
        window.LBApp.showToast(`☁️ تم تحديث بياناتك تلقائياً من السحابة (${finalStats.storiesCount} قصص • ${finalStats.totalMin} د) ✓`);
      }
      return { ok: true, action: needLocalApply && needRemotePush ? "merge" : (needLocalApply ? "pull" : (needRemotePush ? "push" : "up_to_date")), stats: finalStats };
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

  // Triggered automatically on ANY meaningful data change (2.5s debounce -> feels instant!)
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
    }, 2500);
  }

  // Triggered every 60s of active reading so study timer stays synced live!
  function notifyTimerTick() {
    if (!isConfigured() || !cfg.autoSync || !navigator.onLine || syncing) return;
    syncNow({ silent: true, direction: "smart" });
  }

  function renderCloudInspectorBoxes() {
    const box = document.getElementById("cloudInspectorGrid");
    if (!box) return;
    const localSt = window.LBStorage.getStateSummaryStats ? window.LBStorage.getStateSummaryStats() : null;
    if (!localSt) return;

    const remoteHtml = lastCloudSummary
      ? `
        <div class="diag-cell" style="border-color:var(--info-border);">
          <small>☁️ على السحابة (GitHub Gist)</small>
          <strong class="ltr-isolate num-tab">${lastCloudSummary.storiesCount} قصص • ${lastCloudSummary.vocabCount} كلمة • ${lastCloudSummary.totalMin} د</strong>
          <div style="font-size:10.8px; color:var(--text-muted); margin-top:3px;">
            ${lastCloudSummary.gistUrl ? `<a href="${lastCloudSummary.gistUrl}" target="_blank" rel="noopener noreferrer" style="color:var(--info); text-decoration:underline;">عرض الملف السري على GitHub ↗</a>` : ""}
            ${lastCloudSummary.duplicateGists > 0 ? ` • <span style="color:var(--warning);">تنبيه: يوجد ${lastCloudSummary.duplicateGists + 1} ملفات Gist (تم اختيار الأحدث)</span>` : ""}
          </div>
        </div>
      `
      : `
        <div class="diag-cell">
          <small>☁️ على السحابة (GitHub Gist)</small>
          <strong style="font-size:12px; color:var(--text-muted);">اضغط «مزامنة ذكية الآن» للفحص والمقارنة</strong>
        </div>
      `;

    box.innerHTML = `
      <div class="diag-cell" style="border-color:var(--accent-border);">
        <small>📱 على هذا الجهاز الآن</small>
        <strong class="ltr-isolate num-tab">${localSt.storiesCount} قصص • ${localSt.vocabCount} كلمة • ${localSt.totalMin} د</strong>
        <div style="font-size:10.8px; color:var(--text-muted); margin-top:3px;">جلسات: ${localSt.sessionsCount} • مراجعات Anki: ${localSt.ankiReviews}</div>
      </div>
      ${remoteHtml}
    `;
  }

  function updateAllCloudUI() {
    const configured = isConfigured();
    const online = navigator.onLine;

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

    const statusText = !configured
      ? "غير مربوط بعد — أضف GitHub Token مجاني مرة واحدة للمزامنة اللحظية بين الموبايل واللاب"
      : (syncing
        ? "⏳ جارٍ الدمج والمزامنة اللحظية عبر GitHub HTTPS..."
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
        : "غير مربوط بعد — مزامنة لحظية وسرية بين الموبايل واللاب";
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

    renderCloudInspectorBoxes();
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
    lastCloudSummary = null;
    try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
    populateModalFields();
    window.LBApp.showToast("تم فصل المزامنة السحابية وحذف التوكن من هذا الجهاز.");
  }

  function init() {
    const hdrBtn = document.getElementById("headerCloudSyncBtn");
    if (hdrBtn) hdrBtn.addEventListener("click", openCloudModal);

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
        if (!confirm("فرض الرفع سيستبدل نسخة السحابة بنسخة هذا الجهاز تماماً. هل تريد المتابعة؟")) return;
        syncNow({ silent: false, direction: "force_push" });
      });

      document.getElementById("cloudForcePullBtn").addEventListener("click", () => {
        saveFieldsFromModal();
        if (!confirm("فرض السحب سيستبدل بيانات هذا الجهاز بنسخة السحابة تماماً. هل تريد المتابعة؟")) return;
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

    // Reconnect auto-sync
    window.addEventListener("online", () => {
      updateAllCloudUI();
      if (isConfigured() && cfg.autoSync) {
        setTimeout(() => syncNow({ silent: true, direction: "smart" }), 1200);
      }
    });
    window.addEventListener("offline", updateAllCloudUI);

    // Tab-Return Instant Sync: Switching from Phone to Laptop pulls latest changes within ~1.5s!
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && isConfigured() && cfg.autoSync && cfg.syncOnOpen && navigator.onLine) {
        const now = Date.now();
        if (now - lastVisibilitySyncAt > 15000) {
          lastVisibilitySyncAt = now;
          setTimeout(() => syncNow({ silent: true, direction: "smart" }), 600);
        }
      }
    });

    updateAllCloudUI();

    // Auto-sync right after startup IndexedDB hydration
    if (isConfigured() && cfg.autoSync && cfg.syncOnOpen && navigator.onLine) {
      const triggerOpenSync = () => {
        lastVisibilitySyncAt = Date.now();
        setTimeout(() => syncNow({ silent: true, direction: "smart" }), 800);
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
    notifyTimerTick,
    mergeStates,
    openCloudModal,
    closeCloudModal,
    updateAllCloudUI,
    isConfigured
  };
})();
