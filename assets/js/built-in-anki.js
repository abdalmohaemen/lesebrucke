/* LeseBrücke V10.0 Built-in Active Recall Anki Studio (LBSrsDeck / LBAnkiStudio)
   - 3 Seamless Active Recall Modes: Voice (Speech-to-Text DE/AR), Typo-Tolerant Fuzzy Typing, Mental Recall
   - Clean 3-Tier Rating: Hard (re-queues in session!) | Medium | Easy
   - Automatic Session Checkpoints every 5 cards (saved cleanly to Study Sessions Log & AI Dossier)
   - Bidirectional Spaced Anti-STM Card Queueing (Story Decks, Due Deck, All Deck, Phrasebook Deck) */
window.LBAnkiStudio = (function () {
  let activeSession = null;
  // activeSession = {
  //   deckId, deckTitle, queue: [...], idx: 0, revealed: false, mode: "mental"|"type"|"voice",
  //   showHint: false, evalResult: null, cardShownAt: 0, startTs: 0, checkpointStartTs: 0,
  //   reviewedTotal: 0, sinceCheckpoint: 0, checkpointsSaved: 0, checkpointSize: 5,
  //   counts: { hard: 0, medium: 0, easy: 0 }, modesUsed: { voice: 0, type: 0, mental: 0 },
  //   retriesMap: {}, responseSumMs: 0, completed: false, lastTranscript: ""
  // }

  let recognition = null;
  let isListening = false;

  const esc = (str) => window.LBUtils.esc(str);

  const shuffle = (arr) => window.LBUtils.shuffle(arr);

  /* =========================================================
     SMART TYPO-TOLERANT FUZZY MATCHING ENGINE (DE & AR)
     ========================================================= */
  function normalizeGerman(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/^(der|die|das|ein|eine|sich)\s+/i, "")
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[.,!?;:„“"«»()—–\-']/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeGermanStrict(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[.,!?;:„“"«»()—–\-']/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeArabic(str) {
    return String(str || "")
      .replace(/[\u064B-\u065F\u0670]/g, "") // strip tashkeel
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/[.,!?;:،؛؟"«»()—–\-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      curr[0] = i;
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      const tmp = prev; prev = curr; curr = tmp;
    }
    return prev[n];
  }

  function similarityRatio(a, b) {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    if (a === b) return 1;
    const dist = levenshtein(a, b);
    const maxLen = Math.max(a.length, b.length);
    return Math.max(0, 1 - dist / maxLen);
  }

  function buildWordDiffHtml(userRaw, targetRaw, isGerman) {
    const normFn = isGerman ? normalizeGerman : normalizeArabic;
    return window.LBUtils.lcsWordDiff(userRaw, targetRaw, {
      normFn,
      fuzzySimFn: similarityRatio,
      fuzzyThreshold: 0.75,
      checkCase: false
    }).html;
  }

  /**
   * Evaluates user's spoken or typed answer against BOTH the core word/meaning AND the full sentence,
   * forgiving minor typos, missing umlauts (ae/oe/ue), ß/ss, and Arabic hamza/taa variations!
   */
  function evaluateFuzzyAnswer(userInput, card) {
    const raw = String(userInput || "").trim();
    if (!raw) {
      return { scorePct: 0, tier: "miss", suggested: "hard", labelAr: "لم تُدخل إجابة بعد", diffHtml: "", fuzzyForgiven: false };
    }

    const answerIsGerman = card.dir === "AR_DE";

    if (answerIsGerman) {
      const candidates = [card.wordDe];
      if (card.sentenceDe) candidates.push(card.sentenceDe);

      // Also check bare word without article/sich
      const bareWord = String(card.wordDe || "").replace(/^(der|die|das|ein|eine|sich)\s+/i, "").trim();
      if (bareWord && bareWord !== card.wordDe) candidates.push(bareWord);

      const uNorm = normalizeGerman(raw);
      const uStrict = normalizeGermanStrict(raw);
      let bestScore = 0;
      let bestTarget = card.wordDe;
      let isExactStrict = false;

      candidates.forEach((cand) => {
        const cNorm = normalizeGerman(cand);
        const cStrict = normalizeGermanStrict(cand);
        if (!cNorm) return;

        // If user said/typed the full sentence containing the exact target word, measure against the sentence cleanly
        let sim = similarityRatio(uNorm, cNorm);
        // Word-level bonus when user spoke a multi-word sentence with small STT hiccup
        const uToks = uNorm.split(" ").filter(Boolean);
        const cToks = cNorm.split(" ").filter(Boolean);
        if (cToks.length >= 3 && uToks.length >= 2) {
          let matched = 0;
          cToks.forEach((ct) => {
            if (uToks.some((ut) => similarityRatio(ut, ct) >= 0.78)) matched++;
          });
          const tokenRecall = matched / cToks.length;
          sim = Math.max(sim, tokenRecall * 0.96);
        }

        if (sim > bestScore) {
          bestScore = sim;
          bestTarget = cand;
          isExactStrict = (uStrict === cStrict);
        }
      });

      const pct = Math.round(bestScore * 100);
      const diffHtml = buildWordDiffHtml(raw, bestTarget, true);

      if (pct >= 92) {
        return {
          scorePct: pct,
          tier: "exact",
          suggested: "easy",
          fuzzyForgiven: !isExactStrict,
          labelAr: isExactStrict ? "🎉 إجابة مطابقة 100%!" : `✨ ممتاز! (${pct}% — تم قبولها مع تغاضٍ بسيط عن التشكيل/الأحرف)`,
          diffHtml
        };
      }
      if (pct >= 74) {
        return {
          scorePct: pct,
          tier: "fuzzy",
          suggested: "medium",
          fuzzyForgiven: true,
          labelAr: `🟡 قريبة جداً (${pct}%) — تم التغاضي عن خطأ إملائي/نطقي بسيط`,
          diffHtml
        };
      }
      return {
        scorePct: pct,
        tier: "miss",
        suggested: "hard",
        fuzzyForgiven: false,
        labelAr: `🔴 تحتاج مراجعة (${pct}%) — قارن إجابتك بالصواب بالأسفل`,
        diffHtml
      };
    } else {
      // Answering in Arabic (DE -> AR): split synonym options by / or ، or ()
      const synList = String(card.meaningAr || "")
        .replace(/\([^)]*\)/g, " ")
        .split(/[\/،,]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      const candidates = [card.meaningAr].concat(synList);
      if (card.sentenceAr) candidates.push(card.sentenceAr);

      const uNorm = normalizeArabic(raw);
      let bestScore = 0;
      let bestTarget = card.meaningAr;

      candidates.forEach((cand) => {
        const cNorm = normalizeArabic(cand);
        if (!cNorm) return;
        let sim = similarityRatio(uNorm, cNorm);
        if (uNorm.length >= 3 && (cNorm.includes(uNorm) || uNorm.includes(cNorm))) {
          sim = Math.max(sim, 0.92);
        }
        if (sim > bestScore) {
          bestScore = sim;
          bestTarget = cand;
        }
      });

      const pct = Math.round(bestScore * 100);
      const diffHtml = buildWordDiffHtml(raw, bestTarget, false);

      if (pct >= 88) {
        return { scorePct: pct, tier: "exact", suggested: "easy", fuzzyForgiven: pct < 100, labelAr: `🎉 إجابة صحيحة (${pct}%)!`, diffHtml };
      }
      if (pct >= 68) {
        return { scorePct: pct, tier: "fuzzy", suggested: "medium", fuzzyForgiven: true, labelAr: `🟡 قريبة جداً (${pct}%) — تم التغاضي عن فرق بسيط`, diffHtml };
      }
      return { scorePct: pct, tier: "miss", suggested: "hard", fuzzyForgiven: false, labelAr: `🔴 تحتاج مراجعة (${pct}%)`, diffHtml };
    }
  }

  /* =========================================================
     DECK BUILDER & SPACED BIDIRECTIONAL QUEUEING
     ========================================================= */
  function getAllReviewableVocab() {
    const all = window.LBStorage.getAllVocabWithStory();
    const list = [];
    all.forEach((v) => {
      const m = window.LBStorage.getWordMemoryMetrics(v.uid);
      if (!m) return;
      list.push(Object.assign({}, v, { memory: m, isPhrase: false }));
    });
    return list;
  }

  function getAllReviewablePhrases() {
    return window.LBStorage.getPhrases().map((p) => {
      const uid = `phrase::${p.id}`;
      const m = window.LBStorage.getWordMemoryMetrics(uid);
      return {
        uid,
        isPhrase: true,
        storyId: p.storyId || "",
        storyTitleDe: p.storyTitleDe || "بنك القوالب",
        wordDe: p.de,
        lemma: "⭐ قالب / تعبير جاهز (Redemittel)",
        grammarNote: p.note || "",
        meaningAr: p.ar || "قالب ألماني",
        sentenceDe: "",
        sentenceAr: "",
        memory: m
      };
    });
  }

  function buildQueueWithDirection(items, dirPref) {
    if (!items.length) return [];
    // Prioritize urgent/low-stability cards first while keeping gentle variety
    const ordered = items.slice().sort((a, b) => (a.memory?.retrievabilityPct ?? 50) - (b.memory?.retrievabilityPct ?? 50));
    const capped = ordered.slice(0, 25);

    if (dirPref === "DE_AR" || dirPref === "AR_DE") {
      return capped.map((item) => Object.assign({}, item, { dir: dirPref }));
    }

    // Spaced mixed bidirectional: randomly mix DE->AR and AR->DE cleanly
    return capped.map((item, idx) => {
      const dir = (idx % 2 === 0 ? (Math.random() < 0.65 ? "AR_DE" : "DE_AR") : (Math.random() < 0.65 ? "DE_AR" : "AR_DE"));
      return Object.assign({}, item, { dir });
    });
  }

  /* =========================================================
     AUTO-SAVE CHECKPOINT EVERY N CARDS (Default: 5 Cards)
     ========================================================= */
  function flushCheckpoint(isFinal = false) {
    if (!activeSession || activeSession.reviewedTotal <= 0) return false;
    const now = Date.now();
    const totalDurSec = Math.max(1, Math.round((now - activeSession.startTs) / 1000));
    const minSec = (window.LBStorage && window.LBStorage.MIN_SESSION_SECONDS) || 240;

    activeSession.sinceCheckpoint = 0;
    activeSession.checkpointStartTs = now;

    // V14.5: Log ONE consolidated Anki study session only when >= 4 minutes (all SRS progress & daily seconds remain saved!)
    if (totalDurSec < minSec) {
      if (window.LBInsights) window.LBInsights.renderDashboard();
      return false;
    }

    const deckTag = activeSession.deckTitle || "Anki المدمج";
    const modeParts = [];
    if (activeSession.modesUsed.voice > 0) modeParts.push(`صوتي:${activeSession.modesUsed.voice}`);
    if (activeSession.modesUsed.type > 0) modeParts.push(`كتابي:${activeSession.modesUsed.type}`);
    if (activeSession.modesUsed.mental > 0) modeParts.push(`ذهني:${activeSession.modesUsed.mental}`);

    window.LBStorage.saveStudySession({
      id: activeSession.sessionRecordId || `anki_${activeSession.startTs}`,
      dateKey: `${new Date(now).getFullYear()}-${String(new Date(now).getMonth() + 1).padStart(2, "0")}-${String(new Date(now).getDate()).padStart(2, "0")}`,
      startTs: activeSession.startTs,
      endTs: now,
      durationSec: totalDurSec,
      wordsCount: activeSession.reviewedTotal,
      quizzesCount: 0,
      stories: [{ id: activeSession.deckId, titleDe: `🃏 ${deckTag}`, titleAr: "مراجعة Anki المدمج" }],
      note: `Anki المدمج (${activeSession.reviewedTotal} بطاقة${isFinal ? " • مكتملة" : ""} | سهل:${activeSession.counts.easy} متوسط:${activeSession.counts.medium} صعب:${activeSession.counts.hard}${modeParts.length ? " | " + modeParts.join(" ") : ""})`
    });

    activeSession.checkpointsSaved += 1;
    if (window.LBInsights) window.LBInsights.renderDashboard();
    return true;
  }

  /* =========================================================
     VOICE SPEECH-TO-TEXT (Web SpeechRecognition API)
     ========================================================= */
  function tokenizeGermanForTapAudio(text) {
    const wordRe = window.LBUtils.makeGermanWordRegex();
    let out = "";
    let last = 0;
    let m;
    while ((m = wordRe.exec(text)) !== null) {
      if (m.index > last) out += esc(text.slice(last, m.index));
      out += `<span class="inline-read-tok" data-ch-start="${m.index}" data-ch-end="${wordRe.lastIndex}">${esc(m[0])}</span>`;
      last = wordRe.lastIndex;
    }
    if (last < text.length) out += esc(text.slice(last));
    return out;
  }

  let activeSentenceBoxEl = null;

  function stopAnkiInlineAudio() {
    if (window.LBAudioReader && window.LBAudioReader.stopInlineGerman) {
      window.LBAudioReader.stopInlineGerman();
    }
    if (activeSentenceBoxEl) {
      activeSentenceBoxEl.classList.remove("is-speaking");
      activeSentenceBoxEl.querySelectorAll(".reading-word").forEach((el) => el.classList.remove("reading-word"));
      const badge = activeSentenceBoxEl.querySelector(".anki-de-tap-badge");
      if (badge) badge.textContent = "🔊 اضغط للاستماع للجملة بالألمانية";
      activeSentenceBoxEl = null;
    }
  }

  function speakGermanSentenceInCard(boxEl, germanText) {
    if (!germanText) return;
    // Toggle stop if tapping the same speaking sentence
    if (activeSentenceBoxEl === boxEl && window.LBAudioReader && window.LBAudioReader.isInlinePlaying()) {
      stopAnkiInlineAudio();
      return;
    }
    stopAnkiInlineAudio();

    if (!window.LBAudioReader || !window.LBAudioReader.speakInlineGerman) {
      window.LBReader.speakGerman(germanText);
      return;
    }

    activeSentenceBoxEl = boxEl;
    const wordEls = Array.from(boxEl.querySelectorAll(".inline-read-tok"));
    let activeTok = null;
    const badge = boxEl.querySelector(".anki-de-tap-badge");

    const setTok = (el) => {
      if (!el || el === activeTok) return;
      if (activeTok) activeTok.classList.remove("reading-word");
      activeTok = el;
      activeTok.classList.add("reading-word");
    };

    window.LBAudioReader.speakInlineGerman(germanText, {
      wordEls,
      onStart: () => {
        boxEl.classList.add("is-speaking");
        if (badge) badge.textContent = "⏹ جارٍ القراءة بالألمانية... (اضغط للإيقاف)";
      },
      onWordEl: (el) => setTok(el),
      onCharIndex: (ci) => {
        const hit = wordEls.find((el) => ci >= Number(el.dataset.chStart) && ci <= Number(el.dataset.chEnd))
          || wordEls.find((el) => Number(el.dataset.chStart) >= ci)
          || wordEls[wordEls.length - 1];
        if (hit) setTok(hit);
      },
      onEnd: () => {
        if (activeTok) { activeTok.classList.remove("reading-word"); activeTok = null; }
        boxEl.classList.remove("is-speaking");
        if (badge) badge.textContent = "🔊 اضغط للاستماع للجملة بالألمانية";
        if (activeSentenceBoxEl === boxEl) activeSentenceBoxEl = null;
      }
    });
  }

  function speakGermanWordPro(wordText) {
    if (!wordText) return;
    stopAnkiInlineAudio();
    if (window.LBAudioReader && window.LBAudioReader.speakInlineGerman) {
      window.LBAudioReader.speakInlineGerman(wordText, {});
    } else {
      window.LBReader.speakGerman(wordText);
    }
  }

  // Ensures focused typing input & submit button are NEVER hidden behind Android soft keyboard (even in True Fullscreen!)
  function keepAnkiInputAboveKeyboard(inputEl) {
    if (!inputEl) return;
    const scrollIt = () => {
      try {
        const submitBtn = document.getElementById("ankiCheckTypedBtn") || inputEl;
        submitBtn.scrollIntoView({ behavior: "smooth", block: "center" });
      } catch (e) {}
    };
    scrollIt();
    setTimeout(scrollIt, 140);
    setTimeout(scrollIt, 360);
  }

  function stopVoiceRecognition() {
    isListening = false;
    if (recognition) {
      try { recognition.onresult = null; recognition.onerror = null; recognition.onend = null; recognition.stop(); } catch (e) {}
      recognition = null;
    }
  }

  function startVoiceRecognition(targetLang, onUpdate, onFinal) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      window.LBApp.showToast("التعرّف الصوتي (STT) غير مدعوم في هذا المتصفح — يمكنك التبديل للكتابة أو الوضع الذهني.");
      return false;
    }

    stopVoiceRecognition();
    // Stop TTS so mic doesn't hear itself
    if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }

    try {
      recognition = new SR();
      recognition.lang = targetLang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 2;

      let finalText = "";
      let latestCombined = "";
      let settled = false;
      isListening = true;

      const finishOnce = (errMsg) => {
        if (settled) return;
        settled = true;
        isListening = false;
        const captured = (finalText.trim() || latestCombined.trim());
        if (onFinal) onFinal(captured, captured ? null : errMsg);
      };

      recognition.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalText += transcript + " ";
          else interim += transcript;
        }
        latestCombined = (finalText + interim).trim();
        if (onUpdate) onUpdate(latestCombined, false);
      };

      recognition.onerror = (ev) => {
        const msg = ev && ev.error === "not-allowed"
          ? "يرجى السماح بإذن الميكروفون للإجابة بالصوت."
          : (ev && ev.error === "no-speech" ? "لم يُسمع صوت واضح — حاول مجدداً." : "تعذّر التعرّف الصوتي — تأكد من الاتصال أو استخدم الكتابة.");
        finishOnce(msg);
      };

      recognition.onend = () => {
        finishOnce(null);
      };

      recognition.start();
      return true;
    } catch (e) {
      isListening = false;
      window.LBApp.showToast("تعذّر تشغيل الميكروفون في هذا المتصفح.");
      return false;
    }
  }

  /* =========================================================
     RENDER 1: DECK DASHBOARD
     ========================================================= */
  function renderDashboard() {
    const mount = document.getElementById("builtInAnkiContainer");
    if (!mount) return;
    if (activeSession) {
      renderStudyStage();
      return;
    }

    const s = window.LBStorage.getState().settings || {};
    const stats = window.LBStorage.getState().ankiStats || { totalReviews: 0, totalSessions: 0, easyCount: 0, mediumCount: 0, hardCount: 0 };
    const allVocab = getAllReviewableVocab();
    const allPhrases = getAllReviewablePhrases();
    const combined = allVocab.concat(allPhrases);

    const dueCards = combined.filter((c) => c.memory && c.memory.isDue);
    const masteredCards = allVocab.filter((c) => {
      const p = window.LBStorage.getVocabProgress(c.uid);
      return p && p.status === "mastered";
    });
    const learningCards = Math.max(0, allVocab.length - masteredCards.length);

    // Build per-story decks
    const stories = window.LBStorage.getAllStories();
    const storyDecksHtml = stories.map((story) => {
      const sCards = allVocab.filter((v) => v.storyId === story.id);
      if (!sCards.length) return "";
      const sDue = sCards.filter((c) => c.memory && c.memory.isDue).length;
      const sMast = sCards.filter((c) => {
        const p = window.LBStorage.getVocabProgress(c.uid);
        return p && p.status === "mastered";
      }).length;
      const mastPct = Math.round((sMast / sCards.length) * 100);
      return `
        <div class="anki-deck-row">
          <div class="anki-deck-info">
            <div class="anki-deck-title ltr-isolate" style="text-align:left;">${esc(story.titleDe)}</div>
            <div class="anki-deck-meta">
              <span>${esc(story.titleAr)}</span>
              <span>•</span>
              <span class="ltr-isolate num-tab">${sCards.length} بطاقة</span>
              <span class="anki-deck-pill ${sDue > 0 ? "due" : "ok"}">${sDue > 0 ? `${sDue} مستحقة` : "✓ محدثة"}</span>
              <span style="color:var(--success); font-weight:700;">إتقان ${mastPct}%</span>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-start-deck="story::${esc(story.id)}">▶ مراجعة</button>
        </div>
      `;
    }).filter(Boolean).join("");

    const emptyNotice = combined.length === 0 ? `
      <div class="empty-state" style="padding:28px 14px;">
        <p style="font-size:16px; font-weight:800; margin:0 0 6px;">لا توجد بطاقات جاهزة للمراجعة بعد 🃏</p>
        <p style="font-size:13.2px; margin:0 0 12px;">افتح أي قصة واضغط على الكلمات الأساسية لتخمينها أو أضف ترجماتك اليدوية أو قوالبك لتدخل تلقائياً في Anki المدمج.</p>
        <button type="button" class="btn btn-primary btn-sm" id="ankiEmptyGoStoriesBtn">📚 الذهاب إلى القصص</button>
      </div>
    ` : "";

    mount.innerHTML = `
      <div class="anki-studio-hero">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
          <div>
            <h3 style="margin:0; font-size:17px; font-weight:800;">🃏 Anki المدمج — الاسترجاع النشط الذكي</h3>
            <span style="font-size:12.2px; color:var(--text-secondary);">جاوب بصوتك 🎙️ أو بالكتابة المتسامحة ✍️ أو ذهنياً 🧠 • حفظ تلقائي كل ${s.ankiCheckpointSize || 5} بطاقات</span>
          </div>
          <span class="anki-deck-pill ok">إجمالي مراجعاتك: <b class="ltr-isolate num-tab">${stats.totalReviews || 0}</b></span>
        </div>

        <div class="anki-studio-stats">
          <div class="anki-stat-tile due">
            <strong>${dueCards.length}</strong>
            <span>مستحقة الآن</span>
          </div>
          <div class="anki-stat-tile learn">
            <strong>${learningCards}</strong>
            <span>قيد التثبيت</span>
          </div>
          <div class="anki-stat-tile master">
            <strong>${masteredCards.length}</strong>
            <span>متقنة ✓</span>
          </div>
        </div>

        <div class="anki-prefs-bar">
          <div>
            <label class="field-label" style="margin-bottom:4px;" for="studioDefaultModeSel">طريقة الإجابة الافتراضية:</label>
            <select class="select-control" id="studioDefaultModeSel" style="width:100%; padding:7px 10px; font-size:12.6px;">
              <option value="mental" ${(s.ankiDefaultMode || "mental") === "mental" ? "selected" : ""}>🧠 ذهني (في دماغك)</option>
              <option value="voice" ${s.ankiDefaultMode === "voice" ? "selected" : ""}>🎙️ صوتي (تحويل الكلام لنص)</option>
              <option value="type" ${s.ankiDefaultMode === "type" ? "selected" : ""}>✍️ كتابة (متسامح مع الأخطاء)</option>
            </select>
          </div>
          <div>
            <label class="field-label" style="margin-bottom:4px;" for="studioDirectionSel">اتجاه البطاقات:</label>
            <select class="select-control" id="studioDirectionSel" style="width:100%; padding:7px 10px; font-size:12.6px;">
              <option value="mixed" ${(s.ankiDirection || "mixed") === "mixed" ? "selected" : ""}>🔀 ثنائي متباعد (DE ↔ AR)</option>
              <option value="AR_DE" ${s.ankiDirection === "AR_DE" ? "selected" : ""}>🚀 عربي ← ألماني (إنتاج نشط)</option>
              <option value="DE_AR" ${s.ankiDirection === "DE_AR" ? "selected" : ""}>📖 ألماني ← عربي (استيعاب)</option>
            </select>
          </div>
          <div>
            <label class="field-label" style="margin-bottom:4px;" for="studioCheckpointSel">الحفظ التلقائي للجلسة:</label>
            <select class="select-control" id="studioCheckpointSel" style="width:100%; padding:7px 10px; font-size:12.6px;">
              <option value="5" ${(s.ankiCheckpointSize || 5) === 5 ? "selected" : ""}>💾 كل 5 بطاقات (موصى به)</option>
              <option value="10" ${s.ankiCheckpointSize === 10 ? "selected" : ""}>💾 كل 10 بطاقات</option>
              <option value="999" ${s.ankiCheckpointSize === 999 ? "selected" : ""}>💾 عند إنهاء الجلسة فقط</option>
            </select>
          </div>
        </div>
      </div>

      ${emptyNotice || `
        <div class="anki-deck-list">
          <div class="anki-deck-row featured-deck">
            <div class="anki-deck-info">
              <div class="anki-deck-title">🔥 جلسة المراجعة الذكية (${dueCards.length > 0 ? "المستحقة أولاً" : "مراجعة استباقية شاملة"})</div>
              <div class="anki-deck-meta">
                <span>ترتيب تلقائي حسب منحنى النسيان والأضعف ثباتاً</span>
                <span class="anki-deck-pill ${dueCards.length > 0 ? "due" : "ok"}">${dueCards.length > 0 ? `${dueCards.length} بطاقة مستحقة` : `${combined.length} بطاقة جاهزة`}</span>
              </div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-start-deck="smart_due">▶ ابدأ المراجعة الآن</button>
          </div>

          ${allPhrases.length > 0 ? `
            <div class="anki-deck-row" style="border-right:3.5px solid var(--warning);">
              <div class="anki-deck-info">
                <div class="anki-deck-title">⭐ رزمة بنك القوالب والتعبيرات (Redemittel)</div>
                <div class="anki-deck-meta">
                  <span>تثبيت القوالب الكاملة للتحدث التلقائي</span>
                  <span class="anki-deck-pill due" style="background:var(--warning-soft); color:var(--warning); border-color:var(--warning-border);">${allPhrases.length} قالب</span>
                </div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-start-deck="phrases">▶ مراجعة القوالب</button>
            </div>
          ` : ""}

          ${storyDecksHtml}
        </div>
      `}
    `;

    // Wire preference selectors
    const modeSel = mount.querySelector("#studioDefaultModeSel");
    if (modeSel) modeSel.addEventListener("change", () => window.LBStorage.updateSettings({ ankiDefaultMode: modeSel.value }));

    const dirSel = mount.querySelector("#studioDirectionSel");
    if (dirSel) dirSel.addEventListener("change", () => window.LBStorage.updateSettings({ ankiDirection: dirSel.value }));

    const cpSel = mount.querySelector("#studioCheckpointSel");
    if (cpSel) cpSel.addEventListener("change", () => {
      window.LBStorage.updateSettings({ ankiCheckpointSize: Number(cpSel.value) || 5 });
      renderDashboard();
    });

    const goStories = mount.querySelector("#ankiEmptyGoStoriesBtn");
    if (goStories) goStories.addEventListener("click", () => window.LBApp.switchView("library"));

    // Wire deck launch buttons
    mount.querySelectorAll("[data-start-deck]").forEach((btn) => {
      btn.addEventListener("click", () => startDeckBySpec(btn.dataset.startDeck));
    });
  }

  /* =========================================================
     LAUNCH DECK BY SPEC
     ========================================================= */
  function startDeckBySpec(spec, singleUidOverride = null) {
    const s = window.LBStorage.getState().settings || {};
    const dirPref = s.ankiDirection || "mixed";
    const defaultMode = s.ankiDefaultMode || "mental";
    const cpSize = Number(s.ankiCheckpointSize) || 5;

    const allVocab = getAllReviewableVocab();
    const allPhrases = getAllReviewablePhrases();
    let pool = [];
    let deckTitle = "المراجعة الذكية";

    if (singleUidOverride) {
      const hit = allVocab.concat(allPhrases).find((x) => x.uid === singleUidOverride);
      if (hit) {
        pool = [hit];
        deckTitle = hit.wordDe;
      }
    } else if (spec === "smart_due") {
      const comb = allVocab.concat(allPhrases);
      const due = comb.filter((c) => c.memory && c.memory.isDue);
      pool = due.length ? due : comb;
      deckTitle = due.length ? "المراجعة المستحقة" : "المراجعة الشاملة";
    } else if (spec === "phrases") {
      pool = allPhrases;
      deckTitle = "بنك القوالب والتعبيرات";
    } else if (String(spec).startsWith("story::")) {
      const sid = spec.slice(7);
      const stObj = window.LBStorage.getStoryById(sid);
      pool = allVocab.filter((v) => v.storyId === sid);
      deckTitle = stObj ? stObj.titleDe : sid;
    }

    if (!pool.length) {
      window.LBApp.showToast("لا توجد بطاقات مكتشفة في هذه الرزمة بعد.");
      return false;
    }

    const queue = buildQueueWithDirection(pool, dirPref);
    const now = Date.now();

    activeSession = {
      deckId: spec || "smart_due",
      deckTitle,
      queue,
      idx: 0,
      revealed: false,
      mode: defaultMode,
      showHint: false,
      evalResult: null,
      cardShownAt: performance.now(),
      sessionRecordId: `anki_${now}_${Math.random().toString(36).slice(2, 6)}`,
      startTs: now,
      checkpointStartTs: now,
      reviewedTotal: 0,
      sinceCheckpoint: 0,
      checkpointsSaved: 0,
      checkpointSize: cpSize,
      counts: { hard: 0, medium: 0, easy: 0 },
      modesUsed: { voice: 0, type: 0, mental: 0 },
      retriesMap: {},
      responseSumMs: 0,
      completed: false,
      lastTranscript: ""
    };

    document.body.classList.add("anki-studying");
    if (window.LBHistory) window.LBHistory.pushOverlay("ankiStudy");
    renderStudyStage();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  }

  function exitStudySession(fromHistory = false) {
    stopVoiceRecognition();
    stopAnkiInlineAudio();
    document.body.classList.remove("anki-studying", "kb-open");
    if (activeSession) {
      if (activeSession.sinceCheckpoint > 0) {
        flushCheckpoint(true);
      }
      activeSession = null;
      if (fromHistory !== true && window.LBHistory) {
        window.LBHistory.popOverlay("ankiStudy");
      }
      if (window.LBScience) window.LBScience.renderHomeScienceBlocks();
      if (window.LBApp) window.LBApp.refreshCounters();
    }
    renderDashboard();
  }

  /* =========================================================
     RENDER 2: FULL-FOCUS ACTIVE RECALL ARENA
     ========================================================= */
  function renderStudyStage() {
    const mount = document.getElementById("builtInAnkiContainer");
    if (!mount || !activeSession) return;
    stopVoiceRecognition();

    const sess = activeSession;

    // Session Complete Screen!
    if (sess.idx >= sess.queue.length || sess.completed) {
      if (!sess.completed) {
        sess.completed = true;
        flushCheckpoint(true);
        window.LBStorage.recordAnkiStudioSessionComplete();
        if (window.LBSfx) window.LBSfx.playCelebrate();
      }
      const avgSec = sess.reviewedTotal ? ((sess.responseSumMs / sess.reviewedTotal) / 1000).toFixed(1) : "—";
      mount.innerHTML = `
        <div class="quiz-complete-card" style="padding:26px 20px;">
          <h4>🎉 أحسنت! أتممت جلسة «${esc(sess.deckTitle)}»</h4>
          <p style="margin-bottom:14px;">
            راجعت <strong class="ltr-isolate num-tab">${sess.reviewedTotal}</strong> بطاقة • متوسط الاستجابة: <strong class="ltr-isolate num-tab">${avgSec} ث</strong><br/>
            🟢 سهلة: <b>${sess.counts.easy}</b> &nbsp;•&nbsp; 🟡 متوسطة: <b>${sess.counts.medium}</b> &nbsp;•&nbsp; 🔴 صعبة: <b>${sess.counts.hard}</b><br/>
            <span style="color:var(--success); font-weight:700;">${sess.checkpointsSaved > 0 ? "💾 تم تسجيل الجلسة في السجل وتحديث منحنى الذاكرة وبصمة الـ AI ✓" : "✓ تم حفظ تقدّم كل البطاقات وتحديث منحنى الذاكرة وبصمة الـ AI (تُسجّل الجلسة في السجل بدءاً من 4 دقائق)"}</span>
          </p>
          <div style="display:flex; gap:9px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="ankiDoneAgainBtn">🔁 مراجعة رزمة أخرى</button>
            <button type="button" class="btn btn-secondary btn-sm" id="ankiDoneExitBtn">← العودة للرزم</button>
          </div>
        </div>
      `;
      mount.querySelector("#ankiDoneAgainBtn").addEventListener("click", () => {
        const spec = sess.deckId;
        activeSession = null;
        startDeckBySpec(spec);
      });
      mount.querySelector("#ankiDoneExitBtn").addEventListener("click", () => exitStudySession(false));
      return;
    }

    const card = sess.queue[sess.idx];
    const total = sess.queue.length;
    const pct = Math.round((sess.idx / total) * 100);
    const isDeFront = card.dir === "DE_AR";
    const answerIsDe = !isDeFront;
    const g = window.LBLabs && window.LBLabs.getGenderFromLemma ? window.LBLabs.getGenderFromLemma(card.wordDe, card.lemma) : null;
    const gCls = g ? `gen-${g}` : "";
    const mnem = window.LBStorage.getMnemonic(card.uid);
    const leftForCp = sess.checkpointSize < 100 ? Math.max(1, sess.checkpointSize - sess.sinceCheckpoint) : null;

    // Smart context sentence on Front:
    // If DE->AR: show German word + German sentence
    // If AR->DE: show Arabic meaning + Arabic sentence (and optionally German sentence with blank as hint!)
    const frontMain = isDeFront ? card.wordDe : card.meaningAr;
    const frontSent = isDeFront ? card.sentenceDe : card.sentenceAr;
    const backMain = isDeFront ? card.meaningAr : card.wordDe;
    const backSent = isDeFront ? card.sentenceAr : card.sentenceDe;

    // Build Hint text
    let hintContent = "";
    if (sess.showHint) {
      const targetBare = answerIsDe
        ? card.wordDe.replace(/^(der|die|das|ein|eine|sich)\s+/i, "").trim()
        : card.meaningAr;
      const firstLetters = targetBare.slice(0, Math.min(3, targetBare.length)) + "...";
      hintContent = `
        <div class="popup-hint" style="margin:10px 0 0; text-align:right;">
          ${mnem ? `<div>💡 <strong>جسر التذكّر:</strong> ${esc(mnem)}</div>` : ""}
          <div>🔤 <strong>البداية:</strong> <span class="${answerIsDe ? "ltr-isolate" : ""}" style="font-weight:800;">${esc(firstLetters)}</span> (${targetBare.length} حرف)</div>
        </div>
      `;
    }

    // Build Active Recall Input Area (when NOT revealed yet)
    let recallInputHtml = "";
    if (!sess.revealed) {
      if (sess.mode === "mental") {
        recallInputHtml = `
          <div style="margin-top:14px;">
            <button type="button" class="btn btn-primary" id="ankiFlipCardBtn" style="width:100%; padding:13px; font-size:15px;">👁️ إظهار الإجابة والتحقق</button>
          </div>
        `;
      } else if (sess.mode === "type") {
        recallInputHtml = `
          <div style="margin-top:14px;">
            <input type="text" class="input-control ${answerIsDe ? "ltr-isolate" : ""}" id="ankiTypeAnswerInput"
              style="width:100%; padding:12px 14px; font-size:16px; margin-bottom:9px; text-align:${answerIsDe ? "left" : "right"};"
              placeholder="${answerIsDe ? "اكتب الكلمة أو الجملة بالألمانية (يقبل الأخطاء البسيطة)..." : "اكتب المعنى بالعربية..."}"
              value="${esc(sess.lastTranscript)}" autocomplete="off" />
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-primary" id="ankiCheckTypedBtn" style="flex:1;">✓ تحقق من إجابتي</button>
              <button type="button" class="btn btn-secondary btn-sm" id="ankiSkipFlipBtn">👁️ كشف مباشرة</button>
            </div>
          </div>
        `;
      } else if (sess.mode === "voice") {
        const langBadge = answerIsDe ? "Deutsch (de-DE)" : "العربية (ar-EG)";
        recallInputHtml = `
          <div class="anki-voice-stage">
            <div style="font-size:11.8px; color:var(--text-secondary); margin-bottom:10px;">
              انطق ${answerIsDe ? "الكلمة أو الجملة بالألمانية" : "المعنى بالعربية"} • لغة الاستماع: <b class="ltr-isolate">${langBadge}</b>
            </div>
            <button type="button" class="anki-mic-btn" id="ankiVoiceMicBtn">🎙️ اضغط وتحدّث بإجابتك</button>
            <div class="anki-transcript-box ${answerIsDe ? "ltr-isolate" : ""}" id="ankiVoiceTranscript">
              ${sess.lastTranscript ? esc(sess.lastTranscript) : '<span style="font-size:12.5px; color:var(--text-muted); font-weight:600;">سيظهر كلامك هنا فور التحدث...</span>'}
            </div>
            <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin-top:10px;">
              <button type="button" class="btn btn-primary btn-sm" id="ankiVerifyVoiceBtn" ${sess.lastTranscript ? "" : "style='display:none;'"}>✓ تحقق من إجابتي الصوتية</button>
              <button type="button" class="btn btn-secondary btn-sm" id="ankiSkipFlipBtn">👁️ كشف الإجابة</button>
            </div>
          </div>
        `;
      }
    }

    // Build Evaluation Banner (if answered via Voice or Typing)
    let evalBannerHtml = "";
    if (sess.evalResult) {
      const ev = sess.evalResult;
      evalBannerHtml = `
        <div class="anki-eval-banner ${ev.tier}">
          <div style="font-weight:800; margin-bottom:4px;">${esc(ev.labelAr)}</div>
          ${sess.lastTranscript ? `<div style="font-size:12.2px; color:var(--text-secondary); margin-bottom:4px;">إجابتك: <strong class="${answerIsDe ? "ltr-isolate" : ""}">${esc(sess.lastTranscript)}</strong></div>` : ""}
          ${ev.diffHtml ? `<div class="${answerIsDe ? "ltr-isolate" : ""}" style="font-family:${answerIsDe ? "var(--font-de)" : "var(--font-ar)"}; font-size:14.5px;">${ev.diffHtml}</div>` : ""}
        </div>
      `;
    }

    // Build Revealed Back + 3-Button Rating Bar (Hard / Medium / Easy)
    let backHtml = "";
    if (sess.revealed) {
      const mem = card.memory || { stabilityDays: 1.5 };
      const medDays = Math.max(2.2, Math.round(mem.stabilityDays * 1.95 * 10) / 10);
      const easyDays = Math.max(4.5, Math.round(mem.stabilityDays * 3.0 * 10) / 10);
      const sug = sess.evalResult ? sess.evalResult.suggested : null;

      const backMainHtml = answerIsDe
        ? `<div style="text-align:center;"><span class="anki-answer-main is-de anki-tap-word-de ${gCls}" id="ankiBackWordTapDe" role="button" tabindex="0" title="اضغط لسماع النطق الألماني">${esc(backMain)} <span style="font-size:15px; opacity:.75;">🔊</span></span></div>`
        : `<div class="anki-answer-main">${esc(backMain)}</div>`;

      const backSentHtml = backSent
        ? (answerIsDe
          ? `<div class="anki-de-tap-box" id="ankiBackSentTapDe" role="button" tabindex="0" title="اضغط للاستماع للجملة الألمانية">
               <div>${tokenizeGermanForTapAudio(backSent)}</div>
               <div class="anki-de-tap-badge">🔊 اضغط للاستماع للجملة بالألمانية</div>
             </div>`
          : `<div class="anki-front-sentence" style="text-align:center; margin-bottom:10px;">${esc(backSent)}</div>`)
        : "";

      backHtml = `
        <div class="anki-back-divider"></div>
        ${evalBannerHtml}

        <div style="margin-top:10px;">
          ${backMainHtml}
          ${backSentHtml}
          ${card.grammarNote ? `<div class="reveal-grammar-box" style="margin-top:10px;">${esc(card.grammarNote)}</div>` : ""}
          ${window.LBFlow ? window.LBFlow.renderWortbildungCardHtml(card.wordDe) : ""}

          <div class="mnemonic-box" style="margin-top:10px;">
            <div class="mnemonic-label"><span>💡 جسر التذكّر الشخصي</span><button type="button" class="btn btn-info btn-sm" id="ankiAiMnemonicBtn" style="padding:2px 9px; font-size:11px; border-radius:999px;">✨ ربط عبقري بالـ AI</button></div>
            <div class="mnemonic-row">
              <input type="text" class="input-control" id="ankiCardMnemInput" placeholder="أضف ربطاً ذهنياً أو صوتياً لتثبيت البطاقة..." value="${esc(mnem)}" />
              <button type="button" class="btn btn-secondary btn-sm" id="ankiCardMnemSaveBtn" style="padding:5px 10px;">حفظ</button>
            </div>
          </div>
        </div>

        <div class="anki-rate3-grid">
          <button type="button" class="anki-rate3-btn r-hard ${sug === "hard" ? "suggested" : ""}" data-anki-rate="hard">
            <span>🔴 صعبة</span>
            <small>Hard • تُعاد بالجلسة</small>
          </button>
          <button type="button" class="anki-rate3-btn r-medium ${sug === "medium" ? "suggested" : ""}" data-anki-rate="medium">
            <span>🟡 متوسطة</span>
            <small>Medium • ${medDays} يوم</small>
          </button>
          <button type="button" class="anki-rate3-btn r-easy ${sug === "easy" ? "suggested" : ""}" data-anki-rate="easy">
            <span>🟢 سهلة</span>
            <small>Easy • ${easyDays} يوم</small>
          </button>
        </div>
      `;
    }

    const frontMainHtml = isDeFront
      ? `<div><span class="anki-front-main is-de anki-tap-word-de ${gCls}" id="ankiFrontWordTapDe" role="button" tabindex="0" title="اضغط لسماع النطق الألماني">${esc(frontMain)} <span style="font-size:16px; opacity:.7;">🔊</span></span></div>`
      : `<div class="anki-front-main">${esc(frontMain)}</div>`;

    const frontSentHtml = frontSent
      ? (isDeFront
        ? `<div class="anki-de-tap-box" id="ankiFrontSentTapDe" role="button" tabindex="0" title="اضغط للاستماع للجملة الألمانية">
             <div>${tokenizeGermanForTapAudio(frontSent)}</div>
             <div class="anki-de-tap-badge">🔊 اضغط للاستماع للجملة بالألمانية</div>
           </div>`
        : `<p class="anki-front-sentence">${esc(frontSent)}</p>`)
      : "";

    const isFsNow = document.body.classList.contains("true-fullscreen") || document.body.classList.contains("focus-mode");

    mount.innerHTML = `
      <div class="anki-study-stage">
        <div class="anki-stage-topbar">
          <button type="button" class="btn btn-secondary btn-sm" id="ankiExitSessionBtn" style="padding:6px 11px;">→ إنهاء</button>
          <div class="anki-stage-center-meta">
            ${sess.checkpointsSaved > 0 ? `<span class="anki-checkpoint-pill saved">💾 مسجّلة في السجل ✓</span>` : `<span class="anki-checkpoint-pill" title="تُحفظ كل بطاقة فورياً؛ وتُسجّل كجلسة في السجل بدءاً من 4 دقائق">✓ حفظ فوري</span>`}
            <span class="anki-checkpoint-pill ltr-isolate">${sess.idx + 1} / ${total}</span>
            <button type="button" class="icon-btn ${isFsNow ? "fs-active" : ""}" id="ankiStageFsBtn" title="ملء الشاشة" style="width:32px;height:32px;font-size:14px;">${isFsNow ? "✕" : "⛶"}</button>
          </div>
        </div>

        <div class="progress-bar-track" style="margin-bottom:9px; height:4px;"><div class="progress-bar-fill" style="width:${pct}%"></div></div>

        <div class="anki-mode-switcher">
          <button type="button" class="anki-mode-btn ${sess.mode === "mental" ? "active" : ""}" data-stage-mode="mental">🧠 ذهني</button>
          <button type="button" class="anki-mode-btn ${sess.mode === "type" ? "active" : ""}" data-stage-mode="type">✍️ كتابة</button>
          <button type="button" class="anki-mode-btn ${sess.mode === "voice" ? "active" : ""}" data-stage-mode="voice">🎙️ صوتي</button>
        </div>

        <div class="anki-flashcard ${sess.revealed ? "is-revealed" : ""}">
          <div class="anki-card-meta-row">
            <span class="ltr-isolate">${esc(card.storyTitleDe)}</span>
            <span class="anki-dir-badge">${isDeFront ? "DE → AR (استيعاب)" : "AR → DE (إنتاج)"}</span>
          </div>

          <div class="anki-card-body-center">
            <div class="anki-front-prompt">
              ${frontMainHtml}
              ${frontSentHtml}

              ${!sess.revealed && !sess.showHint ? `
                <div class="anki-front-tools">
                  <button type="button" class="btn btn-secondary btn-sm" id="ankiHintBtn">💡 تلميح</button>
                </div>
              ` : ""}
              ${hintContent}
            </div>

            ${recallInputHtml}
            ${backHtml}
          </div>
        </div>
      </div>
    `;

    // Wire topbar, fullscreen & mode switcher
    mount.querySelector("#ankiExitSessionBtn").addEventListener("click", () => exitStudySession(false));
    const fsBtn = mount.querySelector("#ankiStageFsBtn");
    if (fsBtn) {
      fsBtn.addEventListener("click", () => {
        const hdrFs = document.getElementById("headerFullscreenBtn");
        if (hdrFs) hdrFs.click();
        setTimeout(() => {
          const nowFs = document.body.classList.contains("true-fullscreen") || document.body.classList.contains("focus-mode");
          fsBtn.classList.toggle("fs-active", nowFs);
          fsBtn.textContent = nowFs ? "✕" : "⛶";
        }, 60);
      });
    }

    mount.querySelectorAll("[data-stage-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopAnkiInlineAudio();
        sess.mode = btn.dataset.stageMode;
        window.LBStorage.updateSettings({ ankiDefaultMode: sess.mode });
        renderStudyStage();
      });
    });

    // Wire Tappable German Front Word & Front Sentence!
    const frontWordTap = mount.querySelector("#ankiFrontWordTapDe");
    if (frontWordTap) frontWordTap.addEventListener("click", () => speakGermanWordPro(card.wordDe));

    const frontSentTap = mount.querySelector("#ankiFrontSentTapDe");
    if (frontSentTap) frontSentTap.addEventListener("click", () => speakGermanSentenceInCard(frontSentTap, card.sentenceDe));

    const hintBtn = mount.querySelector("#ankiHintBtn");
    if (hintBtn) hintBtn.addEventListener("click", () => { sess.showHint = true; renderStudyStage(); });

    // Wire Unrevealed Actions
    if (!sess.revealed) {
      const flipBtn = mount.querySelector("#ankiFlipCardBtn");
      if (flipBtn) {
        flipBtn.addEventListener("click", () => {
          stopAnkiInlineAudio();
          sess.revealed = true;
          renderStudyStage();
          if (answerIsDe) speakGermanWordPro(card.wordDe);
        });
      }

      const skipBtn = mount.querySelector("#ankiSkipFlipBtn");
      if (skipBtn) {
        skipBtn.addEventListener("click", () => {
          stopAnkiInlineAudio();
          document.body.classList.remove("kb-open");
          sess.revealed = true;
          renderStudyStage();
          if (answerIsDe) speakGermanWordPro(card.wordDe);
        });
      }

      const typeInput = mount.querySelector("#ankiTypeAnswerInput");
      const checkTypedBtn = mount.querySelector("#ankiCheckTypedBtn");
      if (typeInput && checkTypedBtn) {
        typeInput.addEventListener("focus", () => {
          document.body.classList.add("kb-open");
          keepAnkiInputAboveKeyboard(typeInput);
        });
        typeInput.addEventListener("blur", () => {
          setTimeout(() => {
            const ae = document.activeElement;
            if (!ae || (ae.tagName !== "INPUT" && ae.tagName !== "TEXTAREA")) {
              document.body.classList.remove("kb-open");
            }
          }, 160);
        });

        const submitTyped = () => {
          stopAnkiInlineAudio();
          sess.lastTranscript = typeInput.value.trim();
          sess.evalResult = evaluateFuzzyAnswer(sess.lastTranscript, card);
          document.body.classList.remove("kb-open");
          try { typeInput.blur(); } catch (e) {}
          sess.revealed = true;
          if (window.LBSfx) {
            if (sess.evalResult.tier === "miss") window.LBSfx.playWrong();
            else window.LBSfx.playCorrect();
          }
          renderStudyStage();
          if (answerIsDe) speakGermanWordPro(card.wordDe);
        };
        checkTypedBtn.addEventListener("click", submitTyped);
        typeInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submitTyped(); } });
      }

      const micBtn = mount.querySelector("#ankiVoiceMicBtn");
      const trBox = mount.querySelector("#ankiVoiceTranscript");
      const verifyVoiceBtn = mount.querySelector("#ankiVerifyVoiceBtn");
      if (micBtn && trBox) {
        const submitVoice = () => {
          stopAnkiInlineAudio();
          sess.evalResult = evaluateFuzzyAnswer(sess.lastTranscript, card);
          sess.revealed = true;
          if (window.LBSfx) {
            if (sess.evalResult.tier === "miss") window.LBSfx.playWrong();
            else window.LBSfx.playCorrect();
          }
          renderStudyStage();
          if (answerIsDe) speakGermanWordPro(card.wordDe);
        };

        if (verifyVoiceBtn) verifyVoiceBtn.addEventListener("click", submitVoice);

        micBtn.addEventListener("click", () => {
          if (isListening) {
            stopVoiceRecognition();
            micBtn.classList.remove("listening");
            micBtn.textContent = "🎙️ اضغط وتحدّث مجدداً";
            return;
          }
          stopAnkiInlineAudio();
          const targetLang = answerIsDe ? "de-DE" : "ar-EG";
          const started = startVoiceRecognition(
            targetLang,
            (liveText) => {
              sess.lastTranscript = liveText;
              trBox.textContent = liveText || "...";
              if (verifyVoiceBtn && liveText) verifyVoiceBtn.style.display = "inline-flex";
            },
            (finalText, errMsg) => {
              micBtn.classList.remove("listening");
              micBtn.textContent = "🎙️ تحدّث مجدداً";
              if (finalText) {
                sess.lastTranscript = finalText;
                trBox.textContent = finalText;
                submitVoice();
              } else if (errMsg) {
                trBox.innerHTML = `<span style="font-size:12.4px; color:var(--warning);">${esc(errMsg)}</span>`;
              }
            }
          );
          if (started) {
            micBtn.classList.add("listening");
            micBtn.textContent = "🔴 جارٍ الاستماع... (اضغط للإيقاف)";
            trBox.innerHTML = `<span style="font-size:12.5px; color:var(--accent);">استمع لصوتك الآن...</span>`;
          }
        });
      }
    } else {
      // Wire Revealed Back Actions (Tappable German Word + Tappable German Sentence + Wortbildung + Mnemonic)
      if (window.LBFlow) window.LBFlow.wireWortbildungCard(mount);

      const backWordTap = mount.querySelector("#ankiBackWordTapDe");
      if (backWordTap) backWordTap.addEventListener("click", () => speakGermanWordPro(card.wordDe));

      const backSentTap = mount.querySelector("#ankiBackSentTapDe");
      if (backSentTap) backSentTap.addEventListener("click", () => speakGermanSentenceInCard(backSentTap, card.sentenceDe));

      const ankiAiMnemBtn = mount.querySelector("#ankiAiMnemonicBtn");
      if (ankiAiMnemBtn) {
        ankiAiMnemBtn.addEventListener("click", async () => {
          if (!window.LBAiTutor || !window.LBAiTutor.generateGeniusMnemonic) return;
          if (!window.LBAiTutor.isConfigured()) {
            window.LBAiTutor.openTutorConfigModal();
            window.LBApp.showToast("أضف مفتاح المعلم الذكي أولاً لتوليد روابط عبقرية ✨");
            return;
          }
          ankiAiMnemBtn.disabled = true;
          const orig = ankiAiMnemBtn.textContent;
          ankiAiMnemBtn.textContent = "⏳ يبتكر...";
          try {
            const res = await window.LBAiTutor.generateGeniusMnemonic({
              wordDe: card.wordDe,
              lemma: card.lemma || card.wordDe,
              meaningAr: card.meaningAr,
              grammarNote: card.grammarNote || "",
              sentenceDe: card.sentenceDe || ""
            });
            const text = String((res && res.compactMnemonicAr) || "").trim();
            if (text) {
              const full = (res.genderCueAr && !text.includes(res.genderCueAr)) ? `${text} (${res.genderCueAr})` : text;
              const inpEl = mount.querySelector("#ankiCardMnemInput");
              if (inpEl) inpEl.value = full;
              window.LBStorage.saveMnemonic(card.uid, full);
              if (window.LBSfx) window.LBSfx.playCorrect();
              window.LBApp.showToast("🧠 تم ابتكار وحفظ ربط عبقري للبطاقة ✓");
            }
          } catch (err) {
            window.LBApp.showToast("⚠️ " + (err && err.message ? err.message : "تعذّر التوليد"));
          } finally {
            ankiAiMnemBtn.disabled = false;
            ankiAiMnemBtn.textContent = orig;
          }
        });
      }
      const mnemInp = mount.querySelector("#ankiCardMnemInput");
      const mnemBtn = mount.querySelector("#ankiCardMnemSaveBtn");
      if (mnemInp && mnemBtn) {
        mnemInp.addEventListener("focus", () => {
          document.body.classList.add("kb-open");
          setTimeout(() => { try { mnemInp.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {} }, 220);
        });
        mnemInp.addEventListener("blur", () => {
          setTimeout(() => document.body.classList.remove("kb-open"), 160);
        });
        mnemBtn.addEventListener("click", () => {
          window.LBStorage.saveMnemonic(card.uid, mnemInp.value);
          window.LBApp.showToast("💡 تم حفظ جسر التذكّر بنجاح!");
        });
      }

      mount.querySelectorAll("[data-anki-rate]").forEach((btn) => {
        btn.addEventListener("click", () => {
          stopAnkiInlineAudio();
          submitCardRating(btn.dataset.ankiRate);
        });
      });
    }
  }

  function submitCardRating(rating) {
    if (!activeSession || activeSession.idx >= activeSession.queue.length) return;
    const sess = activeSession;
    const card = sess.queue[sess.idx];
    const responseMs = Math.round(performance.now() - sess.cardShownAt);

    window.LBStorage.reviewWordSrs(card.uid, card.storyId, rating, {
      mode: sess.mode,
      wordDe: card.wordDe,
      scorePct: sess.evalResult ? sess.evalResult.scorePct : null,
      fuzzyForgiven: !!(sess.evalResult && sess.evalResult.fuzzyForgiven),
      responseMs
    });

    if (window.LBSfx) {
      if (rating === "hard") window.LBSfx.playWrong();
      else window.LBSfx.playCorrect();
    }

    sess.reviewedTotal += 1;
    sess.sinceCheckpoint += 1;
    sess.counts[rating] = (sess.counts[rating] || 0) + 1;
    sess.modesUsed[sess.mode] = (sess.modesUsed[sess.mode] || 0) + 1;
    sess.responseSumMs += Math.min(45000, responseMs);

    // True Anki learning step: Re-queue Hard cards 3 slots ahead (max 2 retries per session)
    if (rating === "hard") {
      const retries = sess.retriesMap[card.uid] || 0;
      if (retries < 2) {
        sess.retriesMap[card.uid] = retries + 1;
        const insertPos = Math.min(sess.queue.length, sess.idx + 4);
        sess.queue.splice(insertPos, 0, Object.assign({}, card));
      }
    }

    // Auto-Save Checkpoint every N cards (default: 5)!
    if (sess.checkpointSize < 100 && sess.sinceCheckpoint >= sess.checkpointSize && sess.idx + 1 < sess.queue.length) {
      flushCheckpoint(false);
    }

    // Advance to next card
    sess.idx += 1;
    sess.revealed = false;
    sess.showHint = false;
    sess.evalResult = null;
    sess.lastTranscript = "";
    sess.cardShownAt = performance.now();

    if (window.LBInsights && window.LBInsights.recordSessionWord) {
      window.LBInsights.recordSessionWord();
    }
    renderStudyStage();
  }

  // Keyboard shortcuts on Desktop (Space = Flip, 1 = Hard, 2 = Medium, 3 = Easy) — Strictly scoped to Studio!
  function init() {
    document.addEventListener("keydown", (e) => {
      if (!activeSession || activeSession.completed) return;
      const vaultView = document.getElementById("view-vault");
      const studioPane = document.getElementById("vaultStudioPane");
      if (!vaultView || !vaultView.classList.contains("active")) return;
      if (!studioPane || studioPane.style.display === "none") return;
      if (document.querySelector(".modal-overlay.open, .vocab-popup.open, .shelf-drawer.open")) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (e.code === "Space" && !activeSession.revealed) {
        e.preventDefault();
        activeSession.revealed = true;
        renderStudyStage();
      } else if (activeSession.revealed) {
        if (e.key === "1") submitCardRating("hard");
        else if (e.key === "2") submitCardRating("medium");
        else if (e.key === "3") submitCardRating("easy");
      }
    });
  }

  return {
    init,
    renderDashboard,
    startDeckBySpec,
    exitStudySession,
    isStudyActive: () => !!activeSession,
    evaluateFuzzyAnswer
  };
})();
