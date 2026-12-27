/* LeseBrücke V9.0 Scientific Acquisition Engine (100% Offline)
   1) Contextual Memory Decay Radar & 90-Second Rescue Sprint (FSRS-inspired)
   2) Daily 3-Quest Flow + Streak Shield System
   3) Back-Translation / Active Recall Mode (Arabic -> German Production)
   4) Living Grammar Encyclopedia (Auto-harvested across all stories)
   5) 5-Axis Skill Spider Chart (SVG Radar) */
window.LBScience = (function () {
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* =========================================================
     1. HOME DAILY 3-QUEST FLOW + MEMORY DECAY RADAR STRIP
     ========================================================= */
  function renderHomeScienceBlocks() {
    renderDailyQuestsCard();
    renderDecayRadarStrip();
  }

  function renderDailyQuestsCard() {
    const slot = document.getElementById("dailyQuestsSlot");
    if (!slot) return;
    const q = window.LBStorage.getDailyQuestProgress();
    const minDone = Math.floor(q.todaySec / 60);
    const minTarget = Math.round(q.goalSec / 60);

    slot.innerHTML = `
      <div class="quests-panel-card">
        <div class="quests-header-row">
          <div class="quests-title">
            <span>🎯 مهام اليوم الثلاث</span>
            ${q.allDone ? `<span class="crown-badge">👑 تاج اليوم مكتمل!</span>` : ""}
          </div>
          <span class="shield-badge" title="درع السلسلة يحمي سلسلتك تلقائياً لو فاتك يوم سفر أو انشغال (يُكتسب بإتمام المهام الثلاث)">
            🛡️ دروع السلسلة: <b class="num-tab">${q.shields}</b>
          </span>
        </div>

        <div class="quests-grid">
          <div class="quest-item ${q.q1Done ? "done" : ""}">
            <div class="quest-top">
              <span>${q.q1Done ? "✓" : "1."} مراجعة وإنقاذ الكلمات</span>
              <span class="ltr-isolate num-tab">${Math.min(q.wordsReviewed, q.wordsTarget)}/${q.wordsTarget}</span>
            </div>
            <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${Math.min(100, Math.round((q.wordsReviewed / q.wordsTarget) * 100))}%; ${q.q1Done ? "background:var(--success);" : ""}"></div></div>
            <div class="quest-sub">تخمين، إنقاذ ذاكرة، أو تحدّي</div>
          </div>

          <div class="quest-item ${q.q2Done ? "done" : ""}">
            <div class="quest-top">
              <span>${q.q2Done ? "✓" : "2."} القراءة اليومية</span>
              <span class="ltr-isolate num-tab">${q.completedToday > 0 ? "✓ درس" : `${minDone}/${minTarget} د`}</span>
            </div>
            <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${q.q2Done ? 100 : Math.min(100, Math.round((q.todaySec / q.goalSec) * 100))}%; ${q.q2Done ? "background:var(--success);" : ""}"></div></div>
            <div class="quest-sub">${minTarget} دقيقة قراءة أو إتمام نص</div>
          </div>

          <div class="quest-item ${q.q3Done ? "done" : ""}">
            <div class="quest-top">
              <span>${q.q3Done ? "✓" : "3."} جولة إنتاج نشط</span>
              <span class="ltr-isolate num-tab">${Math.min(q.productionActs, q.productionTarget)}/${q.productionTarget}</span>
            </div>
            <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${q.q3Done ? 100 : 0}%; ${q.q3Done ? "background:var(--success);" : ""}"></div></div>
            <div class="quest-sub">استرجاع عكسي، إملاء، Cloze أو كتابة</div>
          </div>
        </div>
      </div>
    `;
  }

  function renderDecayRadarStrip() {
    const slot = document.getElementById("decayRadarSlot");
    if (!slot) return;
    const data = window.LBStorage.getDueMemoryWords();
    if (!data.allTracked.length) {
      slot.innerHTML = "";
      return;
    }

    const urgentList = data.due.length ? data.due : data.soon;
    if (urgentList.length > 0) {
      const lowest = urgentList[0].memory.retrievabilityPct;
      const storiesSet = new Set(urgentList.map((x) => x.storyId));
      const isNowDue = data.due.length > 0;
      const msg = isNowDue
        ? `⚠️ <strong>${data.due.length}</strong> ${data.due.length === 1 ? "كلمة" : "كلمات"} من ${storiesSet.size} ${storiesSet.size === 1 ? "قصة" : "قصص"} تقترب من النسيان (أقل ثبات <span class="ltr-isolate num-tab">${lowest}%</span>)`
        : `🔔 <strong>${data.soon.length}</strong> كلمات ستتراجع ذاكرتك عنها خلال أقل من 24 ساعة`;

      slot.innerHTML = `
        <div class="decay-radar-strip">
          <div style="flex:1; min-width:200px;">
            <div style="font-size:11.5px; font-weight:800; color:var(--danger); margin-bottom:2px;">📡 رادار منحنى النسيان السياقي</div>
            <div style="font-size:13.2px; color:var(--text-primary);">${msg}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="launchMemoryRescueBtn">🛡️ أنقذها في 90 ثانية</button>
        </div>
      `;
      const btn = slot.querySelector("#launchMemoryRescueBtn");
      if (btn) btn.addEventListener("click", () => {
        if (window.LBVault && window.LBVault.openBuiltInAnkiDeck) window.LBVault.openBuiltInAnkiDeck("smart_due");
      });
    } else {
      const avgRet = Math.round(
        data.allTracked.reduce((s, x) => s + x.memory.retrievabilityPct, 0) / data.allTracked.length
      );
      slot.innerHTML = `
        <div class="decay-radar-strip healthy">
          <div style="flex:1; min-width:200px;">
            <div style="font-size:11.5px; font-weight:800; color:var(--success); margin-bottom:2px;">📡 رادار منحنى النسيان — الذاكرة مستقرة ✓</div>
            <div style="font-size:12.6px; color:var(--text-secondary);">متوسط ثبات مفرداتك (${data.allTracked.length} كلمة): <strong class="ltr-isolate num-tab" style="color:var(--success);">${avgRet}%</strong></div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="launchMemoryRescueBtn">🔁 مراجعة استباقية</button>
        </div>
      `;
      const btn = slot.querySelector("#launchMemoryRescueBtn");
      if (btn) btn.addEventListener("click", () => {
        if (window.LBVault && window.LBVault.openBuiltInAnkiDeck) window.LBVault.openBuiltInAnkiDeck("smart_due");
      });
    }
  }

  /* =========================================================
     3. BACK-TRANSLATION / ACTIVE RECALL MODE (#backTransModal)
     ========================================================= */
  let btSentences = [];
  let btIdx = 0;
  let btRevealed = false;
  let btShowHint = false;
  let btTypedDraft = "";
  let btRatings = { hard: 0, medium: 0, easy: 0 };

  function cleanWordCmp(w) {
    return String(w || "").replace(/[.,!?;:„“"«»()—–-]/g, "");
  }

  function buildBtDiff(userText, targetDe) {
    const expW = targetDe.trim() ? targetDe.trim().split(/\s+/) : [];
    const usrW = userText.trim() ? userText.trim().split(/\s+/) : [];
    const m = expW.length, n = usrW.length;
    const expL = expW.map((w) => cleanWordCmp(w).toLowerCase());
    const usrL = usrW.map((w) => cleanWordCmp(w).toLowerCase());
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = (expL[i] && expL[i] === usrL[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0, j = 0, ok = 0;
    const parts = [];
    while (i < m || j < n) {
      if (i < m && j < n && expL[i] && expL[i] === usrL[j]) {
        if (cleanWordCmp(usrW[j]) === cleanWordCmp(expW[i])) {
          ok++;
          parts.push(`<span class="diff-ok">${esc(expW[i])}</span>`);
        } else {
          parts.push(`<span class="diff-err">${esc(usrW[j])}</span><span class="diff-exp">${esc(expW[i])}</span>`);
        }
        i++; j++;
      } else if (i < m && (j === n || dp[i + 1][j] >= dp[i][j + 1])) {
        parts.push(`<span class="diff-exp">${esc(expW[i])}</span>`);
        i++;
      } else {
        parts.push(`<span class="diff-err">${esc(usrW[j])}</span>`);
        j++;
      }
    }
    const pct = m ? Math.round((ok / m) * 100) : 0;
    return { html: parts.join(" "), pct };
  }

  function renderBackTransBody() {
    const body = document.getElementById("backTransModalBody");
    if (!body) return;

    if (!btSentences.length || btIdx >= btSentences.length) {
      if (window.LBSfx) window.LBSfx.playCelebrate();
      body.innerHTML = `
        <div class="quiz-complete-card">
          <h4>🔄 أحسنت! أنهيت جولة الاسترجاع العكسي</h4>
          <p>النتيجة: 🟢 سهلة (${btRatings.easy}) • 🟡 متوسطة (${btRatings.medium}) • 🔴 صعبة (${btRatings.hard})<br/>تم رفع محور <strong>الإنتاج النشط</strong> في رادار مهاراتك تلقائياً!</p>
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="btRestartBtn">🔁 إعادة الجولة</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btFinishCloseBtn">إغلاق</button>
          </div>
        </div>
      `;
      body.querySelector("#btRestartBtn").addEventListener("click", () => {
        btIdx = 0; btRevealed = false; btShowHint = false; btTypedDraft = "";
        btRatings = { hard: 0, medium: 0, easy: 0 };
        renderBackTransBody();
      });
      body.querySelector("#btFinishCloseBtn").addEventListener("click", () => closeBackTransModal(false));
      return;
    }

    const item = btSentences[btIdx];
    const words = item.de.trim().split(/\s+/);
    const firstHint = words.slice(0, Math.min(2, words.length)).join(" ") + " ...";
    const pctBar = Math.round((btIdx / btSentences.length) * 100);

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; font-size:12.4px;">
        <span>الجملة <b class="ltr-isolate num-tab">${btIdx + 1}/${btSentences.length}</b></span>
        <span style="color:var(--text-secondary);">عدد الكلمات الألمانية: <b class="num-tab">${words.length}</b></span>
      </div>
      <div class="progress-bar-track" style="margin-bottom:14px;"><div class="progress-bar-fill" style="width:${pctBar}%"></div></div>

      <div style="font-size:12.2px; color:var(--text-secondary); margin-bottom:6px;">حاول قول أو كتابة هذه الجملة بالألمانية من ذاكرتك (كسر وهم الكفاءة):</div>
      <div class="bt-arabic-stage">${esc(item.ar)}</div>

      ${btShowHint ? `
        <div class="popup-hint" style="margin:0 0 10px;">
          💡 البداية: <strong class="ltr-isolate" style="font-family:var(--font-de);">${esc(firstHint)}</strong>
          ${item.ruleTitle ? `<br/>📐 القاعدة: <strong>${esc(item.ruleTitle)}</strong>` : ""}
        </div>
      ` : ""}

      ${!btRevealed ? `
        <textarea class="writing-textarea" id="btTypeInput" style="min-height:76px;" placeholder="اختياري: اكتب محاولتك بالألمانية للمقارنة التلقائية، أو قلها بصوتك مباشرة...">${esc(btTypedDraft)}</textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" id="btRevealBtn" style="flex:1;">👁️ كشف الجملة الألمانية ومقارنتها</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btHintBtn">💡 تلميح</button>
        </div>
      ` : `
        <div style="background:var(--bg-elevated); border:1px solid var(--success-border); border-radius:14px; padding:13px 14px; margin-bottom:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
            <span style="font-size:11.8px; font-weight:800; color:var(--success);">✓ الجملة الألمانية الأصلية:</span>
            <button type="button" class="icon-btn" id="btSpeakDeBtn" title="استماع" style="width:32px;height:32px;font-size:14px;">🔊</button>
          </div>
          <div class="ltr-isolate" style="text-align:left; font-family:var(--font-de); font-size:16.5px; font-weight:800; line-height:1.6;">${esc(item.de)}</div>
          ${btTypedDraft.trim() ? (() => {
            const d = buildBtDiff(btTypedDraft, item.de);
            return `<div class="dictation-diff-box" style="margin-top:8px; font-size:14px;"><div style="direction:rtl; text-align:right; font-family:var(--font-ar); font-size:11.5px; font-weight:800; color:var(--info); margin-bottom:4px;">مقارنة محاولتك (${d.pct}%):</div>${d.html}</div>`;
          })() : ""}
        </div>

        <div class="mirror-bar" id="btVoiceMirrorBar"></div>

        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:4px;">قيّم استرجاعك لهذه الجملة للانتقال للتالية:</div>
        <div class="bt-rating-row">
          <button type="button" class="srs-rate-btn r-again" data-bt-rate="hard"><span>🔴 صعبة</span><small>تحتاج تكراراً</small></button>
          <button type="button" class="srs-rate-btn r-hard" data-bt-rate="medium"><span>🟡 متوسطة</span><small>مع تردد خفيف</small></button>
          <button type="button" class="srs-rate-btn r-easy" data-bt-rate="easy"><span>🟢 سهلة</span><small>أنتجتها بسلاسة</small></button>
        </div>
      `}
    `;

    if (!btRevealed) {
      const ta = body.querySelector("#btTypeInput");
      if (ta) ta.addEventListener("input", () => { btTypedDraft = ta.value; });
      body.querySelector("#btHintBtn").addEventListener("click", () => {
        btShowHint = true;
        renderBackTransBody();
      });
      body.querySelector("#btRevealBtn").addEventListener("click", () => {
        if (ta) btTypedDraft = ta.value;
        btRevealed = true;
        renderBackTransBody();
        window.LBReader.speakGerman(item.de);
      });
    } else {
      body.querySelector("#btSpeakDeBtn").addEventListener("click", () => window.LBReader.speakGerman(item.de));
      const mBar = body.querySelector("#btVoiceMirrorBar");
      if (mBar && window.LBLabs && window.LBLabs.wireVoiceMirrorBar) {
        window.LBLabs.wireVoiceMirrorBar(mBar, item.de);
      }
      body.querySelectorAll("[data-bt-rate]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const r = btn.dataset.btRate;
          btRatings[r] = (btRatings[r] || 0) + 1;
          window.LBStorage.recordSkillActivity("backTranslations", 1);
          if (window.LBSfx) { if (r === "hard") window.LBSfx.playWrong(); else window.LBSfx.playCorrect(); }
          if (window.LBLabs) window.LBLabs.cleanupMirrorRecording();
          btIdx++;
          btRevealed = false;
          btShowHint = false;
          btTypedDraft = "";
          renderBackTransBody();
        });
      });
    }
  }

  function openBackTransModal() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) { window.LBApp.showToast("افتح قصة أولاً لتشغيل الاسترجاع العكسي."); return; }

    const list = [];
    if (Array.isArray(story.sentences)) {
      story.sentences.forEach((pArr) => {
        (pArr || []).forEach((s) => {
          if (s && s.de && s.ar) list.push(s);
        });
      });
    }
    if (!list.length && Array.isArray(story.paragraphTranslationsAr) && story.paragraphTranslationsAr.length) {
      (story.paragraphs || []).forEach((p, idx) => {
        if (story.paragraphTranslationsAr[idx]) {
          list.push({
            de: p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1").trim(),
            ar: story.paragraphTranslationsAr[idx]
          });
        }
      });
    }

    if (!list.length) {
      window.LBApp.showToast("هذا النص لا يحتوي على ترجمة عربية مدمجة للاسترجاع العكسي.");
      return;
    }

    btSentences = list;
    btIdx = 0;
    btRevealed = false;
    btShowHint = false;
    btTypedDraft = "";
    btRatings = { hard: 0, medium: 0, easy: 0 };

    const modal = document.getElementById("backTransModal");
    if (modal) {
      document.getElementById("backTransStoryTitle").textContent = `${story.titleDe} — ${story.titleAr}`;
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("backTransModal");
    }
    renderBackTransBody();
  }

  function closeBackTransModal(fromHistory = false) {
    if (window.LBLabs) window.LBLabs.cleanupMirrorRecording();
    const modal = document.getElementById("backTransModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) window.LBHistory.popOverlay("backTransModal");
    renderHomeScienceBlocks();
  }

  /* =========================================================
     4. LIVING GRAMMAR ENCYCLOPEDIA (#view-grammar)
     ========================================================= */
  let grammarEncycFilter = "all"; // "all" | "weak" | "syntax" | "preps"
  let grammarVisibleLimit = 25;
  let _grammarCacheSig = "";
  let _grammarCacheData = null;

  function harvestGrammarEncyclopedia() {
    const stories = window.LBStorage.getAllStories();
    const gStats = (window.LBStorage.getState().grammarStats) || {};
    const sig = stories.map((s) => s.id).join("|") + "::" + Object.keys(gStats).length + ":" + Object.values(gStats).reduce((sum, x) => sum + (x.right || 0) + (x.wrong || 0), 0);
    if (_grammarCacheData && _grammarCacheSig === sig) return _grammarCacheData;
    const entries = [];

    stories.forEach((story) => {
      // 1. Complex analyzed sentences (✦)
      (story.sentences || []).forEach((pArr) => {
        (pArr || []).forEach((s) => {
          if (!s || !s.isComplex) return;
          const tag = s.ruleTitle || "Satzbau";
          const st = gStats[tag];
          const total = st ? (st.right || 0) + (st.wrong || 0) : 0;
          const acc = total ? Math.round(((st.right || 0) / total) * 100) : null;
          entries.push({
            id: `syn::${story.id}::${entries.length}`,
            kind: "syntax",
            title: tag,
            storyId: story.id,
            storyTitleDe: story.titleDe,
            level: story.level,
            de: s.de,
            ar: s.ar || "",
            chunks: s.chunks || [],
            explanationAr: s.explanationAr || "",
            miniExercise: s.miniExercise || null,
            acc,
            total
          });
        });
      });

      // 2. Verbs with fixed prepositions / reflexive patterns from vocab
      (story.vocab || []).forEach((v) => {
        const lemma = v.lemma || "";
        const gNote = v.grammarNote || "";
        if (/\+\s*(Dat|Akk|Präp)|\b(bei|auf|für|mit|über|an|vor)\s*\(/i.test(`${lemma} ${gNote}`) || /^sich\s+/i.test(v.wordDe || "")) {
          entries.push({
            id: `prep::${story.id}::${v.id}`,
            kind: "preps",
            title: `${v.wordDe} — ${v.meaningAr}`,
            storyId: story.id,
            storyTitleDe: story.titleDe,
            level: story.level,
            de: v.sentenceDe || v.wordDe,
            ar: v.sentenceAr || "",
            chunks: [{ part: v.lemma || v.wordDe, role: "القالب النحوي" }],
            explanationAr: v.grammarNote || v.contextNoteAr || "",
            miniExercise: null,
            acc: null,
            total: 0
          });
        }
      });
    });

    _grammarCacheSig = sig;
    _grammarCacheData = entries;
    return entries;
  }

  function renderGrammarEncyclopedia() {
    const mount = document.getElementById("grammarEncycContainer");
    if (!mount) return;
    const q = (document.getElementById("grammarEncycSearch")?.value || "").trim().toLowerCase();
    const all = harvestGrammarEncyclopedia();

    const filtered = all.filter((e) => {
      if (grammarEncycFilter === "syntax" && e.kind !== "syntax") return false;
      if (grammarEncycFilter === "preps" && e.kind !== "preps") return false;
      if (grammarEncycFilter === "weak" && (e.acc === null || e.acc >= 75)) return false;
      if (q) {
        const hay = `${e.title} ${e.de} ${e.ar} ${e.explanationAr} ${e.storyTitleDe}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const countEl = document.getElementById("grammarEncycCount");
    if (countEl) countEl.textContent = `${filtered.length} قاعدة ونموذج`;

    if (!filtered.length) {
      mount.innerHTML = `<div class="empty-state">لا توجد قواعد مطابقة للبحث أو الفلتر الحالي.</div>`;
      return;
    }

    const slice = filtered.slice(0, grammarVisibleLimit);
    const rem = filtered.length - slice.length;
    mount.innerHTML = slice.map((e, idx) => {
      const accBadge = e.acc !== null
        ? `<span class="stability-pill ${e.acc >= 80 ? "high" : (e.acc >= 60 ? "mid" : "low")}">دقة: ${e.acc}% (${e.total})</span>`
        : `<span class="stability-pill" style="background:var(--bg-elevated); color:var(--text-muted);">${e.kind === "preps" ? "فعل / قالب" : "تركيب جملة"}</span>`;

      const chunksHtml = (e.chunks || []).map((c) => `
        <div class="syntax-chunk">
          <span class="part">${esc(c.part)}</span>
          <span class="role">${esc(c.role)}</span>
        </div>
      `).join("");

      const miniExHtml = e.miniExercise ? `
        <div class="mini-ex-box" style="margin-top:10px; margin-bottom:0;" data-genc-ex="${idx}">
          <div class="mini-ex-title">⚡ اختبر نفسك في هذه القاعدة:</div>
          <p class="quiz-q-de" style="font-size:14px; margin-bottom:4px;">${esc(e.miniExercise.promptDe)}</p>
          <p class="quiz-q-ar" style="font-size:12.2px; margin-bottom:7px;">${esc(e.miniExercise.promptAr)}</p>
          <div class="quiz-choices">
            ${(e.miniExercise.options || []).map((opt, oi) => `
              <button type="button" class="quiz-choice-btn" style="padding:7px 10px; font-size:13.2px;" data-genc-opt="${oi}">${esc(opt)}</button>
            `).join("")}
          </div>
          <div class="quiz-feedback"></div>
        </div>
      ` : "";

      return `
        <article class="grammar-encyc-card">
          <div class="grammar-encyc-head">
            <div>
              <h4 class="grammar-encyc-title">${e.kind === "preps" ? "🔗" : "✦"} ${esc(e.title)}</h4>
              <div class="grammar-encyc-sub">المصدر: <span class="ltr-isolate">${esc(e.storyTitleDe)}</span> • <span class="ltr-isolate">${esc(e.level)}</span></div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              ${accBadge}
              <button type="button" class="icon-btn" data-genc-speak="${esc(e.de)}" title="استماع للمثال" style="width:32px;height:32px;font-size:14px;">🔊</button>
              <button type="button" class="btn btn-secondary btn-sm" data-genc-story="${esc(e.storyId)}" style="padding:5px 9px; font-size:11.5px;">فتح القصة ←</button>
            </div>
          </div>

          <div class="sent-inspect-de" style="font-size:15px; padding:10px 12px; margin-bottom:8px;">${esc(e.de)}</div>
          ${e.ar ? `<div style="font-size:13.2px; color:var(--text-secondary); margin-bottom:8px;">${esc(e.ar)}</div>` : ""}
          ${chunksHtml ? `<div class="syntax-chunks">${chunksHtml}</div>` : ""}
          ${e.explanationAr ? `<p class="syntax-explain" style="font-size:13px; margin-top:6px;">${esc(e.explanationAr)}</p>` : ""}
          ${miniExHtml}
        </article>
      `;
    }).join("") + (rem > 0 ? `<div class="load-more-wrap"><button type="button" class="btn btn-secondary btn-sm" id="grammarLoadMoreBtn">⬇️ عرض المزيد من القواعد (${Math.min(25, rem)} من أصل ${rem} متبقية)</button></div>` : "");
    const gLmBtn = mount.querySelector("#grammarLoadMoreBtn");
    if (gLmBtn) gLmBtn.addEventListener("click", () => { grammarVisibleLimit += 25; renderGrammarEncyclopedia(); });

    mount.querySelectorAll("[data-genc-speak]").forEach((b) => {
      b.addEventListener("click", () => window.LBReader.speakGerman(b.dataset.gencSpeak));
    });
    mount.querySelectorAll("[data-genc-story]").forEach((b) => {
      b.addEventListener("click", () => window.LBApp.openStoryById(b.dataset.gencStory));
    });
    mount.querySelectorAll("[data-genc-ex]").forEach((box) => {
      const entry = filtered[Number(box.dataset.gencEx)];
      if (!entry || !entry.miniExercise) return;
      const ex = entry.miniExercise;
      const fb = box.querySelector(".quiz-feedback");
      box.querySelectorAll("[data-genc-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ok = Number(btn.dataset.gencOpt) === ex.correctIndex;
          box.querySelectorAll("[data-genc-opt]").forEach((x) => {
            x.disabled = true;
            if (Number(x.dataset.gencOpt) === ex.correctIndex) x.classList.add("correct");
          });
          if (!ok) btn.classList.add("wrong");
          if (window.LBSfx) { if (ok) window.LBSfx.playCorrect(); else window.LBSfx.playWrong(); }
          window.LBStorage.recordGrammarAttempt(entry.title, ok);
          fb.className = `quiz-feedback show ${ok ? "ok" : "err"}`;
          fb.textContent = (ok ? "✓ " : "✕ ") + (ex.feedbackAr || "");
        });
      });
    });
  }

  /* =========================================================
     5. 5-AXIS SKILL SPIDER CHART (SVG RADAR)
     ========================================================= */
  function computeFiveSkillAxes() {
    const state = window.LBStorage.getState();
    const stories = window.LBStorage.getAllStories();
    const allVocab = window.LBStorage.getAllVocabWithStory();
    const act = state.skillActivity || { dictations: 0, audioPlays: 0, backTranslations: 0, clozeSolved: 0, shadowings: 0 };

    // 1. Reading (0..100): completed ratio + fluency average
    const completedCnt = stories.filter((s) => state.completedStories.includes(s.id)).length;
    const readRatio = stories.length ? completedCnt / stories.length : 0;
    const fluencyScores = stories
      .map((s) => window.LBStorage.getStoryFluencyScore(s))
      .filter((f) => f && f.hasActivity);
    const avgFluency = fluencyScores.length
      ? fluencyScores.reduce((sum, f) => sum + f.pct, 0) / fluencyScores.length
      : 70;
    const readingScore = Math.min(100, Math.round(readRatio * 65 + (avgFluency / 100) * 35));

    // 2. Vocabulary (0..100): unlocked ratio + average SRS stability
    const dueInfo = window.LBStorage.getDueMemoryWords();
    const unlockedRatio = allVocab.length ? dueInfo.allTracked.length / allVocab.length : 0;
    const avgRet = dueInfo.allTracked.length
      ? dueInfo.allTracked.reduce((s, x) => s + x.memory.retrievabilityPct, 0) / dueInfo.allTracked.length
      : 0;
    const vocabScore = Math.min(100, Math.round(unlockedRatio * 55 + (avgRet / 100) * 45));

    // 3. Grammar (0..100): accuracy weighted by volume
    const gVals = Object.values(state.grammarStats || {});
    let gR = 0, gT = 0;
    gVals.forEach((x) => { gR += x.right || 0; gT += (x.right || 0) + (x.wrong || 0); });
    const gAcc = gT > 0 ? (gR / gT) : 0;
    const gVol = Math.min(1, gT / 12);
    const grammarScore = Math.min(100, Math.round(gAcc * 75 + gVol * 25));

    // 4. Listening & Dictation (0..100)
    const listenPoints = (act.audioPlays || 0) * 8 + (act.dictations || 0) * 14 + completedCnt * 12;
    const listeningScore = Math.min(100, Math.round(listenPoints));

    // 5. Active Production (0..100): Back-Translation + Micro-Writing + Cloze + Voice Shadowing + Phrases
    const writingCnt = Object.values(state.writings || {}).filter((w) => w && w.text && w.text.trim()).length;
    const phraseCnt = (state.phrases || []).length;
    const akSt = state.ankiStats || { voiceReviews: 0, typeReviews: 0 };
    const prodPoints =
      (act.backTranslations || 0) * 8 +
      ((akSt.voiceReviews || 0) + (akSt.typeReviews || 0)) * 4 +
      writingCnt * 22 +
      (act.clozeSolved || 0) * 3 +
      (act.shadowings || 0) * 10 +
      phraseCnt * 6;
    const productionScore = Math.min(100, Math.round(prodPoints));

    return [
      { key: "reading",    label: "القراءة",   score: Math.max(8, readingScore),    tip: "افتح قصة جديدة في الوضع البسيط لتعزيز سلاسة القراءة." },
      { key: "vocab",      label: "المفردات",  score: Math.max(8, vocabScore),      tip: "شغّل رادار إنقاذ الكلمات أو أضف جسور تذكّر لمفرداتك." },
      { key: "grammar",    label: "القواعد",   score: Math.max(8, grammarScore),    tip: "افتح موسوعة القواعد واختبر نفسك في القواعد الأقل دقة." },
      { key: "listening",  label: "الاستماع",  score: Math.max(8, listeningScore),  tip: "استخدم القراءة الصوتية التفاعلية ومختبر الإملاء الأعمى." },
      { key: "production", label: "الإنتاج",   score: Math.max(8, productionScore), tip: "جرّب الاسترجاع العكسي (🔄) أو الكتابة المصغّرة بعد القصة." }
    ];
  }

  function buildSkillSpiderChartHtml() {
    const axes = computeFiveSkillAxes();
    const cx = 130;
    const cy = 124;
    const maxR = 84;
    const N = axes.length;

    const pt = (idx, radius) => {
      const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / N;
      return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
    };

    const gridRings = [0.25, 0.5, 0.75, 1.0].map((frac) => {
      const pts = axes.map((_, i) => {
        const p = pt(i, maxR * frac);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(" ");
      return `<polygon class="radar-grid-poly" points="${pts}"/>`;
    }).join("");

    const spokes = axes.map((_, i) => {
      const p = pt(i, maxR);
      return `<line class="radar-axis-line" x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}"/>`;
    }).join("");

    const dataPts = axes.map((a, i) => pt(i, (a.score / 100) * maxR));
    const polyStr = dataPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const dots = dataPts.map((p) => `<circle class="radar-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.2"/>`).join("");

    const labels = axes.map((a, i) => {
      const p = pt(i, maxR + 22);
      const anchor = Math.abs(p.x - cx) < 12 ? "middle" : (p.x > cx ? "start" : "end");
      return `<text class="radar-label" x="${p.x.toFixed(1)}" y="${(p.y + 4).toFixed(1)}" text-anchor="${anchor}">${esc(a.label)}</text>`;
    }).join("");

    const weakest = axes.slice().sort((a, b) => a.score - b.score)[0];

    const listHtml = axes.map((a) => `
      <div class="radar-axis-row">
        <div class="radar-axis-row-top">
          <span>${esc(a.label)}</span>
          <span class="ltr-isolate num-tab" style="color:${a.score >= 70 ? "var(--success)" : (a.score >= 40 ? "var(--warning)" : "var(--accent)")};">${a.score}%</span>
        </div>
        <div class="progress-bar-track" style="margin-top:0;">
          <div class="progress-bar-fill" style="width:${a.score}%;"></div>
        </div>
      </div>
    `).join("");

    return `
      <div class="panel">
        <div class="panel-header" style="margin-bottom:12px;">
          <h3>🕸️ رادار المهارات الخماسي (5-Axis Balance)</h3>
          <span style="font-size:11.5px; color:var(--text-muted);">وازن المحاور الخمسة للوصول إلى B2</span>
        </div>
        <div class="radar-panel-grid">
          <div class="radar-svg-stage">
            <svg class="radar-svg" viewBox="0 0 260 248" aria-label="رادار المهارات الخماسي">
              ${gridRings}
              ${spokes}
              <polygon class="radar-data-poly" points="${polyStr}"/>
              ${dots}
              ${labels}
            </svg>
          </div>
          <div class="radar-axis-list">${listHtml}</div>
        </div>
        <div class="radar-coach-tip">
          <span>💡 المحور الأضعف الآن هو <strong>«${esc(weakest.label)}» (${weakest.score}%)</strong> — ${esc(weakest.tip)}</span>
        </div>
      </div>
    `;
  }

  /* =========================================================
     INIT & EVENT WIRING
     ========================================================= */
  function init() {
    // Back-Translation Modal
    const btOpenBtn = document.getElementById("openBackTransBtn");
    if (btOpenBtn) btOpenBtn.addEventListener("click", openBackTransModal);
    const btCloseBtn = document.getElementById("closeBackTransModalBtn");
    if (btCloseBtn) btCloseBtn.addEventListener("click", () => closeBackTransModal(false));
    const btModal = document.getElementById("backTransModal");
    if (btModal) btModal.addEventListener("click", (e) => { if (e.target === btModal) closeBackTransModal(false); });

    // Living Grammar Encyclopedia Debounced Search (180ms) & Filter Pills
    const gSearch = document.getElementById("grammarEncycSearch");
    if (gSearch) {
      let gDeb = null;
      gSearch.addEventListener("input", () => {
        clearTimeout(gDeb);
        gDeb = setTimeout(() => { grammarVisibleLimit = 25; renderGrammarEncyclopedia(); }, 180);
      });
    }
    document.querySelectorAll("[data-genc-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        grammarEncycFilter = btn.dataset.gencFilter;
        grammarVisibleLimit = 25;
        document.querySelectorAll("[data-genc-filter]").forEach((b) => b.classList.toggle("active", b === btn));
        renderGrammarEncyclopedia();
      });
    });

    const backFromGrammar = document.getElementById("backFromGrammarBtn");
    if (backFromGrammar) {
      backFromGrammar.addEventListener("click", () => {
        if (window.LBHistory) window.LBHistory.goBackOrHome(() => window.LBApp.switchView("library"));
        else window.LBApp.switchView("library");
      });
    }
  }

  return {
    init,
    renderHomeScienceBlocks,
    openBackTransModal,
    closeBackTransModal,
    renderGrammarEncyclopedia,
    harvestGrammarEncyclopedia,
    computeFiveSkillAxes,
    buildSkillSpiderChartHtml
  };
})();
