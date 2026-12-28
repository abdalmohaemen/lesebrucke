/* LeseBrücke V14.5.1 Detailed Professional AI Pedagogical Sync Engine */
window.LBAiSync = (function () {
  function fmtMins(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }

  function fmtClock24(ts) {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function countWordsInStory(story) {
    const txt = (story.paragraphs || []).map((p) => p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1")).join(" ");
    return (txt.trim().match(/\S+/g) || []).length;
  }

  function generateDetailedFootprint() {
    const state = window.LBStorage.getState();
    const stories = window.LBStorage.getAllStories();
    const allVocab = window.LBStorage.getAllVocabWithStory();
    const categories = window.LeseBrueckeRegistry.getCategories();
    const stats = state.studyStats || { dailySeconds: {}, totalSeconds: 0, sessions: [] };
    const sessions = window.LBStorage.getStudySessions();

    const perfs = stories.map((s) => ({ story: s, perf: window.LBStorage.getStoryPerformance(s), words: countWordsInStory(s) }));
    const completed = perfs.filter((x) => x.perf.isDone);
    const inProgress = perfs.filter((x) => !x.perf.isDone && x.perf.isOpened);
    const unopened = perfs.filter((x) => !x.perf.isDone && !x.perf.isOpened);
    const totalWordsRead = completed.reduce((sum, x) => sum + x.words, 0);

    // Average error rate across touched stories
    const touchedWithAttempts = perfs.filter((x) => x.perf.totalAttempts > 0);
    const avgErr = touchedWithAttempts.length
      ? Math.round(touchedWithAttempts.reduce((s, x) => s + x.perf.errorRate, 0) / touchedWithAttempts.length)
      : 0;

    // Shelf category coverage matrix
    const catMatrix = categories.map((cat) => {
      const list = perfs.filter((x) => (x.story.category || "daily") === cat.id);
      const doneCnt = list.filter((x) => x.perf.isDone).length;
      return `${cat.id}: ${list.length} total (${doneCnt} done)${list.length === 0 ? " [EMPTY]" : ""}`;
    });

    // Story-by-story diagnostics (Token-Budgeted: Top 5 highest-error + Latest 8 active/recent stories!)
    const pickedDiag = [];
    const pickedIds = new Set();
    const pushDiag = (entry) => {
      if (!entry || pickedIds.has(entry.story.id)) return;
      pickedIds.add(entry.story.id);
      pickedDiag.push(entry);
    };

    perfs
      .filter((x) => x.perf.totalErrors > 0)
      .sort((a, b) => b.perf.errorRate - a.perf.errorRate)
      .slice(0, 5)
      .forEach(pushDiag);

    perfs.slice(-8).reverse().forEach(pushDiag);

    const storyDiagLines = pickedDiag.map(({ story, perf, words }) => {
      const stTag = perf.isDone ? "DONE" : (perf.isOpened ? "IN_PROGRESS" : "UNOPENED");
      const fl = window.LBStorage.getStoryFluencyScore ? window.LBStorage.getStoryFluencyScore(story) : null;
      const flStr = fl && fl.hasActivity ? ` | RealFluency98: ${fl.pct}%` : "";
      const mast = window.LBStorage.getStoryMastery ? window.LBStorage.getStoryMastery(story.id) : null;
      const starTags = [];
      if (mast && mast.whiteStarAt) starTags.push("WHITE_STAR");
      if (mast && mast.orangeStarAt) starTags.push("ORANGE_STAR");
      if (mast && mast.diamondStarAt) starTags.push("DIAMOND_STAR");
      const starStr = starTags.length ? ` | Stars: [${starTags.join("+")}]` : "";
      const bfStr = (mast && typeof mast.blindfoldBestPct === "number") ? ` | BlindEar: ${mast.blindfoldBestPct}%${mast.blindfoldQuizPassed ? "+BLIND_QUIZ_OK" : ""}` : "";
      const stTime = window.LBStorage.getStoryTimeBreakdown ? window.LBStorage.getStoryTimeBreakdown(story.id) : null;
      const timeStr = (stTime && stTime.totalSec >= 10)
        ? ` | Time: ${fmtMins(stTime.totalSec)} (Read:${fmtMins(stTime.readingSec)}/Listen:${fmtMins(stTime.listeningSec)}/Practice:${fmtMins(stTime.practiceSec)})`
        : "";
      return `  - ${story.id} | "${story.titleDe}" | Level: ${story.level} | Cat: ${story.category || "daily"} | ~${words}w | Status: ${stTag} | Vocab: ${perf.vocabSolved}/${perf.vocabTotal} | Quiz: ${perf.quizRight}/${perf.quizTotal} | ErrorRate: ${perf.errorRate}%${flStr}${starStr}${bfStr}${timeStr}`;
    });
    const omittedCount = perfs.length - pickedDiag.length;
    if (omittedCount > 0) {
      storyDiagLines.push(`  - ... (+${omittedCount} additional stories summarized in aggregate metrics above)`);
    }

    // Vocabulary classification
    const priorityWeak = [];
    const customLookups = [];
    const newlyUnlocked = [];
    const mastered = [];

    allVocab.forEach((v) => {
      if (v.isCustom) {
        customLookups.push(`${v.wordDe} ("${v.meaningAr}")`);
        return;
      }
      const p = state.vocab[v.uid];
      if (!p || !p.solved) return;
      if (p.status === "mastered") mastered.push({ w: v.wordDe, ts: p.updatedAt || 0 });
      else if (p.status === "review" || (p.mistakes || 0) > 0) {
        priorityWeak.push({ w: v.wordDe, m: p.mistakes || 0, label: `${v.wordDe} [mistakes:${p.mistakes || 0}]` });
      } else {
        newlyUnlocked.push({ w: v.wordDe, ts: p.updatedAt || 0 });
      }
    });

    priorityWeak.sort((a, b) => b.m - a.m);
    mastered.sort((a, b) => b.ts - a.ts);
    newlyUnlocked.sort((a, b) => b.ts - a.ts);

    // Grammar diagnostics
    const grammarRows = Object.entries(state.grammarStats || {}).map(([tag, st]) => {
      const right = st.right || 0;
      const wrong = st.wrong || 0;
      const total = right + wrong;
      const pct = total ? Math.round((right / total) * 100) : 0;
      const tier = pct < 70 ? "[PRIORITY REMEDIATION]" : (pct < 88 ? "[REINFORCE]" : "[MASTERED]");
      return { tag, right, total, pct, line: `  - ${tag}: ${pct}% (${right}/${total}) ${tier}` };
    }).sort((a, b) => a.pct - b.pct);

    // Recent saved study sessions
    const phrases = window.LBStorage.getPhrases();
    const writingsObj = window.LBStorage.getAllWritings();
    const writingCount = Object.values(writingsObj).filter((w) => w && w.text && w.text.trim()).length;
    const blitzRuns = (state.blitzStats && state.blitzStats.runs) || 0;
    const drillRecs = state.drillRecords || { genderBest: 0, prepBest: 0 };
    const apDone = (state.autopilotStats && state.autopilotStats.completed) || 0;
    const ak = state.ankiStats || { totalReviews: 0, totalSessions: 0, hardCount: 0, mediumCount: 0, easyCount: 0, voiceReviews: 0, typeReviews: 0, mentalReviews: 0, fuzzyPassCount: 0, totalResponseMs: 0, recentHardWords: [] };
    const akTotal = ak.totalReviews || 0;
    const akAvgSec = akTotal > 0 ? ((ak.totalResponseMs || 0) / akTotal / 1000).toFixed(1) : "0.0";
    const akEasyPct = akTotal > 0 ? Math.round(((ak.easyCount || 0) / akTotal) * 100) : 0;
    const akMedPct = akTotal > 0 ? Math.round(((ak.mediumCount || 0) / akTotal) * 100) : 0;
    const akHardPct = akTotal > 0 ? Math.round(((ak.hardCount || 0) / akTotal) * 100) : 0;
    const hardWordsList = (ak.recentHardWords || []).slice(0, 20);

    const recentSessions = sessions.slice(0, 5).map((s) => {
      const titles = (s.stories || []).map((x) => x.titleDe).join(", ") || "General review";
      return `  - ${s.dateKey} (${fmtClock24(s.startTs)}-${fmtClock24(s.endTs)}, ${fmtMins(s.durationSec)}) | +${s.wordsCount || 0} words, ${s.quizzesCount || 0} quizzes | Stories: ${titles}${s.note ? ` | Note: ${s.note}` : ""}`;
    });

    const nextNum = String(stories.length + 1).padStart(2, "0");
    const difficultyHint = avgErr > 28
      ? "CALIBRATION: Learner error rate is elevated (>28%) -> Keep next batch lighter (A1+ -> A2, shorter 170-220w sentences, 7-8 primary words) to strictly uphold the 98% rule."
      : (avgErr > 12
        ? "CALIBRATION: Balanced friction -> Target smooth A2 -> A2+ bridge (200-260w, 8-9 primary words, clear syntax)."
        : "CALIBRATION: High mastery (<12% error) -> Safe to gently introduce A2+ -> B1 structures while keeping 98% comprehensibility.");

    return [
      "================================================================",
      "  LESEBRÜCKE V14.5.1 PRO — MASTER PEDAGOGICAL AI SYNC DOSSIER",
      "================================================================",
      "",
      "[1. LEARNER METADATA & STUDY VELOCITY]",
      `- Target Trajectory: A2 / A2+ -> B1 -> B2 (98% Comprehensible Input Methodology)`,
      `- Total Active Study Time: ${fmtMins(stats.totalSeconds || 0)} | Daily Goal: ${(state.settings && state.settings.dailyGoalMin) || 15}m | Active Days: ${Object.values(stats.dailySeconds || {}).filter((x) => x >= 10).length}`,
      `- 5-Axis Skill Balance: ${window.LBScience ? window.LBScience.computeFiveSkillAxes().map((a) => `${a.key}:${a.score}%`).join(" | ") : "N/A"}`,
      `- Memory Decay Radar: ${(() => { const d = window.LBStorage.getDueMemoryWords(); return `${d.due.length} due now / ${d.allTracked.length} tracked | Mnemonics: ${Object.keys(state.mnemonics || {}).length}`; })()}`,
      `- Phrasebook Chunks Saved: ${phrases.length} | Micro-Writings Completed: ${writingCount} | 3-Min Blitz: ${blitzRuns} | 2-Min Sprints Best (Gender:${drillRecs.genderBest||0}, Preps:${drillRecs.prepBest||0}) | Autopilot Sessions: ${apDone}`,
      `- Library Progress: ${completed.length} Completed | ${inProgress.length} In-Progress | ${unopened.length} Unopened (Total: ${stories.length})`,
      `- Reading Volume Completed: ~${totalWordsRead} German words | Mean Error Rate: ${avgErr}%`,
      `- ${difficultyHint}`,
      "",
            ...(() => {
        const totals = window.LBStorage.getMasteryAchievementTotals ? window.LBStorage.getMasteryAchievementTotals() : { white: 0, orange: 0, diamond: 0 };
        const tb = window.LBStorage.getGlobalTimeBreakdown ? window.LBStorage.getGlobalTimeBreakdown() : { readingSec: 0, listeningSec: 0, practiceSec: 0, trackedTotal: 0 };
        const tot = Math.max(1, tb.trackedTotal);
        const rPct = tb.trackedTotal ? Math.round((tb.readingSec / tot) * 100) : 0;
        const lPct = tb.trackedTotal ? Math.round((tb.listeningSec / tot) * 100) : 0;
        const pPct = tb.trackedTotal ? Math.max(0, 100 - rPct - lPct) : 0;
        const bt = state.btTelemetry || { sessions: 0, avgHintRatio: 0, hardWordHints: [] };
        const bfG = window.LBStorage.getBlindfoldGlobalStats ? window.LBStorage.getBlindfoldGlobalStats() : { sessions: 0, storiesTested: 0, avgBestPct: null, blindQuizCount: 0 };
        const writingSamples = Object.entries(writingsObj || {})
          .filter(([, w]) => w && w.text && w.text.trim().length > 12)
          .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
          .slice(0, 2)
          .map(([sid, w]) => `  - [${sid}] "${w.text.trim().replace(/\s+/g, " ").slice(0, 170)}"`);

        const out = [
          `- Time Distribution (Per-Story Tracked): Read ${fmtMins(tb.readingSec)} (${rPct}%) | Listen ${fmtMins(tb.listeningSec)} (${lPct}%) | Active Practice ${fmtMins(tb.practiceSec)} (${pPct}%)`,
          `- Deep Flow Mastery Stars: White(Cloze+Gender)=${totals.white} | Orange(Preps+Primary)=${totals.orange} | Diamond(Dictation+BackTrans)=${totals.diamond}`,
          `- Blindfold Listening Ear Comprehension: ${bfG.avgBestPct !== null ? `${bfG.avgBestPct}% avg across ${bfG.storiesTested} stories (${bfG.sessions} runs, ${bfG.blindQuizCount} blind-only quizzes passed)` : "Not tested yet"}`,
          `- Adaptive Back-Translation Telemetry: ${bt.sessions || 0} sessions | Final Hint Dependency: ${bt.avgHintRatio || 0}%${(bt.hardWordHints && bt.hardWordHints.length) ? ` | Words/Adverbs needing hints: ${bt.hardWordHints.slice(0, 14).join(", ")}` : ""}`
        ];
        if (writingSamples.length) {
          out.push("- Recent Learner German Writing Samples (analyze actual syntax & style):");
          out.push(...writingSamples);
        }
        return out;
      })(),
      "",
      "[2. SHELF CATEGORY COVERAGE MATRIX]",
      `- ${catMatrix.join(" | ")}`,
      "",
      "[3. STORY-BY-STORY DIAGNOSTICS]",
      ...(storyDiagLines.length ? storyDiagLines : ["  - No stories loaded."]),
      "",
      "[4. VOCABULARY ACQUISITION MATRIX]",
      `- PRIORITY WEAK / MISTAKE WORDS (MUST recycle naturally in next texts): ${priorityWeak.length ? priorityWeak.slice(0, 35).map((x) => x.label).join(", ") : "None yet"}`,
      `- USER MANUAL / LOOKED-UP WORDS (Real comprehension gaps — reinforce naturally): ${customLookups.length ? customLookups.slice(0, 30).join(" | ") : "None yet"}`,
      `- RECENTLY UNLOCKED (Consolidate): ${newlyUnlocked.length ? newlyUnlocked.slice(0, 30).map((x) => x.w).join(", ") : "None yet"}`,
      `- MASTERED BACKGROUND CORE (${mastered.length} total): ${mastered.length ? mastered.slice(0, 35).map((x) => x.w).join(", ") + (mastered.length > 35 ? " ..." : "") : "None yet"}`,
      "",
      "[5. BUILT-IN ANKI ACTIVE RECALL TELEMETRY]",
      `- Total Active Recall Reviews: ${akTotal} across ${ak.totalSessions || 0} sessions | Avg Latency: ${akAvgSec}s`,
      `- Self-Rating Distribution: Easy ${akEasyPct}% (${ak.easyCount || 0}) | Medium ${akMedPct}% (${ak.mediumCount || 0}) | Hard ${akHardPct}% (${ak.hardCount || 0})`,
      `- Recall Modalities Used: Voice(STT) ${ak.voiceReviews || 0} | Fuzzy-Typing ${ak.typeReviews || 0} (Typo-forgiven: ${ak.fuzzyPassCount || 0}) | Mental ${ak.mentalReviews || 0}`,
      `- CHRONIC HARD / LEECH CARDS IN ACTIVE RECALL (MUST re-introduce with extra context): ${hardWordsList.length ? hardWordsList.join(", ") : "None yet"}`,
      "",
      "[6. GRAMMAR MASTERY DIAGNOSTICS (Weakest First)]",
      ...(grammarRows.length ? grammarRows.map((g) => g.line) : ["  - No grammar exercises logged yet."]),
      "",
      "[7. RECENT SAVED STUDY SESSIONS]",
      ...(recentSessions.length ? recentSessions : ["  - No manually saved sessions yet."]),
      "",
      "[8. NEXT-BATCH AUTHORING SPECIFICATION]",
      `Act as a master German teacher (40+ years DaF experience). Generate the requested story/stories starting from "story-${nextNum}":`,
      "1. Follow the Calibration note above strictly (98% comprehensible input; natural, engaging, authentic German — never robotic textbook prose).",
      "2. Assign the best `category` from: daily | reflective | philosophical | scientific | literary | professional (prioritizing underserved/requested shelves).",
      "3. Naturally recycle Priority Weak & User Looked-Up vocabulary and reinforce any [PRIORITY REMEDIATION] grammar topics.",
      "4. Mark primary target words inline as `[[id|surface]]` (7-10 words depending on level) and provide 20-30 `secondaryVocab` entries (`{ word: conciseArabicMeaning }`).",
      "5. Provide exact 1-to-1 `paragraphTranslationsAr` AND `sentences` (array per paragraph of `{ de, ar, isComplex?, ruleTitle?, chunks?[{part,role}], explanationAr?, miniExercise?{promptDe,promptAr,options,correctIndex,feedbackAr} }`) where `sentences[p]` concatenates cleanly to the clean text of `paragraphs[p]`.",
      "6. Include focused `exercises`: `comprehension` (3), `grammar` (2 cloze + 2 tap-to-order), `transfer` (3-4 new-context sentences).",
      "7. Output ONE single copy-pasteable JSON array `[storyA, storyB, ...]` ready for direct batch import via LeseBrücke V14.5.1 `＋` button."
    ].join("\n");
  }

  function generateCompactFootprint() {
    const state = window.LBStorage.getState();
    const stories = window.LBStorage.getAllStories();
    const allVocab = window.LBStorage.getAllVocabWithStory();
    const categories = window.LeseBrueckeRegistry.getCategories().map((c) => c.id).join("|");
    const completed = stories.filter((s) => state.completedStories.includes(s.id));

    const weak = [];
    const custom = [];
    const mastered = [];
    allVocab.forEach((v) => {
      if (v.isCustom) { custom.push(`${v.wordDe}=${v.meaningAr}`); return; }
      const p = state.vocab[v.uid];
      if (!p || !p.solved) return;
      if (p.status === "mastered") mastered.push(v.wordDe);
      else if (p.status === "review" || p.mistakes > 0) weak.push(`${v.wordDe}(err:${p.mistakes || 0})`);
    });

    const grammarLines = Object.entries(state.grammarStats || {}).map(([tag, st]) => {
      const t = (st.right || 0) + (st.wrong || 0);
      const pct = t ? Math.round(((st.right || 0) / t) * 100) : 0;
      return `${tag}:${pct}%${pct < 75 ? "[WEAK]" : ""}`;
    }).sort();

    const nextNum = String(stories.length + 1).padStart(2, "0");
    return [
      `=== LeseBrücke V14.5.1 COMPACT SYNC ===`,
      `Stories: ${completed.length}/${stories.length} done | Categories: ${categories}`,
      `Weak Vocab (RECYCLE): ${weak.slice(0, 30).join(", ") || "None"}`,
      `Looked-Up Vocab: ${custom.slice(0, 20).join(" | ") || "None"}`,
      `Mastered (${mastered.length}): ${mastered.slice(0, 25).join(", ") || "None"}`,
      `Grammar: ${grammarLines.slice(0, 12).join(" | ") || "None"}`,
      `Built-in Anki SRS: ${(state.ankiStats && state.ankiStats.totalReviews) || 0} reviews | Hard Leech Words: ${((state.ankiStats && state.ankiStats.recentHardWords) || []).slice(0, 12).join(", ") || "None"}`,
      `REQUEST: Write next story/stories from story-${nextNum} using LeseBrücke V14.5.1 JSON array schema (98% rule, secondaryVocab, paragraphTranslationsAr, sentences w/ syntax chunks & miniExercise, exercises).`
    ].join("\n");
  }

  function getActiveFootprint() {
    const modeSel = document.getElementById("aiSyncModeSelect");
    const mode = modeSel ? modeSel.value : "detailed";
    return mode === "compact" ? generateCompactFootprint() : generateDetailedFootprint();
  }

  function renderStorageMeter() {
    const box = document.getElementById("storageMeterBox");
    if (!box) return;

    const paint = (info) => {
      const sizeStr = info.kb >= 1024 ? `${info.mb} MB` : `${info.kb} KB`;
      const capStr = info.isIndexedDb
        ? (info.browserQuotaMb ? `${info.browserQuotaMb} MB` : `${info.maxMb} MB+`)
        : `${info.maxKb} KB`;
      const engineBadge = info.isIndexedDb
        ? `<span class="idb-badge">⚡ IndexedDB v2 (Multi-Store) • سعة 500+ قصة</span>`
        : `<span class="idb-badge" style="background:var(--warning-soft); color:var(--warning); border-color:var(--warning-border);">localStorage احتياطي</span>`;

      box.innerHTML = `
        <div class="storage-meter-head" style="flex-wrap:wrap; gap:6px;">
          <span>💾 محرّك التخزين ${engineBadge}</span>
          <span class="ltr-isolate num-tab" style="color:${info.isHigh ? "var(--warning)" : "var(--success)"};">${sizeStr} / ${capStr}</span>
        </div>
        <div class="storage-meter-track">
          <div class="storage-meter-fill ${info.isHigh ? "warn" : ""}" style="width:${Math.max(2, Math.min(100, info.pct))}%"></div>
        </div>
        <div style="margin-top:6px; font-size:11.6px; color:var(--text-muted); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <span>قصص مضافة وحرة: <b>${info.customStoriesCount}</b> • أغلفة مخصصة: <b>${info.customCoversCount}</b></span>
          <span>${info.isIndexedDb ? "تم كسر حاجز الـ 5MB بنجاح ✓" : ""}</span>
        </div>
      `;
    };

    paint(window.LBStorage.getStorageUsageInfo());
    if (window.LBStorage.getDetailedStorageEstimate) {
      window.LBStorage.getDetailedStorageEstimate().then(paint).catch(() => {});
    }
  }

  function render() {
    const box = document.getElementById("aiSyncPreview");
    if (box) box.value = getActiveFootprint();
    renderStorageMeter();
  }

  function init() {
    const modeSel = document.getElementById("aiSyncModeSelect");
    if (modeSel) modeSel.addEventListener("change", render);


    const diagBtn = document.getElementById("runDiagnosticsBtn");
    const diagBox = document.getElementById("diagReportBox");
    if (diagBtn && diagBox) {
      diagBtn.addEventListener("click", () => {
        const d = window.LBStorage.runSelfDiagnostics();
        diagBox.classList.add("open");
        diagBox.innerHTML = `
          <div style="font-weight:800; color:${d.ok ? "var(--success)" : "var(--warning)"}; margin-bottom:6px;">
            ${d.ok ? "✅ الفحص الهندسي مكتمل — صفر أخطاء في المنصة والبيانات!" : `⚠️ تم رصد ${d.issues.length} ملاحظة:`}
          </div>
          <div class="diag-grid">
            <div class="diag-cell"><small>محرّك التخزين</small><strong class="ltr-isolate">${d.engine}</strong></div>
            <div class="diag-cell"><small>إجمالي القصص</small><strong class="ltr-isolate num-tab">${d.storiesTotal} (${d.customStories} مضافة)</strong></div>
            <div class="diag-cell"><small>فهرس الكلمات O(1)</small><strong class="ltr-isolate num-tab">${d.indexKeys} مفتاح (${d.indexBuildMs}ms)</strong></div>
            <div class="diag-cell"><small>حجم البيانات</small><strong class="ltr-isolate num-tab">${d.dataKb} KB</strong></div>
          </div>
          ${d.issues.length ? `<ul style="margin:6px 0 0; padding-right:18px; color:var(--warning);">${d.issues.map((x) => `<li>${x}</li>`).join("")}</ul>` : `<div style="font-size:11.8px; color:var(--text-secondary);">تم فحص تطابق رموز الكلمات، سلامة القصص، وفهرس الرابط المعرفي السريع بنجاح.</div>`}
        `;
        if (d.ok && window.LBSfx) window.LBSfx.playCorrect();
      });
    }

    document.getElementById("copyAiSyncBtn").addEventListener("click", async () => {
      const text = getActiveFootprint();
      const ok = await window.LBReader.copyTextReliably(text);
      if (ok) window.LBApp.showToast("تم نسخ البصمة التعليمية الاحترافية كاملة للـ AI 🤖✓");
    });

    document.getElementById("exportBackupBtn").addEventListener("click", () => {
      const json = window.LBStorage.exportJSON();
      window.LBUtils.downloadBlob(json, `LeseBruecke-Backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json;charset=utf-8");
      window.LBApp.showToast("تم تصدير النسخة الاحتياطية بنجاح 💾");
    });

    const importBtn = document.getElementById("importBackupBtn");
    const importInput = document.getElementById("importBackupInput");
    importBtn.addEventListener("click", () => importInput.click());
    importInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          await window.LBStorage.importJSON(reader.result);
          window.LBApp.applySettings();
          window.LBApp.renderLibrary();
          window.LBApp.refreshCounters();
          render();
          window.LBApp.showToast("تمت استعادة النسخة الاحتياطية وحفظها في IndexedDB بنجاح ✓");
        } catch (err) {
          window.LBApp.showToast("خطأ: " + err.message);
        }
      };
      reader.readAsText(file);
      importInput.value = "";
    });
  }

  return { init, render };
})();
