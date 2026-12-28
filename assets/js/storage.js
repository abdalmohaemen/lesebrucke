/* LeseBrücke V8.0 Multi-Store IndexedDB Storage Engine (meta / stories / covers)
   - O(1) targeted writes (timer ticks NEVER re-serialize stories or covers!)
   - Zero startup race condition + transparent migration from V7.5 (kv) & localStorage
   - O(1) Inverted Cross-Story Word Memory Index (instant even at 500+ stories)
   - Built-in Self-Diagnostics & Data Integrity Checker */
window.LBStorage = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const LS_KEY = "lesebruecke_state_v1" + _NS;
  const IDB_NAME = "LeseBrueckeStateDB_v1" + _NS;
  const DEVICE_ID_KEY = "lesebruecke_device_id_v1";

  function getOrCreateDeviceId() {
    try {
      let id = localStorage.getItem(DEVICE_ID_KEY);
      if (id && id.length >= 6) return id;
      id = "dev_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
      localStorage.setItem(DEVICE_ID_KEY, id);
      return id;
    } catch (e) {
      return "dev_fallback";
    }
  }
  const DEVICE_ID = getOrCreateDeviceId();
  const IDB_VERSION = 2;
  const STORE_LEGACY_KV = "kv";
  const STORE_META = "meta";
  const STORE_STORIES = "stories";
  const STORE_COVERS = "covers";
  const META_KEY = "profile_v2";
  const LS_MIRROR_LIMIT_CHARS = 1200000;
  const SOFT_QUOTA_BYTES = 500 * 1024 * 1024;

  const DEFAULT_COVER_SVG =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675">' +
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0%" stop-color="#14090e"/><stop offset="55%" stop-color="#1a1019"/><stop offset="100%" stop-color="#09090d"/>' +
        '</linearGradient></defs>' +
        '<rect width="1200" height="675" fill="url(#g)"/>' +
        '<circle cx="960" cy="140" r="240" fill="#e11d48" opacity="0.14"/>' +
        '<circle cx="240" cy="540" r="260" fill="#22d3ee" opacity="0.08"/>' +
        '<rect x="70" y="70" width="1060" height="535" rx="28" fill="none" stroke="#ffffff" stroke-opacity="0.09" stroke-width="2"/>' +
        '<text x="600" y="365" text-anchor="middle" font-family="system-ui,sans-serif" font-size="78" font-weight="800" fill="#f4f4f5" opacity="0.16">LeseBrücke</text>' +
      '</svg>'
    );

  const defaultState = () => ({
    settings: {
      theme: "dark",
      fontSize: 20,
      serif: false,
      showSecondaryWords: true,
      sentenceMode: false,
      longPressAction: "google_popup",
      tapTranslatePlain: true,
      audioRate: 0.9,
      audioVoiceURI: "",
      audioAutoScroll: true,
      preferredNeuralVoice: "florian",
      showHomeWidgets: false,
      simpleMode: false,
      soundEffects: true,
      dailyGoalMin: 15,
      lineHeight: 1.95,
      readerWidth: "normal",
      genderLens: false,
      haptics: true,
      pomodoroMin: 25,
      ankiDefaultMode: "mental",
      ankiDirection: "mixed",
      ankiCheckpointSize: 5
    },
    completedStories: [],
    openedStories: [],
    vocab: {},
    customVocab: {},
    phrases: [],
    writings: {},
    lastResume: null,
    blitzStats: { runs: 0, totalRight: 0, lastAt: 0 },
    pomodoroStats: { completed: 0, totalMinutes: 0 },
    srs: {},
    mnemonics: {},
    storyFriction: {},
    dailyQuests: {},
    streakShields: { count: 1, protectedDates: [] },
    skillActivity: { dictations: 0, audioPlays: 0, backTranslations: 0, clozeSolved: 0, shadowings: 0 },
    drillRecords: { genderBest: 0, genderBestMs: 0, prepBest: 0, prepBestMs: 0, totalRuns: 0 },
    autopilotStats: { completed: 0, totalMinutes: 0 },
    lastUpdatedAt: 0,
    settingsUpdatedAt: 0,
    deletedStoryIds: {},
    deletedItems: { stories: {}, phrases: {}, customVocab: {}, sessions: {}, customCovers: {}, mnemonics: {}, completed: {} },
    mnemonicUpdatedAt: {},
    coverUpdatedAt: {},
    completedAt: {},
    quizResetAt: {},
    ankiStats: {
      totalReviews: 0,
      totalSessions: 0,
      hardCount: 0,
      mediumCount: 0,
      easyCount: 0,
      voiceReviews: 0,
      typeReviews: 0,
      mentalReviews: 0,
      fuzzyPassCount: 0,
      totalResponseMs: 0,
      recentHardWords: []
    },
    quizAnswers: {},
    grammarLoggedKeys: {},
    grammarStats: {},
    studyStats: { dailySeconds: {}, deviceDailySeconds: {}, storyTime: {}, deviceStoryTime: {}, totalSeconds: 0, sessions: [] },
    storyMastery: {},
    btTelemetry: { sessions: 0, totalSentences: 0, totalHintsUsed: 0, avgHintRatio: 0, hardWordHints: [] },
    customCovers: {},
    customStories: []
  });

  function normalizeLongPress(val) {
    return ["google_popup", "google_app", "manual", "off"].includes(val) ? val : "google_popup";
  }

  const TOMBSTONE_BUCKETS = ["stories", "phrases", "customVocab", "sessions", "customCovers", "mnemonics", "completed"];
  const TOMBSTONE_MAX_AGE_MS = 180 * 86400000;

  function normalizeDeletedItems(rawDel, legacyStoryIds) {
    const out = {};
    const cutoff = Date.now() - TOMBSTONE_MAX_AGE_MS;
    TOMBSTONE_BUCKETS.forEach((b) => {
      out[b] = {};
      const src = (rawDel && rawDel[b] && typeof rawDel[b] === "object") ? rawDel[b] : {};
      Object.entries(src).forEach(([k, ts]) => {
        const n = Number(ts || 0);
        if (n > cutoff) out[b][k] = n;
      });
    });
    if (legacyStoryIds && typeof legacyStoryIds === "object") {
      Object.entries(legacyStoryIds).forEach(([sid, ts]) => {
        const n = Number(ts || 0);
        if (n > cutoff) out.stories[sid] = Math.max(out.stories[sid] || 0, n);
      });
    }
    return out;
  }

  function recordDeletionTombstone(bucket, id) {
    if (!id) return;
    if (!state.deletedItems) state.deletedItems = normalizeDeletedItems(null, state.deletedStoryIds);
    if (!state.deletedItems[bucket]) state.deletedItems[bucket] = {};
    const now = Date.now();
    state.deletedItems[bucket][id] = now;
    if (bucket === "stories") {
      if (!state.deletedStoryIds) state.deletedStoryIds = {};
      state.deletedStoryIds[id] = now;
    }
  }

  function clearDeletionTombstone(bucket, id) {
    if (!id) return;
    if (state.deletedItems && state.deletedItems[bucket]) delete state.deletedItems[bucket][id];
    if (bucket === "stories" && state.deletedStoryIds) delete state.deletedStoryIds[id];
  }

  function hydrate(rawObj) {
    const def = defaultState();
    const mergedSettings = Object.assign(def.settings, (rawObj && rawObj.settings) || {});
    mergedSettings.longPressAction = normalizeLongPress(mergedSettings.longPressAction);
    return Object.assign(def, rawObj || {}, {
      settings: mergedSettings,
      completedStories: Array.isArray(rawObj && rawObj.completedStories) ? rawObj.completedStories : [],
      openedStories: Array.isArray(rawObj && rawObj.openedStories) ? rawObj.openedStories : [],
      vocab: (rawObj && rawObj.vocab) || {},
      customVocab: (rawObj && rawObj.customVocab) || {},
      phrases: Array.isArray(rawObj && rawObj.phrases) ? rawObj.phrases : [],
      writings: (rawObj && rawObj.writings) || {},
      lastResume: (rawObj && rawObj.lastResume) || null,
      blitzStats: Object.assign({ runs: 0, totalRight: 0, lastAt: 0 }, (rawObj && rawObj.blitzStats) || {}),
      pomodoroStats: Object.assign({ completed: 0, totalMinutes: 0 }, (rawObj && rawObj.pomodoroStats) || {}),
      srs: (rawObj && rawObj.srs) || {},
      mnemonics: (rawObj && rawObj.mnemonics) || {},
      storyFriction: (rawObj && rawObj.storyFriction) || {},
      dailyQuests: (rawObj && rawObj.dailyQuests) || {},
      streakShields: Object.assign({ count: 1, protectedDates: [] }, (rawObj && rawObj.streakShields) || {}, {
        protectedDates: Array.isArray(rawObj && rawObj.streakShields && rawObj.streakShields.protectedDates) ? rawObj.streakShields.protectedDates : []
      }),
      skillActivity: Object.assign({ dictations: 0, audioPlays: 0, backTranslations: 0, clozeSolved: 0, shadowings: 0 }, (rawObj && rawObj.skillActivity) || {}),
      drillRecords: Object.assign({ genderBest: 0, genderBestMs: 0, prepBest: 0, prepBestMs: 0, totalRuns: 0 }, (rawObj && rawObj.drillRecords) || {}),
      autopilotStats: Object.assign({ completed: 0, totalMinutes: 0 }, (rawObj && rawObj.autopilotStats) || {}),
      ankiStats: Object.assign({
        totalReviews: 0, totalSessions: 0, hardCount: 0, mediumCount: 0, easyCount: 0,
        voiceReviews: 0, typeReviews: 0, mentalReviews: 0, fuzzyPassCount: 0, totalResponseMs: 0, recentHardWords: []
      }, (rawObj && rawObj.ankiStats) || {}),
      quizAnswers: (rawObj && rawObj.quizAnswers) || {},
      grammarLoggedKeys: (rawObj && rawObj.grammarLoggedKeys) || {},
      grammarStats: (rawObj && rawObj.grammarStats) || {},
      studyStats: Object.assign(
        { dailySeconds: {}, deviceDailySeconds: {}, storyTime: {}, deviceStoryTime: {}, totalSeconds: 0, sessions: [] },
        (rawObj && rawObj.studyStats) || {},
        {
          dailySeconds: (rawObj && rawObj.studyStats && rawObj.studyStats.dailySeconds) || {},
          deviceDailySeconds: (rawObj && rawObj.studyStats && rawObj.studyStats.deviceDailySeconds) || {},
          storyTime: (rawObj && rawObj.studyStats && rawObj.studyStats.storyTime) || {},
          deviceStoryTime: (rawObj && rawObj.studyStats && rawObj.studyStats.deviceStoryTime) || {},
          sessions: Array.isArray(rawObj && rawObj.studyStats && rawObj.studyStats.sessions) ? rawObj.studyStats.sessions : []
        }
      ),
      storyMastery: (rawObj && rawObj.storyMastery && typeof rawObj.storyMastery === "object") ? rawObj.storyMastery : {},
      btTelemetry: Object.assign(
        { sessions: 0, totalSentences: 0, totalHintsUsed: 0, avgHintRatio: 0, hardWordHints: [] },
        (rawObj && rawObj.btTelemetry) || {},
        { hardWordHints: Array.isArray(rawObj && rawObj.btTelemetry && rawObj.btTelemetry.hardWordHints) ? rawObj.btTelemetry.hardWordHints : [] }
      ),
      settingsUpdatedAt: Number((rawObj && rawObj.settingsUpdatedAt) || 0),
      deletedStoryIds: (rawObj && rawObj.deletedStoryIds && typeof rawObj.deletedStoryIds === "object") ? rawObj.deletedStoryIds : {},
      deletedItems: normalizeDeletedItems(rawObj && rawObj.deletedItems, rawObj && rawObj.deletedStoryIds),
      mnemonicUpdatedAt: (rawObj && rawObj.mnemonicUpdatedAt && typeof rawObj.mnemonicUpdatedAt === "object") ? rawObj.mnemonicUpdatedAt : {},
      coverUpdatedAt: (rawObj && rawObj.coverUpdatedAt && typeof rawObj.coverUpdatedAt === "object") ? rawObj.coverUpdatedAt : {},
      completedAt: (rawObj && rawObj.completedAt && typeof rawObj.completedAt === "object") ? rawObj.completedAt : {},
      quizResetAt: (rawObj && rawObj.quizResetAt && typeof rawObj.quizResetAt === "object") ? rawObj.quizResetAt : {},
      customCovers: (rawObj && rawObj.customCovers) || {},
      customStories: Array.isArray(rawObj && rawObj.customStories) ? rawObj.customStories : []
    });
  }

  function extractMetaPayload(st) {
    return {
      settings: st.settings,
      completedStories: st.completedStories,
      openedStories: st.openedStories,
      vocab: st.vocab,
      customVocab: st.customVocab,
      phrases: st.phrases,
      writings: st.writings,
      lastResume: st.lastResume,
      blitzStats: st.blitzStats,
      pomodoroStats: st.pomodoroStats,
      srs: st.srs,
      mnemonics: st.mnemonics,
      storyFriction: st.storyFriction,
      dailyQuests: st.dailyQuests,
      streakShields: st.streakShields,
      skillActivity: st.skillActivity,
      drillRecords: st.drillRecords,
      autopilotStats: st.autopilotStats,
      ankiStats: st.ankiStats,
      quizAnswers: st.quizAnswers,
      grammarLoggedKeys: st.grammarLoggedKeys,
      grammarStats: st.grammarStats,
      studyStats: st.studyStats,
      storyMastery: st.storyMastery || {},
      btTelemetry: st.btTelemetry || { sessions: 0, totalSentences: 0, totalHintsUsed: 0, avgHintRatio: 0, hardWordHints: [] },
      settingsUpdatedAt: st.settingsUpdatedAt || 0,
      deletedStoryIds: (st.deletedItems && st.deletedItems.stories) || st.deletedStoryIds || {},
      deletedItems: st.deletedItems || normalizeDeletedItems(null, st.deletedStoryIds),
      mnemonicUpdatedAt: st.mnemonicUpdatedAt || {},
      coverUpdatedAt: st.coverUpdatedAt || {},
      completedAt: st.completedAt || {},
      quizResetAt: st.quizResetAt || {},
      lastUpdatedAt: st.lastUpdatedAt || Date.now()
    };
  }

  let state = loadSyncBootstrap();
  let idbAvailable = false;
  let idbDbPromise = null;
  let storageEngineMode = "localStorage";
  let isHydrated = false;
  let metaDirtyBeforeHydrate = false;
  const dirtyStoryIdsBeforeHydrate = new Set();
  const deletedStoryIdsBeforeHydrate = new Set();
  const dirtyCoverIdsBeforeHydrate = new Set();

  // O(1) Inverted Cross-Story Word Memory Cache
  let wordIndexCache = null; // Map<key, Array<Match>>
  let wordIndexStats = { keys: 0, buildMs: 0 };

  function invalidateWordIndex() {
    wordIndexCache = null;
  }

  function loadSyncBootstrap() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw && raw !== "__IDB_ONLY__") return hydrate(JSON.parse(raw));
      if (window.LB_SEED_STATE && typeof window.LB_SEED_STATE === "object") {
        return hydrate(window.LB_SEED_STATE);
      }
      return defaultState();
    } catch (e) {
      return defaultState();
    }
  }

  function openStateDb() {
    if (idbDbPromise) return idbDbPromise;
    idbDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("No IndexedDB"));
        return;
      }
      try {
        const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_LEGACY_KV)) db.createObjectStore(STORE_LEGACY_KV);
          if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
          if (!db.objectStoreNames.contains(STORE_STORIES)) db.createObjectStore(STORE_STORIES, { keyPath: "id" });
          if (!db.objectStoreNames.contains(STORE_COVERS)) db.createObjectStore(STORE_COVERS);
        };
        req.onsuccess = () => {
          idbAvailable = true;
          storageEngineMode = "IndexedDB v2 (Multi-Store)";
          resolve(req.result);
        };
        req.onerror = () => reject(req.error || new Error("IDB open failed"));
      } catch (err) {
        reject(err);
      }
    });
    return idbDbPromise;
  }

  function idbGet(db, storeName, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  }

  function idbGetAllStories(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STORIES, "readonly");
      const req = tx.objectStore(STORE_STORIES).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
  }

  function idbGetAllCovers(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, "readonly");
      const store = tx.objectStore(STORE_COVERS);
      const out = {};
      const req = store.openCursor();
      req.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          out[cursor.key] = cursor.value;
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function writeMetaToIdb(metaObj) {
    const db = await openStateDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, "readwrite");
      tx.objectStore(STORE_META).put(metaObj, META_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function writeStoriesToIdb(storiesList) {
    if (!storiesList || !storiesList.length) return true;
    const db = await openStateDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STORIES, "readwrite");
      const st = tx.objectStore(STORE_STORIES);
      storiesList.forEach((s) => st.put(s));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function deleteStoryFromIdb(storyId) {
    const db = await openStateDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_STORIES, STORE_COVERS], "readwrite");
      tx.objectStore(STORE_STORIES).delete(storyId);
      tx.objectStore(STORE_COVERS).delete(storyId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function writeCoverToIdb(storyId, dataUrl) {
    const db = await openStateDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, "readwrite");
      tx.objectStore(STORE_COVERS).put(dataUrl, storyId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function writeFullStateToMultiStoreIdb(fullState) {
    const db = await openStateDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_META, STORE_STORIES, STORE_COVERS], "readwrite");
      tx.objectStore(STORE_META).put(extractMetaPayload(fullState), META_KEY);
      const stStore = tx.objectStore(STORE_STORIES);
      stStore.clear();
      (fullState.customStories || []).forEach((s) => stStore.put(s));
      const cvStore = tx.objectStore(STORE_COVERS);
      cvStore.clear();
      Object.entries(fullState.customCovers || {}).forEach(([k, v]) => cvStore.put(v, k));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  // Zero-Race Hydration + One-Time Transparent Migration from V7.5 (`kv`) & localStorage
  const readyPromise = (async function hydrateMultiStore() {
    try {
      const db = await openStateDb();
      let loadedMeta = await idbGet(db, STORE_META, META_KEY);
      let loadedStories = await idbGetAllStories(db);
      let loadedCovers = await idbGetAllCovers(db);

      if (!loadedMeta) {
        // Check legacy V7.5 `kv` store for automatic upgrade!
        const legacyV1 = await idbGet(db, STORE_LEGACY_KV, "state_v1");
        if (legacyV1 && typeof legacyV1 === "object") {
          const migrated = hydrate(legacyV1);
          await writeFullStateToMultiStoreIdb(migrated);
          loadedMeta = extractMetaPayload(migrated);
          loadedStories = migrated.customStories;
          loadedCovers = migrated.customCovers;
        }
      }

      const seedTs = Number(window.LB_SEED_EXPORTED_AT || 0);
      const dbTs = Number((loadedMeta && loadedMeta.lastUpdatedAt) || 0);
      const shouldPreferNewerSeed = !!(window.LB_SEED_STATE && seedTs > 0 && (!loadedMeta || seedTs > dbTs));

      if (shouldPreferNewerSeed) {
        state = hydrate(window.LB_SEED_STATE);
        state.lastUpdatedAt = seedTs;
        await writeFullStateToMultiStoreIdb(state);
        invalidateWordIndex();
        isHydrated = true;
        return true;
      }

      if (loadedMeta) {
        const mergedFromDb = hydrate(Object.assign({}, loadedMeta, {
          customStories: loadedStories,
          customCovers: loadedCovers
        }));

        // Preserve any early pre-hydration user edits without overwriting IDB!
        if (metaDirtyBeforeHydrate) {
          mergedFromDb.settings = Object.assign({}, mergedFromDb.settings, state.settings);
          mergedFromDb.studyStats.totalSeconds = Math.max(mergedFromDb.studyStats.totalSeconds, state.studyStats.totalSeconds);
        }
        if (dirtyStoryIdsBeforeHydrate.size > 0) {
          const byId = new Map(mergedFromDb.customStories.map((s) => [s.id, s]));
          state.customStories.forEach((s) => {
            if (dirtyStoryIdsBeforeHydrate.has(s.id)) byId.set(s.id, s);
          });
          deletedStoryIdsBeforeHydrate.forEach((id) => byId.delete(id));
          mergedFromDb.customStories = Array.from(byId.values());
        }
        if (dirtyCoverIdsBeforeHydrate.size > 0) {
          dirtyCoverIdsBeforeHydrate.forEach((id) => {
            if (state.customCovers[id]) mergedFromDb.customCovers[id] = state.customCovers[id];
          });
        }

        state = mergedFromDb;
        invalidateWordIndex();
        isHydrated = true;
        pruneShortStudySessions(true);

        // Flush any pre-hydrate mutations cleanly
        if (metaDirtyBeforeHydrate) writeMetaToIdb(extractMetaPayload(state)).catch(() => {});
        if (dirtyStoryIdsBeforeHydrate.size > 0) {
          const toWrite = state.customStories.filter((s) => dirtyStoryIdsBeforeHydrate.has(s.id));
          writeStoriesToIdb(toWrite).catch(() => {});
        }
        return true;
      }

      // First launch on Multi-Store IDB: seed from bootstrap state (localStorage or Standalone Seed)
      isHydrated = true;
      const hasBootstrapData =
        (state.customStories && state.customStories.length > 0) ||
        Object.keys(state.vocab || {}).length > 0 ||
        Object.keys(state.customVocab || {}).length > 0 ||
        (state.completedStories && state.completedStories.length > 0) ||
        (state.studyStats && state.studyStats.totalSeconds > 0) ||
        !!window.LB_SEED_STATE;

      if (hasBootstrapData) {
        await writeFullStateToMultiStoreIdb(state);
      }
      return true;
    } catch (e) {
      idbAvailable = false;
      storageEngineMode = "localStorage";
      isHydrated = true;
      return false;
    }
  })();

  function ready() {
    return readyPromise;
  }

  // Lightweight localStorage sync mirror (ONLY runs when total state is small; never blocks big libraries)
  function mirrorToLocalStorageSafe() {
    try {
      const approxStoriesCount = (state.customStories || []).length;
      const approxCoversCount = Object.keys(state.customCovers || {}).length;
      if (idbAvailable && (approxStoriesCount > 15 || approxCoversCount > 4)) {
        localStorage.setItem(LS_KEY, "__IDB_ONLY__");
        return true;
      }
      const serialized = JSON.stringify(state);
      if (serialized.length < LS_MIRROR_LIMIT_CHARS) {
        localStorage.setItem(LS_KEY, serialized);
      } else if (idbAvailable) {
        localStorage.setItem(LS_KEY, "__IDB_ONLY__");
      } else {
        localStorage.setItem(LS_KEY, serialized);
      }
      return true;
    } catch (e) {
      if (idbAvailable) {
        try { localStorage.setItem(LS_KEY, "__IDB_ONLY__"); } catch (e2) {}
        return true;
      }
      return false;
    }
  }

  // Debounced O(1) meta writer (used by timer ticks, vocab guesses, quizzes, settings)
  let metaWriteTimer = null;
  function saveMeta(immediate = false) {
    state.lastUpdatedAt = Date.now();
    if (!isHydrated) metaDirtyBeforeHydrate = true;

    const doWrite = () => {
      if (window.indexedDB) {
        try {
          const clone = JSON.parse(JSON.stringify(extractMetaPayload(state)));
          writeMetaToIdb(clone).catch((err) => console.warn("IDB meta write warning:", err));
        } catch (e) {}
      }
      const ok = mirrorToLocalStorageSafe();
      if (!ok && !idbAvailable && window.LBApp && window.LBApp.showToast) {
        window.LBApp.showToast("⚠️ مساحة التخزين ممتلئة في هذا المتصفح — صدّر نسخة احتياطية JSON.");
      }
    };

    if (immediate) {
      if (metaWriteTimer) { clearTimeout(metaWriteTimer); metaWriteTimer = null; }
      doWrite();
      return { ok: true, engine: storageEngineMode };
    }

    if (metaWriteTimer) clearTimeout(metaWriteTimer);
    metaWriteTimer = setTimeout(() => {
      metaWriteTimer = null;
      doWrite();
    }, 180);
    return { ok: true, engine: storageEngineMode };
  }

  // Flush pending debounced meta writes on tab close
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", () => { if (metaWriteTimer) saveMeta(true); });
    window.addEventListener("beforeunload", () => { if (metaWriteTimer) saveMeta(true); });
  }

  function getStorageUsageInfo() {
    let bytes = 0;
    try {
      bytes = JSON.stringify(state).length * 2;
    } catch (e) {
      bytes = 0;
    }
    const maxBytes = idbAvailable ? SOFT_QUOTA_BYTES : 5 * 1024 * 1024;
    const kb = Math.round(bytes / 1024);
    const mb = Math.round((bytes / (1024 * 1024)) * 100) / 100;
    const maxKb = Math.round(maxBytes / 1024);
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    const pct = Math.min(100, Math.round((bytes / maxBytes) * 100));
    return {
      engine: storageEngineMode,
      isIndexedDb: idbAvailable,
      bytes,
      kb,
      mb,
      maxKb,
      maxMb,
      pct,
      isHigh: !idbAvailable && pct >= 75,
      customStoriesCount: (state.customStories || []).length,
      customCoversCount: Object.keys(state.customCovers || {}).length
    };
  }

  async function getDetailedStorageEstimate() {
    const base = getStorageUsageInfo();
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        if (est && est.quota) {
          base.browserQuotaMb = Math.round(est.quota / (1024 * 1024));
          base.browserUsageKb = Math.round((est.usage || 0) / 1024);
        }
      }
    } catch (e) {}
    return base;
  }

  function getBuiltInIdsSet() {
    return new Set(window.LeseBrueckeRegistry.getBuiltInStories().map((s) => s.id));
  }

  function isCustomStory(storyId) {
    return (state.customStories || []).some((s) => s.id === storyId);
  }

  function isBuiltInStory(storyId) {
    return getBuiltInIdsSet().has(storyId);
  }

  function getAllStories() {
    const builtIn = window.LeseBrueckeRegistry.getBuiltInStories();
    const map = new Map();
    builtIn.forEach((s) => map.set(s.id, s));
    (state.customStories || []).forEach((s) => map.set(s.id, s));
    return Array.from(map.values()).sort((a, b) => (a.order || 999) - (b.order || 999));
  }

  function getStoryById(id) {
    return getAllStories().find((s) => s.id === id) || null;
  }

  function getAllVocabWithStory() {
    const list = [];
    const seen = new Set();
    const storyMap = new Map();

    getAllStories().forEach((story) => {
      storyMap.set(story.id, story);
      (story.vocab || []).forEach((v) => {
        const key = `${story.id}::${v.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push(Object.assign({}, v, {
            uid: key,
            isCustom: false,
            storyId: story.id,
            storyTitleDe: story.titleDe,
            storyTitleAr: story.titleAr
          }));
        }
      });
    });

    Object.values(state.customVocab || {})
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .forEach((cv) => {
        const st = storyMap.get(cv.storyId);
        list.push(Object.assign({}, cv, {
          isCustom: true,
          lemma: cv.grammarNote || "مفردة مضافة يدوياً",
          storyTitleDe: st ? st.titleDe : (cv.storyTitleDe || "مفردات مخصصة"),
          storyTitleAr: st ? st.titleAr : (cv.storyTitleAr || "")
        }));
      });

    return list;
  }

  function getVocabProgress(uid) {
    if (state.customVocab && state.customVocab[uid]) {
      const cv = state.customVocab[uid];
      return {
        status: cv.status || "new",
        mistakes: 0,
        solved: true,
        ankiExported: !!cv.ankiExported,
        storyId: cv.storyId,
        isCustom: true,
        updatedAt: cv.updatedAt
      };
    }
    return state.vocab[uid] || null;
  }

  function recordVocabGuess(uid, storyId, isCorrect) {
    const cur = state.vocab[uid] || {
      status: "new",
      mistakes: 0,
      solved: false,
      ankiExported: false,
      storyId: storyId,
      updatedAt: Date.now()
    };
    if (isCorrect) {
      cur.solved = true;
      if (!state.srs) state.srs = {};
      if (!state.srs[uid]) {
        state.srs[uid] = { stabilityDays: cur.mistakes > 0 ? 1.0 : 2.5, lastReviewAt: Date.now(), reps: 1, lapses: cur.mistakes || 0, lastRating: cur.mistakes > 0 ? "hard" : "good" };
      }
      incrementDailyQuest("wordsReviewed", 1);
      if (cur.mistakes > 0 && cur.status === "new") cur.status = "review";
    } else {
      cur.mistakes = (cur.mistakes || 0) + 1;
      cur.status = "review";
    }
    cur.updatedAt = Date.now();
    state.vocab[uid] = cur;
    commitMutation({ sync: true });
    return cur;
  }

  function syncSrsWithManualStatus(uid, status) {
    if (!state.srs) state.srs = {};
    const cur = state.srs[uid] || { stabilityDays: 2.0, lastReviewAt: Date.now(), reps: 1, lapses: 0 };
    if (status === "mastered") {
      cur.stabilityDays = Math.max(cur.stabilityDays || 0, 14);
      cur.lastReviewAt = Date.now();
      cur.lastRating = "easy";
    } else if (status === "review") {
      cur.stabilityDays = Math.min(cur.stabilityDays || 1.2, 1.2);
      cur.lastRating = "hard";
    }
    state.srs[uid] = cur;
  }

  function setVocabStatus(uid, storyId, status, skipSrsSync = false) {
    if (state.customVocab && state.customVocab[uid]) {
      state.customVocab[uid].status = status;
      state.customVocab[uid].updatedAt = Date.now();
      if (!skipSrsSync) syncSrsWithManualStatus(uid, status);
      commitMutation({ sync: true });
      return;
    }
    const cur = state.vocab[uid] || {
      status: status,
      mistakes: 0,
      solved: true,
      ankiExported: false,
      storyId: storyId,
      updatedAt: Date.now()
    };
    cur.status = status;
    cur.solved = true;
    cur.updatedAt = Date.now();
    state.vocab[uid] = cur;
    if (!skipSrsSync) syncSrsWithManualStatus(uid, status);
    commitMutation({ sync: true });
  }

  function getCustomVocabForStory(storyId) {
    return Object.values(state.customVocab || {}).filter((cv) => cv.storyId === storyId);
  }

  function findCustomVocabByToken(storyId, tokenKey) {
    return getCustomVocabForStory(storyId).find(
      (cv) => Array.isArray(cv.tokenKeys) && cv.tokenKeys.includes(tokenKey)
    ) || null;
  }

  function saveCustomVocab(entry) {
    const story = getStoryById(entry.storyId);
    const cleanWord = String(entry.wordDe || "").trim();
    const uid = entry.uid || `custom::${entry.storyId}::${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = state.customVocab[uid] || {};

    clearDeletionTombstone("customVocab", uid);
    state.customVocab[uid] = {
      uid,
      storyId: entry.storyId,
      storyTitleDe: story ? story.titleDe : (entry.storyTitleDe || ""),
      storyTitleAr: story ? story.titleAr : (entry.storyTitleAr || ""),
      wordDe: cleanWord,
      meaningAr: String(entry.meaningAr || "").trim(),
      grammarNote: String(entry.grammarNote || "").trim(),
      sentenceDe: String(entry.sentenceDe || cleanWord).trim(),
      sentenceAr: String(entry.sentenceAr || "").trim(),
      tokenKeys: Array.isArray(entry.tokenKeys) ? entry.tokenKeys : (existing.tokenKeys || []),
      status: existing.status || "new",
      ankiExported: !!existing.ankiExported,
      isCustom: true,
      updatedAt: Date.now()
    };
    if (!state.srs) state.srs = {};
    if (!state.srs[uid]) {
      state.srs[uid] = { stabilityDays: 1.5, lastReviewAt: Date.now(), reps: 1, lapses: 0, lastRating: "medium" };
    }
    commitMutation({ sync: true });
    return state.customVocab[uid];
  }

  function deleteCustomVocab(uid) {
    if (state.customVocab && state.customVocab[uid]) {
      delete state.customVocab[uid];
      recordDeletionTombstone("customVocab", uid);
      commitMutation({ sync: true });
      return true;
    }
    return false;
  }

  function getStoryQuizAnswers(storyId) {
    return (state.quizAnswers && state.quizAnswers[storyId]) || {};
  }

  function saveQuizAnswer(storyId, qkey, record, grammarTag) {
    if (!state.quizAnswers[storyId]) state.quizAnswers[storyId] = {};
    state.quizAnswers[storyId][qkey] = Object.assign({}, record, { answeredAt: Date.now() });

    const logKey = `${storyId}::${qkey}`;
    if (grammarTag && !state.grammarLoggedKeys[logKey]) {
      state.grammarLoggedKeys[logKey] = true;
      if (!state.grammarStats[grammarTag]) state.grammarStats[grammarTag] = { right: 0, wrong: 0 };
      if (record.isOk) state.grammarStats[grammarTag].right += 1;
      else state.grammarStats[grammarTag].wrong += 1;
    }
    commitMutation({ sync: true });
  }

  function clearStoryQuizAnswersForPractice(storyId) {
    if (!state.quizResetAt) state.quizResetAt = {};
    state.quizResetAt[storyId] = Date.now();
    if (state.quizAnswers && state.quizAnswers[storyId]) {
      delete state.quizAnswers[storyId];
    }
    commitMutation({ sync: true });
  }

  function recordGrammarAttempt(tag, isCorrect, uniqueKey) {
    if (!tag) return;
    if (uniqueKey) {
      if (state.grammarLoggedKeys[uniqueKey]) return;
      state.grammarLoggedKeys[uniqueKey] = true;
    }
    if (!state.grammarStats[tag]) state.grammarStats[tag] = { right: 0, wrong: 0 };
    if (isCorrect) state.grammarStats[tag].right += 1;
    else state.grammarStats[tag].wrong += 1;
    commitMutation({ sync: true });
  }

  function markAnkiExported(uids) {
    uids.forEach((uid) => {
      if (state.customVocab && state.customVocab[uid]) state.customVocab[uid].ankiExported = true;
      else if (state.vocab[uid]) state.vocab[uid].ankiExported = true;
    });
    commitMutation({ sync: true });
  }

  function resetAnkiExported() {
    Object.keys(state.vocab).forEach((uid) => { state.vocab[uid].ankiExported = false; });
    Object.keys(state.customVocab || {}).forEach((uid) => { state.customVocab[uid].ankiExported = false; });
    (state.phrases || []).forEach((p) => { p.ankiExported = false; });
    commitMutation({ sync: true });
  }

  function setStoryCompleted(storyId, completed) {
    const idx = state.completedStories.indexOf(storyId);
    if (!state.completedAt) state.completedAt = {};
    if (completed && idx < 0) {
      state.completedStories.push(storyId);
      state.completedAt[storyId] = Date.now();
      clearDeletionTombstone("completed", storyId);
      incrementDailyQuest("completedToday", 1);
      commitMutation({ sync: true });
      return true;
    }
    if (!completed && idx >= 0) {
      state.completedStories.splice(idx, 1);
      recordDeletionTombstone("completed", storyId);
      commitMutation({ sync: true });
      return false;
    }
    return completed;
  }

  function toggleStoryCompleted(storyId) {
    return setStoryCompleted(storyId, state.completedStories.indexOf(storyId) < 0);
  }

  function isStoryCompleted(storyId) {
    return state.completedStories.includes(storyId);
  }

  function setCustomCover(storyId, dataUrl) {
    state.customCovers[storyId] = dataUrl;
    if (!state.coverUpdatedAt) state.coverUpdatedAt = {};
    state.coverUpdatedAt[storyId] = Date.now();
    clearDeletionTombstone("customCovers", storyId);
    if (!isHydrated) dirtyCoverIdsBeforeHydrate.add(storyId);
    if (window.indexedDB) {
      writeCoverToIdb(storyId, dataUrl).catch((err) => console.warn("Cover IDB write:", err));
    }
    commitMutation({ sync: true });
    return true;
  }

  function getStoryCover(story) {
    if (story && state.customCovers[story.id]) return state.customCovers[story.id];
    if (story && story.cover) {
      if (story.cover.startsWith("data:") || story.cover.startsWith("http")) return story.cover;
      // In Standalone single-file HTML exports, relative asset paths cannot resolve -> use embedded default SVG
      const isStandaloneFile = !!document.getElementById("lbCleanBodyTpl");
      if (isStandaloneFile) {
        return window.LB_DEFAULT_COVER || DEFAULT_COVER_SVG;
      }
      return story.cover;
    }
    return window.LB_DEFAULT_COVER || DEFAULT_COVER_SVG;
  }

  function addCustomStory(storyObj) {
    return addCustomStoriesBatch([storyObj])[0];
  }

  function addCustomStoriesBatch(storyList) {
    if (!Array.isArray(storyList) || storyList.length === 0) {
      throw new Error("لم يتم العثور على أي قصة صالحة للإضافة.");
    }
    const added = [];
    storyList.forEach((storyObj, idx) => {
      if (!storyObj || !storyObj.id || !storyObj.titleDe || !Array.isArray(storyObj.paragraphs)) {
        throw new Error(`القصة رقم ${idx + 1} غير مكتملة: يجب توفر id و titleDe و paragraphs.`);
      }
      if (!storyObj.order) {
        const maxOrd = getAllStories().reduce((mx, s) => Math.max(mx, Number(s.order) || 0), 0);
        storyObj.order = maxOrd + 1;
      }
      if (!storyObj.category) storyObj.category = "daily";
      const existingIdx = state.customStories.findIndex((s) => s.id === storyObj.id);
      storyObj.updatedAt = Date.now();
      if (existingIdx >= 0) state.customStories[existingIdx] = storyObj;
      else state.customStories.push(storyObj);
      clearDeletionTombstone("stories", storyObj.id);
      if (!isHydrated) {
        dirtyStoryIdsBeforeHydrate.add(storyObj.id);
        deletedStoryIdsBeforeHydrate.delete(storyObj.id);
      }
      added.push(storyObj);
    });

    invalidateWordIndex();
    commitMutation({ stories: added, immediate: true, sync: true });
    return added;
  }

  function deleteCustomStory(storyId) {
    const idx = (state.customStories || []).findIndex((s) => s.id === storyId);
    if (idx < 0) return false;
    state.customStories.splice(idx, 1);
    delete state.customCovers[storyId];
    delete state.quizAnswers[storyId];
    const doneIdx = state.completedStories.indexOf(storyId);
    if (doneIdx >= 0) state.completedStories.splice(doneIdx, 1);
    if (Array.isArray(state.openedStories)) {
      const oIdx = state.openedStories.indexOf(storyId);
      if (oIdx >= 0) state.openedStories.splice(oIdx, 1);
    }
    if (!isHydrated) deletedStoryIdsBeforeHydrate.add(storyId);
    recordDeletionTombstone("stories", storyId);
    recordDeletionTombstone("customCovers", storyId);

    invalidateWordIndex();
    if (window.indexedDB) {
      deleteStoryFromIdb(storyId).catch(() => {});
    }
    if (window.LBAudioReader && window.LBAudioReader.deleteStoryAudioAllVoices) {
      window.LBAudioReader.deleteStoryAudioAllVoices(storyId).catch(() => {});
    }
    commitMutation({ immediate: true, sync: true });
    return true;
  }

  function updateCustomStoryCategory(storyId, newCatId) {
    const st = (state.customStories || []).find((s) => s.id === storyId);
    if (!st) return false;
    st.category = newCatId;
    st.updatedAt = Date.now();
    if (window.indexedDB) {
      writeStoriesToIdb([st]).catch(() => {});
    }
    commitMutation({ sync: true });
    return true;
  }

  function markStoryOpened(storyId) {
    if (!storyId) return;
    if (!Array.isArray(state.openedStories)) state.openedStories = [];
    if (!state.openedStories.includes(storyId)) {
      state.openedStories.push(storyId);
      commitMutation({ sync: true });
    }
  }

  function isStoryOpened(storyId) {
    if (!storyId) return false;
    if (state.completedStories.includes(storyId)) return true;
    if (Array.isArray(state.openedStories) && state.openedStories.includes(storyId)) return true;
    if (state.quizAnswers && state.quizAnswers[storyId] && Object.keys(state.quizAnswers[storyId]).length > 0) return true;
    const prefix = `${storyId}::`;
    return Object.keys(state.vocab || {}).some((k) => k.startsWith(prefix));
  }

  function getStoryPerformance(story) {
    if (!story) return null;
    const sid = story.id;
    const isDone = isStoryCompleted(sid);
    const isOpened = isStoryOpened(sid);

    const vocabList = story.vocab || [];
    const vocabTotal = vocabList.length;
    let vocabSolved = 0;
    let vocabMistakes = 0;
    let vocabAttempts = 0;
    vocabList.forEach((v) => {
      const p = state.vocab[`${sid}::${v.id}`];
      if (p) {
        if (p.solved) { vocabSolved++; vocabAttempts++; }
        if (p.mistakes > 0) { vocabMistakes += p.mistakes; vocabAttempts += p.mistakes; }
      }
    });

    const ex = story.exercises || {};
    const quizTotal = (ex.comprehension || []).length + (ex.grammar || []).length + (ex.transfer || []).length;
    const qMap = (state.quizAnswers && state.quizAnswers[sid]) || {};
    const qVals = Object.values(qMap);
    const quizAnswered = qVals.length;
    let quizRight = 0;
    let quizWrong = 0;
    qVals.forEach((r) => {
      if (r && r.isOk) quizRight++;
      else if (r) quizWrong++;
    });

    const totalAttempts = vocabAttempts + quizAnswered;
    const totalErrors = vocabMistakes + quizWrong;
    const errorRate = totalAttempts > 0 ? Math.round((totalErrors / totalAttempts) * 100) : 0;
    const accuracyPct = totalAttempts > 0 ? Math.max(0, 100 - errorRate) : null;

    let overallPct = 0;
    if (isDone) {
      overallPct = 100;
    } else {
      const vRatio = vocabTotal > 0 ? vocabSolved / vocabTotal : 0;
      const qRatio = quizTotal > 0 ? quizAnswered / quizTotal : 0;
      const rawPct = vocabTotal > 0 && quizTotal > 0
        ? Math.round((vRatio * 0.45 + qRatio * 0.55) * 100)
        : Math.round((vocabTotal > 0 ? vRatio : qRatio) * 100);
      overallPct = isOpened ? Math.max(6, Math.min(99, rawPct)) : 0;
    }

    const status = isDone ? "done" : (isOpened ? "in_progress" : "unopened");
    return {
      storyId: sid, status, isDone, isOpened,
      vocabSolved, vocabTotal, vocabMistakes,
      quizAnswered, quizTotal, quizRight, quizWrong,
      totalAttempts, totalErrors, errorRate, accuracyPct, overallPct
    };
  }

  function getSmartNextLesson(excludeStoryId) {
    const all = getAllStories();
    if (!all.length) return null;
    const candidates = all.filter((s) => s.id !== excludeStoryId);
    const pool = candidates.length ? candidates : all;
    const enriched = pool.map((story) => ({ story, perf: getStoryPerformance(story) }));

    const unopened = enriched.filter((x) => !x.perf.isDone && !x.perf.isOpened);
    if (unopened.length) {
      return { story: unopened[0].story, perf: unopened[0].perf, reasonType: "unopened", reasonAr: "درس جديد لم تفتحه بعد" };
    }

    const incomplete = enriched.filter((x) => !x.perf.isDone);
    if (incomplete.length) {
      incomplete.sort((a, b) => a.perf.overallPct - b.perf.overallPct);
      return { story: incomplete[0].story, perf: incomplete[0].perf, reasonType: "incomplete", reasonAr: "درس لم يكتمل بعد" };
    }

    const allEnriched = all.map((story) => ({ story, perf: getStoryPerformance(story) }));
    const reviewPool = allEnriched.filter((x) => x.story.id !== excludeStoryId);
    const targetPool = reviewPool.length ? reviewPool : allEnriched;
    targetPool.sort((a, b) => {
      if (b.perf.errorRate !== a.perf.errorRate) return b.perf.errorRate - a.perf.errorRate;
      if (b.perf.totalErrors !== a.perf.totalErrors) return b.perf.totalErrors - a.perf.totalErrors;
      return a.perf.vocabSolved - b.perf.vocabSolved;
    });
    const top = targetPool[0];
    return {
      story: top.story,
      perf: top.perf,
      reasonType: "highest_error",
      reasonAr: top.perf.totalErrors > 0
        ? `مراجعة ذكية — أعلى معدل أخطاء (${top.perf.errorRate}% • ${top.perf.totalErrors} ${top.perf.totalErrors === 1 ? "خطأ" : "أخطاء"})`
        : "أنهيت جميع الدروس بنجاح — مراجعة تثبيت مقترحة"
    };
  }

  const MIN_SESSION_SECONDS = 240; // V14.5: Ignore micro-sessions under 4 minutes (daily/total seconds remain 100% tracked!)

  function saveStudySession(sessionObj) {
    if (!sessionObj || Number(sessionObj.durationSec || 0) < MIN_SESSION_SECONDS) {
      return null;
    }
    if (!state.studyStats) state.studyStats = { dailySeconds: {}, deviceDailySeconds: {}, storyTime: {}, deviceStoryTime: {}, totalSeconds: 0, sessions: [] };
    if (!Array.isArray(state.studyStats.sessions)) state.studyStats.sessions = [];

    const existingIdx = sessionObj.id ? state.studyStats.sessions.findIndex((s) => s && s.id === sessionObj.id) : -1;
    if (existingIdx >= 0) {
      state.studyStats.sessions[existingIdx] = sessionObj;
      // Move updated session to top
      const [rec] = state.studyStats.sessions.splice(existingIdx, 1);
      state.studyStats.sessions.unshift(rec);
    } else {
      state.studyStats.sessions.unshift(sessionObj);
    }

    if (state.studyStats.sessions.length > 200) {
      state.studyStats.sessions = state.studyStats.sessions.slice(0, 200);
    }
    commitMutation({ immediate: true, sync: true });
    return sessionObj;
  }

  function pruneShortStudySessions(silent = true) {
    if (!state.studyStats || !Array.isArray(state.studyStats.sessions)) return 0;
    const before = state.studyStats.sessions.length;
    const kept = [];
    let removed = 0;
    state.studyStats.sessions.forEach((s) => {
      if (!s) return;
      if (Number(s.durationSec || 0) < MIN_SESSION_SECONDS) {
        if (s.id) recordDeletionTombstone("sessions", s.id);
        removed++;
      } else {
        kept.push(s);
      }
    });
    if (removed > 0) {
      state.studyStats.sessions = kept;
      commitMutation({ immediate: !silent, sync: true });
    }
    return before - kept.length;
  }

  function deleteStudySession(sessionId) {
    if (!state.studyStats || !Array.isArray(state.studyStats.sessions)) return false;
    const idx = state.studyStats.sessions.findIndex((s) => s.id === sessionId);
    if (idx < 0) return false;
    state.studyStats.sessions.splice(idx, 1);
    recordDeletionTombstone("sessions", sessionId);
    commitMutation({ sync: true });
    return true;
  }

  function clearAllStudySessions() {
    if (!state.studyStats) return;
    (state.studyStats.sessions || []).forEach((s) => {
      if (s && s.id) recordDeletionTombstone("sessions", s.id);
    });
    state.studyStats.sessions = [];
    commitMutation({ immediate: true, sync: true });
  }

  function getStudySessions() {
    const raw = (state.studyStats && Array.isArray(state.studyStats.sessions)) ? state.studyStats.sessions : [];
    return raw.filter((s) => s && Number(s.durationSec || 0) >= MIN_SESSION_SECONDS);
  }

  function getPhrases() {
    return Array.isArray(state.phrases) ? state.phrases : [];
  }

  function isPhraseSaved(deText) {
    const norm = String(deText || "").trim().toLowerCase();
    return getPhrases().some((p) => (p.de || "").trim().toLowerCase() === norm);
  }

  function savePhrase(entry) {
    if (!Array.isArray(state.phrases)) state.phrases = [];
    const cleanDe = String(entry.de || "").trim();
    if (!cleanDe) return null;
    const existing = state.phrases.find((p) => (p.de || "").trim().toLowerCase() === cleanDe.toLowerCase());
    if (existing) {
      if (entry.ar !== undefined) existing.ar = String(entry.ar || "").trim();
      if (entry.note !== undefined) existing.note = String(entry.note || "").trim();
      existing.updatedAt = Date.now();
      commitMutation({ sync: true });
      return existing;
    }
    clearDeletionTombstone("phrases", "de::" + cleanDe.toLowerCase());
    const rec = {
      id: `phr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      storyId: entry.storyId || "",
      storyTitleDe: entry.storyTitleDe || "",
      de: cleanDe,
      ar: String(entry.ar || "").trim(),
      note: String(entry.note || "").trim(),
      ankiExported: false,
      createdAt: Date.now()
    };
    state.phrases.unshift(rec);
    if (!state.srs) state.srs = {};
    state.srs[`phrase::${rec.id}`] = { stabilityDays: 1.5, lastReviewAt: Date.now(), reps: 1, lapses: 0, lastRating: "medium" };
    commitMutation({ sync: true });
    return rec;
  }

  function deletePhrase(id) {
    if (!Array.isArray(state.phrases)) return false;
    const idx = state.phrases.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    const removed = state.phrases[idx];
    state.phrases.splice(idx, 1);
    recordDeletionTombstone("phrases", id);
    if (removed && removed.de) {
      recordDeletionTombstone("phrases", "de::" + removed.de.trim().toLowerCase());
    }
    commitMutation({ sync: true });
    return true;
  }

  function deletePhraseByDe(deText) {
    const norm = String(deText || "").trim().toLowerCase();
    const hit = getPhrases().find((p) => (p.de || "").trim().toLowerCase() === norm);
    return hit ? deletePhrase(hit.id) : false;
  }

  function markPhrasesAnkiExported(ids) {
    const set = new Set(ids || []);
    (state.phrases || []).forEach((p) => { if (set.has(p.id)) p.ankiExported = true; });
    commitMutation({ sync: true });
  }

  function getWriting(storyId) {
    return (state.writings && state.writings[storyId]) || null;
  }

  function saveWriting(storyId, text, usedWords) {
    if (!state.writings) state.writings = {};
    state.writings[storyId] = {
      text: String(text || ""),
      usedWords: Array.isArray(usedWords) ? usedWords : [],
      updatedAt: Date.now()
    };
    commitMutation({ sync: true });
    return state.writings[storyId];
  }

  function getAllWritings() {
    return state.writings || {};
  }

  function setLastResume(storyId, pIdx) {
    if (!storyId) return;
    state.lastResume = { storyId, pIdx: Math.max(0, Number(pIdx) || 0), updatedAt: Date.now() };
    saveMeta();
  }

  function getLastResume() {
    if (!state.lastResume || !state.lastResume.storyId) return null;
    if (!getStoryById(state.lastResume.storyId)) return null;
    return state.lastResume;
  }

  function getWeakItemsPool() {
    const weakWords = [];
    const fallbackWords = [];
    const weakGrammar = [];
    const fallbackGrammar = [];

    getAllStories().forEach((story) => {
      (story.vocab || []).forEach((v) => {
        const uid = `${story.id}::${v.id}`;
        const p = state.vocab[uid];
        const card = {
          kind: "vocab", uid, storyId: story.id, storyTitleDe: story.titleDe,
          wordDe: v.wordDe, meaningAr: v.meaningAr, optionsAr: v.optionsAr || [v.meaningAr],
          sentenceDe: v.sentenceDe, sentenceAr: v.sentenceAr,
          mistakes: (p && p.mistakes) || 0, status: (p && p.status) || "new"
        };
        if (p && (p.mistakes > 0 || p.status === "review")) weakWords.push(card);
        else if (p && p.solved) fallbackWords.push(card);
      });

      const qSaved = (state.quizAnswers && state.quizAnswers[story.id]) || {};
      const gram = (story.exercises && story.exercises.grammar) || [];
      gram.forEach((g, idx) => {
        if (g.type === "order") return;
        const key = `gram-${idx}`;
        const rec = qSaved[key];
        const card = {
          kind: "grammar", key: `${story.id}::${key}`, storyId: story.id, storyTitleDe: story.titleDe,
          tag: g.tag, promptDe: g.promptDe, promptAr: g.promptAr,
          options: g.options, correctIndex: g.correctIndex, explanationAr: g.explanationAr
        };
        if (rec && !rec.isOk) weakGrammar.push(card);
        else if (rec) fallbackGrammar.push(card);
      });
    });

    weakWords.sort((a, b) => b.mistakes - a.mistakes);
    return { weakWords, weakGrammar, fallbackWords, fallbackGrammar, weakCount: weakWords.length + weakGrammar.length };
  }

  /* =========================================================
     O(1) INVERTED CROSS-STORY WORD MEMORY INDEX
     Built lazily ONCE and invalidated ONLY when stories change!
     ========================================================= */
  function normalizeGermanCore(rawWord) {
    return String(rawWord || "")
      .replace(/^(der|die|das|ein|eine|sich)\s+/i, "")
      .trim()
      .toLowerCase();
  }

  function getWordStem(lowWord) {
    if (!lowWord || lowWord.length < 5) return lowWord;
    return lowWord.replace(/(en|n|es|er|em|te|st)$/, "");
  }

  function ensureWordIndex() {
    if (wordIndexCache) return wordIndexCache;
    const t0 = performance.now();
    const index = new Map();

    const addEntry = (key, rec) => {
      if (!key || key.length < 3) return;
      let bucket = index.get(key);
      if (!bucket) {
        bucket = [];
        index.set(key, bucket);
      }
      if (!bucket.some((x) => x.storyId === rec.storyId)) {
        bucket.push(rec);
      }
    };

    getAllStories().forEach((story) => {
      const baseMeta = {
        storyId: story.id,
        storyTitleDe: story.titleDe || story.id,
        storyTitleAr: story.titleAr || "",
        level: story.level || ""
      };

      // 1. Index primary vocabulary (highest priority sentence)
      (story.vocab || []).forEach((v) => {
        const core = normalizeGermanCore(v.wordDe);
        const rec = Object.assign({}, baseMeta, { sentenceDe: v.sentenceDe || "", matchType: "primary" });
        addEntry(core, rec);
        const st = getWordStem(core);
        if (st && st.length >= 4 && st !== core) addEntry(st, rec);
      });

      // 2. Index every clean German sentence word (covers secondary vocab + full prose in one linear pass!)
      const cleanParas = (story.paragraphs || []).map((p) => p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1"));
      cleanParas.forEach((para) => {
        const sents = para.match(/[^.!?]+[.!?]+["”»„“]?|[^.!?]+$/g) || [para];
        sents.forEach((sent) => {
          const cleanSent = sent.trim();
          const words = cleanSent.match(/[A-Za-zÄÖÜäöüß]{3,}/g) || [];
          const rec = Object.assign({}, baseMeta, { sentenceDe: cleanSent, matchType: "text" });
          for (let i = 0; i < words.length; i++) {
            const wLow = words[i].toLowerCase();
            addEntry(wLow, rec);
            const st = getWordStem(wLow);
            if (st && st.length >= 4 && st !== wLow) addEntry(st, rec);
          }
        });
      });
    });

    wordIndexCache = index;
    wordIndexStats = { keys: index.size, buildMs: Math.round((performance.now() - t0) * 10) / 10 };
    return wordIndexCache;
  }

  function getCrossStoryMatches(rawWordDe, excludeStoryId) {
    const core = normalizeGermanCore(rawWordDe);
    if (!core || core.length < 3) return [];
    const idx = ensureWordIndex();
    const seen = new Set();
    const results = [];

    const collectFrom = (key) => {
      const list = idx.get(key);
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (item.storyId === excludeStoryId || seen.has(item.storyId)) continue;
        seen.add(item.storyId);
        results.push(item);
      }
    };

    collectFrom(core);
    const stem = getWordStem(core);
    if (stem && stem.length >= 4 && stem !== core) collectFrom(stem);
    return results;
  }

  function recordPomodoroCompleted(minutes) {
    if (!state.pomodoroStats) state.pomodoroStats = { completed: 0, totalMinutes: 0 };
    state.pomodoroStats.completed += 1;
    state.pomodoroStats.totalMinutes += Math.max(1, Number(minutes) || 25);
    commitMutation({ sync: true });
  }

  function recordBlitzRun(rightCount) {
    if (!state.blitzStats) state.blitzStats = { runs: 0, totalRight: 0, lastAt: 0 };
    state.blitzStats.runs += 1;
    state.blitzStats.totalRight += (rightCount || 0);
    state.blitzStats.lastAt = Date.now();
    commitMutation({ sync: true });
  }


  /* =========================================================
     V9.0 SCIENTIFIC ACQUISITION STORAGE (FSRS, Mnemonics, 98% Fluency, Quests, Shields, Skill Activity)
     ========================================================= */
  function getTodayKeyLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Contextual Memory Decay (FSRS-inspired exponential retention curve: R = 2^(-t / S))
  // Supports Story Vocab, Manual Vocab, AND Phrasebook items ("phrase::<id>")!
  function getWordMemoryMetrics(uid) {
    const isPhrase = String(uid || "").startsWith("phrase::");
    const prog = isPhrase ? { solved: true, status: "new", mistakes: 0, updatedAt: Date.now() } : getVocabProgress(uid);
    if (!prog || !prog.solved) return null;

    const rec = (state.srs && state.srs[uid]) || null;
    const now = Date.now();
    const lastAt = (rec && rec.lastReviewAt) || prog.updatedAt || now;
    const baseStability = rec
      ? Math.max(0.4, rec.stabilityDays || 1)
      : (isPhrase ? 1.5 : (prog.status === "mastered" ? 12 : (prog.mistakes > 0 ? 1.0 : 2.5)));

    const elapsedDays = Math.max(0, (now - lastAt) / 86400000);
    const retrievability = Math.max(0.05, Math.min(1, Math.pow(2, -elapsedDays / baseStability)));
    const retrievabilityPct = Math.round(retrievability * 100);
    const targetDays = baseStability * 0.4150375;
    const hoursUntilDue = Math.round((targetDays - elapsedDays) * 24);

    return {
      uid,
      stabilityDays: Math.round(baseStability * 10) / 10,
      elapsedDays: Math.round(elapsedDays * 10) / 10,
      retrievabilityPct,
      hoursUntilDue,
      isDue: !rec || retrievabilityPct <= 78 || hoursUntilDue <= 6,
      isCritical: retrievabilityPct <= 58,
      reps: (rec && rec.reps) || (rec ? 1 : 0),
      lapses: (rec && rec.lapses) || (prog.mistakes || 0),
      lastRating: (rec && rec.lastRating) || null,
      lastMode: (rec && rec.lastMode) || null
    };
  }

  function reviewWordSrs(uid, storyId, rating, meta = {}) {
    // Supports V10 3-tier ("hard" | "medium" | "easy") AND legacy ("again" | "good") seamlessly!
    if (!state.srs) state.srs = {};
    if (!state.ankiStats) {
      state.ankiStats = {
        totalReviews: 0, totalSessions: 0, hardCount: 0, mediumCount: 0, easyCount: 0,
        voiceReviews: 0, typeReviews: 0, mentalReviews: 0, fuzzyPassCount: 0, totalResponseMs: 0, recentHardWords: []
      };
    }

    const isPhrase = String(uid || "").startsWith("phrase::");
    const cur = getWordMemoryMetrics(uid) || { stabilityDays: 1.2, reps: 0, lapses: 0 };
    let nextS = cur.stabilityDays;
    let lapses = cur.lapses;
    const normRating = rating === "again" ? "hard" : (rating === "good" ? "medium" : rating);

    if (normRating === "hard") {
      nextS = Math.max(0.5, cur.stabilityDays * 0.55);
      lapses += 1;
      state.ankiStats.hardCount += 1;
      if (!isPhrase && storyId) setVocabStatus(uid, storyId, "review", true);
      if (meta.wordDe) {
        const arr = (state.ankiStats.recentHardWords || []).filter((w) => w !== meta.wordDe);
        arr.unshift(meta.wordDe);
        state.ankiStats.recentHardWords = arr.slice(0, 25);
      }
    } else if (normRating === "medium") {
      nextS = Math.max(2.2, cur.stabilityDays * 1.95);
      state.ankiStats.mediumCount += 1;
      if (!isPhrase && storyId) {
        if (nextS >= 10) setVocabStatus(uid, storyId, "mastered", true);
        else setVocabStatus(uid, storyId, "review", true);
      }
    } else if (normRating === "easy") {
      nextS = Math.max(4.5, cur.stabilityDays * 3.0);
      state.ankiStats.easyCount += 1;
      if (!isPhrase && storyId && nextS >= 6.5) setVocabStatus(uid, storyId, "mastered", true);
      if (meta.wordDe && Array.isArray(state.ankiStats.recentHardWords)) {
        state.ankiStats.recentHardWords = state.ankiStats.recentHardWords.filter((w) => w !== meta.wordDe);
      }
    }

    state.ankiStats.totalReviews += 1;
    if (meta.mode === "voice") state.ankiStats.voiceReviews += 1;
    else if (meta.mode === "type") state.ankiStats.typeReviews += 1;
    else state.ankiStats.mentalReviews += 1;

    if (meta.fuzzyForgiven) state.ankiStats.fuzzyPassCount += 1;
    if (meta.responseMs && meta.responseMs > 100 && meta.responseMs < 60000) {
      state.ankiStats.totalResponseMs += Math.round(meta.responseMs);
    }

    state.srs[uid] = {
      stabilityDays: Math.min(180, Math.round(nextS * 10) / 10),
      lastReviewAt: Date.now(),
      reps: (cur.reps || 0) + 1,
      lapses,
      lastRating: normRating,
      lastMode: meta.mode || "mental",
      lastScore: typeof meta.scorePct === "number" ? meta.scorePct : null
    };

    incrementDailyQuest("wordsReviewed", 1);
    if (meta.mode === "voice" || meta.mode === "type") {
      recordSkillActivity(meta.mode === "voice" ? "shadowings" : "backTranslations", 1);
    } else {
      commitMutation({ sync: true });
    }
    if (window.LBCloudSync) window.LBCloudSync.notifyDataChanged();
    return state.srs[uid];
  }

  function recordAnkiStudioSessionComplete() {
    if (!state.ankiStats) return;
    state.ankiStats.totalSessions = (state.ankiStats.totalSessions || 0) + 1;
    commitMutation({ immediate: true, sync: true });
  }

  function getDueMemoryWords() {
    const all = getAllVocabWithStory();
    const list = [];
    all.forEach((v) => {
      const m = getWordMemoryMetrics(v.uid);
      if (!m) return;
      list.push(Object.assign({}, v, { memory: m, mnemonic: getMnemonic(v.uid), isPhrase: false }));
    });
    getPhrases().forEach((p) => {
      const uid = `phrase::${p.id}`;
      const m = getWordMemoryMetrics(uid);
      if (!m) return;
      list.push({
        uid,
        isPhrase: true,
        storyId: p.storyId || "",
        storyTitleDe: p.storyTitleDe || "بنك القوالب",
        wordDe: p.de,
        meaningAr: p.ar || "قالب ألماني",
        sentenceDe: "",
        sentenceAr: "",
        memory: m,
        mnemonic: getMnemonic(uid)
      });
    });
    list.sort((a, b) => a.memory.retrievabilityPct - b.memory.retrievabilityPct);
    const due = list.filter((x) => x.memory.isDue);
    const soon = list.filter((x) => !x.memory.isDue && x.memory.hoursUntilDue <= 24);
    return { allTracked: list, due, soon };
  }

  // Personal Mnemonic Anchors
  function getMnemonic(uid) {
    return (state.mnemonics && state.mnemonics[uid]) || "";
  }

  function saveMnemonic(uid, text) {
    if (!state.mnemonics) state.mnemonics = {};
    if (!state.mnemonicUpdatedAt) state.mnemonicUpdatedAt = {};
    const clean = String(text || "").trim();
    if (!clean) {
      delete state.mnemonics[uid];
      delete state.mnemonicUpdatedAt[uid];
      recordDeletionTombstone("mnemonics", uid);
    } else {
      state.mnemonics[uid] = clean;
      state.mnemonicUpdatedAt[uid] = Date.now();
      clearDeletionTombstone("mnemonics", uid);
    }
    commitMutation({ sync: true });
    return clean;
  }

  // Real 98% Comprehension / Fluency Tracking per Story
  function recordStoryFriction(storyId, type, keyVal) {
    if (!storyId) return;
    if (!state.storyFriction) state.storyFriction = {};
    if (!state.storyFriction[storyId]) {
      state.storyFriction[storyId] = { secondaryWords: [], manualLookups: 0 };
    }
    const rec = state.storyFriction[storyId];
    if (type === "secondary" && keyVal) {
      const low = String(keyVal).toLowerCase();
      if (!rec.secondaryWords.includes(low)) {
        rec.secondaryWords.push(low);
        saveMeta();
      }
    } else if (type === "manual") {
      rec.manualLookups = (rec.manualLookups || 0) + 1;
      saveMeta();
    }
  }

  function getStoryFluencyScore(story) {
    if (!story) return null;
    const cleanText = (story.paragraphs || []).map((p) => p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1")).join(" ");
    const totalWords = Math.max(1, (cleanText.trim().match(/\S+/g) || []).length);
    const perf = getStoryPerformance(story);
    const fric = (state.storyFriction && state.storyFriction[story.id]) || { secondaryWords: [], manualLookups: 0 };

    // Count distinct primary words with mistakes + manual lookups + custom words added + weighted secondary taps (0.35)
    let primaryMissWords = 0;
    (story.vocab || []).forEach((v) => {
      const p = state.vocab[`${story.id}::${v.id}`];
      if (p && p.mistakes > 0) primaryMissWords++;
    });
    const customWordsCount = getCustomVocabForStory(story.id).length;
    const lookupFriction = Math.max(fric.manualLookups || 0, customWordsCount);
    const secTaps = (fric.secondaryWords || []).length;

    const weightedFriction = primaryMissWords * 1.0 + lookupFriction * 1.0 + secTaps * 0.35;
    const rawPct = (1 - weightedFriction / totalWords) * 100;
    const pct = Math.max(50, Math.min(100, Math.round(rawPct * 10) / 10));

    let tier = "ideal";
    let verdictAr = "مثالي لقاعدة 98% ✨ (سلاسة ممتازة)";
    if (pct < 90) {
      tier = "stretch";
      verdictAr = "نص متقدم قليلاً — يُنصح بإعادة القراءة بعد 3 أيام";
    } else if (pct < 95) {
      tier = "good";
      verdictAr = "تحدٍ متوازن ($i+1$ جيد جداً)";
    }

    return {
      totalWords,
      primaryMissWords,
      lookupFriction,
      secTaps,
      pct,
      tier,
      verdictAr,
      hasActivity: perf.isOpened || weightedFriction > 0
    };
  }

  // Daily 3-Quest Flow & Streak Shields
  function getDailyQuestProgress(dateKey) {
    const k = dateKey || getTodayKeyLocal();
    if (!state.dailyQuests) state.dailyQuests = {};
    const q = state.dailyQuests[k] || { wordsReviewed: 0, productionActs: 0, completedToday: 0, crownAwarded: false };
    const goalSec = (Number(state.settings.dailyGoalMin) || 15) * 60;
    const todaySec = ((state.studyStats && state.studyStats.dailySeconds) || {})[k] || 0;

    const q1Done = (q.wordsReviewed || 0) >= 5;
    const q2Done = todaySec >= goalSec || (q.completedToday || 0) >= 1;
    const q3Done = (q.productionActs || 0) >= 1;
    const allDone = q1Done && q2Done && q3Done;

    return {
      dateKey: k,
      wordsReviewed: q.wordsReviewed || 0,
      wordsTarget: 5,
      q1Done,
      todaySec,
      goalSec,
      completedToday: q.completedToday || 0,
      q2Done,
      productionActs: q.productionActs || 0,
      productionTarget: 1,
      q3Done,
      allDone,
      crownAwarded: !!q.crownAwarded,
      shields: (state.streakShields && state.streakShields.count) || 0
    };
  }

  function checkAndAwardDailyCrown(dateKey) {
    const k = dateKey || getTodayKeyLocal();
    const prog = getDailyQuestProgress(k);
    if (prog.allDone && !prog.crownAwarded) {
      if (!state.dailyQuests[k]) state.dailyQuests[k] = { wordsReviewed: 0, productionActs: 0, completedToday: 0, crownAwarded: false };
      state.dailyQuests[k].crownAwarded = true;
      if (!state.streakShields) state.streakShields = { count: 0, protectedDates: [] };
      const earnedShield = state.streakShields.count < 3;
      if (earnedShield) state.streakShields.count += 1;
      commitMutation({ immediate: true, sync: true });
      if (window.LBSfx) window.LBSfx.playCelebrate();
      if (window.LBApp && window.LBApp.showToast) {
        window.LBApp.showToast(
          earnedShield
            ? "👑 أنهيت مهام اليوم الثلاث! حصلت على +1 درع حماية للسلسلة 🛡️"
            : "👑 أنهيت مهام اليوم الثلاث بنجاح! أداء أسطوري!"
        );
      }
      return true;
    }
    return false;
  }

  function incrementDailyQuest(field, delta = 1) {
    const k = getTodayKeyLocal();
    if (!state.dailyQuests) state.dailyQuests = {};
    if (!state.dailyQuests[k]) state.dailyQuests[k] = { wordsReviewed: 0, productionActs: 0, completedToday: 0, crownAwarded: false };
    state.dailyQuests[k][field] = (state.dailyQuests[k][field] || 0) + delta;
    commitMutation({ sync: true });
    checkAndAwardDailyCrown(k);
  }

  function consumeStreakShieldForDate(dateKey) {
    if (!state.streakShields) state.streakShields = { count: 0, protectedDates: [] };
    if (state.streakShields.protectedDates.includes(dateKey)) return true;
    if ((state.streakShields.count || 0) <= 0) return false;
    state.streakShields.count -= 1;
    state.streakShields.protectedDates.push(dateKey);
    commitMutation({ sync: true });
    return true;
  }

  function isDateShieldProtected(dateKey) {
    return !!(state.streakShields && Array.isArray(state.streakShields.protectedDates) && state.streakShields.protectedDates.includes(dateKey));
  }


  function recordDrillResult(mode, score, avgMs) {
    if (!state.drillRecords) state.drillRecords = { genderBest: 0, genderBestMs: 0, prepBest: 0, prepBestMs: 0, totalRuns: 0 };
    state.drillRecords.totalRuns += 1;
    let isNewRecord = false;
    if (mode === "gender") {
      if (score > (state.drillRecords.genderBest || 0)) {
        state.drillRecords.genderBest = score;
        state.drillRecords.genderBestMs = avgMs || 0;
        isNewRecord = true;
      }
    } else if (mode === "preps") {
      if (score > (state.drillRecords.prepBest || 0)) {
        state.drillRecords.prepBest = score;
        state.drillRecords.prepBestMs = avgMs || 0;
        isNewRecord = true;
      }
    }
    incrementDailyQuest("productionActs", 1);
    commitMutation({ sync: true });
    return { isNewRecord, records: state.drillRecords };
  }

  function recordAutopilotCompleted(minutes) {
    if (!state.autopilotStats) state.autopilotStats = { completed: 0, totalMinutes: 0 };
    state.autopilotStats.completed += 1;
    state.autopilotStats.totalMinutes += Math.max(5, Number(minutes) || 20);
    commitMutation({ immediate: true, sync: true });
  }

  function recordSkillActivity(kind, delta = 1) {
    if (!state.skillActivity) {
      state.skillActivity = { dictations: 0, audioPlays: 0, backTranslations: 0, clozeSolved: 0, shadowings: 0 };
    }
    state.skillActivity[kind] = (state.skillActivity[kind] || 0) + delta;
    if (["dictations", "backTranslations", "clozeSolved", "shadowings"].includes(kind)) {
      incrementDailyQuest("productionActs", 1);
    } else {
      commitMutation({ sync: true });
    }
  }

  function addStudySeconds(dateKey, deltaSec) {
    if (!deltaSec || deltaSec <= 0) return;
    if (!state.studyStats) state.studyStats = { dailySeconds: {}, deviceDailySeconds: {}, totalSeconds: 0, sessions: [] };
    if (!state.studyStats.dailySeconds) state.studyStats.dailySeconds = {};
    if (!state.studyStats.deviceDailySeconds) state.studyStats.deviceDailySeconds = {};
    if (!state.studyStats.deviceDailySeconds[dateKey]) {
      state.studyStats.deviceDailySeconds[dateKey] = {};
      // Preserve any legacy pre-V12.2 seconds for today under a legacy bucket so zero time is lost or double-counted!
      const prevLegacy = Number(state.studyStats.dailySeconds[dateKey] || 0);
      if (prevLegacy > 0) state.studyStats.deviceDailySeconds[dateKey]["legacy"] = prevLegacy;
    }

    const dayDevMap = state.studyStats.deviceDailySeconds[dateKey];
    dayDevMap[DEVICE_ID] = Number(dayDevMap[DEVICE_ID] || 0) + deltaSec;

    const sumDay = Object.values(dayDevMap).reduce((a, b) => a + Number(b || 0), 0);
    state.studyStats.dailySeconds[dateKey] = Math.max(Number(state.studyStats.dailySeconds[dateKey] || 0) + deltaSec, sumDay);
    const sumAllDays = Object.values(state.studyStats.dailySeconds).reduce((a, b) => a + Number(b || 0), 0);
    state.studyStats.totalSeconds = Math.max(Number(state.studyStats.totalSeconds || 0) + deltaSec, sumAllDays);

    checkAndAwardDailyCrown(dateKey);
    saveMeta();
  }

  function updateSettings(partial) {
    state.settings = Object.assign({}, state.settings, partial);
    state.settingsUpdatedAt = Date.now();
    if (partial.longPressAction !== undefined) {
      state.settings.longPressAction = normalizeLongPress(state.settings.longPressAction);
    }
    commitMutation({ sync: true });
    return state.settings;
  }

  function runSelfDiagnostics() {
    const stories = getAllStories();
    ensureWordIndex();
    const issues = [];
    stories.forEach((s) => {
      if (!s.id || !s.titleDe || !Array.isArray(s.paragraphs) || !s.paragraphs.length) {
        issues.push(`قصة غير مكتملة البنية: ${s.id || "unknown"}`);
      }
      const vIds = new Set((s.vocab || []).map((v) => v.id));
      (s.paragraphs || []).forEach((p, pi) => {
        const re = /\[\[([^|\]]+)\|([^\]]+)\]\]/g;
        let m;
        while ((m = re.exec(p)) !== null) {
          if (!vIds.has(m[1])) issues.push(`رمز كلمة غير مربوط (${m[1]}) في ${s.id} فقرة ${pi + 1}`);
        }
      });
    });

    const usage = getStorageUsageInfo();
    return {
      ok: issues.length === 0,
      engine: storageEngineMode,
      isIndexedDb: idbAvailable,
      storiesTotal: stories.length,
      customStories: (state.customStories || []).length,
      coversStored: Object.keys(state.customCovers || {}).length,
      indexKeys: wordIndexStats.keys,
      indexBuildMs: wordIndexStats.buildMs,
      dataKb: usage.kb,
      issues
    };
  }

  // V11.1 Root-Cause Fix: Always include extra stories embedded in Standalone HTML Registry
  // when creating JSON backups or Cloud Sync payloads so no story is EVER lost across versions!
  // Unified Persistence Commit Helper (prevents forgetting IDB meta flush or Cloud Sync!)
  function commitMutation(opts = {}) {
    if (opts.stories && opts.stories.length && window.indexedDB) {
      writeStoriesToIdb(opts.stories).catch((err) => console.warn("Stories IDB write:", err));
    }
    if (opts.cover && window.indexedDB) {
      writeCoverToIdb(opts.cover.storyId, opts.cover.dataUrl).catch((err) => console.warn("Cover IDB write:", err));
    }
    saveMeta(!!opts.immediate);
    if (opts.sync !== false && window.LBCloudSync) {
      window.LBCloudSync.notifyDataChanged();
    }
  }

  /* =========================================================
     V14.0 DEEP FLOW 3-TIER STORY MASTERY & PER-STORY TIME SPLIT
     - White Star + 2 Checks (☆ ✓✓): Cloze General (mixed) + Gender/Articles Cloze
     - Orange Star (🟠★): Prepositions Cloze + Primary Words Cloze
     - Diamond Star + 3 Checks (💎 ✓✓✓): Random Dictation (2-3) + Adaptive Back-Translation (3-5 low hints)
     ========================================================= */
  function defaultStoryMastery() {
    return {
      clozeGeneral: false,
      clozeArticles: false,
      clozePreps: false,
      clozePrimary: false,
      dictationPassed: false,
      dictationBestPct: 0,
      backTransPassed: false,
      backTransHintRatio: null,
      blindfoldBestPct: null,
      blindfoldSessions: 0,
      blindfoldLastPeekedCount: 0,
      blindfoldQuizPassed: false,
      whiteStarAt: 0,
      orangeStarAt: 0,
      diamondStarAt: 0,
      updatedAt: 0
    };
  }

  function getStoryMastery(storyId) {
    if (!storyId) return defaultStoryMastery();
    if (!state.storyMastery) state.storyMastery = {};
    return Object.assign(defaultStoryMastery(), state.storyMastery[storyId] || {});
  }

  function updateStoryMastery(storyId, patch) {
    if (!storyId) return { mastery: defaultStoryMastery(), newlyEarned: [] };
    if (!state.storyMastery) state.storyMastery = {};
    const prev = getStoryMastery(storyId);
    const next = Object.assign({}, prev, patch || {});
    const now = Date.now();
    const newlyEarned = [];

    if (next.clozeGeneral && next.clozeArticles && !next.whiteStarAt) {
      next.whiteStarAt = now;
      newlyEarned.push("white");
    }
    if (next.clozePreps && next.clozePrimary && !next.orangeStarAt) {
      next.orangeStarAt = now;
      newlyEarned.push("orange");
    }
    if (next.dictationPassed && next.backTransPassed && !next.diamondStarAt) {
      next.diamondStarAt = now;
      newlyEarned.push("diamond");
    }

    next.updatedAt = now;
    state.storyMastery[storyId] = next;
    commitMutation({ immediate: false, sync: true });
    if (window.LBUtils) window.LBUtils.emit("mastery:updated", { storyId, mastery: next, newlyEarned });
    return { mastery: next, newlyEarned };
  }

  function recordBlindfoldResult(storyId, blindPct, peekedCount, opts = {}) {
    if (!storyId) return getStoryMastery(storyId);
    const prev = getStoryMastery(storyId);
    const patch = {};
    if (typeof blindPct === "number" && !Number.isNaN(blindPct)) {
      const clamped = Math.max(0, Math.min(100, Math.round(blindPct)));
      patch.blindfoldBestPct = (typeof prev.blindfoldBestPct === "number")
        ? Math.max(prev.blindfoldBestPct, clamped)
        : clamped;
      patch.blindfoldSessions = Number(prev.blindfoldSessions || 0) + 1;
      if (typeof peekedCount === "number") patch.blindfoldLastPeekedCount = Math.max(0, Math.round(peekedCount));
    }
    if (opts && opts.quizPassed) {
      patch.blindfoldQuizPassed = true;
    }
    if (!Object.keys(patch).length) return prev;
    return updateStoryMastery(storyId, patch).mastery;
  }

  function getBlindfoldGlobalStats() {
    const map = state.storyMastery || {};
    let sessions = 0, storiesTested = 0, sumBest = 0, bestPct = 0, blindQuizCount = 0;
    Object.values(map).forEach((m) => {
      if (!m) return;
      if (typeof m.blindfoldBestPct === "number") {
        storiesTested++;
        sumBest += m.blindfoldBestPct;
        if (m.blindfoldBestPct > bestPct) bestPct = m.blindfoldBestPct;
      }
      sessions += Number(m.blindfoldSessions || 0);
      if (m.blindfoldQuizPassed) blindQuizCount++;
    });
    const avgBestPct = storiesTested ? Math.round(sumBest / storiesTested) : null;
    return { sessions, storiesTested, avgBestPct, bestPct, blindQuizCount };
  }

  function getMasteryAchievementTotals() {
    const map = state.storyMastery || {};
    let white = 0, orange = 0, diamond = 0;
    Object.values(map).forEach((m) => {
      if (!m) return;
      if (m.whiteStarAt) white++;
      if (m.orangeStarAt) orange++;
      if (m.diamondStarAt) diamond++;
    });
    return { white, orange, diamond, totalStars: white + orange + diamond };
  }

  function getStoryTimeBreakdown(storyId) {
    const map = (state.studyStats && state.studyStats.storyTime) || {};
    const rec = map[storyId] || {};
    const readingSec = Number(rec.readingSec || 0);
    const listeningSec = Number(rec.listeningSec || 0);
    const practiceSec = Number(rec.practiceSec || 0);
    const totalSec = Math.max(Number(rec.totalSec || 0), readingSec + listeningSec + practiceSec);
    return { totalSec, readingSec, listeningSec, practiceSec };
  }

  function getGlobalTimeBreakdown() {
    const map = (state.studyStats && state.studyStats.storyTime) || {};
    let readingSec = 0, listeningSec = 0, practiceSec = 0;
    Object.values(map).forEach((rec) => {
      if (!rec) return;
      readingSec += Number(rec.readingSec || 0);
      listeningSec += Number(rec.listeningSec || 0);
      practiceSec += Number(rec.practiceSec || 0);
    });
    return { readingSec, listeningSec, practiceSec, trackedTotal: readingSec + listeningSec + practiceSec };
  }

  function addStoryActivitySeconds(storyId, mode, deltaSec) {
    if (!storyId || !deltaSec || deltaSec <= 0) return;
    const validMode = (mode === "listening" || mode === "practice") ? mode : "reading";
    const field = `${validMode}Sec`;

    if (!state.studyStats) state.studyStats = { dailySeconds: {}, deviceDailySeconds: {}, storyTime: {}, deviceStoryTime: {}, totalSeconds: 0, sessions: [] };
    if (!state.studyStats.storyTime) state.studyStats.storyTime = {};
    if (!state.studyStats.deviceStoryTime) state.studyStats.deviceStoryTime = {};
    if (!state.studyStats.deviceStoryTime[storyId]) state.studyStats.deviceStoryTime[storyId] = {};
    if (!state.studyStats.deviceStoryTime[storyId][DEVICE_ID]) {
      state.studyStats.deviceStoryTime[storyId][DEVICE_ID] = { readingSec: 0, listeningSec: 0, practiceSec: 0 };
    }

    const devRec = state.studyStats.deviceStoryTime[storyId][DEVICE_ID];
    devRec[field] = Number(devRec[field] || 0) + deltaSec;

    let rSum = 0, lSum = 0, pSum = 0;
    Object.values(state.studyStats.deviceStoryTime[storyId]).forEach((d) => {
      if (!d) return;
      rSum += Number(d.readingSec || 0);
      lSum += Number(d.listeningSec || 0);
      pSum += Number(d.practiceSec || 0);
    });
    const prevAgg = state.studyStats.storyTime[storyId] || {};
    const readingSec = Math.max(Number(prevAgg.readingSec || 0), rSum);
    const listeningSec = Math.max(Number(prevAgg.listeningSec || 0), lSum);
    const practiceSec = Math.max(Number(prevAgg.practiceSec || 0), pSum);
    state.studyStats.storyTime[storyId] = {
      readingSec,
      listeningSec,
      practiceSec,
      totalSec: readingSec + listeningSec + practiceSec
    };
    saveMeta();
  }

  function recordBackTransTelemetry(sentCount, hintsUsed, avgHintPct, hardWordsList) {
    if (!state.btTelemetry) state.btTelemetry = { sessions: 0, totalSentences: 0, totalHintsUsed: 0, avgHintRatio: 0, hardWordHints: [] };
    const t = state.btTelemetry;
    const prevS = t.sessions || 0;
    t.sessions = prevS + 1;
    t.totalSentences = (t.totalSentences || 0) + Number(sentCount || 0);
    t.totalHintsUsed = (t.totalHintsUsed || 0) + Number(hintsUsed || 0);
    t.avgHintRatio = Math.round(((t.avgHintRatio || 0) * prevS + Number(avgHintPct || 0)) / t.sessions);
    if (Array.isArray(hardWordsList) && hardWordsList.length) {
      t.hardWordHints = Array.from(new Set([...hardWordsList, ...(t.hardWordHints || [])])).slice(0, 24);
    }
    commitMutation({ immediate: false, sync: true });
  }

  function getStateSummaryStats(stObj) {
    const st = stObj || state;
    const builtInIds = new Set(window.LeseBrueckeRegistry.getBuiltInStories().map((s) => s.id));
    const storySet = new Set(builtInIds);
    (st.customStories || []).forEach((s) => { if (s && s.id) storySet.add(s.id); });
    const unlockedVocab =
      Object.values(st.vocab || {}).filter((v) => v && v.solved).length +
      Object.keys(st.customVocab || {}).length;
    const totalSec = (st.studyStats && st.studyStats.totalSeconds) || 0;
    const sessionsCount = (st.studyStats && Array.isArray(st.studyStats.sessions)) ? st.studyStats.sessions.filter((s) => s && Number(s.durationSec || 0) >= MIN_SESSION_SECONDS).length : 0;
    const ankiReviews = (st.ankiStats && st.ankiStats.totalReviews) || 0;
    return {
      storiesCount: storySet.size,
      customStoriesCount: (st.customStories || []).length,
      completedCount: (st.completedStories || []).length,
      vocabCount: unlockedVocab,
      phrasesCount: (st.phrases || []).length,
      totalSec,
      totalMin: Math.round(totalSec / 60),
      sessionsCount,
      ankiReviews
    };
  }

  function buildPortableStateSnapshot(opts = {}) {
    const snap = JSON.parse(JSON.stringify(state));
    const CORE_IDS = new Set(["story-01", "story-02"]);
    const byId = new Map();

    (snap.customStories || []).forEach((s) => {
      if (s && s.id) byId.set(s.id, s);
    });

    if (window.LeseBrueckeRegistry && window.LeseBrueckeRegistry.getBuiltInStories) {
      window.LeseBrueckeRegistry.getBuiltInStories().forEach((s) => {
        if (s && s.id && !CORE_IDS.has(s.id) && !byId.has(s.id)) {
          byId.set(s.id, JSON.parse(JSON.stringify(s)));
        }
      });
    }

    snap.customStories = Array.from(byId.values());
    if (opts.includeCovers === false) {
      snap.customCovers = {};
    }
    return snap;
  }

  function exportJSON() {
    return JSON.stringify(buildPortableStateSnapshot({ includeCovers: true }), null, 2);
  }

  async function importJSON(jsonString, opts = {}) {
    if (metaWriteTimer) { clearTimeout(metaWriteTimer); metaWriteTimer = null; }
    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== "object" || !parsed.settings) {
      throw new Error("ملف النسخة الاحتياطية غير صالح.");
    }
    state = hydrate(parsed);
    if (state.studyStats && Array.isArray(state.studyStats.sessions)) {
      state.studyStats.sessions = state.studyStats.sessions.filter((s) => s && Number(s.durationSec || 0) >= MIN_SESSION_SECONDS);
    }
    state.lastUpdatedAt = (opts && opts.preserveTimestamp) ? opts.preserveTimestamp : Date.now();
    invalidateWordIndex();
    if (window.indexedDB) {
      try { await writeFullStateToMultiStoreIdb(state); } catch (e) {}
    }
    mirrorToLocalStorageSafe();
    return true;
  }

  return {
    DEFAULT_COVER_SVG,
    DEVICE_ID,
    ready,
    getState: () => state,
    getStorageUsageInfo,
    getDetailedStorageEstimate,
    runSelfDiagnostics,
    isCustomStory,
    isBuiltInStory,
    getAllStories,
    getStoryById,
    getAllVocabWithStory,
    getVocabProgress,
    recordVocabGuess,
    setVocabStatus,
    getCustomVocabForStory,
    findCustomVocabByToken,
    saveCustomVocab,
    deleteCustomVocab,
    getStoryQuizAnswers,
    saveQuizAnswer,
    clearStoryQuizAnswersForPractice,
    recordGrammarAttempt,
    markAnkiExported,
    resetAnkiExported,
    setStoryCompleted,
    toggleStoryCompleted,
    isStoryCompleted,
    setCustomCover,
    getStoryCover,
    addCustomStory,
    addCustomStoriesBatch,
    deleteCustomStory,
    updateCustomStoryCategory,
    markStoryOpened,
    isStoryOpened,
    getStoryPerformance,
    getSmartNextLesson,
    MIN_SESSION_SECONDS,
    saveStudySession,
    pruneShortStudySessions,
    deleteStudySession,
    clearAllStudySessions,
    getStudySessions,
    getPhrases,
    isPhraseSaved,
    savePhrase,
    deletePhrase,
    deletePhraseByDe,
    markPhrasesAnkiExported,
    getWriting,
    saveWriting,
    getAllWritings,
    setLastResume,
    getLastResume,
    getWeakItemsPool,
    getCrossStoryMatches,
    recordPomodoroCompleted,
    recordBlitzRun,
    getWordMemoryMetrics,
    reviewWordSrs,
    recordAnkiStudioSessionComplete,
    getDueMemoryWords,
    getMnemonic,
    saveMnemonic,
    recordStoryFriction,
    getStoryFluencyScore,
    getDailyQuestProgress,
    checkAndAwardDailyCrown,
    incrementDailyQuest,
    consumeStreakShieldForDate,
    isDateShieldProtected,
    recordDrillResult,
    recordAutopilotCompleted,
    recordSkillActivity,
    addStudySeconds,
    updateSettings,
    getStoryMastery,
    updateStoryMastery,
    recordBlindfoldResult,
    getBlindfoldGlobalStats,
    getMasteryAchievementTotals,
    getStoryTimeBreakdown,
    getGlobalTimeBreakdown,
    addStoryActivitySeconds,
    recordBackTransTelemetry,
    getStateSummaryStats,
    buildPortableStateSnapshot,
    exportJSON,
    importJSON
  };
})();
