/* LeseBrücke V7.0 Production & Mastery Labs Engine (100% Offline)
   1) Gender Color-Coding Lens (der=Blue, die=Rose, das=Green)
   2) Active Cloze / Kasus Trainer inside Story Text (Articles / Prepositions / Primary Words)
   3) Voice Shadowing Mirror (MediaRecorder -> Compare German TTS vs Your Voice)
   4) Interactive Dictation Lab (Type-in Word/Char Diff + Tap-to-Order Listening)
   5) Micro-Writing Output Lab (Live Target-Word Chips + Save + AI Correction Prompt)
   6) Daily 3-Minute Weakness Blitz (Countdown Sprint on Weak Words & Grammar) */
window.LBLabs = (function () {
  const esc = (str) => window.LBUtils.esc(str);

  const shuffle = (arr) => window.LBUtils.shuffle(arr);

  /* =========================================================
     1. GENDER COLOR-CODING LENS (der = m, die = f, das = n)
     ========================================================= */
  const KNOWN_NOUN_GENDERS = {
    // Masculine (der)
    schreibtisch: "m", regen: "m", bildschirm: "m", zug: "m", regenschirm: "m",
    hinweis: "m", name: "m", namen: "m", morgen: "m", tag: "m", zufall: "m",
    morgenkaffee: "m", kaffee: "m", stress: "m", abend: "m", samstag: "m",
    rahmen: "m", raum: "m", besitzer: "m", moment: "m", schlüssel: "m",
    tisch: "m", sohn: "m", kuchen: "m", kopf: "m", sonntag: "m", tee: "m",
    anfang: "m", baum: "m", grund: "m", beruf: "m", arzt: "m", trick: "m",
    mensch: "m", menschen: "m", fehler: "m", text: "m", nebel: "m", preis: "m",
    kauf: "m", urlaub: "m", fluss: "m", akku: "m", chef: "m", plan: "m",
    // Feminine (die)
    uhr: "f", prüfung: "f", straße: "f", wohnung: "f", fensterbank: "f",
    dunkelheit: "f", nachricht: "f", nummer: "f", verspätung: "f", hülle: "f",
    visitenkarte: "f", adresse: "f", bäckerei: "f", straßenseite: "f",
    frau: "f", tasche: "f", brezel: "f", arbeit: "f", armbanduhr: "f",
    seitenstraße: "f", holzwand: "f", pause: "f", minute: "f", zeit: "f",
    gewohnheit: "f", stunde: "f", weile: "f", unruhe: "f", hilfe: "f",
    meinung: "f", gesundheit: "f", sonne: "f", tasse: "f", jacke: "f",
    tür: "f", wohnungstür: "f", nachbarin: "f", idee: "f", küche: "f",
    hand: "f", ruhe: "f", situation: "f", person: "f", sekunde: "f",
    stadt: "f", bestellung: "f", brille: "f", telefonnummer: "f",
    // Neuter (das)
    geräusch: "n", fenster: "n", café: "n", smartphone: "n", telefon: "n",
    handy: "n", handtuch: "n", büro: "n", bogenfenster: "n", wochenende: "n",
    notizbuch: "n", buch: "n", auto: "n", restaurant: "n", geschäft: "n",
    schloss: "n", stück: "n", problem: "n", bett: "n", wohnzimmer: "n",
    leben: "n", gehirn: "n", ohr: "n", bild: "n", krankenhaus: "n",
    wort: "n", glück: "n", rezept: "n", wetter: "n", meer: "n", dokument: "n"
  };

  function detectGenderFromArticle(art) {
    const a = String(art || "").toLowerCase();
    if (["der", "den", "einen", "meinen", "seinen", "ihren", "keinen", "diesen"].includes(a)) return "m";
    if (["die", "eine", "meine", "seine", "ihre", "keine", "diese"].includes(a)) return "f";
    if (["das", "ein", "mein", "sein", "ihr", "kein", "dieses"].includes(a)) return "n";
    return null;
  }

  function detectNounGender(word, storyVocabMap, prevWord) {
    if (!word || word.length < 2) return null;
    // German nouns are capitalized (ignore sentence-start common non-nouns via dictionary/suffix check)
    const first = word[0];
    if (first !== first.toUpperCase() || first === first.toLowerCase()) return null;

    const low = word.toLowerCase();
    if (storyVocabMap && storyVocabMap.has(low)) return storyVocabMap.get(low);
    if (KNOWN_NOUN_GENDERS[low]) return KNOWN_NOUN_GENDERS[low];

    // High-confidence German morphological gender suffixes
    if (/(ung|heit|keit|schaft|tion|sion|tät|ik|ei)$/.test(low) && low.length > 4) return "f";
    if (/(chen|lein|ment)$/.test(low) && low.length > 4) return "n";
    if (/(ling|ismus)$/.test(low) && low.length > 5) return "m";

    // Contextual definite article immediately preceding the capitalized word
    if (prevWord) {
      const pLow = prevWord.toLowerCase();
      if (pLow === "das" || pLow === "ins" || pLow === "ans" || pLow === "aufs") return "n";
      if (pLow === "einen" || pLow === "den") return "m";
      if (pLow === "eine" || pLow === "einer") return "f";
    }
    return null;
  }

  function getGenderFromLemma(wordDe, lemma) {
    const combined = `${wordDe || ""} ${lemma || ""}`.trim().toLowerCase();
    if (/^der\s+/.test(combined)) return "m";
    if (/^die\s+/.test(combined)) return "f";
    if (/^das\s+/.test(combined)) return "n";
    return null;
  }

  function applyGenderLens(story) {
    const enabled = !!(window.LBStorage.getState().settings || {}).genderLens;
    document.body.classList.toggle("gender-lens-on", enabled);

    const btn = document.getElementById("toggleGenderLensBtn");
    if (btn) btn.classList.toggle("active-gender", enabled);

    const container = document.getElementById("readerTextContainer");
    if (!container || !story) return;

    // Build story vocab gender lookup
    const vMap = new Map();
    (story.vocab || []).forEach((v) => {
      const g = getGenderFromLemma(v.wordDe, v.lemma);
      if (g) {
        const bare = v.wordDe.replace(/^(der|die|das)\s+/i, "").trim().toLowerCase();
        if (bare) vMap.set(bare, g);
      }
    });

    const tokens = Array.from(container.querySelectorAll(".w-tok, .target-word"));
    tokens.forEach((el, idx) => {
      el.classList.remove("gen-m", "gen-f", "gen-n");
      if (!enabled) return;
      const w = (el.textContent || "").trim();
      const prevW = idx > 0 ? (tokens[idx - 1].textContent || "").trim() : "";
      const g = detectNounGender(w, vMap, prevW);
      if (g) el.classList.add(`gen-${g}`);
    });
  }

  function toggleGenderLens() {
    const cur = !!(window.LBStorage.getState().settings || {}).genderLens;
    window.LBStorage.updateSettings({ genderLens: !cur });
    const st = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    applyGenderLens(st);
    window.LBApp.showToast(!cur ? "🎨 عدسة الأجناس مُفعّلة (أزرق der • وردي die • أخضر das)" : "تم إيقاف عدسة الأجناس");
  }

  /* =========================================================
     2. ACTIVE CLOZE / KASUS TRAINER INSIDE STORY TEXT
     ========================================================= */
  const ARTICLE_SET = new Set([
    "der", "die", "das", "den", "dem", "des",
    "ein", "eine", "einen", "einem", "einer", "eines",
    "im", "am", "ins", "ans", "zum", "zur", "vom", "beim"
  ]);

  const PREP_SET = new Set([
    "auf", "in", "mit", "bei", "für", "aus", "von", "zu", "nach",
    "über", "unter", "vor", "an", "durch", "ohne", "seit", "um"
  ]);

  const ARTICLE_DISTRACTORS = {
    der: ["die", "das", "den", "dem"],
    die: ["der", "das", "den", "dem"],
    das: ["der", "die", "den", "dem"],
    den: ["der", "dem", "das", "die"],
    dem: ["den", "der", "das", "die"],
    des: ["dem", "der", "den", "das"],
    ein: ["eine", "einen", "einem", "einer"],
    eine: ["ein", "einen", "einer", "einem"],
    einen: ["ein", "einem", "eine", "einer"],
    einem: ["einen", "einer", "ein", "eine"],
    einer: ["eine", "einem", "einen", "ein"],
    im: ["in", "am", "ins", "zum"],
    am: ["im", "an", "zum", "vom"],
    ins: ["im", "ans", "in", "zum"],
    ans: ["am", "ins", "an", "aufs"],
    zum: ["zur", "im", "am", "vom"],
    zur: ["zum", "in", "an", "von"],
    vom: ["von", "zum", "im", "am"],
    beim: ["bei", "im", "am", "vom"]
  };

  const PREP_DISTRACTORS = ["auf", "in", "mit", "bei", "für", "aus", "von", "zu", "nach", "über", "vor", "an", "durch", "ohne", "seit"];

  let clozeMode = "off"; // "off" | "articles" | "prepositions" | "primary"
  let clozeTotal = 0;
  let clozeSolved = 0;

  function buildClozeChoices(answerWord, mode, allPrimarySurfaces) {
    const low = answerWord.toLowerCase();
    const isCap = answerWord[0] === answerWord[0].toUpperCase() && answerWord[0] !== answerWord[0].toLowerCase();
    const matchCase = (w) => (isCap ? w.charAt(0).toUpperCase() + w.slice(1) : w);

    let pool = [];
    if (mode === "articles") {
      pool = (ARTICLE_DISTRACTORS[low] || ["der", "die", "das", "den", "dem"]).map(matchCase);
    } else if (mode === "prepositions") {
      pool = PREP_DISTRACTORS.filter((p) => p !== low).map(matchCase);
    } else if (mode === "mixed") {
      const mixedExtra = ["sofort", "plötzlich", "trotzdem", "deshalb", "langsam", "ruhig", "wichtig", "einfach", "wirklich", "oft"];
      pool = Array.from(new Set([...(allPrimarySurfaces || []), ...mixedExtra]))
        .filter((s) => s.toLowerCase() !== low)
        .map(matchCase);
    } else {
      pool = (allPrimarySurfaces || []).filter((s) => s.toLowerCase() !== low);
      if (pool.length < 2) pool = pool.concat(["sofort", "immer", "deshalb", "trotzdem"]);
    }
    const picks = shuffle(pool).slice(0, 2);
    return shuffle([answerWord].concat(picks));
  }

  function updateClozeBarUI() {
    const bar = document.getElementById("clozeTrainerBar");
    const scoreEl = document.getElementById("clozeScoreText");
    const tbBtn = document.getElementById("toggleClozeBtn");
    const isActive = clozeMode !== "off";

    if (bar) bar.classList.toggle("open", isActive);
    if (tbBtn) tbBtn.classList.toggle("active-cloze", isActive);
    document.querySelectorAll("[data-cloze-mode]").forEach((b) => {
      b.classList.toggle("active", b.dataset.clozeMode === clozeMode);
    });
    if (scoreEl) {
      scoreEl.textContent = isActive ? `أُكملت: ${clozeSolved}/${clozeTotal}` : "";
    }
  }

  function clearClozeFromDom() {
    closeClozePopover();
    const container = document.getElementById("readerTextContainer");
    if (!container) return;
    container.querySelectorAll("[data-cloze-orig]").forEach((el) => {
      el.textContent = el.dataset.clozeOrig;
      delete el.dataset.clozeOrig;
      delete el.dataset.clozeDone;
      el.classList.remove("cloze-blank", "cloze-solved");
    });
    clozeTotal = 0;
    clozeSolved = 0;
  }

  function applyClozeMode(mode) {
    clearClozeFromDom();
    clozeMode = mode || "off";
    const container = document.getElementById("readerTextContainer");
    if (!container || clozeMode === "off") {
      updateClozeBarUI();
      return;
    }

    const candidates = Array.from(container.querySelectorAll(
      clozeMode === "primary" ? ".target-word" : (clozeMode === "mixed" ? ".w-tok, .target-word" : ".w-tok")
    ));

    let chosenEls = [];
    if (clozeMode === "mixed") {
      const eligible = candidates.filter((el) => {
        const txt = (el.textContent || "").trim();
        const low = txt.toLowerCase();
        if (txt.length < 5 || ARTICLE_SET.has(low) || PREP_SET.has(low)) return false;
        return el.classList.contains("sec-word") || el.classList.contains("target-word") || txt.length >= 6;
      });
      const step = Math.max(1, Math.floor(eligible.length / 12));
      for (let i = 0; i < eligible.length && chosenEls.length < 12; i += step) {
        chosenEls.push(eligible[i]);
      }
    } else {
      chosenEls = candidates.filter((el) => {
        const txt = (el.textContent || "").trim();
        const low = txt.toLowerCase();
        if (clozeMode === "primary") return true;
        if (clozeMode === "articles") return ARTICLE_SET.has(low);
        if (clozeMode === "prepositions") return PREP_SET.has(low);
        return false;
      });
    }

    let count = 0;
    chosenEls.forEach((el) => {
      const txt = (el.textContent || "").trim();
      el.dataset.clozeOrig = txt;
      el.dataset.clozeDone = "0";
      el.textContent = "_____";
      el.classList.add("cloze-blank");
      count++;
    });

    clozeTotal = count;
    clozeSolved = 0;
    updateClozeBarUI();
    if (count === 0) {
      window.LBApp.showToast("لا توجد عناصر مطابقة لهذا النوع في القصة الحالية.");
    } else {
      window.LBApp.showToast(`🎯 تم إخفاء ${count} فراغاً — اضغط على أي فراغ لإكماله!`);
    }
  }

  function openClozePopover(blankEl) {
    if (!blankEl || blankEl.dataset.clozeDone === "1") return;
    const answer = blankEl.dataset.clozeOrig;
    const container = document.getElementById("readerTextContainer");
    const allPool = container
      ? Array.from(container.querySelectorAll(clozeMode === "mixed" ? ".w-tok.sec-word, .target-word" : ".target-word"))
          .map((e) => e.dataset.clozeOrig || e.textContent.trim())
      : [];
    const options = buildClozeChoices(answer, clozeMode, allPool);

    const popup = document.getElementById("vocabPopup");
    const backdrop = document.getElementById("vocabPopupBackdrop");
    popup.classList.remove("syntax-theme");

    const modeLabels = {
      mixed: "🎯 إخفاء Cloze العام (التدفق العميق)",
      articles: "🎯 اختبار الأجناس والأدوات (der/die/das)",
      prepositions: "🎯 اختبار حروف الجر (Präpositionen)",
      primary: "🎯 اختبار استرجاع الكلمات الأساسية"
    };

    popup.innerHTML = `
      <div class="popup-header">
        <div>
          <div style="font-size:15px; font-weight:800; color:var(--warning);">${modeLabels[clozeMode] || "إكمال الفراغ"}</div>
          <div style="font-size:12px; color:var(--text-secondary);">اختر الكلمة الصحيحة التي تُكمل الجملة:</div>
        </div>
        <button class="icon-btn" id="clozePopCloseBtn" style="width:32px;height:32px;font-size:13px;">✕</button>
      </div>
      <div class="popup-options">
        ${options.map((opt) => `
          <button class="popup-opt-btn ltr-isolate" style="text-align:left; font-family:var(--font-de); font-size:16px;" data-cloze-opt="${esc(opt)}">
            <span>${esc(opt)}</span>
            <span class="opt-icon"></span>
          </button>
        `).join("")}
      </div>
    `;

    backdrop.classList.add("open");
    popup.classList.add("open");
    if (window.LBReader && window.LBReader.positionPopup) window.LBReader.positionPopup(blankEl, popup);
    if (window.LBHistory) window.LBHistory.pushOverlay("vocabPopup");

    popup.querySelector("#clozePopCloseBtn").addEventListener("click", () => window.LBReader.closeVocabPopup(false));
    popup.querySelectorAll("[data-cloze-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chosen = btn.dataset.clozeOpt;
        const ok = chosen.toLowerCase() === answer.toLowerCase();
        if (ok) {
          btn.classList.add("correct");
          btn.querySelector(".opt-icon").textContent = "✓";
          if (window.LBSfx) window.LBSfx.playCorrect();
          blankEl.textContent = answer;
          blankEl.dataset.clozeDone = "1";
          blankEl.classList.add("cloze-solved");
          clozeSolved++;
          window.LBStorage.recordSkillActivity("clozeSolved", 1);
          updateClozeBarUI();
          setTimeout(() => {
            window.LBReader.closeVocabPopup(false);
            if (clozeSolved === clozeTotal && clozeTotal > 0) {
              if (window.LBSfx) window.LBSfx.playCelebrate();
              const st = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
              let starMsg = "";
              if (st && window.LBStorage.updateStoryMastery) {
                const fieldByMode = { mixed: "clozeGeneral", articles: "clozeArticles", prepositions: "clozePreps", primary: "clozePrimary" };
                const fld = fieldByMode[clozeMode];
                if (fld) {
                  const res = window.LBStorage.updateStoryMastery(st.id, { [fld]: true });
                  if (res.newlyEarned.includes("white")) starMsg = " 🏆 مبروك! حصلت على النجمة البيضاء (☆ ✓✓) للنص!";
                  else if (res.newlyEarned.includes("orange")) starMsg = " 🟠★ مبروك! حصلت على النجمة البرتقالية للنص!";
                  if (window.LBQuiz && window.LBQuiz.renderExercises) window.LBQuiz.renderExercises(st);
                  if (window.LBApp && window.LBApp.refreshCounters) window.LBApp.refreshCounters();
                }
              }
              window.LBApp.showToast(`🎉 ممتاز! أكملت جميع فراغات القصة (${clozeTotal}/${clozeTotal})!${starMsg}`);
            }
          }, 360);
        } else {
          btn.classList.add("wrong");
          btn.disabled = true;
          btn.querySelector(".opt-icon").textContent = "✕";
          if (window.LBSfx) window.LBSfx.playWrong();
        }
      });
    });
  }

  function closeClozePopover() {
    // Uses shared vocabPopup cleanly
  }

  function handleReaderBlankClick(targetEl) {
    if (clozeMode === "off") return false;
    const blank = targetEl.closest(".cloze-blank");
    if (!blank) return false;
    if (blank.dataset.clozeDone === "1") return false;
    openClozePopover(blank);
    return true;
  }

  /* =========================================================
     3. VOICE SHADOWING MIRROR (Record -> Stop -> Compare!)
     ========================================================= */
  let mediaRecorder = null;
  let mediaStream = null;
  let recChunks = [];
  let userAudioUrl = null;
  let userAudioPlayer = null;
  let mirrorIsRecording = false;

  function cleanupMirrorRecording() {
    mirrorIsRecording = false;
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try { mediaRecorder.stop(); } catch (e) {}
    }
    if (mediaStream) {
      try { mediaStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
      mediaStream = null;
    }
    if (userAudioPlayer) {
      try { userAudioPlayer.pause(); } catch (e) {}
      userAudioPlayer = null;
    }
    if (userAudioUrl) {
      try { URL.revokeObjectURL(userAudioUrl); } catch (e) {}
      userAudioUrl = null;
    }
  }

  function wireVoiceMirrorBar(containerEl, germanText) {
    if (!containerEl) return;
    cleanupMirrorRecording();

    containerEl.innerHTML = `
      <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
        <button type="button" class="mirror-rec-btn" data-mirror-rec>🎙️ سجّل نطقك</button>
        <button type="button" class="btn btn-info btn-sm" data-mirror-compare style="display:none; padding:6px 10px; font-size:12px;">🔁 قارن (المحرّك ← صوتك)</button>
        <button type="button" class="btn btn-secondary btn-sm" data-mirror-play style="display:none; padding:6px 9px; font-size:12px;">▶ صوتك</button>
      </div>
      <span data-mirror-status style="font-size:11.5px; color:var(--text-muted);">مرآة الترديد (Shadowing)</span>
    `;

    const recBtn = containerEl.querySelector("[data-mirror-rec]");
    const cmpBtn = containerEl.querySelector("[data-mirror-compare]");
    const playBtn = containerEl.querySelector("[data-mirror-play]");
    const statusEl = containerEl.querySelector("[data-mirror-status]");

    recBtn.addEventListener("click", async () => {
      if (mirrorIsRecording) {
        if (mediaRecorder && mediaRecorder.state === "recording") {
          mediaRecorder.stop();
        }
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
        statusEl.textContent = "الميكروفون غير متاح في وضع الملفات — جرّب فتحه عبر خادم محلي أو متصفح Chrome.";
        window.LBApp.showToast("الميكروفون غير متاح في هذا المتصفح.");
        return;
      }

      try {
        if (window.LBAudioReader) window.LBAudioReader.stopInlineGerman();
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recChunks = [];
        mediaRecorder = new MediaRecorder(mediaStream);
        mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) recChunks.push(ev.data);
        };
        mediaRecorder.onstop = () => {
          mirrorIsRecording = false;
          recBtn.classList.remove("recording");
          recBtn.textContent = "🎙️ إعادة التسجيل";
          if (mediaStream) {
            mediaStream.getTracks().forEach((t) => t.stop());
            mediaStream = null;
          }
          if (recChunks.length) {
            if (userAudioUrl) URL.revokeObjectURL(userAudioUrl);
            const blob = new Blob(recChunks, { type: mediaRecorder.mimeType || "audio/webm" });
            userAudioUrl = URL.createObjectURL(blob);
            cmpBtn.style.display = "inline-flex";
            playBtn.style.display = "inline-flex";
            statusEl.textContent = "✓ جاهز للمقارنة (يُحذف تلقائياً عند الإغلاق)";
            window.LBStorage.recordSkillActivity("shadowings", 1);
            if (window.LBSfx) window.LBSfx.vibrate(14);
          }
        };

        mirrorIsRecording = true;
        mediaRecorder.start();
        recBtn.classList.add("recording");
        recBtn.textContent = "⏹ إيقاف التسجيل";
        statusEl.textContent = "🔴 انطق الجملة الآن بالألمانية...";
      } catch (err) {
        statusEl.textContent = "تم رفض إذن الميكروفون أو غير مدعوم على file://";
        window.LBApp.showToast("يرجى السماح بإذن الميكروفون لاستخدام مرآة النطق.");
      }
    });

    playBtn.addEventListener("click", () => {
      if (!userAudioUrl) return;
      if (userAudioPlayer) userAudioPlayer.pause();
      userAudioPlayer = new Audio(userAudioUrl);
      statusEl.textContent = "▶ تشغيل تسجيل صوتك...";
      userAudioPlayer.onended = () => { statusEl.textContent = "✓ انتهى تشغيل صوتك"; };
      userAudioPlayer.play().catch(() => {});
    });

    cmpBtn.addEventListener("click", () => {
      if (!userAudioUrl) return;
      statusEl.textContent = "1/2 🔊 استمع لصوت المحرّك الألماني...";
      const playUserAfter = () => {
        setTimeout(() => {
          if (!userAudioUrl) return;
          statusEl.textContent = "2/2 🎙️ الآن استمع لصوتك وقارن النبرة...";
          if (userAudioPlayer) userAudioPlayer.pause();
          userAudioPlayer = new Audio(userAudioUrl);
          userAudioPlayer.onended = () => { statusEl.textContent = "✓ اكتملت المقارنة! كرّر لتحسين المخارج"; };
          userAudioPlayer.play().catch(() => {});
        }, 350);
      };

      if (window.LBAudioReader && window.LBAudioReader.speakInlineGerman) {
        window.LBAudioReader.speakInlineGerman(germanText, { onEnd: playUserAfter });
      } else {
        playUserAfter();
      }
    });
  }

  /* =========================================================
     4. INTERACTIVE DICTATION LAB (Blind Audio -> Type / Order + Diff)
     ========================================================= */
  let dictSentences = [];
  let dictIdx = 0;
  let dictMode = "type";
  let dictHintWords = 0;
  let dictDeepFlowMode = false;
  let dictScores = {};

  function extractStorySentences(story) {
    const list = [];
    if (Array.isArray(story.sentences)) {
      story.sentences.forEach((pArr) => {
        (pArr || []).forEach((s) => { if (s && s.de) list.push(s); });
      });
    }
    if (!list.length) {
      const clean = (story.paragraphs || []).map((p) => p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1")).join(" ");
      (clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []).forEach((s) => {
        if (s.trim()) list.push({ de: s.trim(), ar: "" });
      });
    }
    return list;
  }

  function speakDictation(text, slow = false) {
    if (!("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "de-DE";
      u.rate = slow ? 0.68 : 0.92;
      const voices = window.speechSynthesis.getVoices() || [];
      const deVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("de"));
      if (deVoice) u.voice = deVoice;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function cleanWordForComp(w) {
    return String(w || "").replace(/[.,!?;:„“"«»()—–-]/g, "");
  }

  function buildWordDiffHtml(userText, targetText) {
    return window.LBUtils.lcsWordDiff(userText, targetText, { checkCase: true, penalizeExtra: true });
  }

  function renderDictationBody() {
    const body = document.getElementById("dictationModalBody");
    if (!body || !dictSentences.length) return;
    const item = dictSentences[dictIdx];
    const words = item.de.split(/\s+/);
    const hintText = dictHintWords > 0 ? words.slice(0, dictHintWords).join(" ") + " ..." : "";

    let inputAreaHtml = "";
    if (dictMode === "type") {
      inputAreaHtml = `
        <textarea class="writing-textarea" id="dictTypeInput" style="min-height:86px;" placeholder="اكتب الجملة الألمانية التي سمعتها هنا..."></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="dictCheckTypeBtn" style="flex:1;">✓ تصحيح الإملاء حرفاً بحرف</button>
          <button type="button" class="btn btn-secondary btn-sm" id="dictHintBtn">💡 تلميح (+كلمة)</button>
        </div>
      `;
    } else {
      const shuffled = shuffle(words);
      inputAreaHtml = `
        <div class="order-dropzone" id="dictOrderZone"><span style="font-size:12px; color:var(--text-muted); direction:rtl;">رتّب الكلمات التي سمعتها بالضغط عليها...</span></div>
        <div class="order-pool" id="dictOrderPool">
          ${shuffled.map((w, i) => `<button type="button" class="word-tile" data-dtok="${esc(w)}" data-di="${i}">${esc(w)}</button>`).join("")}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="dictCheckOrderBtn" style="flex:1;">✓ تحقق من السماع</button>
          <button type="button" class="btn btn-secondary btn-sm" id="dictResetOrderBtn">↺ إعادة</button>
        </div>
      `;
    }

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
        <span style="font-size:12.5px; font-weight:700; color:var(--text-secondary);">الجملة <span class="ltr-isolate num-tab">${dictIdx + 1}/${dictSentences.length}</span></span>
        <div class="cloze-mode-pills">
          <button type="button" class="cloze-pill-btn ${dictMode === "type" ? "active" : ""}" data-dict-mode="type">✍️ كتابة حرة</button>
          <button type="button" class="cloze-pill-btn ${dictMode === "order" ? "active" : ""}" data-dict-mode="order">🧩 تجميع كلمات</button>
        </div>
      </div>

      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
        <button type="button" class="btn btn-primary btn-sm" id="dictPlayNormalBtn" style="flex:1;">🔊 استماع للجملة</button>
        <button type="button" class="btn btn-secondary btn-sm" id="dictPlaySlowBtn">🐢 استماع بطيء (0.7x)</button>
      </div>

      ${hintText ? `<div class="popup-hint" style="margin:0 0 10px; direction:ltr; text-align:left; font-family:var(--font-de);">💡 ${esc(hintText)}</div>` : ""}

      ${inputAreaHtml}
      <div id="dictResultBox"></div>

      <div class="sent-nav-row" style="margin-top:14px;">
        <button type="button" class="btn btn-secondary btn-sm" id="dictPrevBtn" ${dictIdx <= 0 ? "disabled style='opacity:.4;'" : ""}>→ السابقة</button>
        <button type="button" class="btn btn-secondary btn-sm" id="dictRevealBtn">👁️ إظهار النص</button>
        <button type="button" class="btn btn-secondary btn-sm" id="dictNextBtn" ${dictIdx >= dictSentences.length - 1 ? "disabled style='opacity:.4;'" : ""}>التالية ←</button>
      </div>
    `;

    body.querySelectorAll("[data-dict-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        dictMode = b.dataset.dictMode;
        renderDictationBody();
      });
    });

    body.querySelector("#dictPlayNormalBtn").addEventListener("click", () => speakDictation(item.de, false));
    body.querySelector("#dictPlaySlowBtn").addEventListener("click", () => speakDictation(item.de, true));

    const resBox = body.querySelector("#dictResultBox");
    body.querySelector("#dictRevealBtn").addEventListener("click", () => {
      resBox.innerHTML = `<div class="dictation-diff-box">${esc(item.de)}${item.ar ? `<div style="direction:rtl; text-align:right; font-family:var(--font-ar); font-size:13px; color:var(--text-secondary); margin-top:6px;">${esc(item.ar)}</div>` : ""}</div>`;
    });

    if (dictIdx > 0) {
      body.querySelector("#dictPrevBtn").addEventListener("click", () => { dictIdx--; dictHintWords = 0; renderDictationBody(); speakDictation(dictSentences[dictIdx].de, false); });
    }
    if (dictIdx < dictSentences.length - 1) {
      body.querySelector("#dictNextBtn").addEventListener("click", () => { dictIdx++; dictHintWords = 0; renderDictationBody(); speakDictation(dictSentences[dictIdx].de, false); });
    }

    if (dictMode === "type") {
      body.querySelector("#dictHintBtn").addEventListener("click", () => {
        dictHintWords = Math.min(words.length, dictHintWords + 1);
        renderDictationBody();
      });
      body.querySelector("#dictCheckTypeBtn").addEventListener("click", () => {
        const val = body.querySelector("#dictTypeInput").value;
        const diff = buildWordDiffHtml(val, item.de);
        window.LBStorage.recordSkillActivity("dictations", 1);
        if (window.LBInsights && window.LBInsights.markPracticeActivity) window.LBInsights.markPracticeActivity();
        dictScores[dictIdx] = Math.max(dictScores[dictIdx] || 0, diff.pct);
        const mastCheck = checkDictationMasteryProgress();
        if (window.LBSfx) {
          if (mastCheck && mastCheck.newlyEarned && mastCheck.newlyEarned.includes("diamond")) window.LBSfx.playCelebrate();
          else if (diff.pct >= 80) window.LBSfx.playCorrect();
          else window.LBSfx.playWrong();
        }
        const mastBanner = (mastCheck && mastCheck.passed)
          ? `<div style="direction:rtl; text-align:right; font-family:var(--font-ar); margin-top:8px; padding:8px 10px; border-radius:10px; background:var(--success-soft); border:1px solid var(--success-border); color:var(--success); font-size:12.2px; font-weight:800;">${mastCheck.newlyEarned && mastCheck.newlyEarned.includes("diamond") ? "💎✓✓✓ مبروك! حصلت على النجمة الماسية و3 علامات صح للنص!" : `✅ تم اجتياز شرط الإملاء العشوائي بمتوسط ${mastCheck.avgPct}%!`}</div>`
          : "";
        resBox.innerHTML = `
          <div class="dictation-diff-box">
            <div style="direction:rtl; text-align:right; font-family:var(--font-ar); font-size:12.5px; font-weight:800; color:${diff.isPerfect ? "var(--success)" : "var(--warning)"}; margin-bottom:6px;">
              ${diff.isPerfect ? "🎉 إملاء متقن 100%!" : `الدقة: ${diff.pct}% (الأحمر = خطأ أو حرف صغير، الأصفر = الصواب)`}
            </div>
            <div>${diff.html}</div>
            ${item.ar ? `<div style="direction:rtl; text-align:right; font-family:var(--font-ar); font-size:12.5px; color:var(--text-secondary); margin-top:7px;">${esc(item.ar)}</div>` : ""}
            ${mastBanner}
          </div>
        `;
      });
    } else {
      const zone = body.querySelector("#dictOrderZone");
      const pool = body.querySelector("#dictOrderPool");
      const placed = [];
      function redraw() {
        if (!placed.length) {
          zone.innerHTML = `<span style="font-size:12px; color:var(--text-muted); direction:rtl;">رتّب الكلمات التي سمعتها بالضغط عليها...</span>`;
          return;
        }
        zone.innerHTML = placed.map((p, i) => `<button type="button" class="word-tile placed" data-dp="${i}">${esc(p.w)}</button>`).join("");
        zone.querySelectorAll("[data-dp]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const rem = placed.splice(Number(btn.dataset.dp), 1)[0];
            const pb = pool.querySelector(`[data-di="${rem.di}"]`);
            if (pb) pb.style.display = "";
            redraw();
          });
        });
      }
      pool.querySelectorAll(".word-tile").forEach((b) => {
        b.addEventListener("click", () => {
          placed.push({ w: b.dataset.dtok, di: b.dataset.di });
          b.style.display = "none";
          redraw();
        });
      });
      body.querySelector("#dictResetOrderBtn").addEventListener("click", () => {
        placed.length = 0;
        pool.querySelectorAll(".word-tile").forEach((b) => (b.style.display = ""));
        resBox.innerHTML = "";
        redraw();
      });
      body.querySelector("#dictCheckOrderBtn").addEventListener("click", () => {
        const diff = buildWordDiffHtml(placed.map((p) => p.w).join(" "), item.de);
        window.LBStorage.recordSkillActivity("dictations", 1);
        if (window.LBInsights && window.LBInsights.markPracticeActivity) window.LBInsights.markPracticeActivity();
        dictScores[dictIdx] = Math.max(dictScores[dictIdx] || 0, diff.pct);
        const ordMast = checkDictationMasteryProgress();
        if (ordMast && ordMast.passed) {
          window.LBApp.showToast(ordMast.newlyEarned && ordMast.newlyEarned.includes("diamond") ? "💎✓✓✓ مبروك! حصلت على النجمة الماسية و3 علامات صح للنص!" : "✅ تم اجتياز شرط الإملاء العشوائي!");
        }
        if (window.LBSfx) { if (diff.isPerfect) window.LBSfx.playCorrect(); else window.LBSfx.playWrong(); }
        resBox.innerHTML = `
          <div class="dictation-diff-box">
            <div style="direction:rtl; text-align:right; font-family:var(--font-ar); font-size:12.5px; font-weight:800; color:${diff.isPerfect ? "var(--success)" : "var(--warning)"}; margin-bottom:6px;">
              ${diff.isPerfect ? "🎉 ممتاز! التقطت الجملة بدقة 100%!" : `الدقة: ${diff.pct}%`}
            </div>
            <div>${diff.html}</div>
          </div>
        `;
      });
    }
  }

  function checkDictationMasteryProgress() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story || !window.LBStorage.updateStoryMastery) return null;
    const solvedVals = Object.values(dictScores);
    const targetNeeded = Math.min(dictSentences.length, dictDeepFlowMode ? dictSentences.length : 3);
    if (solvedVals.length < targetNeeded || targetNeeded < 2) return null;

    const avgPct = Math.round(solvedVals.reduce((a, b) => a + b, 0) / solvedVals.length);
    if (avgPct < 75) return { passed: false, avgPct };

    const res = window.LBStorage.updateStoryMastery(story.id, {
      dictationPassed: true,
      dictationBestPct: Math.max(avgPct, window.LBStorage.getStoryMastery(story.id).dictationBestPct || 0)
    });
    if (window.LBQuiz && window.LBQuiz.renderExercises) window.LBQuiz.renderExercises(story);
    if (window.LBApp && window.LBApp.refreshCounters) window.LBApp.refreshCounters();
    return { passed: true, avgPct, newlyEarned: res.newlyEarned };
  }

  function openDictationLab(opts = {}) {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) { window.LBApp.showToast("افتح قصة أولاً لتشغيل مختبر الإملاء."); return; }
    const allSents = extractStorySentences(story);
    if (!allSents.length) return;

    dictDeepFlowMode = !!(opts && opts.deepFlow);
    dictScores = {};
    if (dictDeepFlowMode) {
      const rich = allSents.filter((s) => s.de.split(/\s+/).length >= 5);
      const pool = rich.length >= 3 ? rich : allSents;
      const targetCnt = Math.min(pool.length, pool.length >= 4 ? 3 : 2);
      dictSentences = shuffle(pool).slice(0, targetCnt);
    } else {
      dictSentences = allSents;
    }

    dictIdx = 0;
    dictHintWords = 0;

    document.getElementById("dictationStoryTitle").textContent = dictDeepFlowMode
      ? `💎 تحدّي الإملاء العشوائي (${dictSentences.length} جمل) — ${story.titleDe}`
      : `${story.titleDe} — ${story.titleAr}`;
    renderDictationBody();
    window.LBUtils.openModal("dictationModal");
    setTimeout(() => speakDictation(dictSentences[0].de, false), 220);
  }

  function closeDictationLab(fromHistory = false) {
    if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    const modal = document.getElementById("dictationModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) window.LBHistory.popOverlay("dictationModal");
  }

  /* =========================================================
     5. MICRO-WRITING OUTPUT LAB (After Exercises)
     ========================================================= */
  function wordStemMatchesText(rawWordDe, text) {
    const lowTxt = String(text || "").toLowerCase();
    const core = String(rawWordDe || "").replace(/^(der|die|das|ein|eine|sich)\s+/i, "").trim().toLowerCase();
    if (!core || core.length < 3) return false;
    if (lowTxt.includes(core)) return true;
    const stem = core.replace(/(en|n)$/, "");
    if (stem.length >= 4 && lowTxt.includes(stem.slice(0, Math.max(4, stem.length - 1)))) return true;
    return false;
  }

  function renderMicroWritingLab(story) {
    const shell = document.getElementById("writingLabShell");
    if (!shell) return;
    if (!story) { shell.innerHTML = ""; return; }

    const targetWords = (story.vocab || []).slice(0, 6);
    const saved = window.LBStorage.getWriting(story.id);
    const initialText = saved ? saved.text : "";

    shell.innerHTML = `
      <div class="exercises-head" style="margin-bottom:8px;">
        <div>
          <h3 style="margin:0; font-size:16.5px;">✍️ تحدي الإنتاج الكتابي المصغّر (اختياري)</h3>
          <span style="font-size:12.5px; color:var(--text-secondary);">اكتب 3 إلى 4 جمل بالألمانية تلخّص القصة أو تكتب رأيك، وحاول استخدام الكلمات التالية (تتلوّن بالأخضر فور كتابتها):</span>
        </div>
        <span id="writingUsedCounter" style="font-size:12px; font-weight:800; color:var(--success);"></span>
      </div>

      <div class="writing-target-chips" id="writingTargetChips">
        ${targetWords.map((v) => `<span class="writing-word-chip" data-wchip="${esc(v.wordDe)}">${esc(v.wordDe)}</span>`).join("")}
      </div>

      <textarea class="writing-textarea" id="microWritingTextarea" placeholder="Schreibe hier 3-4 Sätze auf Deutsch über die Geschichte...">${esc(initialText)}</textarea>

      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; justify-content:space-between;">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="saveMicroWritingBtn">💾 حفظ كتابتي</button>
          <button type="button" class="btn btn-success btn-sm" id="aiCorrectWritingBtn">✨ صحّح كتابتي الآن</button>
          <button type="button" class="btn btn-secondary btn-sm" id="copyWritingForAiBtn">📋 نسخ</button>
        </div>
        <span id="writingSavedMeta" style="font-size:11.5px; color:var(--text-muted);">${saved && saved.updatedAt ? "✓ محفوظة محلياً" : ""}</span>
      </div>
      <div id="writingAiFeedbackBox" style="margin-top:12px;"></div>
    `;

    const ta = shell.querySelector("#microWritingTextarea");
    const chips = Array.from(shell.querySelectorAll("[data-wchip]"));
    const cntEl = shell.querySelector("#writingUsedCounter");

    function updateChips() {
      const txt = ta.value;
      const used = [];
      chips.forEach((ch) => {
        const w = ch.dataset.wchip;
        const hit = wordStemMatchesText(w, txt);
        ch.classList.toggle("used", hit);
        if (hit) used.push(w);
      });
      if (cntEl) cntEl.textContent = `استخدمتَ ${used.length}/${chips.length} كلمات`;
      return used;
    }

    updateChips();
    ta.addEventListener("input", updateChips);

    shell.querySelector("#saveMicroWritingBtn").addEventListener("click", () => {
      const txt = ta.value.trim();
      if (!txt) { window.LBApp.showToast("اكتب جملة واحدة على الأقل قبل الحفظ."); return; }
      const used = updateChips();
      window.LBStorage.saveWriting(story.id, txt, used);
      window.LBStorage.incrementDailyQuest("productionActs", 1);
      const meta = shell.querySelector("#writingSavedMeta");
      if (meta) meta.textContent = "✓ تم الحفظ الآن";
      if (window.LBSfx) window.LBSfx.playCorrect();
      window.LBApp.showToast("تم حفظ كتابتك داخل سجل القصة ✍️✓");
    });

    const aiCorrectBtn = shell.querySelector("#aiCorrectWritingBtn");
    const aiFbBox = shell.querySelector("#writingAiFeedbackBox");
    if (aiCorrectBtn && aiFbBox) {
      aiCorrectBtn.addEventListener("click", async () => {
        const txt = ta.value.trim();
        if (!txt) { window.LBApp.showToast("اكتب جملة واحدة بالألمانية على الأقل قبل التصحيح."); return; }
        if (!window.LBAiTutor) return;
        if (!window.LBAiTutor.isConfigured()) {
          window.LBAiTutor.openTutorConfigModal();
          window.LBApp.showToast("أضف مفتاح Gemini API المجاني أولاً لتفعيل التصحيح الفوري ✨");
          return;
        }

        const used = updateChips();
        window.LBStorage.saveWriting(story.id, txt, used);
        window.LBStorage.incrementDailyQuest("productionActs", 1);

        aiCorrectBtn.disabled = true;
        const origTxt = aiCorrectBtn.textContent;
        aiCorrectBtn.textContent = "⏳ جارٍ التصحيح بـ Gemini...";
        aiFbBox.innerHTML = `<div class="ai-tutor-card" style="text-align:center; padding:16px; color:var(--text-secondary);">🤖 المعلم الذكي يراجع القواعد ويجهّز صياغة B1 طبيعية...</div>`;

        try {
          const res = await window.LBAiTutor.correctMicroWriting({
            userText: txt,
            story,
            targetWords: targetWords.map((v) => v.wordDe)
          });
          aiFbBox.innerHTML = window.LBAiTutor.renderWritingCorrectionHtml(res);
          window.LBAiTutor.wireSpeakButtons(aiFbBox);
          if (window.LBSfx) window.LBSfx.playCorrect();
        } catch (err) {
          aiFbBox.innerHTML = `<div class="ai-tutor-card" style="border-color:var(--warning-border); color:var(--warning);">⚠️ ${esc(err && err.message ? err.message : "تعذّر التصحيح")}</div>`;
        } finally {
          aiCorrectBtn.disabled = false;
          aiCorrectBtn.textContent = origTxt;
        }
      });
    }

    shell.querySelector("#copyWritingForAiBtn").addEventListener("click", async () => {
      const txt = ta.value.trim();
      if (!txt) { window.LBApp.showToast("اكتب نصك الألماني أولاً لنسخه للتصحيح."); return; }
      const used = updateChips();
      window.LBStorage.saveWriting(story.id, txt, used);
      const prompt = [
        `=== LeseBrücke Micro-Writing Correction Request ===`,
        `Story: "${story.titleDe}" (${story.level})`,
        `Target words offered: ${targetWords.map((v) => v.wordDe).join(", ")}`,
        `My German paragraph:`,
        `"""`,
        txt,
        `"""`,
        `Please act as an expert German teacher (40+ yrs experience):`,
        `1) Show my text corrected naturally (highlighting each fix clearly).`,
        `2) Briefly explain WHY each grammar/word-order fix was needed (in Arabic).`,
        `3) Suggest 1 slightly more natural B1/B2 phrasing for one of my sentences.`
      ].join("\n");
      const ok = await window.LBReader.copyTextReliably(prompt);
      if (ok) window.LBApp.showToast("تم نسخ كتابتك + أمر التصحيح الاحترافي — الصقه للـ AI 🤖✓");
    });
  }

  /* =========================================================
     6. DAILY 3-MINUTE WEAKNESS BLITZ (Countdown Review Sprint)
     ========================================================= */
  let blitzCards = [];
  let blitzIdx = 0;
  let blitzRight = 0;
  let blitzStreak = 0;
  let blitzSecLeft = 180;
  let blitzTimer = null;

  function stopBlitzTimer() {
    if (blitzTimer) { clearInterval(blitzTimer); blitzTimer = null; }
  }

  function formatBlitzClock(s) {
    s = Math.max(0, s);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function renderBlitzCard() {
    const body = document.getElementById("blitzModalBody");
    if (!body) return;

    if (blitzIdx >= blitzCards.length || blitzSecLeft <= 0) {
      stopBlitzTimer();
      window.LBStorage.recordBlitzRun(blitzRight);
      if (window.LBSfx) window.LBSfx.playCelebrate();
      const pct = blitzCards.length ? Math.round((blitzRight / blitzCards.length) * 100) : 100;
      body.innerHTML = `
        <div class="quiz-complete-card">
          <h4>⚡ أحسنت! أنهيت تحدي الـ 3 دقائق</h4>
          <p>نتيجتك: <strong class="ltr-isolate num-tab">${blitzRight}/${blitzCards.length} (${pct}%)</strong> • الوقت المتبقي: <strong class="ltr-isolate">${formatBlitzClock(blitzSecLeft)}</strong></p>
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="blitzAgainBtn">🔁 جولة جديدة</button>
            <button type="button" class="btn btn-secondary btn-sm" id="blitzFinishCloseBtn">إغلاق</button>
          </div>
        </div>
      `;
      body.querySelector("#blitzAgainBtn").addEventListener("click", startWeaknessBlitz);
      body.querySelector("#blitzFinishCloseBtn").addEventListener("click", () => closeWeaknessBlitz(false));
      return;
    }

    const c = blitzCards[blitzIdx];
    const pctBar = Math.round((blitzIdx / blitzCards.length) * 100);
    const headerHtml = `
      <div class="blitz-header-bar">
        <div>
          <span style="font-size:12px; color:var(--text-secondary);">بطاقة <b class="ltr-isolate num-tab">${blitzIdx + 1}/${blitzCards.length}</b></span>
          <span style="font-size:12px; color:var(--success); font-weight:800; margin-right:10px;">🔥 ${blitzStreak}</span>
        </div>
        <div class="blitz-timer-badge ltr-isolate" id="blitzClockEl">⏱ ${formatBlitzClock(blitzSecLeft)}</div>
      </div>
      <div class="progress-bar-track" style="margin-bottom:14px;"><div class="progress-bar-fill" style="width:${pctBar}%"></div></div>
    `;

    if (c.kind === "vocab") {
      const opts = shuffle(c.optionsAr);
      body.innerHTML = `
        ${headerHtml}
        <span class="quiz-tag">${esc(c.storyTitleDe)} • كلمة للمراجعة</span>
        <div class="popup-word-de" style="margin:6px 0 4px;">${esc(c.wordDe)}</div>
        <div style="direction:ltr; text-align:left; font-size:13.5px; color:var(--text-secondary); margin-bottom:12px;">${esc(c.sentenceDe)}</div>
        <div class="popup-options">
          ${opts.map((o) => `<button type="button" class="popup-opt-btn" data-b-opt="${esc(o)}"><span>${esc(o)}</span><span class="opt-icon"></span></button>`).join("")}
        </div>
      `;
      body.querySelectorAll("[data-b-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ok = btn.dataset.bOpt === c.meaningAr;
          body.querySelectorAll("[data-b-opt]").forEach((b) => {
            b.disabled = true;
            if (b.dataset.bOpt === c.meaningAr) b.classList.add("correct");
          });
          if (ok) {
            blitzRight++; blitzStreak++;
            window.LBStorage.incrementDailyQuest("wordsReviewed", 1);
            if (window.LBSfx) window.LBSfx.playCorrect();
          } else {
            blitzStreak = 0;
            btn.classList.add("wrong");
            if (window.LBSfx) window.LBSfx.playWrong();
          }
          setTimeout(() => { blitzIdx++; renderBlitzCard(); }, 650);
        });
      });
    } else {
      body.innerHTML = `
        ${headerHtml}
        <span class="quiz-tag">${esc(c.tag)} • قاعدة للمراجعة</span>
        <p class="quiz-q-de" style="margin:8px 0 4px;">${esc(c.promptDe)}</p>
        <p class="quiz-q-ar">${esc(c.promptAr)}</p>
        <div class="popup-options">
          ${(c.options || []).map((o, i) => `<button type="button" class="popup-opt-btn ltr-isolate" style="text-align:left; font-family:var(--font-de);" data-b-idx="${i}"><span>${esc(o)}</span><span class="opt-icon"></span></button>`).join("")}
        </div>
      `;
      body.querySelectorAll("[data-b-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ok = Number(btn.dataset.bIdx) === c.correctIndex;
          body.querySelectorAll("[data-b-idx]").forEach((b) => {
            b.disabled = true;
            if (Number(b.dataset.bIdx) === c.correctIndex) b.classList.add("correct");
          });
          if (ok) {
            blitzRight++; blitzStreak++;
            window.LBStorage.incrementDailyQuest("wordsReviewed", 1);
            if (window.LBSfx) window.LBSfx.playCorrect();
          } else {
            blitzStreak = 0;
            btn.classList.add("wrong");
            if (window.LBSfx) window.LBSfx.playWrong();
          }
          setTimeout(() => { blitzIdx++; renderBlitzCard(); }, 700);
        });
      });
    }
  }

  function startWeaknessBlitz() {
    const pool = window.LBStorage.getWeakItemsPool();
    let picked = [].concat(pool.weakWords.slice(0, 5), pool.weakGrammar.slice(0, 3));
    if (picked.length < 6) {
      const fillers = shuffle([].concat(pool.fallbackWords, pool.fallbackGrammar));
      picked = picked.concat(fillers.slice(0, 6 - picked.length));
    }
    if (!picked.length) {
      // If brand new user, grab sample vocab from story 1 so the Blitz always feels rewarding!
      const stories = window.LBStorage.getAllStories();
      stories.slice(0, 2).forEach((s) => {
        (s.vocab || []).slice(0, 3).forEach((v) => {
          picked.push({
            kind: "vocab", uid: `${s.id}::${v.id}`, storyId: s.id, storyTitleDe: s.titleDe,
            wordDe: v.wordDe, meaningAr: v.meaningAr, optionsAr: v.optionsAr || [v.meaningAr],
            sentenceDe: v.sentenceDe, sentenceAr: v.sentenceAr
          });
        });
      });
    }
    if (!picked.length) { window.LBApp.showToast("لا توجد بطاقات متاحة للتحدي حالياً."); return; }

    blitzCards = shuffle(picked).slice(0, 8);
    blitzIdx = 0;
    blitzRight = 0;
    blitzStreak = 0;
    blitzSecLeft = 180;

    stopBlitzTimer();
    const modal = document.getElementById("blitzModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("blitzModal");
    }
    renderBlitzCard();

    blitzTimer = setInterval(() => {
      blitzSecLeft--;
      const el = document.getElementById("blitzClockEl");
      if (el) el.textContent = `⏱ ${formatBlitzClock(blitzSecLeft)}`;
      if (blitzSecLeft <= 0) renderBlitzCard();
    }, 1000);
  }

  function closeWeaknessBlitz(fromHistory = false) {
    stopBlitzTimer();
    const modal = document.getElementById("blitzModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) window.LBHistory.popOverlay("blitzModal");
  }

  function onStoryRendered(story) {
    clearClozeFromDom();
    clozeMode = "off";
    updateClozeBarUI();
    applyGenderLens(story);
    renderMicroWritingLab(story);
  }

  function init() {
    // Cloze mode toggles
    const clozeBtn = document.getElementById("toggleClozeBtn");
    if (clozeBtn) {
      clozeBtn.addEventListener("click", () => {
        if (clozeMode !== "off") applyClozeMode("off");
        else applyClozeMode("articles");
      });
    }
    document.querySelectorAll("[data-cloze-mode]").forEach((btn) => {
      btn.addEventListener("click", () => applyClozeMode(btn.dataset.clozeMode));
    });
    const exitClozeBtn = document.getElementById("exitClozeBtn");
    if (exitClozeBtn) exitClozeBtn.addEventListener("click", () => applyClozeMode("off"));

    // Gender Lens toggle
    const genBtn = document.getElementById("toggleGenderLensBtn");
    if (genBtn) genBtn.addEventListener("click", toggleGenderLens);

    // Dictation Lab modal wires
    const dictBtn = document.getElementById("openDictationBtn");
    if (dictBtn) dictBtn.addEventListener("click", openDictationLab);
    window.LBUtils.wireModal("dictationModal", { closeBtnId: "closeDictationModalBtn", onClose: closeDictationLab });

    // Blitz Modal wires
    window.LBUtils.wireModal("blitzModal", { closeBtnId: "closeBlitzModalBtn", onClose: closeWeaknessBlitz });
  }

  return {
    init,
    onStoryRendered,
    applyGenderLens,
    toggleGenderLens,
    getGenderFromLemma,
    applyClozeMode,
    getActiveClozeMode: () => clozeMode,
    handleReaderBlankClick,
    wireVoiceMirrorBar,
    cleanupMirrorRecording,
    openDictationLab,
    closeDictationLab,
    renderMicroWritingLab,
    startWeaknessBlitz,
    closeWeaknessBlitz
  };
})();
