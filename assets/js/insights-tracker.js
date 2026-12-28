/* LeseBrücke V6.1 Active Study Timer, Session Logger (Start-End Time) & Dedicated Full Insights Page */
window.LBInsights = (function () {
  const STARTUP_DELAY_MS = 3000;
  const IDLE_LIMIT_MS = 120000;

  let tickTimer = null;
  let sessionStartTs = Date.now();
  let sessionSeconds = 0;
  let sessionWordsCount = 0;
  let sessionQuizzesCount = 0;
  const sessionStoriesMap = new Map(); // storyId -> { id, titleDe, titleAr }
  let unsavedDelta = 0;
  let unsavedStoryDeltas = {}; // storyId -> { reading: 0, listening: 0, practice: 0 }
  let lastPracticeAt = 0;
  let lastActivityAt = Date.now();
  let isCounting = false;

  const esc = (str) => window.LBUtils.esc(str);

  function getDailyGoalSec() {
    const mins = Number((window.LBStorage.getState().settings || {}).dailyGoalMin) || 15;
    return Math.max(5, mins) * 60;
  }

  function getDateKey(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatTimeAr(ts) {
    const d = new Date(ts);
    let h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, "0");
    const suffix = h >= 12 ? "م" : "ص";
    h = h % 12;
    if (h === 0) h = 12;
    return `${String(h).padStart(2, "0")}:${m} ${suffix}`;
  }

  function formatDateNice(dateKey) {
    const todayKey = getDateKey();
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yestKey = getDateKey(yest);
    if (dateKey === todayKey) return "اليوم";
    if (dateKey === yestKey) return "أمس";
    return dateKey;
  }

  function formatDurationShort(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h} س ${m} د`;
    if (m > 0) return `${m} د ${s < 10 ? "0" : ""}${s} ث`;
    return `${s} ث`;
  }

  function formatClockMMSS(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}:${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
    return `${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function countStoryWords(story) {
    const clean = (story.paragraphs || [])
      .map((p) => p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1"))
      .join(" ");
    return (clean.trim().match(/\S+/g) || []).length;
  }

  function markPracticeActivity() {
    lastPracticeAt = Date.now();
    lastActivityAt = Date.now();
  }

  function detectCurrentStoryActivity() {
    const inReader = !!document.getElementById("view-reader")?.classList.contains("active");
    if (!inReader) return null;
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story || !story.id) return null;

    const isListening = !!(window.LBAudioReader && window.LBAudioReader.isPlaying && window.LBAudioReader.isPlaying());
    if (isListening) return { storyId: story.id, mode: "listening" };

    const dictOpen = !!document.getElementById("dictationModal")?.classList.contains("open");
    const btOpen = !!document.getElementById("backTransModal")?.classList.contains("open");
    const clozeOn = !!(window.LBLabs && window.LBLabs.getActiveClozeMode && window.LBLabs.getActiveClozeMode() !== "off");
    const writingFocused = document.activeElement && document.activeElement.id === "microWritingTextarea";
    const recentPractice = (Date.now() - lastPracticeAt) < 45000;

    if (dictOpen || btOpen || clozeOn || writingFocused || recentPractice) {
      return { storyId: story.id, mode: "practice" };
    }
    return { storyId: story.id, mode: "reading" };
  }

  function flushTime() {
    if (unsavedDelta > 0) {
      const delta = unsavedDelta;
      unsavedDelta = 0;
      window.LBStorage.addStudySeconds(getDateKey(), delta);
    }
    const keys = Object.keys(unsavedStoryDeltas);
    if (keys.length && window.LBStorage.addStoryActivitySeconds) {
      keys.forEach((sid) => {
        const b = unsavedStoryDeltas[sid];
        if (!b) return;
        if (b.reading > 0) window.LBStorage.addStoryActivitySeconds(sid, "reading", b.reading);
        if (b.listening > 0) window.LBStorage.addStoryActivitySeconds(sid, "listening", b.listening);
        if (b.practice > 0) window.LBStorage.addStoryActivitySeconds(sid, "practice", b.practice);
      });
      unsavedStoryDeltas = {};
    }
  }

  function recordSessionWord() {
    sessionWordsCount += 1;
  }

  function recordSessionQuiz() {
    sessionQuizzesCount += 1;
  }

  function recordSessionStory(story) {
    if (story && story.id) {
      sessionStoriesMap.set(story.id, {
        id: story.id,
        titleDe: story.titleDe || story.id,
        titleAr: story.titleAr || ""
      });
    }
  }

  function saveCurrentSession(noteText) {
    flushTime();
    const endTs = Date.now();
    const elapsedWallSec = Math.max(1, Math.round((endTs - sessionStartTs) / 1000));
    const activeSec = sessionSeconds;
    const minSec = (window.LBStorage && window.LBStorage.MIN_SESSION_SECONDS) || 240;

    if (activeSec < minSec) {
      const minMins = Math.round(minSec / 60);
      window.LBApp.showToast(`⏳ الجلسة الحالية ${formatDurationShort(activeSec)} فقط — تُسجّل الجلسات بدءاً من ${minMins} دقائق فأكثر (وقتك محسوب تلقائياً في الإحصاءات اليومية).`);
      return null;
    }

    const rec = {
      id: `sess_${endTs}_${Math.random().toString(36).slice(2, 6)}`,
      dateKey: getDateKey(new Date(endTs)),
      startTs: sessionStartTs,
      endTs: endTs,
      durationSec: activeSec,
      wordsCount: sessionWordsCount,
      quizzesCount: sessionQuizzesCount,
      stories: Array.from(sessionStoriesMap.values()),
      note: String(noteText || "").trim()
    };

    window.LBStorage.saveStudySession(rec);

    // Reset live session trackers for a fresh new session (without altering daily/total cumulative seconds!)
    sessionStartTs = Date.now();
    sessionSeconds = 0;
    sessionWordsCount = 0;
    sessionQuizzesCount = 0;
    sessionStoriesMap.clear();

    if (window.LBSfx) window.LBSfx.playCorrect();
    renderDashboard();
    renderFullInsightsPage();
    window.LBApp.showToast(`💾 تم حفظ الجلسة (من ${formatTimeAr(rec.startTs)} إلى ${formatTimeAr(rec.endTs)} • ${formatDurationShort(rec.durationSec)})`);
    return rec;
  }

  // 100% Pure Read-Only Streak Computation (ZERO storage side-effects during UI render!)
  function computeStreak(dailyMap) {
    const today = new Date();
    let streak = 0;
    const todayKey = getDateKey(today);
    const todaySec = (dailyMap[todayKey] || 0) + unsavedDelta;

    let cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (todaySec < 10) cursor.setDate(cursor.getDate() - 1);

    for (let i = 0; i < 365; i++) {
      const k = getDateKey(cursor);
      const sec = (dailyMap[k] || 0) + (k === todayKey ? unsavedDelta : 0);
      if (sec >= 10 || window.LBStorage.isDateShieldProtected(k)) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  // Runs ONCE cleanly at startup after IndexedDB hydration (never inside render!)
  function evaluateStreakShieldsOnce() {
    try {
      const stats = (window.LBStorage.getState().studyStats) || {};
      const dailyMap = stats.dailySeconds || {};
      const today = new Date();
      const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
      const dayBeforeYest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 2);
      const yKey = getDateKey(yest);
      const dbyKey = getDateKey(dayBeforeYest);

      const ySec = Number(dailyMap[yKey] || 0);
      const dbyActive = Number(dailyMap[dbyKey] || 0) >= 10 || window.LBStorage.isDateShieldProtected(dbyKey);
      if (ySec < 10 && !window.LBStorage.isDateShieldProtected(yKey) && dbyActive) {
        if (window.LBStorage.consumeStreakShieldForDate(yKey)) {
          renderDashboard();
        }
      }
    } catch (e) {}
  }

  function getLast7DaysData(dailyMap) {
    const arDays = ["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
    const todayKey = getDateKey();
    const list = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = getDateKey(d);
      const sec = (dailyMap[k] || 0) + (k === todayKey ? unsavedDelta : 0);
      list.push({
        key: k,
        label: i === 0 ? "اليوم" : arDays[d.getDay()],
        seconds: sec,
        isToday: i === 0
      });
    }
    return list;
  }

  function pickMotivationalMessage(metrics, goalMin) {
    if (metrics.todaySec >= goalMin * 60) {
      return `حققت هدفك اليومي (${Math.floor(metrics.todaySec / 60)} د اليوم) — استمرارية رائعة نحو الطلاقة.`;
    }
    if (metrics.completedCount > 0 && metrics.masteredCount >= 8) {
      return `أتقنت ${metrics.masteredCount} كلمة وأنهيت ${metrics.completedCount} ${metrics.completedCount === 1 ? "نص" : "نصوص"} — خطواتك ثابتة.`;
    }
    if (metrics.unlockedCount > 0) {
      return `ذاكرت ${metrics.unlockedCount} كلمة حتى الآن — هدفك اليومي ${goalMin} دقيقة قراءة واستماع.`;
    }
    return `المؤقّت يتتبّع وقت تعلّمك تلقائياً — افتح قصة واستمتع بقاعدة 98%.`;
  }

  function collectMetrics() {
    const state = window.LBStorage.getState();
    const stats = state.studyStats || { dailySeconds: {}, totalSeconds: 0, sessions: [] };
    const dailyMap = stats.dailySeconds || {};
    const todayKey = getDateKey();
    const todaySec = (dailyMap[todayKey] || 0) + unsavedDelta;
    const totalSec = (stats.totalSeconds || 0) + unsavedDelta;
    const goalSec = getDailyGoalSec();

    const stories = window.LBStorage.getAllStories();
    const storyPerfs = stories.map((s) => ({ story: s, perf: window.LBStorage.getStoryPerformance(s) }));
    const completedStories = storyPerfs.filter((x) => x.perf.isDone).map((x) => x.story);
    const wordsRead = completedStories.reduce((sum, s) => sum + countStoryWords(s), 0);

    const allVocab = window.LBStorage.getAllVocabWithStory();
    let unlockedCount = 0;
    let masteredCount = 0;
    let reviewCount = 0;
    allVocab.forEach((v) => {
      const p = window.LBStorage.getVocabProgress(v.uid);
      if (p && p.solved) {
        unlockedCount++;
        if (p.status === "mastered") masteredCount++;
        else if (p.status === "review") reviewCount++;
      }
    });

    const grammarList = Object.entries(state.grammarStats || {}).map(([tag, st]) => {
      const right = st.right || 0;
      const wrong = st.wrong || 0;
      const total = right + wrong;
      const pct = total > 0 ? Math.round((right / total) * 100) : 0;
      return { tag, right, wrong, total, pct };
    }).sort((a, b) => a.pct - b.pct);

    const gRight = grammarList.reduce((s, g) => s + g.right, 0);
    const gTotal = grammarList.reduce((s, g) => s + g.total, 0);
    const grammarAcc = gTotal > 0 ? Math.round((gRight / gTotal) * 100) : null;
    const weakest = grammarList.length ? grammarList[0] : null;

    const activeDays = Object.values(dailyMap).filter((s) => s >= 10).length + ((dailyMap[todayKey] || 0) < 10 && todaySec >= 10 ? 1 : 0);
    const streak = computeStreak(dailyMap);
    const last7 = getLast7DaysData(dailyMap);
    const sessions = window.LBStorage.getStudySessions();

    return {
      todaySec,
      totalSec,
      goalMin: Math.round(goalSec / 60),
      goalPct: Math.min(100, Math.round((todaySec / goalSec) * 100)),
      streak,
      activeDays,
      storiesTotal: stories.length,
      completedCount: completedStories.length,
      storyPerfs,
      wordsRead,
      vocabTotal: allVocab.length,
      unlockedCount,
      masteredCount,
      reviewCount,
      grammarAcc,
      gTotal,
      grammarList,
      weakestTag: weakest ? weakest.tag : null,
      weakestPct: weakest ? weakest.pct : 100,
      last7,
      sessions
    };
  }

  function updateLiveTimeElements() {
    const state = window.LBStorage.getState();
    const stats = state.studyStats || { dailySeconds: {}, totalSeconds: 0 };
    const todayKey = getDateKey();
    const todaySec = ((stats.dailySeconds || {})[todayKey] || 0) + unsavedDelta;
    const totalSec = (stats.totalSeconds || 0) + unsavedDelta;
    const goalSec = getDailyGoalSec();
    const goalMin = Math.round(goalSec / 60);
    const goalPct = Math.min(100, Math.round((todaySec / goalSec) * 100));

    // Home compact elements
    const todayEl = document.getElementById("insightTodayTime");
    if (todayEl) todayEl.textContent = formatDurationShort(todaySec);
    const totalEl = document.getElementById("insightTotalTime");
    if (totalEl) totalEl.textContent = `الإجمالي ${formatDurationShort(totalSec)}`;
    const sessEl = document.getElementById("insightLiveSession");
    if (sessEl) {
      sessEl.innerHTML = isCounting
        ? `<span class="live-dot-pulse"></span><span class="ltr-isolate num-tab">${formatClockMMSS(sessionSeconds)}</span>`
        : `<span class="ltr-isolate num-tab">⏸ ${formatClockMMSS(sessionSeconds)}</span>`;
    }
    const goalFill = document.getElementById("insightGoalFill");
    if (goalFill) goalFill.style.width = `${goalPct}%`;
    const goalPctEl = document.getElementById("insightGoalPct");
    if (goalPctEl) goalPctEl.textContent = `${goalPct}% من ${goalMin} د`;

    // Dedicated Full Insights Page live elements
    const fullClock = document.getElementById("fullInsightSessionClock");
    if (fullClock) fullClock.textContent = formatClockMMSS(sessionSeconds);
    const fullRange = document.getElementById("fullInsightSessionRange");
    if (fullRange) fullRange.textContent = `بدأت الساعة ${formatTimeAr(sessionStartTs)} • الآن ${formatTimeAr(Date.now())}`;
    const fullToday = document.getElementById("fullInsightTodayVal");
    if (fullToday) fullToday.textContent = formatDurationShort(todaySec);
    const fullTotal = document.getElementById("fullInsightTotalSub");
    if (fullTotal) fullTotal.textContent = `الإجمالي: ${formatDurationShort(totalSec)}`;
  }

  // Compact Home Strip (Keeps Home Clean + Links directly to Full Insights Page & Quick Session Save!)
  function renderDashboard() {
    const container = document.getElementById("insightsDashboard");
    if (!container) return;
    const m = collectMetrics();
    const msg = pickMotivationalMessage(m, m.goalMin);

    container.innerHTML = `
      <div class="insights-top-row">
        <div class="insights-greet">
          <div class="insights-title-line">
            <h2>إنجازك اليوم</h2>
            <div class="live-timer-pill" id="insightLiveSession" title="مدة الجلسة النشطة الحالية (بدأت ${formatTimeAr(sessionStartTs)})">
              ${isCounting
                ? `<span class="live-dot-pulse"></span><span class="ltr-isolate num-tab">${formatClockMMSS(sessionSeconds)}</span>`
                : `<span class="ltr-isolate num-tab">⏱ ${formatClockMMSS(sessionSeconds)}</span>`}
            </div>
          </div>
          <p class="insights-motivate">${esc(msg)}</p>
        </div>
        <div class="insights-top-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="homeSaveSessionBtn" title="حفظ الجلسة الحالية في سجل الجلسات" style="padding:5px 10px; font-size:12px;">💾 حفظ الجلسة</button>
          <button type="button" class="btn btn-secondary btn-sm" id="openFullInsightsBtn" style="padding:5px 10px; font-size:12px;">📊 الإحصاءات ←</button>
        </div>
      </div>

      <div class="insights-kpi-strip">
        <div class="insight-kpi primary-kpi">
          <div class="insight-kpi-label">وقتك اليوم</div>
          <div class="insight-kpi-val num-tab" id="insightTodayTime">${formatDurationShort(m.todaySec)}</div>
          <div class="insight-mini-bar"><div class="insight-mini-fill" id="insightGoalFill" style="width:${m.goalPct}%"></div></div>
          <div class="insight-kpi-sub" style="display:flex; justify-content:space-between; gap:6px;">
            <span id="insightGoalPct">${m.goalPct}% من ${m.goalMin} د</span>
            <span id="insightTotalTime">الإجمالي ${formatDurationShort(m.totalSec)}</span>
          </div>
        </div>

        <div class="insight-kpi">
          <div class="insight-kpi-label">الكلمات المتعلّمة</div>
          <div class="insight-kpi-val"><span class="ltr-isolate num-tab">${m.unlockedCount} <small>/ ${m.vocabTotal}</small></span></div>
          <div class="insight-kpi-sub">
            <span style="color:var(--success);">متقنة ${m.masteredCount}</span> • <span style="color:var(--warning);">مراجعة ${m.reviewCount}</span>
          </div>
        </div>

        <div class="insight-kpi">
          <div class="insight-kpi-label">النصوص المنجزة</div>
          <div class="insight-kpi-val"><span class="ltr-isolate num-tab">${m.completedCount} <small>/ ${m.storiesTotal}</small></span></div>
          <div class="insight-kpi-sub">
            ${m.wordsRead > 0 ? `~${m.wordsRead} كلمة مقروءة` : "أنهِ أول نص"}
          </div>
        </div>
      </div>
    `;

    const saveBtn = container.querySelector("#homeSaveSessionBtn");
    if (saveBtn) saveBtn.addEventListener("click", () => saveCurrentSession(""));

    const fullBtn = container.querySelector("#openFullInsightsBtn");
    if (fullBtn) fullBtn.addEventListener("click", () => window.LBApp.switchView("insights"));
  }


  function buildSvgRingCard(pct, centerText, title, sub, strokeColor) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct || 0)));
    const r = 38;
    const circ = 2 * Math.PI * r;
    const offset = circ - (clamped / 100) * circ;
    return `
      <div class="ring-card">
        <div class="ring-svg-wrap">
          <svg class="ring-svg" viewBox="0 0 92 92">
            <circle class="ring-track" cx="46" cy="46" r="${r}"/>
            <circle class="ring-progress" cx="46" cy="46" r="${r}" stroke="${strokeColor}" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>
          </svg>
          <span class="ring-center-val ltr-isolate">${esc(centerText)}</span>
        </div>
        <div>
          <div class="ring-title">${esc(title)}</div>
          <div class="ring-sub">${esc(sub)}</div>
        </div>
      </div>
    `;
  }

  function buildWeeklyComparisonHtml(dailyMap) {
    const todayKey = getDateKey();
    let thisWeek = 0;
    let prevWeek = 0;
    for (let i = 0; i < 14; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = getDateKey(d);
      const sec = (dailyMap[k] || 0) + (k === todayKey ? unsavedDelta : 0);
      if (i < 7) thisWeek += sec;
      else prevWeek += sec;
    }
    const thisMin = Math.round(thisWeek / 60);
    const prevMin = Math.round(prevWeek / 60);
    let badgeText = "بداية قوية هذا الأسبوع";
    let badgeCls = "up";
    if (prevWeek > 60) {
      const diffPct = Math.round(((thisWeek - prevWeek) / prevWeek) * 100);
      if (diffPct >= 0) {
        badgeText = `+${diffPct}% مقارنة بالأسبوع الماضي`;
        badgeCls = "up";
      } else {
        badgeText = `${diffPct}% مقارنة بالأسبوع الماضي`;
        badgeCls = "flat";
      }
    }
    return `
      <div class="weekly-summary-card">
        <div>
          <div style="font-size:13.8px; font-weight:800; color:var(--text-primary); margin-bottom:2px;">📅 ملخص الأسبوع التلقائي</div>
          <div style="font-size:12.4px; color:var(--text-secondary);">قضيت <strong>${thisMin} دقيقة</strong> خلال آخر 7 أيام ${prevMin > 0 ? `(مقابل ${prevMin} دقيقة الأسبوع السابق)` : "— واصل هذا الزخم الرائع!"}</div>
        </div>
        <span class="weekly-delta-pill ${badgeCls}">${esc(badgeText)}</span>
      </div>
    `;
  }

  function build35DayHeatmapHtml(dailyMap) {
    const todayKey = getDateKey();
    const cells = [];
    for (let i = 34; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = getDateKey(d);
      const sec = (dailyMap[k] || 0) + (k === todayKey ? unsavedDelta : 0);
      const mins = Math.round(sec / 60);
      let lvl = 0;
      if (sec >= 1800) lvl = 4;
      else if (sec >= 900) lvl = 3;
      else if (sec >= 300) lvl = 2;
      else if (sec >= 30) lvl = 1;
      const cls = `${lvl ? `lvl-${lvl}` : ""} ${i === 0 ? "is-today" : ""}`.trim();
      cells.push(`<div class="heatmap-cell ${cls}" title="${k}: ${formatDurationShort(sec)}">${d.getDate()}</div>`);
    }
    return `<div class="heatmap-grid">${cells.join("")}</div>`;
  }

  function buildCefrRoadmapHtml(m) {
    const milestones = [
      { id: "A2",  label: "A2 Foundation — كسر رهبة القراءة", targetWords: 1000,  targetVocab: 50,  targetHours: 3 },
      { id: "A2+", label: "A2+ Bridge — سلاسة التراكيب اليومية", targetWords: 3500,  targetVocab: 150, targetHours: 12 },
      { id: "B1",  label: "B1 Solid — الاستقلال اللغوي",       targetWords: 10000, targetVocab: 400, targetHours: 40 },
      { id: "B1+", label: "B1+ Fluent Reader — نصوص عميقة",    targetWords: 22000, targetVocab: 800, targetHours: 90 },
      { id: "B2",  label: "B2 Mastery — الطلاقة الفكرية",      targetWords: 45000, targetVocab: 1500, targetHours: 180 }
    ];

    const hours = (m.totalSec || 0) / 3600;
    let foundCurrent = false;

    const stepsHtml = milestones.map((ms) => {
      const pWords = Math.min(1, m.wordsRead / ms.targetWords);
      const pVocab = Math.min(1, m.unlockedCount / ms.targetVocab);
      const pHours = Math.min(1, hours / ms.targetHours);
      const pct = Math.round(((pWords * 0.4 + pVocab * 0.4 + pHours * 0.2)) * 100);
      const reached = pct >= 100;
      let cls = "";
      if (reached) cls = "reached";
      else if (!foundCurrent) { cls = "current"; foundCurrent = true; }

      return `
        <div class="cefr-step ${cls}">
          <div class="cefr-step-head">
            <span>${reached ? "✓" : (cls === "current" ? "📍" : "○")} ${esc(ms.label)}</span>
            <span class="ltr-isolate num-tab" style="color:${reached ? "var(--success)" : "var(--accent)"};">${pct}%</span>
          </div>
          <div class="progress-bar-track" style="margin-bottom:5px;">
            <div class="progress-bar-fill" style="width:${pct}%; ${reached ? "background:var(--success);" : ""}"></div>
          </div>
          <div style="font-size:11.2px; color:var(--text-muted); display:flex; gap:10px; flex-wrap:wrap;">
            <span>قراءة: <b class="ltr-isolate num-tab">${m.wordsRead}/${ms.targetWords}</b> كلمة</span>
            <span>مفردات: <b class="ltr-isolate num-tab">${m.unlockedCount}/${ms.targetVocab}</b></span>
            <span>وقت: <b class="ltr-isolate num-tab">${hours.toFixed(1)}/${ms.targetHours}h</b></span>
          </div>
        </div>
      `;
    }).join("");

    return `<div class="cefr-track">${stepsHtml}</div>`;
  }

  // Dedicated Full Insights & Session Log Page (#view-insights — accessible from Side Shelf!)
  function renderFullInsightsPage() {
    const mount = document.getElementById("fullInsightsContainer");
    if (!mount) return;
    const m = collectMetrics();
    const maxSec = Math.max(300, ...m.last7.map((d) => d.seconds));

    const barsHtml = m.last7.map((d) => {
      const hPct = d.seconds > 0 ? Math.max(10, Math.round((d.seconds / maxSec) * 100)) : 4;
      const minLabel = d.seconds >= 60 ? `${Math.round(d.seconds / 60)}د` : (d.seconds > 0 ? "<1د" : "");
      return `
        <div class="activity-bar-col ${d.isToday ? "is-today" : ""}" title="${esc(d.label)}: ${formatDurationShort(d.seconds)}">
          <span class="activity-bar-val">${minLabel}</span>
          <div class="activity-bar-track" style="height:64px;">
            <div class="activity-bar-fill" style="height:${hPct}%"></div>
          </div>
          <span class="activity-bar-day">${esc(d.label)}</span>
        </div>
      `;
    }).join("");

    const grammarHtml = m.grammarList.length
      ? m.grammarList.map((g) => {
          const cls = g.pct >= 80 ? "strong" : (g.pct >= 60 ? "mid" : "weak");
          return `
            <div class="grammar-bar-row">
              <div class="grammar-bar-head">
                <span class="ltr-isolate">${esc(g.tag)}</span>
                <span class="ltr-isolate num-tab">${g.pct}% (${g.right}/${g.total})</span>
              </div>
              <div class="grammar-bar-track">
                <div class="grammar-bar-fill ${cls}" style="width:${g.pct}%"></div>
              </div>
            </div>
          `;
        }).join("")
      : `<div class="empty-state" style="padding:20px 10px;">لم تُسجّل تمارين قواعد بعد — أكمل تمارين أي قصة لتظهر خريطة إتقانك هنا.</div>`;

    // Stories accuracy & error leaderboard (highest error rate first among touched stories)
    const sortedStories = m.storyPerfs.slice().sort((a, b) => {
      if (b.perf.errorRate !== a.perf.errorRate) return b.perf.errorRate - a.perf.errorRate;
      return b.perf.overallPct - a.perf.overallPct;
    });

    const storyPerfHtml = sortedStories.map(({ story, perf }) => {
      const rowCls = perf.isDone ? "is-done" : (perf.isOpened ? "is-progress" : "");
      const badge = perf.isDone
        ? `<span class="shelf-status-chip done">✓ منتهي</span>`
        : (perf.isOpened ? `<span class="shelf-status-chip in_progress">جاري ${perf.overallPct}%</span>` : `<span class="shelf-status-chip unopened">لم يُفتح</span>`);
      const errLabel = perf.totalAttempts > 0
        ? `<span style="color:${perf.errorRate >= 30 ? "var(--danger)" : (perf.errorRate > 0 ? "var(--warning)" : "var(--success)")}; font-weight:700;">أخطاء: ${perf.errorRate}% (${perf.totalErrors})</span>`
        : `<span>لا أخطاء مسجّلة</span>`;

      return `
        <div class="story-perf-row ${rowCls}">
          <div style="flex:1; min-width:180px;">
            <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
              <strong class="ltr-isolate" style="font-size:14.2px;">${esc(story.titleDe)}</strong>
              ${badge}
            </div>
            <div style="font-size:12px; color:var(--text-secondary); margin-top:3px; display:flex; gap:10px; flex-wrap:wrap;">
              <span>كلمات: <b class="ltr-isolate num-tab">${perf.vocabSolved}/${perf.vocabTotal}</b></span>
              <span>تمارين: <b class="ltr-isolate num-tab">${perf.quizAnswered}/${perf.quizTotal}</b></span>
              ${errLabel}
              ${(() => {
                const fl = window.LBStorage.getStoryFluencyScore ? window.LBStorage.getStoryFluencyScore(story) : null;
                const stTime = window.LBStorage.getStoryTimeBreakdown ? window.LBStorage.getStoryTimeBreakdown(story.id) : null;
                const mast = window.LBStorage.getStoryMastery ? window.LBStorage.getStoryMastery(story.id) : null;
                const stars = [];
                if (mast && mast.whiteStarAt) stars.push("☆✓✓");
                if (mast && mast.orangeStarAt) stars.push("🟠★");
                if (mast && mast.diamondStarAt) stars.push("💎✓✓✓");
                if (mast && typeof mast.blindfoldBestPct === "number") stars.push(`🙈${mast.blindfoldBestPct}%`);
                const starHtml = stars.length ? `<span class="story-stars-inline">${stars.join(" ")}</span>` : "";
                const timeHtml = (stTime && stTime.totalSec >= 5)
                  ? `<span title="قراءة / استماع / حل">⏱️ <b class="ltr-isolate num-tab">${window.LBUtils.formatDurationCompact(stTime.totalSec)}</b> (📖 ${window.LBUtils.formatDurationCompact(stTime.readingSec)} • 🎧 ${window.LBUtils.formatDurationCompact(stTime.listeningSec)} • ✍️ ${window.LBUtils.formatDurationCompact(stTime.practiceSec)})</span>`
                  : "";
                const flHtml = fl && fl.hasActivity ? `<span style="color:var(--info); font-weight:700;">سلاسة: <b class="ltr-isolate num-tab">${fl.pct}%</b></span>` : "";
                return `${flHtml} ${starHtml} ${timeHtml}`;
              })()}
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-insight-open-story="${esc(story.id)}">${perf.isDone ? "🔁 مراجعة" : "فتح ←"}</button>
        </div>
      `;
    }).join("");

    // Professional Saved Sessions Log
    const sessionsHtml = m.sessions.length
      ? m.sessions.map((s) => {
          const timeRange = `من الساعة ${formatTimeAr(s.startTs)} إلى ${formatTimeAr(s.endTs)}`;
          const storiesText = (s.stories || []).length
            ? s.stories.map((st) => `<span class="session-chip ltr-isolate">📖 ${esc(st.titleDe)}</span>`).join("")
            : "";
          return `
            <div class="session-log-item">
              <div class="session-log-top">
                <div>
                  <div class="session-time-range">🗓️ ${esc(formatDateNice(s.dateKey))} — ${esc(timeRange)}</div>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  <span class="session-dur-pill">⏱️ ${formatDurationShort(s.durationSec)}</span>
                  <button type="button" class="icon-btn" data-del-session="${esc(s.id)}" title="حذف الجلسة" style="width:28px;height:28px;font-size:12px;">🗑️</button>
                </div>
              </div>
              <div class="session-meta-chips">
                <span class="session-chip">🧠 كلمات: <b>${s.wordsCount || 0}</b></span>
                <span class="session-chip">⚡ تمارين: <b>${s.quizzesCount || 0}</b></span>
                ${storiesText}
              </div>
              ${s.note ? `<div style="font-size:12.6px; color:var(--text-secondary); padding-top:4px; border-top:1px dashed var(--border-subtle);">📝 ${esc(s.note)}</div>` : ""}
            </div>
          `;
        }).join("")
      : `<div class="empty-state" style="padding:26px 12px;">لا توجد جلسات محفوظة بعد.<br/>اضغط زر <strong>«💾 حفظ الجلسة الحالية في السجل»</strong> بالأعلى لتوثيق وقت مذاكرتك باليوم والساعة.</div>`;

    mount.innerHTML = `
      <!-- Live Session Logger Card -->
      <div class="session-save-card">
        <div class="session-live-row">
          <div>
            <div style="font-size:12px; font-weight:700; color:var(--accent); margin-bottom:4px;">● الجلسة النشطة الآن</div>
            <div class="session-clock-big ltr-isolate" id="fullInsightSessionClock">${formatClockMMSS(sessionSeconds)}</div>
            <div style="font-size:12.2px; color:var(--text-secondary); margin-top:4px;" id="fullInsightSessionRange">
              بدأت الساعة ${formatTimeAr(sessionStartTs)} • الآن ${formatTimeAr(Date.now())}
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; font-size:12.2px;">
            <span class="session-chip">🧠 كلمات الجلسة: <b>${sessionWordsCount}</b></span>
            <span class="session-chip">⚡ تمارين الجلسة: <b>${sessionQuizzesCount}</b></span>
            <span class="session-chip">📖 دروس: <b>${sessionStoriesMap.size}</b></span>
          </div>
        </div>
        <div class="session-save-form">
          <input type="text" class="input-control" id="sessionNoteInput" placeholder="ملاحظة اختيارية للجلسة (مثلاً: راجعت قواعد obwohl وسمعت القصة مرتين)..." />
          <button type="button" class="btn btn-primary" id="saveSessionFullBtn">💾 حفظ الجلسة في السجل</button>
          <button type="button" class="btn btn-secondary" id="insightsOpenPomoBtn">🍅 مؤقّت بومودورو</button>
        </div>
      </div>

      <!-- V14.0 Deep Flow Stars Achievements & Activity Time Split -->
      ${(() => {
        const totals = window.LBStorage.getMasteryAchievementTotals ? window.LBStorage.getMasteryAchievementTotals() : { white: 0, orange: 0, diamond: 0 };
        const bfStats = window.LBStorage.getBlindfoldGlobalStats ? window.LBStorage.getBlindfoldGlobalStats() : { sessions: 0, storiesTested: 0, avgBestPct: null, blindQuizCount: 0 };
        const tb = window.LBStorage.getGlobalTimeBreakdown ? window.LBStorage.getGlobalTimeBreakdown() : { readingSec: 0, listeningSec: 0, practiceSec: 0, trackedTotal: 0 };
        const tot = Math.max(1, tb.trackedTotal);
        const rPct = tb.trackedTotal ? Math.round((tb.readingSec / tot) * 100) : 0;
        const lPct = tb.trackedTotal ? Math.round((tb.listeningSec / tot) * 100) : 0;
        const pPct = tb.trackedTotal ? Math.max(0, 100 - rPct - lPct) : 0;
        return `
          <div class="v14-achievements-card">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
              <strong style="font-size:14.2px;">🏆 إنجازات التدفق العميق وتوزيع وقتك</strong>
              <span style="font-size:11.6px; color:var(--text-secondary);">تُسجّل تلقائياً وتتزامن مع السحابة</span>
            </div>
            <div class="v14-stars-summary-grid">
              <div class="v14-star-box is-white">
                <span class="v14-star-ico">☆ ✓✓</span>
                <strong class="ltr-isolate num-tab">${totals.white}</strong>
                <small>نجمة بيضاء (Cloze + أجناس)</small>
              </div>
              <div class="v14-star-box is-orange">
                <span class="v14-star-ico">🟠 ★</span>
                <strong class="ltr-isolate num-tab">${totals.orange}</strong>
                <small>نجمة برتقالية (حروف جر + أساسية)</small>
              </div>
              <div class="v14-star-box is-diamond">
                <span class="v14-star-ico">💎 ✓✓✓</span>
                <strong class="ltr-isolate num-tab">${totals.diamond}</strong>
                <small>نجمة ماسية (إملاء + استرجاع)</small>
              </div>
              <div class="v14-star-box is-blindfold">
                <span class="v14-star-ico">🙈 استماع أعمى</span>
                <strong class="ltr-isolate num-tab">${bfStats.avgBestPct !== null ? bfStats.avgBestPct + "%" : "—"}</strong>
                <small>${bfStats.storiesTested} نص • ${bfStats.blindQuizCount} اختبار سمعي</small>
              </div>
            </div>
            <div class="v14-time-split-box">
              <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; font-size:12px; font-weight:700; margin-bottom:6px;">
                <span>📖 قراءة: <b class="ltr-isolate num-tab">${formatDurationShort(tb.readingSec)}</b> (${rPct}%)</span>
                <span>🎧 استماع: <b class="ltr-isolate num-tab">${formatDurationShort(tb.listeningSec)}</b> (${lPct}%)</span>
                <span>✍️ حل وتدريب: <b class="ltr-isolate num-tab">${formatDurationShort(tb.practiceSec)}</b> (${pPct}%)</span>
              </div>
              <div class="v14-split-bar">
                <span style="width:${rPct}%; background:var(--info);"></span>
                <span style="width:${lPct}%; background:var(--accent);"></span>
                <span style="width:${pPct}%; background:var(--success);"></span>
              </div>
            </div>
          </div>
        `;
      })()}

      <!-- V7.0 3 Animated Apple-Style SVG Progress Rings -->
      <div class="rings-showcase">
        ${buildSvgRingCard(m.goalPct, m.goalPct + "%", "هدف الوقت اليومي", `${formatDurationShort(m.todaySec)} من ${m.goalMin} د`, "var(--accent)")}
        ${buildSvgRingCard(m.vocabTotal ? (m.unlockedCount / m.vocabTotal) * 100 : 0, `${m.unlockedCount}/${m.vocabTotal}`, "حصيلة المفردات", `متقنة: ${m.masteredCount} • قوالب: ${window.LBStorage.getPhrases().length}`, "var(--success)")}
        ${buildSvgRingCard(m.grammarAcc !== null ? m.grammarAcc : 0, m.grammarAcc !== null ? m.grammarAcc + "%" : "—", "دقة التمارين والقواعد", `${m.gTotal} تمرين محلول`, "var(--info)")}
      </div>

      ${window.LBScience && window.LBScience.buildSkillSpiderChartHtml ? window.LBScience.buildSkillSpiderChartHtml() : ""}

      ${buildWeeklyComparisonHtml((window.LBStorage.getState().studyStats || {}).dailySeconds || {})}

      <!-- Full KPI Grid -->
      <div class="insights-full-grid">
        <div class="insight-kpi primary-kpi">
          <div class="insight-kpi-label">⏱️ وقتك اليوم</div>
          <div class="insight-kpi-val num-tab" id="fullInsightTodayVal">${formatDurationShort(m.todaySec)}</div>
          <div class="insight-mini-bar"><div class="insight-mini-fill" style="width:${m.goalPct}%"></div></div>
          <div class="insight-kpi-sub" id="fullInsightTotalSub">الإجمالي: ${formatDurationShort(m.totalSec)}</div>
        </div>
        <div class="insight-kpi">
          <div class="insight-kpi-label">🔥 سلسلة الاستمرارية</div>
          <div class="insight-kpi-val">${m.streak} <small>${m.streak === 1 ? "يوم" : "أيام"}</small></div>
          <div class="insight-kpi-sub">إجمالي الأيام النشطة: ${m.activeDays}</div>
        </div>
        <div class="insight-kpi">
          <div class="insight-kpi-label">🧠 الكلمات المتعلّمة</div>
          <div class="insight-kpi-val"><span class="ltr-isolate num-tab">${m.unlockedCount} <small>/ ${m.vocabTotal}</small></span></div>
          <div class="insight-kpi-sub">متقنة ${m.masteredCount} • مراجعة ${m.reviewCount}</div>
        </div>
        <div class="insight-kpi">
          <div class="insight-kpi-label">📚 النصوص المنجزة</div>
          <div class="insight-kpi-val"><span class="ltr-isolate num-tab">${m.completedCount} <small>/ ${m.storiesTotal}</small></span></div>
          <div class="insight-kpi-sub">~${m.wordsRead} كلمة ألمانية مقروءة</div>
        </div>
        <div class="insight-kpi">
          <div class="insight-kpi-label">🎯 دقة التمارين</div>
          <div class="insight-kpi-val num-tab">${m.grammarAcc !== null ? m.grammarAcc + "%" : "—"}</div>
          <div class="insight-kpi-sub">${m.gTotal} تمرين محلول</div>
        </div>
        <div class="insight-kpi">
          <div class="insight-kpi-label">🗓️ الجلسات المحفوظة</div>
          <div class="insight-kpi-val num-tab">${m.sessions.length}</div>
          <div class="insight-kpi-sub">مسجّلة بالساعة والتاريخ</div>
        </div>
      </div>

      <!-- 7-Day Activity Chart -->
      <div class="panel">
        <div class="panel-header" style="margin-bottom:12px;">
          <h3>📊 نشاطك خلال آخر 7 أيام</h3>
          <span style="font-size:12px; color:var(--text-secondary);">هدفك اليومي: ${m.goalMin} دقيقة</span>
        </div>
        <div class="activity-bars-row">${barsHtml}</div>
      </div>

      <!-- V7.0 35-Day Study Heatmap -->
      <div class="panel">
        <div class="panel-header" style="margin-bottom:12px;">
          <h3>🔥 خريطة الالتزام الشهرية (آخر 35 يوماً)</h3>
          <span style="font-size:11.5px; color:var(--text-muted);">كلما زاد الوقت اغمقّ اللون</span>
        </div>
        ${build35DayHeatmapHtml((window.LBStorage.getState().studyStats || {}).dailySeconds || {})}
      </div>

      <!-- V7.0 Quantitative CEFR Roadmap to B2 -->
      <div class="panel">
        <div class="panel-header" style="margin-bottom:12px;">
          <h3>🗺️ خريطة الطريق الكمّية إلى B2</h3>
          <span style="font-size:11.5px; color:var(--text-muted);">تتحدث تلقائياً بأرقامك الحقيقية</span>
        </div>
        ${buildCefrRoadmapHtml(m)}
      </div>

      <!-- Saved Sessions Log -->
      <div class="panel">
        <div class="panel-header" style="margin-bottom:12px;">
          <h3>🗓️ سجل الجلسات المحفوظة (${m.sessions.length})</h3>
          ${m.sessions.length ? `<button type="button" class="btn btn-danger-soft btn-sm" id="clearAllSessionsBtn">🗑️ مسح السجل</button>` : ""}
        </div>
        <div class="session-log-list">${sessionsHtml}</div>
      </div>

      <!-- Grammar Diagnostics -->
      <div class="panel">
        <div class="panel-header" style="margin-bottom:12px;">
          <h3>📐 خريطة إتقان القواعد (الأضعف أولاً)</h3>
        </div>
        <div class="grammar-bar-list">${grammarHtml}</div>
      </div>

      <!-- Stories Error-Rate & Progress Tracker -->
      <div class="panel">
        <div class="panel-header" style="margin-bottom:12px;">
          <h3>📈 تقدم الدروس ومعدل الأخطاء</h3>
        </div>
        ${storyPerfHtml}
      </div>
    `;

    // Wire Save Session button
    const pomoBtn = mount.querySelector("#insightsOpenPomoBtn");
    if (pomoBtn) pomoBtn.addEventListener("click", () => { if (window.LBOpenTools) window.LBOpenTools.openPomodoroModal(); });
    const saveFullBtn = mount.querySelector("#saveSessionFullBtn");
    const noteInput = mount.querySelector("#sessionNoteInput");
    if (saveFullBtn) {
      saveFullBtn.addEventListener("click", () => {
        saveCurrentSession(noteInput ? noteInput.value : "");
      });
    }

    // Wire Delete individual session
    mount.querySelectorAll("[data-del-session]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.LBStorage.deleteStudySession(btn.dataset.delSession);
        renderFullInsightsPage();
        window.LBApp.showToast("تم حذف الجلسة من السجل.");
      });
    });

    // Wire Clear all sessions
    const clearBtn = mount.querySelector("#clearAllSessionsBtn");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        if (!confirm("هل تريد مسح سجل الجلسات المحفوظة بالكامل؟ (لن يتأثر إجمالي وقتك اليومي)")) return;
        window.LBStorage.clearAllStudySessions();
        renderFullInsightsPage();
        window.LBApp.showToast("تم مسح سجل الجلسات.");
      });
    }

    // Wire open story buttons
    mount.querySelectorAll("[data-insight-open-story]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.LBApp.openStoryById(btn.dataset.insightOpenStory);
      });
    });
  }

  function startLoop() {
    if (tickTimer) return;
    sessionStartTs = Date.now();
    isCounting = true;
    updateLiveTimeElements();

    tickTimer = setInterval(() => {
      const visible = document.visibilityState === "visible";
      const audioActive = !!(window.LBAudioReader && window.LBAudioReader.isPlaying());
      const idleMs = Date.now() - lastActivityAt;

      if (!visible || (!audioActive && idleMs > IDLE_LIMIT_MS)) {
        if (isCounting) {
          isCounting = false;
          flushTime();
          updateLiveTimeElements();
        }
        return;
      }

      isCounting = true;
      sessionSeconds += 1;
      unsavedDelta += 1;
      const act = detectCurrentStoryActivity();
      if (act) {
        if (!unsavedStoryDeltas[act.storyId]) unsavedStoryDeltas[act.storyId] = { reading: 0, listening: 0, practice: 0 };
        unsavedStoryDeltas[act.storyId][act.mode] += 1;
      }
      if (unsavedDelta >= 10) flushTime();
      if (sessionSeconds > 0 && sessionSeconds % 60 === 0 && window.LBCloudSync && window.LBCloudSync.notifyTimerTick) {
        flushTime();
        window.LBCloudSync.notifyTimerTick();
      }
      updateLiveTimeElements();
    }, 1000);
  }

  function markActivity() {
    lastActivityAt = Date.now();
    if (!isCounting && document.visibilityState === "visible" && tickTimer) {
      isCounting = true;
      updateLiveTimeElements();
    }
  }

  function init() {
    ["pointerdown", "keydown", "scroll", "touchstart"].forEach((ev) => {
      window.addEventListener(ev, markActivity, { passive: true, capture: true });
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        isCounting = false;
        flushTime();
        updateLiveTimeElements();
      } else {
        lastActivityAt = Date.now();
        if (tickTimer) {
          isCounting = true;
          updateLiveTimeElements();
        }
      }
    });

    window.addEventListener("pagehide", flushTime);
    window.addEventListener("beforeunload", flushTime);
    window.addEventListener("blur", flushTime);

    if (window.LBStorage && window.LBStorage.ready) {
      window.LBStorage.ready().then(evaluateStreakShieldsOnce).catch(() => {});
    } else {
      evaluateStreakShieldsOnce();
    }
    setTimeout(() => startLoop(), STARTUP_DELAY_MS);
  }

  function syncFromStorage() {
    unsavedDelta = 0;
    unsavedStoryDeltas = {};
    renderDashboard();
    updateLiveTimeElements();
    const fullMount = document.getElementById("fullInsightsContainer");
    if (fullMount && document.getElementById("view-insights")?.classList.contains("active")) {
      renderFullInsightsPage();
    }
  }

  return {
    init,
    syncFromStorage,
    renderDashboard,
    renderFullInsightsPage,
    saveCurrentSession,
    recordSessionWord,
    recordSessionQuiz,
    recordSessionStory,
    markPracticeActivity,
    formatTimeAr,
    formatDurationShort,
    flushTime,
    updateLiveTimeElements
  };
})();
