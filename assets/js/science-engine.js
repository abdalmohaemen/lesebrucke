/* LeseBrücke V9.0 Scientific Acquisition Engine (100% Offline)
   1) Contextual Memory Decay Radar & 90-Second Rescue Sprint (FSRS-inspired)
   2) Daily 3-Quest Flow + Streak Shield System
   3) Back-Translation / Active Recall Mode (Arabic -> German Production)
   4) Living Grammar Encyclopedia (Auto-harvested across all stories)
   5) 5-Axis Skill Spider Chart (SVG Radar) */
window.LBScience = (function () {
  const esc = (str) => window.LBUtils.esc(str);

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
     3. ADAPTIVE SCAFFOLDING BACK-TRANSLATION (#backTransModal — V14.0)
     - Randomly picks 3-5 rich sentences from the story
     - Round 1 shows generous scaffolding hints (difficult words, adverbs, adjectives, connectors)
     - Any sentence solved with <85% accuracy OR >18% hint dependency is automatically re-queued
       with progressively LESS scaffolding (rich -> light -> none) until mastered with low/zero hints!
     ========================================================= */
  const GERMAN_SCAFFOLD_LEXICON = {
    "plötzlich": { ar: "فجأةً", tag: "ظرف" }, "trotzdem": { ar: "ومع ذلك", tag: "رابط/ظرف" },
    "deshalb": { ar: "لذلك", tag: "رابط/ظرف" }, "obwohl": { ar: "بالرغم من أن", tag: "رابط" },
    "eigentlich": { ar: "في الحقيقة / أصلاً", tag: "ظرف" }, "sofort": { ar: "فوراً", tag: "ظرف" },
    "leider": { ar: "للأسف", tag: "ظرف" }, "manchmal": { ar: "أحياناً", tag: "ظرف" },
    "wirklich": { ar: "حقاً", tag: "ظرف" }, "bewusst": { ar: "بوعي", tag: "ظرف/صفة" },
    "vorsichtig": { ar: "بحذر", tag: "ظرف/صفة" }, "behutsam": { ar: "برفق", tag: "ظرف/صفة" },
    "herzlich": { ar: "بحرارة / من القلب", tag: "ظرف/صفة" }, "stattdessen": { ar: "وبدلاً من ذلك", tag: "ظرف" },
    "zunächst": { ar: "في البداية", tag: "ظرف" }, "völlig": { ar: "تماماً", tag: "ظرف" },
    "langsam": { ar: "ببطء", tag: "ظرف/صفة" }, "leise": { ar: "بهدوء", tag: "ظرف/صفة" },
    "schnell": { ar: "بسرعة", tag: "ظرف/صفة" }, "vorher": { ar: "مسبقاً", tag: "ظرف" },
    "danach": { ar: "بعد ذلك", tag: "ظرف" }, "früher": { ar: "سابقاً", tag: "ظرف" },
    "gemeinsam": { ar: "معاً", tag: "ظرف" }, "einfach": { ar: "ببساطة / بسيط", tag: "ظرف/صفة" },
    "genau": { ar: "بدقة", tag: "ظرف" }, "ständig": { ar: "باستمرار", tag: "ظرف" },
    "schließlich": { ar: "وأخيراً", tag: "ظرف" }, "immer": { ar: "دائماً", tag: "ظرف" },
    "oft": { ar: "غالباً", tag: "ظرف" }, "selten": { ar: "نادراً", tag: "ظرف" },
    "ruhig": { ar: "هادئ / بهدوء", tag: "صفة/ظرف" }, "ruhiger": { ar: "بهدوء أكبر", tag: "صفة" },
    "zufrieden": { ar: "راضٍ", tag: "صفة" }, "neugierig": { ar: "فضولي", tag: "صفة" },
    "sorgfältig": { ar: "بدقة وعناية", tag: "صفة/ظرف" }, "erleichtert": { ar: "مرتاح البال", tag: "صفة" },
    "entspannt": { ar: "مسترخٍ", tag: "صفة" }, "peinlich": { ar: "محرج", tag: "صفة" },
    "dringend": { ar: "عاجل", tag: "صفة" }, "wertvoll": { ar: "ثمين", tag: "صفة" },
    "wertvoller": { ar: "أثمن", tag: "صفة" }, "schwer": { ar: "ثقيل / صعب", tag: "صفة" },
    "schweres": { ar: "ثقيل", tag: "صفة" }, "schweren": { ar: "الثقيل", tag: "صفة" },
    "leichter": { ar: "أخفّ / أسهل", tag: "صفة" }, "nassen": { ar: "مبتلّة", tag: "صفة" },
    "knapp": { ar: "ضيق / شحيح", tag: "صفة" }, "sicher": { ar: "بثقة / آمن", tag: "صفة" },
    "unnötige": { ar: "غير ضرورية", tag: "صفة" }, "unnötigen": { ar: "غير الضروري", tag: "صفة" },
    "handgeschriebene": { ar: "مكتوبة بخط اليد", tag: "صفة" }, "berührt": { ar: "متأثّر", tag: "صفة" },
    "beschwingt": { ar: "منتعش وخفيف الخطى", tag: "صفة" }, "stillen": { ar: "الهادئ", tag: "صفة" },
    "schmalen": { ar: "النحيل", tag: "صفة" }, "dicke": { ar: "سميكة", tag: "صفة" },
    "klares": { ar: "واضح", tag: "صفة" }, "leeres": { ar: "فارغ", tag: "صفة" },
    "freundlich": { ar: "بلطف", tag: "ظرف/صفة" }, "klug": { ar: "بذكاء", tag: "ظرف/صفة" },
    "damit": { ar: "لكي", tag: "رابط" }, "weil": { ar: "لأن", tag: "رابط" },
    "wenn": { ar: "عندما / إذا", tag: "رابط" }, "als": { ar: "عندما (ماضي)", tag: "رابط" },
    "außerdem": { ar: "بالإضافة لذلك", tag: "ظرف" }
  };

  let btStoryRef = null;
  let btDeck = [];
  let btQueue = [];
  let btCurEntry = null;
  let btChecked = false;
  let btLastDiff = null;
  let btLastHintPct = 0;
  let btLastPassed = false;
  let btLastTier = "rich";
  let btTypedDraft = "";
  let btExtraHintLevel = 0;
  let btSessionHintsCount = 0;
  let btSessionHardWords = [];

  function extractSentenceHints(sentenceDe, story) {
    const words = sentenceDe.trim().split(/\s+/).filter(Boolean);
    const primMap = new Map();
    const secMap = new Map();

    (story && story.vocab ? story.vocab : []).forEach((v) => {
      if (!v || !v.wordDe) return;
      const base = v.wordDe.replace(/^(der|die|das|sich)\s+/i, "").trim().toLowerCase();
      primMap.set(base, { ar: v.meaningAr, tag: "كلمة أساسية" });
      base.split(/\s+/).forEach((part) => { if (part.length >= 4) primMap.set(part, { ar: v.meaningAr, tag: "كلمة أساسية" }); });
    });

    Object.entries((story && story.secondaryVocab) || {}).forEach(([k, ar]) => {
      secMap.set(k.toLowerCase(), { ar, tag: "كلمة مساعدة" });
    });

    const hints = [];
    const seen = new Set();
    words.forEach((rawW) => {
      const clean = window.LBUtils.cleanWord(rawW);
      const low = clean.toLowerCase();
      if (!clean || clean.length < 3 || seen.has(low)) return;

      let match = null, priority = 0;
      if (GERMAN_SCAFFOLD_LEXICON[low]) { match = GERMAN_SCAFFOLD_LEXICON[low]; priority = 3; }
      else if (primMap.has(low)) { match = primMap.get(low); priority = 4; }
      else if (secMap.has(low)) { match = secMap.get(low); priority = 2; }
      else if (clean.length >= 8) { match = { ar: "كلمة طويلة", tag: "بنية" }; priority = 1; }

      if (match) {
        seen.add(low);
        hints.push({ word: clean, ar: match.ar, tag: match.tag, priority });
      }
    });

    hints.sort((a, b) => b.priority - a.priority);
    return hints;
  }

  function computeCurrentHintRatio(entry) {
    const totalWords = Math.max(1, entry.de.trim().split(/\s+/).length);
    let revealed = 0;
    if (entry.scaffoldTier === "rich") revealed += Math.min(entry.hints.length, 5);
    else if (entry.scaffoldTier === "light") revealed += Math.min(entry.hints.length, 2);
    if (btExtraHintLevel === 1) revealed += 2;
    else if (btExtraHintLevel >= 2) revealed += Math.ceil(totalWords * 0.65);
    return Math.min(100, Math.round((revealed / totalWords) * 100));
  }

  function advanceToNextBtItem() {
    if (!btQueue.length) {
      btCurEntry = null;
      renderBackTransBody();
      return;
    }
    const nextIdx = btQueue.shift();
    btCurEntry = btDeck[nextIdx];
    btChecked = false;
    btLastDiff = null;
    btLastHintPct = 0;
    btLastPassed = false;
    btLastTier = btCurEntry ? btCurEntry.scaffoldTier : "none";
    btTypedDraft = "";
    btExtraHintLevel = 0;
    renderBackTransBody();
  }

  function renderBackTransBody() {
    const body = document.getElementById("backTransModalBody");
    if (!body) return;

    const masteredCount = btDeck.filter((x) => x.mastered).length;
    const totalDeck = btDeck.length;

    if (!btCurEntry || masteredCount === totalDeck) {
      const avgFinalHint = totalDeck
        ? Math.round(btDeck.reduce((s, x) => s + (x.finalHintRatio || 0), 0) / totalDeck)
        : 0;

      let diamondBanner = "";
      if (btStoryRef && window.LBStorage.updateStoryMastery) {
        window.LBStorage.recordBackTransTelemetry(totalDeck, btSessionHintsCount, avgFinalHint, btSessionHardWords);
        const res = window.LBStorage.updateStoryMastery(btStoryRef.id, {
          backTransPassed: true,
          backTransHintRatio: avgFinalHint
        });
        if (window.LBQuiz && window.LBQuiz.renderExercises) window.LBQuiz.renderExercises(btStoryRef);
        if (window.LBApp && window.LBApp.refreshCounters) window.LBApp.refreshCounters();

        if (res.newlyEarned.includes("diamond")) {
          diamondBanner = `<div style="margin:10px 0; padding:11px; border-radius:12px; background:linear-gradient(135deg, rgba(56,189,248,0.18), rgba(167,139,250,0.18)); border:1.5px solid var(--info-border); font-weight:800; font-size:13.5px;">💎✓✓✓ مبروك! حصلت على النجمة الماسية و3 علامات صح للنص وسُجّلت في إنجازاتك!</div>`;
        } else if (!res.mastery.dictationPassed) {
          diamondBanner = `<div style="margin:10px 0; padding:9px 11px; border-radius:11px; background:var(--info-soft); border:1px solid var(--info-border); font-size:12.4px;">✅ أتممت الاسترجاع العكسي بتلميحات منخفضة (<strong class="ltr-isolate">${avgFinalHint}%</strong>)! تبقّى فقط <strong>2–3 جمل إملاء عشوائي</strong> لنيل <strong>النجمة الماسية 💎 ✓✓✓</strong>.</div>`;
        }
      }

      if (window.LBSfx) window.LBSfx.playCelebrate();
      body.innerHTML = `
        <div class="quiz-complete-card">
          <h4>🔄 إتقان كامل للاسترجاع العكسي التكيّفي!</h4>
          <p>أتقنت <strong class="ltr-isolate num-tab">${totalDeck}/${totalDeck}</strong> جمل عشوائية بنسبة اعتماد نهائي على التلميحات: <strong class="ltr-isolate num-tab" style="color:var(--success);">${avgFinalHint}%</strong> فقط!</p>
          ${diamondBanner}
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin-top:10px;">
            <button type="button" class="btn btn-primary btn-sm" id="btRestartBtn">🎲 جولة جديدة (جمل عشوائية)</button>
            ${(btStoryRef && !window.LBStorage.getStoryMastery(btStoryRef.id).dictationPassed)
              ? `<button type="button" class="btn btn-info btn-sm" id="btGoDictationBtn">✍️ أكمل جولة الإملاء للماسية 💎</button>`
              : ""}
            <button type="button" class="btn btn-secondary btn-sm" id="btFinishCloseBtn">إغلاق</button>
          </div>
        </div>
      `;
      body.querySelector("#btRestartBtn").addEventListener("click", () => openBackTransModal());
      const goDict = body.querySelector("#btGoDictationBtn");
      if (goDict) {
        goDict.addEventListener("click", () => {
          closeBackTransModal(false);
          if (window.LBLabs) window.LBLabs.openDictationLab({ deepFlow: true });
        });
      }
      body.querySelector("#btFinishCloseBtn").addEventListener("click", () => closeBackTransModal(false));
      return;
    }

    const entry = btCurEntry;
    const words = entry.de.trim().split(/\s+/);
    const displayTier = btChecked ? btLastTier : entry.scaffoldTier;
    const curHintPct = btChecked ? btLastHintPct : computeCurrentHintRatio(entry);

    let visiblePills = [];
    let tierBadgeText = "", tierBadgeCls = "";
    if (displayTier === "rich") {
      visiblePills = entry.hints.slice(0, 5);
      tierBadgeText = "🌱 جولة التأسيس: تلميحات غنية (الظروف والصفات والكلمات الصعبة)";
      tierBadgeCls = "is-rich";
    } else if (displayTier === "light") {
      visiblePills = entry.hints.slice(0, Math.min(2, entry.hints.length));
      tierBadgeText = "⚡ جولة التثبيت: تلميحات خفيفة جداً (أصعب كلمتين فقط)";
      tierBadgeCls = "is-light";
    } else {
      visiblePills = [];
      tierBadgeText = "💎 جولة الإتقان الحقيقي: بدون تلميحات — أثبت التمكّن!";
      tierBadgeCls = "is-pure";
    }

    let extraHintHtml = "";
    if (btExtraHintLevel >= 1) {
      extraHintHtml += `<div class="bt-extra-hint ltr-isolate">🔑 البداية: <strong>${esc(words.slice(0, Math.min(2, words.length)).join(" "))} ...</strong></div>`;
    }
    if (btExtraHintLevel >= 2) {
      const skel = words.map((w) => {
        const c = window.LBUtils.cleanWord(w);
        return c.length <= 2 ? w : `${c.slice(0, 2)}${"_".repeat(Math.min(4, c.length - 2))}`;
      }).join(" ");
      extraHintHtml += `<div class="bt-extra-hint ltr-isolate">🧩 هيكل الحروف: <strong>${esc(skel)}</strong></div>`;
    }

    const pillsHtml = visiblePills.length
      ? `<div class="bt-scaffold-box">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px;">
            <span style="font-size:11.6px; font-weight:800; color:var(--info);">💡 تلميحات مساعدة (اضغط لإدراج الكلمة):</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btDropHintsBtn" style="padding:2px 8px; font-size:10.8px;">🚀 حل بدون تلميحات</button>
          </div>
          <div class="bt-hint-pills">
            ${visiblePills.map((h) => `
              <button type="button" class="bt-hint-chip" data-insert-hint="${esc(h.word)}" title="${esc(h.tag)}">
                <strong class="ltr-isolate">${esc(h.word)}</strong>
                <span>${esc(h.ar)}</span>
              </button>
            `).join("")}
          </div>
        </div>`
      : "";

    let resultHtml = "";
    if (btChecked && btLastDiff) {
      const passedMastery = btLastPassed;
      const reasonMsg = passedMastery
        ? `✅ ممتاز! أتقنت الجملة بدقة ${btLastDiff.pct}% وبنسبة تلميحات ${curHintPct}% فقط — أُنجزت!`
        : (btLastDiff.pct < 85
          ? `🔁 الدقة ${btLastDiff.pct}% — ستظهر لك مجدداً في الدور القادم لتثبيتها.`
          : `⚡ دقة رائعة (${btLastDiff.pct}%)! لكن نسبة التلميحات كانت ${curHintPct}% — ستعود لك لاحقاً بتلميحات أقل لتتقنها وحدك.`);

      resultHtml = `
        <div class="bt-reveal-box" style="margin-top:10px;">
          <div style="font-size:12.4px; font-weight:800; color:${passedMastery ? "var(--success)" : "var(--warning)"}; margin-bottom:7px;">${reasonMsg}</div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
            <span style="font-size:11.5px; color:var(--text-secondary);">النص الألماني الأصلي:</span>
            <button type="button" class="icon-btn" id="btSpeakDeBtn" title="استماع" style="width:30px;height:30px;font-size:13px;">🔊</button>
          </div>
          <div class="bt-de-answer ltr-isolate">${esc(entry.de)}</div>
          ${btTypedDraft.trim() ? `<div class="dictation-diff-box" style="margin-top:8px;">${btLastDiff.html}</div>` : ""}
          <div class="mirror-bar" id="btVoiceMirrorBar" style="margin-top:8px;"></div>
        </div>
        <button type="button" class="btn btn-primary" id="btContinueNextBtn" style="width:100%; margin-top:10px;">
          ${btQueue.length > 0 ? "الجملة التالية ←" : "إنهاء وعرض النتيجة 🏆"}
        </button>
      `;
    }

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
        <span style="font-size:12.2px; font-weight:800; color:var(--text-secondary);">المتقنة: <span class="ltr-isolate num-tab" style="color:var(--success);">${masteredCount}/${totalDeck}</span> • المتبقية في الدور: <span class="ltr-isolate num-tab">${btQueue.length + 1}</span></span>
        <span class="bt-hint-meter ${curHintPct <= 18 ? "low" : "high"}">نسبة التلميحات: <strong class="ltr-isolate num-tab">${curHintPct}%</strong></span>
      </div>

      <div class="bt-tier-banner ${tierBadgeCls}">${tierBadgeText}</div>
      <div class="bt-arabic-prompt">${esc(entry.ar)}</div>

      ${pillsHtml}
      ${extraHintHtml}

      <textarea class="writing-textarea" id="btTypeInput" style="min-height:76px; margin-bottom:9px;" placeholder="اكتب الجملة بالألمانية من ذاكرتك..." ${btChecked ? "readonly" : ""}>${esc(btTypedDraft)}</textarea>

      ${!btChecked ? `
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="btCheckSubmitBtn" style="flex:1;">✓ تحقق من إجابتي</button>
          ${btExtraHintLevel < 2 ? `<button type="button" class="btn btn-secondary btn-sm" id="btMoreHintBtn">💡 تلميح إضافي</button>` : ""}
          <button type="button" class="btn btn-secondary btn-sm" id="btGiveUpRevealBtn">👁️ كشف</button>
        </div>
      ` : resultHtml}
    `;

    const ta = body.querySelector("#btTypeInput");
    if (ta && !btChecked) {
      ta.addEventListener("input", () => { btTypedDraft = ta.value; });
      ta.focus();
    }

    body.querySelectorAll("[data-insert-hint]").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (btChecked || !ta) return;
        const w = chip.dataset.insertHint;
        const sep = ta.value && !ta.value.endsWith(" ") ? " " : "";
        ta.value = `${ta.value}${sep}${w} `;
        btTypedDraft = ta.value;
        ta.focus();
      });
    });

    const dropHintsBtn = body.querySelector("#btDropHintsBtn");
    if (dropHintsBtn) {
      dropHintsBtn.addEventListener("click", () => {
        entry.scaffoldTier = "none";
        btExtraHintLevel = 0;
        renderBackTransBody();
      });
    }

    const moreHintBtn = body.querySelector("#btMoreHintBtn");
    if (moreHintBtn) {
      moreHintBtn.addEventListener("click", () => {
        btExtraHintLevel = Math.min(2, btExtraHintLevel + 1);
        btSessionHintsCount += 1;
        entry.hints.slice(0, 2).forEach((h) => {
          if (!btSessionHardWords.includes(h.word)) btSessionHardWords.push(h.word);
        });
        renderBackTransBody();
      });
    }

    const evaluateAttempt = (isGiveUp) => {
      if (window.LBInsights && window.LBInsights.markPracticeActivity) window.LBInsights.markPracticeActivity();
      const draft = isGiveUp ? "" : (ta ? ta.value : btTypedDraft);
      btTypedDraft = draft;
      btLastDiff = window.LBUtils.lcsWordDiff(draft, entry.de, { checkCase: true, penalizeExtra: false });
      btChecked = true;
      entry.attempts += 1;

      const finalHintRatio = computeCurrentHintRatio(entry);
      btLastTier = entry.scaffoldTier;
      btLastHintPct = finalHintRatio;
      if (finalHintRatio > 0) {
        btSessionHintsCount += 1;
        if (entry.hints.length && !btSessionHardWords.includes(entry.hints[0].word)) {
          btSessionHardWords.push(entry.hints[0].word);
        }
      }

      window.LBStorage.recordSkillActivity("backTranslations", 1);
      window.LBStorage.incrementDailyQuest("productionActs", 1);

      const passed = !isGiveUp && btLastDiff.pct >= 85 && finalHintRatio <= 18;
      btLastPassed = passed;
      if (passed) {
        entry.mastered = true;
        entry.finalHintRatio = finalHintRatio;
        if (window.LBSfx) window.LBSfx.playCorrect();
      } else {
        if (btLastDiff.pct >= 80 && entry.scaffoldTier === "rich") entry.scaffoldTier = "light";
        else if (btLastDiff.pct >= 80 && entry.scaffoldTier === "light") entry.scaffoldTier = "none";
        else if (isGiveUp || btLastDiff.pct < 55) entry.scaffoldTier = "rich";
        const deckIdx = btDeck.indexOf(entry);
        btQueue.splice(Math.min(btQueue.length, 2), 0, deckIdx);
        if (window.LBSfx) window.LBSfx.playWrong();
      }
      renderBackTransBody();
    };

    const checkBtn = body.querySelector("#btCheckSubmitBtn");
    if (checkBtn) checkBtn.addEventListener("click", () => evaluateAttempt(false));

    const giveUpBtn = body.querySelector("#btGiveUpRevealBtn");
    if (giveUpBtn) giveUpBtn.addEventListener("click", () => evaluateAttempt(true));

    if (btChecked) {
      const speakBtn = body.querySelector("#btSpeakDeBtn");
      if (speakBtn) {
        speakBtn.addEventListener("click", () => {
          if (window.LBAudioReader && window.LBAudioReader.speakInlineGerman) {
            window.LBAudioReader.speakInlineGerman(entry.de, {});
          } else {
            window.LBReader.speakGerman(entry.de);
          }
        });
      }
      const mirrorBar = body.querySelector("#btVoiceMirrorBar");
      if (mirrorBar && window.LBLabs) window.LBLabs.wireVoiceMirrorBar(mirrorBar, entry.de);
      const contBtn = body.querySelector("#btContinueNextBtn");
      if (contBtn) contBtn.addEventListener("click", advanceToNextBtItem);
    }
  }

  function openBackTransModal() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) { window.LBApp.showToast("افتح قصة أولاً لتشغيل الاسترجاع العكسي."); return; }

    const list = [];
    if (Array.isArray(story.sentences)) {
      story.sentences.forEach((pArr) => {
        (pArr || []).forEach((s) => { if (s && s.de && s.ar) list.push(s); });
      });
    }
    if (!list.length && Array.isArray(story.paragraphTranslationsAr) && story.paragraphTranslationsAr.length) {
      (story.paragraphs || []).forEach((p, idx) => {
        if (story.paragraphTranslationsAr[idx]) {
          list.push({ de: p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1").trim(), ar: story.paragraphTranslationsAr[idx] });
        }
      });
    }
    if (!list.length) {
      window.LBApp.showToast("هذا النص لا يحتوي على ترجمة عربية مدمجة للاسترجاع العكسي.");
      return;
    }

    const rich = list.filter((s) => { const wc = s.de.trim().split(/\s+/).length; return wc >= 5 && wc <= 24; });
    const pool = rich.length >= 3 ? rich : list;
    const count = Math.min(pool.length, Math.max(3, Math.min(5, pool.length >= 8 ? 4 : pool.length)));
    const picked = window.LBUtils.shuffle(pool).slice(0, count);

    btStoryRef = story;
    btSessionHintsCount = 0;
    btSessionHardWords = [];
    btDeck = picked.map((s, idx) => {
      const hints = extractSentenceHints(s.de, story);
      return { id: idx, de: s.de, ar: s.ar, hints, scaffoldTier: hints.length > 0 ? "rich" : "none", attempts: 0, mastered: false, finalHintRatio: 0 };
    });
    btQueue = btDeck.map((_, i) => i);
    btCurEntry = null;

    document.getElementById("backTransStoryTitle").textContent = `🔄 استرجاع عكسي تكيّفي (${btDeck.length} جمل عشوائية) — ${story.titleDe}`;
    window.LBUtils.openModal("backTransModal");
    advanceToNextBtItem();
  }

  function closeBackTransModal(fromHistory = false) {
    if (window.LBLabs) window.LBLabs.cleanupMirrorRecording();
    window.LBUtils.closeModal("backTransModal", fromHistory);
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
