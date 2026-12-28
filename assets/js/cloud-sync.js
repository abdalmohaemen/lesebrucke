/* LeseBrücke V12.2 Production-Grade Conflict-Free Cloud Sync Engine (GitHub Secret Gist over HTTPS)
   - Full Canonical Dual-FNV1a Hash Diff (detects EVERY edit: writings, mnemonics, covers, lastResume, vocab status, quests, drills)
   - Timestamp-Aware Unified Tombstones (re-imported stories survive; deleted items NEVER resurrect)
   - Story Conflict Resolution by `updatedAt` (never by string length)
   - Per-Device G-Counter Study Time (`deviceDailySeconds`: offline Phone + Laptop minutes ADD UP cleanly!)
   - In-Flight Dirty Race Guard (`syncDirtyDuringFlight` automatically triggers follow-up sync!)
   - Zero-Cache GitHub REST + raw_url & XSS-safe UI rendering */
window.LBCloudSync = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const AUTH_KEY = "lesebruecke_cloud_auth_v1" + _NS;
  const GIST_FILENAME = "lesebruecke-cloud-sync-v1.json";
  const GIST_DESC = "LeseBrücke Private Cloud Sync (Secret Backup)";
  const API_BASE = "https://api.github.com";
  const TOMBSTONE_BUCKETS = ["stories", "phrases", "customVocab", "sessions", "customCovers", "mnemonics", "completed"];
  const TOMBSTONE_MAX_AGE_MS = 180 * 86400000;

  let syncing = false;
  let pendingAutoPush = false;
  let syncDirtyDuringFlight = false;
  let consecutiveFollowUps = 0;
  let debounceTimer = null;
  let lastVisibilitySyncAt = 0;
  let lastCloudSummary = null;

  const esc = (str) => window.LBUtils.esc(str);

  function safeGistUrl(rawUrl) {
    const u = String(rawUrl || "").trim();
    return /^https:\/\/gist\.github\.com\/[A-Za-z0-9_.\-\/]+$/.test(u) ? u : "";
  }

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

  function getLocalPortableState(forceIncludeCovers = true) {
    flushLiveTimerSafe();
    return window.LBStorage.buildPortableStateSnapshot
      ? window.LBStorage.buildPortableStateSnapshot({ includeCovers: forceIncludeCovers })
      : JSON.parse(JSON.stringify(window.LBStorage.getState()));
  }

  function stripCoversForExcludedSync(stObj) {
    const copy = JSON.parse(JSON.stringify(stObj || {}));
    copy.customCovers = {};
    copy.coverUpdatedAt = {};
    if (copy.deletedItems && copy.deletedItems.customCovers) {
      copy.deletedItems.customCovers = {};
    }
    return copy;
  }

  function buildCloudPayloadFromState(stateObj, preservedRemoteCovers = null) {
    const copy = JSON.parse(JSON.stringify(stateObj));
    if (cfg.includeCovers === false) {
      if (preservedRemoteCovers) {
        copy.customCovers = preservedRemoteCovers.customCovers || {};
        copy.coverUpdatedAt = preservedRemoteCovers.coverUpdatedAt || {};
        if (preservedRemoteCovers.deletedCustomCovers) {
          if (!copy.deletedItems) copy.deletedItems = {};
          copy.deletedItems.customCovers = preservedRemoteCovers.deletedCustomCovers;
        }
      } else {
        copy.customCovers = {};
      }
    }
    const now = Date.now();
    copy.lastUpdatedAt = Math.max(Number(copy.lastUpdatedAt || 0), now);
    return {
      schema: "lesebruecke-cloud-v3",
      appVersion: "14.5.1",
      syncedAt: copy.lastUpdatedAt,
      uploadedAt: now,
      state: copy
    };
  }

  /* =========================================================
     1. FULL CANONICAL STATE HASH (Zero Blind Spots!)
     Recursively canonicalizes ALL keys (sorted alphabetically),
     ignoring ONLY volatile `lastUpdatedAt`, then computes a
     collision-resistant dual 32-bit FNV-1a hex digest.
     ========================================================= */
  function canonicalStringify(val, isRoot) {
    if (val === null || val === undefined) return "null";
    const t = typeof val;
    if (t === "number") return Number.isFinite(val) ? String(val) : "null";
    if (t === "boolean") return val ? "true" : "false";
    if (t === "string") return JSON.stringify(val);
    if (Array.isArray(val)) {
      let out = "[";
      for (let i = 0; i < val.length; i++) {
        if (i > 0) out += ",";
        out += canonicalStringify(val[i], false);
      }
      return out + "]";
    }
    const keys = Object.keys(val).sort();
    let out = "{";
    let first = true;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (isRoot && k === "lastUpdatedAt") continue; // Ignore volatile sync timestamp!
      if (val[k] === undefined) continue;
      if (!first) out += ",";
      first = false;
      out += JSON.stringify(k) + ":" + canonicalStringify(val[k], false);
    }
    return out + "}";
  }

  function computeCanonicalHash(stateObj) {
    const s = canonicalStringify(stateObj || {}, true);
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (c + i) & 0xffff;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return `${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}-${s.length}`;
  }

  /* =========================================================
     2. PRODUCTION CRDT-STYLE DEEP MERGE ENGINE
     - Unified timestamp-aware tombstones across ALL deletable collections
     - Re-imported stories survive old tombstones (updatedAt >= delTs)
     - Story edit conflicts resolved by updatedAt (not string length!)
     - Per-device offline study seconds ADD UP across Phone & Laptop!
     ========================================================= */
  function mergeTombstones(L, R) {
    const out = {};
    const cutoff = Date.now() - TOMBSTONE_MAX_AGE_MS;
    TOMBSTONE_BUCKETS.forEach((b) => {
      out[b] = {};
      const srcR = (R.deletedItems && R.deletedItems[b]) || {};
      const srcL = (L.deletedItems && L.deletedItems[b]) || {};
      Object.entries(srcR).forEach(([k, ts]) => {
        const n = Number(ts || 0);
        if (n > cutoff) out[b][k] = n;
      });
      Object.entries(srcL).forEach(([k, ts]) => {
        const n = Number(ts || 0);
        if (n > cutoff) out[b][k] = Math.max(out[b][k] || 0, n);
      });
    });
    // Absorb legacy deletedStoryIds from older clients
    [R.deletedStoryIds, L.deletedStoryIds].forEach((src) => {
      if (!src || typeof src !== "object") return;
      Object.entries(src).forEach(([sid, ts]) => {
        const n = Number(ts || 0);
        if (n > cutoff) out.stories[sid] = Math.max(out.stories[sid] || 0, n);
      });
    });
    return out;
  }

  function mergeStates(localRaw, remoteRaw) {
    const L = JSON.parse(JSON.stringify(localRaw || {}));
    const R = JSON.parse(JSON.stringify(remoteRaw || {}));

    // 1. Merge unified tombstones (all 6 deletable buckets)
    const tombstones = mergeTombstones(L, R);

    // 2. Merge customStories by ID using `updatedAt` + timestamp-aware tombstone check!
    const storyMap = new Map();
    const considerStory = (s, isLocal) => {
      if (!s || !s.id) return;
      const existing = storyMap.get(s.id);
      if (!existing) {
        storyMap.set(s.id, s);
        return;
      }
      const newTs = Number(s.updatedAt || 0);
      const oldTs = Number(existing.updatedAt || 0);
      if (newTs > oldTs || (newTs === oldTs && isLocal)) {
        storyMap.set(s.id, s);
      }
    };
    (R.customStories || []).forEach((s) => considerStory(s, false));
    (L.customStories || []).forEach((s) => considerStory(s, true));

    // Delete ONLY if tombstone is strictly NEWER than the story's updatedAt!
    // (If user re-imported story-03 later, story.updatedAt > delTs -> survives cleanly!)
    Object.entries(tombstones.stories).forEach(([sid, delTs]) => {
      const st = storyMap.get(sid);
      if (!st) return;
      const storyTs = Number(st.updatedAt || 0);
      if (delTs > storyTs) {
        storyMap.delete(sid);
      } else {
        // Re-import won -> prune obsolete older tombstone!
        delete tombstones.stories[sid];
      }
    });
    const mergedStories = Array.from(storyMap.values()).sort((a, b) => (a.order || 999) - (b.order || 999));

    // 3. Merge customCovers (timestamp-aware + tombstone-aware!)
    const mergedCovers = {};
    const mergedCoverAt = {};
    const allCoverIds = new Set([...Object.keys(R.customCovers || {}), ...Object.keys(L.customCovers || {})]);
    allCoverIds.forEach((sid) => {
      const lAt = Number((L.coverUpdatedAt && L.coverUpdatedAt[sid]) || 0);
      const rAt = Number((R.coverUpdatedAt && R.coverUpdatedAt[sid]) || 0);
      const hasL = !!(L.customCovers && L.customCovers[sid]);
      const hasR = !!(R.customCovers && R.customCovers[sid]);
      const pickVal = (hasL && (!hasR || lAt >= rAt)) ? L.customCovers[sid] : R.customCovers[sid];
      const pickAt = (hasL && (!hasR || lAt >= rAt)) ? lAt : rAt;
      const delTs = Number(tombstones.customCovers[sid] || 0);
      if (delTs > pickAt) return; // Stays deleted!
      mergedCovers[sid] = pickVal;
      if (pickAt > 0) mergedCoverAt[sid] = pickAt;
      if (delTs > 0) delete tombstones.customCovers[sid];
    });

    // 4. Merge completedStories (timestamp & tombstone aware!) & openedStories
    const deletedActiveStories = new Set(Object.keys(tombstones.stories).filter((sid) => !storyMap.has(sid)));
    const mergedCompletedAt = {};
    const allCompIds = new Set([
      ...(R.completedStories || []),
      ...(L.completedStories || []),
      ...Object.keys(R.completedAt || {}),
      ...Object.keys(L.completedAt || {})
    ]);
    const mergedCompleted = [];
    allCompIds.forEach((sid) => {
      if (deletedActiveStories.has(sid)) return;
      const inL = (L.completedStories || []).includes(sid);
      const inR = (R.completedStories || []).includes(sid);
      if (!inL && !inR) return;
      const compTs = Math.max(Number((L.completedAt && L.completedAt[sid]) || 0), Number((R.completedAt && R.completedAt[sid]) || 0));
      const delTs = Number(tombstones.completed[sid] || 0);
      if (delTs > compTs) return; // Explicitly un-completed!
      mergedCompleted.push(sid);
      if (compTs > 0) mergedCompletedAt[sid] = compTs;
      if (delTs > 0) delete tombstones.completed[sid];
    });
    const mergedOpened = Array.from(new Set([...(R.openedStories || []), ...(L.openedStories || [])]))
      .filter((sid) => !deletedActiveStories.has(sid));

    // 5. Merge vocab (per uid: keep solved=true, newer updatedAt for status, max mistakes)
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

    // 6. Merge customVocab (timestamp-aware + tombstone-aware -> ZERO resurrection!)
    const mergedCustomVocab = {};
    const allCvUids = new Set([...Object.keys(R.customVocab || {}), ...Object.keys(L.customVocab || {})]);
    allCvUids.forEach((uid) => {
      const lv = L.customVocab && L.customVocab[uid];
      const rv = R.customVocab && R.customVocab[uid];
      const pick = (lv && (!rv || (lv.updatedAt || 0) >= (rv.updatedAt || 0))) ? lv : rv;
      if (!pick) return;
      const itemTs = Number(pick.updatedAt || 0);
      const delTs = Number(tombstones.customVocab[uid] || 0);
      if (delTs > itemTs) return; // Deleted!
      mergedCustomVocab[uid] = pick;
      if (delTs > 0) delete tombstones.customVocab[uid];
    });

    // 7. Merge SRS (per uid: newer lastReviewAt wins!)
    const mergedSrs = Object.assign({}, R.srs || {});
    Object.entries(L.srs || {}).forEach(([uid, ls]) => {
      const rs = mergedSrs[uid];
      if (!rs || (ls.lastReviewAt || 0) >= (rs.lastReviewAt || 0)) mergedSrs[uid] = ls;
    });

    // 8. Merge Phrases (tombstone-aware by id & normalized German text -> ZERO resurrection!)
    const phraseByDe = new Map();
    const considerPhrase = (p) => {
      if (!p || !p.de) return;
      const normDeKey = "de::" + p.de.trim().toLowerCase();
      const itemTs = Number(p.updatedAt || p.createdAt || 0);
      const delTs = Math.max(
        Number(tombstones.phrases[p.id] || 0),
        Number(tombstones.phrases[normDeKey] || 0)
      );
      if (delTs > itemTs) return; // Explicitly deleted!
      const key = p.de.trim().toLowerCase();
      const prev = phraseByDe.get(key);
      if (!prev || itemTs >= Number(prev.updatedAt || prev.createdAt || 0)) {
        phraseByDe.set(key, p);
      }
      if (delTs > 0) {
        delete tombstones.phrases[p.id];
        delete tombstones.phrases[normDeKey];
      }
    };
    (R.phrases || []).forEach(considerPhrase);
    (L.phrases || []).forEach(considerPhrase);
    const mergedPhrases = Array.from(phraseByDe.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // 9. Merge Writings, Mnemonics (tombstone-aware!), StoryFriction
    const mergedWritings = Object.assign({}, R.writings || {});
    Object.entries(L.writings || {}).forEach(([sid, lw]) => {
      const rw = mergedWritings[sid];
      if (!rw || (lw.updatedAt || 0) >= (rw.updatedAt || 0)) mergedWritings[sid] = lw;
    });

    const mergedMnemonics = {};
    const mergedMnemAt = {};
    const allMnemUids = new Set([...Object.keys(R.mnemonics || {}), ...Object.keys(L.mnemonics || {})]);
    allMnemUids.forEach((uid) => {
      const lAt = Number((L.mnemonicUpdatedAt && L.mnemonicUpdatedAt[uid]) || 0);
      const rAt = Number((R.mnemonicUpdatedAt && R.mnemonicUpdatedAt[uid]) || 0);
      const hasL = !!(L.mnemonics && L.mnemonics[uid]);
      const hasR = !!(R.mnemonics && R.mnemonics[uid]);
      const pickVal = (hasL && (!hasR || lAt >= rAt)) ? L.mnemonics[uid] : R.mnemonics[uid];
      const pickAt = (hasL && (!hasR || lAt >= rAt)) ? lAt : rAt;
      const delTs = Number(tombstones.mnemonics[uid] || 0);
      if (delTs > pickAt) return; // Cleared!
      mergedMnemonics[uid] = pickVal;
      if (pickAt > 0) mergedMnemAt[uid] = pickAt;
      if (delTs > 0) delete tombstones.mnemonics[uid];
    });

    const mergedFriction = Object.assign({}, R.storyFriction || {});
    Object.entries(L.storyFriction || {}).forEach(([sid, lf]) => {
      const rf = mergedFriction[sid];
      if (!rf) { mergedFriction[sid] = lf; return; }
      mergedFriction[sid] = {
        secondaryWords: Array.from(new Set([...(rf.secondaryWords || []), ...(lf.secondaryWords || [])])),
        manualLookups: Math.max(rf.manualLookups || 0, lf.manualLookups || 0)
      };
    });

    // 10. Merge QuizAnswers (respects quizResetAt & answeredAt!), GrammarLoggedKeys & GrammarStats
    const mergedQuizResetAt = {};
    const allQuizStoryIds = new Set([
      ...Object.keys(R.quizAnswers || {}),
      ...Object.keys(L.quizAnswers || {}),
      ...Object.keys(R.quizResetAt || {}),
      ...Object.keys(L.quizResetAt || {})
    ]);
    const mergedQuiz = {};
    allQuizStoryIds.forEach((sid) => {
      if (deletedActiveStories.has(sid)) return;
      const resetTs = Math.max(Number((R.quizResetAt && R.quizResetAt[sid]) || 0), Number((L.quizResetAt && L.quizResetAt[sid]) || 0));
      if (resetTs > 0) mergedQuizResetAt[sid] = resetTs;

      const rMap = (R.quizAnswers && R.quizAnswers[sid]) || {};
      const lMap = (L.quizAnswers && L.quizAnswers[sid]) || {};
      const allKeys = new Set([...Object.keys(rMap), ...Object.keys(lMap)]);
      const outMap = {};
      allKeys.forEach((qk) => {
        const lv = lMap[qk];
        const rv = rMap[qk];
        const pick = (lv && (!rv || Number(lv.answeredAt || 0) >= Number(rv.answeredAt || 0))) ? lv : rv;
        if (!pick) return;
        const ansTs = Number(pick.answeredAt || 0);
        if (resetTs > ansTs) return; // Cleared for practice after this answer was logged!
        outMap[qk] = pick;
      });
      if (Object.keys(outMap).length > 0) mergedQuiz[sid] = outMap;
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

    // 11. Merge StudyStats via Per-Device G-Counter (`deviceDailySeconds`)!
    // Phone 20m offline + Laptop 15m offline on same day = 35m (100% idempotent, never loses time!)
    const lSt = L.studyStats || { dailySeconds: {}, deviceDailySeconds: {}, totalSeconds: 0, sessions: [] };
    const rSt = R.studyStats || { dailySeconds: {}, deviceDailySeconds: {}, totalSeconds: 0, sessions: [] };
    const mergedDeviceDaily = {};
    const allDays = new Set([
      ...Object.keys(rSt.dailySeconds || {}),
      ...Object.keys(lSt.dailySeconds || {}),
      ...Object.keys(rSt.deviceDailySeconds || {}),
      ...Object.keys(lSt.deviceDailySeconds || {})
    ]);
    const mergedDaily = {};

    allDays.forEach((dk) => {
      const rDevs = (rSt.deviceDailySeconds && rSt.deviceDailySeconds[dk]) || {};
      const lDevs = (lSt.deviceDailySeconds && lSt.deviceDailySeconds[dk]) || {};
      const devIds = new Set([...Object.keys(rDevs), ...Object.keys(lDevs)]);
      if (devIds.size > 0) {
        mergedDeviceDaily[dk] = {};
        let sumDay = 0;
        devIds.forEach((did) => {
          const val = Math.max(Number(rDevs[did] || 0), Number(lDevs[did] || 0));
          mergedDeviceDaily[dk][did] = val;
          sumDay += val;
        });
        mergedDaily[dk] = Math.max(sumDay, Number((rSt.dailySeconds || {})[dk] || 0), Number((lSt.dailySeconds || {})[dk] || 0));
      } else {
        mergedDaily[dk] = Math.max(Number((rSt.dailySeconds || {})[dk] || 0), Number((lSt.dailySeconds || {})[dk] || 0));
      }
    });

    const sumDailyAll = Object.values(mergedDaily).reduce((acc, v) => acc + Number(v || 0), 0);
    const mergedTotalSec = Math.max(sumDailyAll, Number(lSt.totalSeconds || 0), Number(rSt.totalSeconds || 0));

    // Merge per-story per-device reading/listening/practice G-Counters!
    const mergedDeviceStoryTime = {};
    const mergedStoryTime = {};
    const allTimedStories = new Set([
      ...Object.keys(rSt.storyTime || {}),
      ...Object.keys(lSt.storyTime || {}),
      ...Object.keys(rSt.deviceStoryTime || {}),
      ...Object.keys(lSt.deviceStoryTime || {})
    ]);
    allTimedStories.forEach((sid) => {
      const rDevs = (rSt.deviceStoryTime && rSt.deviceStoryTime[sid]) || {};
      const lDevs = (lSt.deviceStoryTime && lSt.deviceStoryTime[sid]) || {};
      const devIds = new Set([...Object.keys(rDevs), ...Object.keys(lDevs)]);
      let rSum = 0, lSum = 0, pSum = 0;
      if (devIds.size > 0) {
        mergedDeviceStoryTime[sid] = {};
        devIds.forEach((did) => {
          const rd = rDevs[did] || {};
          const ld = lDevs[did] || {};
          const rec = {
            readingSec: Math.max(Number(rd.readingSec || 0), Number(ld.readingSec || 0)),
            listeningSec: Math.max(Number(rd.listeningSec || 0), Number(ld.listeningSec || 0)),
            practiceSec: Math.max(Number(rd.practiceSec || 0), Number(ld.practiceSec || 0))
          };
          mergedDeviceStoryTime[sid][did] = rec;
          rSum += rec.readingSec;
          lSum += rec.listeningSec;
          pSum += rec.practiceSec;
        });
      }
      const rAgg = (rSt.storyTime && rSt.storyTime[sid]) || {};
      const lAgg = (lSt.storyTime && lSt.storyTime[sid]) || {};
      const readingSec = Math.max(rSum, Number(rAgg.readingSec || 0), Number(lAgg.readingSec || 0));
      const listeningSec = Math.max(lSum, Number(rAgg.listeningSec || 0), Number(lAgg.listeningSec || 0));
      const practiceSec = Math.max(pSum, Number(rAgg.practiceSec || 0), Number(lAgg.practiceSec || 0));
      mergedStoryTime[sid] = { readingSec, listeningSec, practiceSec, totalSec: readingSec + listeningSec + practiceSec };
    });

    // Merge 3-Tier storyMastery (monotonic OR for completed flags & stars!)
    const mergedStoryMastery = {};
    const allMastIds = new Set([...Object.keys(R.storyMastery || {}), ...Object.keys(L.storyMastery || {})]);
    allMastIds.forEach((sid) => {
      if (deletedActiveStories.has(sid)) return;
      const lm = (L.storyMastery && L.storyMastery[sid]) || {};
      const rm = (R.storyMastery && R.storyMastery[sid]) || {};
      const lHint = typeof lm.backTransHintRatio === "number" ? lm.backTransHintRatio : null;
      const rHint = typeof rm.backTransHintRatio === "number" ? rm.backTransHintRatio : null;
      const bestHint = (lHint !== null && rHint !== null) ? Math.min(lHint, rHint) : (lHint !== null ? lHint : rHint);
      const lBf = typeof lm.blindfoldBestPct === "number" ? lm.blindfoldBestPct : null;
      const rBf = typeof rm.blindfoldBestPct === "number" ? rm.blindfoldBestPct : null;
      const bestBf = (lBf !== null && rBf !== null) ? Math.max(lBf, rBf) : (lBf !== null ? lBf : rBf);
      const lBfSess = Number(lm.blindfoldSessions || 0);
      const rBfSess = Number(rm.blindfoldSessions || 0);
      const minPos = (a, b) => (a && b) ? Math.min(a, b) : (a || b || 0);
      mergedStoryMastery[sid] = {
        clozeGeneral: !!(lm.clozeGeneral || rm.clozeGeneral),
        clozeArticles: !!(lm.clozeArticles || rm.clozeArticles),
        clozePreps: !!(lm.clozePreps || rm.clozePreps),
        clozePrimary: !!(lm.clozePrimary || rm.clozePrimary),
        dictationPassed: !!(lm.dictationPassed || rm.dictationPassed),
        dictationBestPct: Math.max(Number(lm.dictationBestPct || 0), Number(rm.dictationBestPct || 0)),
        backTransPassed: !!(lm.backTransPassed || rm.backTransPassed),
        backTransHintRatio: bestHint,
        blindfoldBestPct: bestBf,
        blindfoldSessions: Math.max(lBfSess, rBfSess),
        blindfoldLastPeekedCount: lBfSess >= rBfSess ? Number(lm.blindfoldLastPeekedCount || 0) : Number(rm.blindfoldLastPeekedCount || 0),
        blindfoldQuizPassed: !!(lm.blindfoldQuizPassed || rm.blindfoldQuizPassed),
        whiteStarAt: minPos(Number(lm.whiteStarAt || 0), Number(rm.whiteStarAt || 0)),
        orangeStarAt: minPos(Number(lm.orangeStarAt || 0), Number(rm.orangeStarAt || 0)),
        diamondStarAt: minPos(Number(lm.diamondStarAt || 0), Number(rm.diamondStarAt || 0)),
        updatedAt: Math.max(Number(lm.updatedAt || 0), Number(rm.updatedAt || 0))
      };
    });

    const lBt = L.btTelemetry || {};
    const rBt = R.btTelemetry || {};
    const mergedBtTelemetry = {
      sessions: Math.max(Number(lBt.sessions || 0), Number(rBt.sessions || 0)),
      totalSentences: Math.max(Number(lBt.totalSentences || 0), Number(rBt.totalSentences || 0)),
      totalHintsUsed: Math.max(Number(lBt.totalHintsUsed || 0), Number(rBt.totalHintsUsed || 0)),
      avgHintRatio: Number(lBt.sessions || 0) >= Number(rBt.sessions || 0) ? Number(lBt.avgHintRatio || 0) : Number(rBt.avgHintRatio || 0),
      hardWordHints: Array.from(new Set([...(lBt.hardWordHints || []), ...(rBt.hardWordHints || [])])).slice(0, 24)
    };

    // Union saved sessions by ID, respecting session deletion tombstones -> ZERO resurrection!
    const sessMap = new Map();
    const considerSession = (s) => {
      if (!s || !s.id) return;
      if (Number(s.durationSec || 0) < (window.LBStorage.MIN_SESSION_SECONDS || 240)) return; // V14.5.1: Ignore <4m micro-sessions!
      const delTs = Number(tombstones.sessions[s.id] || 0);
      if (delTs > Number(s.endTs || s.startTs || 0)) return; // Deleted!
      sessMap.set(s.id, s);
    };
    (rSt.sessions || []).forEach(considerSession);
    (lSt.sessions || []).forEach(considerSession);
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

    // 13. Settings & lastResume: newest timestamp wins (if both 0, prefer remote on fresh device)
    const lSetAt = Number(L.settingsUpdatedAt || 0);
    const rSetAt = Number(R.settingsUpdatedAt || 0);
    const useLocalSettings = lSetAt > rSetAt || (lSetAt === rSetAt && lSetAt > 0);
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
      completedAt: mergedCompletedAt,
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
      mnemonicUpdatedAt: mergedMnemAt,
      storyFriction: mergedFriction,
      dailyQuests: mergedQuests,
      streakShields: mergedShields,
      skillActivity: mergedSkill,
      drillRecords: mergedDrills,
      quizAnswers: mergedQuiz,
      quizResetAt: mergedQuizResetAt,
      grammarLoggedKeys: mergedGKeys,
      grammarStats: mergedGStats,
      studyStats: {
        dailySeconds: mergedDaily,
        deviceDailySeconds: mergedDeviceDaily,
        storyTime: mergedStoryTime,
        deviceStoryTime: mergedDeviceStoryTime,
        totalSeconds: mergedTotalSec,
        sessions: mergedSessions
      },
      storyMastery: mergedStoryMastery,
      btTelemetry: mergedBtTelemetry,
      deletedStoryIds: tombstones.stories,
      deletedItems: tombstones,
      customCovers: mergedCovers,
      coverUpdatedAt: mergedCoverAt,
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

    const listRes = await ghFetch(`${API_BASE}/gists?per_page=100`);
    const gists = await listRes.json();
    const matching = Array.isArray(gists)
      ? gists.filter((g) => g && g.files && g.files[GIST_FILENAME])
      : [];

    matching.sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime());

    let targetId = cfg.gistId;
    if (targetId && !matching.some((g) => g.id === targetId)) {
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

  async function pushStateToGist(stateObj, existingGistId, preservedRemoteCovers = null) {
    const payload = buildCloudPayloadFromState(stateObj, preservedRemoteCovers);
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
    if (!syncDirtyDuringFlight) pendingAutoPush = false;
    saveConfig();

    const stats = window.LBStorage.getStateSummaryStats(payload.state);
    lastCloudSummary = Object.assign({}, stats, {
      syncedAt: payload.syncedAt,
      gistUrl: safeGistUrl((saved && saved.html_url) || (cfg.gistId ? `https://gist.github.com/${cfg.gistId}` : "")),
      duplicateGists: 0
    });

    return { action: "push", bytes: contentStr.length, gistId: cfg.gistId, stats };
  }

  async function applyStateLocally(incomingState, preserveTs, preservedLocalCovers = null) {
    const toApply = JSON.parse(JSON.stringify(incomingState));
    const finalTs = Number(preserveTs || toApply.lastUpdatedAt || Date.now());
    toApply.lastUpdatedAt = finalTs;

    // P0 Guard: When user disabled syncing custom covers, NEVER wipe this device's local customCovers!
    if (cfg.includeCovers === false && preservedLocalCovers) {
      toApply.customCovers = preservedLocalCovers.customCovers || {};
      toApply.coverUpdatedAt = preservedLocalCovers.coverUpdatedAt || {};
      if (preservedLocalCovers.deletedCustomCovers) {
        if (!toApply.deletedItems) toApply.deletedItems = {};
        toApply.deletedItems.customCovers = preservedLocalCovers.deletedCustomCovers;
      }
    }

    await window.LBStorage.importJSON(JSON.stringify(toApply), { preserveTimestamp: finalTs });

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
    if (window.LBUtils) window.LBUtils.emit("data:synced", { timestamp: finalTs });
  }

  /**
   * Instant Conflict-Free Cloud Sync with In-Flight Dirty Race Guard
   * direction: "smart" (Full-Hash Deep Merge) | "force_push" | "force_pull"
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

    if (syncing) {
      // Never silently drop edits that arrive while a sync is in-flight!
      syncDirtyDuringFlight = true;
      pendingAutoPush = true;
      return { ok: false, reason: "busy_queued" };
    }

    syncing = true;
    syncDirtyDuringFlight = false;
    cfg.lastError = "";
    updateAllCloudUI();

    try {
      if (window.LBStorage && window.LBStorage.ready) await window.LBStorage.ready();

      const localFullState = getLocalPortableState(true);
      const preservedLocalCovers = {
        customCovers: JSON.parse(JSON.stringify(localFullState.customCovers || {})),
        coverUpdatedAt: JSON.parse(JSON.stringify(localFullState.coverUpdatedAt || {})),
        deletedCustomCovers: JSON.parse(JSON.stringify((localFullState.deletedItems && localFullState.deletedItems.customCovers) || {}))
      };
      const localForSync = cfg.includeCovers === false ? stripCoversForExcludedSync(localFullState) : localFullState;

      const { gistObj, duplicateCount } = await verifyUserAndAutoDiscoverGist();
      const remotePayload = gistObj ? await readPayloadFromGistObject(gistObj) : null;

      if (remotePayload && remotePayload.state) {
        lastCloudSummary = Object.assign({}, window.LBStorage.getStateSummaryStats(remotePayload.state), {
          syncedAt: remotePayload.syncedAt || remotePayload.state.lastUpdatedAt || 0,
          gistUrl: safeGistUrl((gistObj && gistObj.html_url) || (cfg.gistId ? `https://gist.github.com/${cfg.gistId}` : "")),
          duplicateGists: duplicateCount
        });
      }

      if (direction === "force_push") {
        const res = await pushStateToGist(localForSync, cfg.gistId);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`⬆️ تم رفع نسختك للسحابة (${res.stats.storiesCount} قصص • ${res.stats.vocabCount} كلمة • ${res.stats.totalMin} د) ✓`);
        }
        return { ok: true, action: "push", stats: res.stats };
      }

      if (direction === "force_pull") {
        if (!remotePayload || !remotePayload.state) throw new Error("لا توجد بيانات محفوظة على السحابة لسحبها بعد.");
        await applyStateLocally(remotePayload.state, remotePayload.syncedAt, preservedLocalCovers);
        cfg.lastSyncAt = Date.now();
        cfg.lastSyncDir = "pull";
        cfg.lastError = "";
        if (!syncDirtyDuringFlight) pendingAutoPush = false;
        saveConfig();
        const st = window.LBStorage.getStateSummaryStats();
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`⬇️ تم سحب نسخة السحابة (${st.storiesCount} قصص • ${st.vocabCount} كلمة • ${st.totalMin} د) ✓`);
        }
        return { ok: true, action: "pull", stats: st };
      }

      // SMART FULL-HASH CONFLICT-FREE DEEP MERGE
      if (!remotePayload || !remotePayload.state) {
        const res = await pushStateToGist(localForSync, cfg.gistId);
        if (!silent) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`☁️ تم إنشاء Secret Gist خاص ورفع بياناتك (${res.stats.storiesCount} قصص • ${res.stats.vocabCount} كلمة • ${res.stats.totalMin} د) ✓`);
        }
        return { ok: true, action: "push", stats: res.stats };
      }

      const remoteForSync = cfg.includeCovers === false ? stripCoversForExcludedSync(remotePayload.state) : remotePayload.state;
      const merged = mergeStates(localForSync, remoteForSync);
      const localHash = computeCanonicalHash(localForSync);
      const remoteHash = computeCanonicalHash(remoteForSync);
      const mergedHash = computeCanonicalHash(merged);

      const needLocalApply = mergedHash !== localHash;
      const needRemotePush = mergedHash !== remoteHash || pendingAutoPush;

      if (needLocalApply) {
        await applyStateLocally(merged, merged.lastUpdatedAt, preservedLocalCovers);
      }

      if (needRemotePush) {
        const preservedRemoteCovers = (cfg.includeCovers === false && remotePayload && remotePayload.state)
          ? {
              customCovers: remotePayload.state.customCovers || {},
              coverUpdatedAt: remotePayload.state.coverUpdatedAt || {},
              deletedCustomCovers: (remotePayload.state.deletedItems && remotePayload.state.deletedItems.customCovers) || {}
            }
          : null;
        await pushStateToGist(merged, cfg.gistId, preservedRemoteCovers);
      } else {
        cfg.lastSyncAt = Date.now();
        cfg.lastSyncDir = needLocalApply ? "pull" : "up_to_date";
        cfg.lastError = "";
        if (!syncDirtyDuringFlight) pendingAutoPush = false;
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
      // If user edited anything WHILE this sync was in-flight, flush it automatically right away!
      if (syncDirtyDuringFlight && navigator.onLine && isConfigured() && consecutiveFollowUps < 3) {
        consecutiveFollowUps++;
        setTimeout(() => syncNow({ silent: true, direction: "smart" }), 500);
      } else {
        consecutiveFollowUps = 0;
      }
    }
  }

  function notifyDataChanged() {
    if (!isConfigured() || !cfg.autoSync || !cfg.syncOnSession) return;
    pendingAutoPush = true;
    if (syncing) {
      syncDirtyDuringFlight = true;
      updateAllCloudUI();
      return;
    }
    if (!navigator.onLine) {
      updateAllCloudUI();
      return;
    }
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (!navigator.onLine) return;
      if (syncing) {
        syncDirtyDuringFlight = true;
        return;
      }
      syncNow({ silent: true, direction: "smart" });
    }, 2500);
  }

  function notifyTimerTick() {
    if (!isConfigured() || !cfg.autoSync || !navigator.onLine) return;
    if (syncing) {
      syncDirtyDuringFlight = true;
      return;
    }
    syncNow({ silent: true, direction: "smart" });
  }

  function renderCloudInspectorBoxes() {
    const box = document.getElementById("cloudInspectorGrid");
    if (!box) return;
    const localSt = window.LBStorage.getStateSummaryStats ? window.LBStorage.getStateSummaryStats() : null;
    if (!localSt) return;

    const cleanUrl = lastCloudSummary ? safeGistUrl(lastCloudSummary.gistUrl) : "";
    const remoteHtml = lastCloudSummary
      ? `
        <div class="diag-cell" style="border-color:var(--info-border);">
          <small>☁️ على السحابة (GitHub Gist)</small>
          <strong class="ltr-isolate num-tab">${lastCloudSummary.storiesCount} قصص • ${lastCloudSummary.vocabCount} كلمة • ${lastCloudSummary.totalMin} د</strong>
          <div style="font-size:10.8px; color:var(--text-muted); margin-top:3px;">
            ${cleanUrl ? `<a href="${esc(cleanUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--info); text-decoration:underline;">عرض الملف السري على GitHub ↗</a>` : ""}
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

  function openCloudModal(replaceFromOverlayName = null) {
    populateModalFields();
    const modal = document.getElementById("cloudSyncModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) {
        if (replaceFromOverlayName) window.LBHistory.replaceOverlay(replaceFromOverlayName, "cloudSyncModal");
        else window.LBHistory.pushOverlay("cloudSyncModal");
      }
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
    syncDirtyDuringFlight = false;
    lastCloudSummary = null;
    try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
    populateModalFields();
    window.LBApp.showToast("تم فصل المزامنة السحابية وحذف التوكن من هذا الجهاز.");
  }

  function init() {
    const hdrBtn = document.getElementById("headerCloudSyncBtn");
    if (hdrBtn) hdrBtn.addEventListener("click", () => openCloudModal(null));

    const panelSyncBtn = document.getElementById("cloudSyncNowBtn");
    if (panelSyncBtn) panelSyncBtn.addEventListener("click", () => syncNow({ silent: false, direction: "smart" }));

    const panelCfgBtn = document.getElementById("cloudOpenConfigBtn");
    if (panelCfgBtn) panelCfgBtn.addEventListener("click", () => openCloudModal(null));

    // Clean atomic overlay transition from Settings -> Cloud Modal (zero setTimeout hack!)
    const settingsCloudBtn = document.getElementById("settingsOpenCloudBtn");
    if (settingsCloudBtn) {
      settingsCloudBtn.addEventListener("click", () => {
        const settingsModal = document.getElementById("settingsModal");
        if (settingsModal) settingsModal.classList.remove("open");
        openCloudModal("settings");
      });
    }

    const modal = document.getElementById("cloudSyncModal");
    if (modal) {
      window.LBUtils.wireModal("cloudSyncModal", { closeBtnId: "closeCloudModalBtn", onClose: closeCloudModal });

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

    window.addEventListener("online", () => {
      updateAllCloudUI();
      if (isConfigured() && cfg.autoSync) {
        setTimeout(() => syncNow({ silent: true, direction: "smart" }), 1200);
      }
    });
    window.addEventListener("offline", updateAllCloudUI);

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
    computeCanonicalHash,
    openCloudModal,
    closeCloudModal,
    updateAllCloudUI,
    isConfigured
  };
})();
