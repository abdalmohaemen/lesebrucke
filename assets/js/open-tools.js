/* LeseBrücke V7.5 Open-Expansion Tools Engine (100% Offline)
   1) Instant Free-Text German Reader (Paste ANY article/book -> Instant Full Reader + Known-Word Detection)
   2) Deep Reading Pomodoro Timer (SVG Ring + Header Pill + 1-Tap Save to Session Log)
   3) Shareable High-Res HTML5 Canvas Quote Cards (4 Editorial Palettes + PNG Download) */
window.LBOpenTools = (function () {
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* =========================================================
     1. INSTANT FREE-TEXT GERMAN READER
     ========================================================= */
  const DE_ABBREV_RE = /(?:z\.B|d\.h|u\.a|bzw|usw|ca|Dr|Prof|Nr|Hr|Fr|Mr|Mrs|Str|Mio|Mrd|vgl|Abs|Art|S|\d)\.$/i;

  function splitGermanSentencesSmart(paragraph) {
    const clean = String(paragraph || "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    const tokens = clean.split(" ");
    const sentences = [];
    let buf = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      buf.push(tok);
      const endsSentence = /[.!?]["”»„“)]*$/.test(tok) && !DE_ABBREV_RE.test(tok.replace(/["”»„“)]+$/, ""));
      if (endsSentence) {
        sentences.push(buf.join(" ").trim());
        buf = [];
      }
    }
    if (buf.length) sentences.push(buf.join(" ").trim());
    return sentences.filter(Boolean);
  }

  function buildKnownWordGlossary() {
    const map = new Map(); // lowerCore -> { meaningAr, wordDe }
    const allVocab = window.LBStorage.getAllVocabWithStory();
    allVocab.forEach((v) => {
      const p = window.LBStorage.getVocabProgress(v.uid);
      if (!p || !p.solved) return;
      const core = String(v.wordDe || "").replace(/^(der|die|das|ein|eine|sich)\s+/i, "").trim().toLowerCase();
      if (core.length >= 3 && !map.has(core)) {
        map.set(core, { meaningAr: v.meaningAr, wordDe: v.wordDe });
      }
    });
    return map;
  }

  function analyzeFreeText(rawText) {
    const paras = String(rawText || "")
      .replace(/\r\n/g, "\n")
      .split(/\n\s*\n+|\n/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter((p) => p.length > 0);

    const joined = paras.join(" ");
    const words = joined.match(/[A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*/g) || [];
    const knownGlossary = buildKnownWordGlossary();
    const matchedKnown = {};

    words.forEach((w) => {
      const low = w.toLowerCase();
      if (knownGlossary.has(low)) {
        matchedKnown[w] = knownGlossary.get(low).meaningAr;
      }
    });

    return {
      paragraphs: paras,
      wordCount: words.length,
      readingTimeMin: Math.max(1, Math.round(words.length / 95)),
      matchedKnown,
      knownMatchCount: Object.keys(matchedKnown).length
    };
  }

  function createStoryFromFreeText(opts) {
    const analysis = analyzeFreeText(opts.rawText);
    if (!analysis.paragraphs.length || analysis.wordCount < 3) {
      throw new Error("يرجى لصق نص ألماني مكوّن من جملة واحدة على الأقل.");
    }

    let titleDe = String(opts.titleDe || "").trim();
    if (!titleDe) {
      const firstLine = analysis.paragraphs[0].split(/[.!?]/)[0].trim();
      titleDe = firstLine.length > 48 ? firstLine.slice(0, 45).trim() + "..." : firstLine;
    }

    const titleAr = String(opts.titleAr || "").trim() || "نص ألماني حر (مستورد للقراءة)";
    const sentencesPerPara = analysis.paragraphs.map((p) =>
      splitGermanSentencesSmart(p).map((s) => ({ de: s, ar: "" }))
    );

    const storyObj = {
      id: `free-${Date.now().toString(36)}`,
      order: window.LBStorage.getAllStories().length + 1,
      category: opts.category || "daily",
      level: opts.level || "Free",
      levelLabelAr: `${opts.level || "Free"} • نص ألماني حر`,
      titleDe,
      titleAr,
      summaryAr: `نص حر (${analysis.wordCount} كلمة) — جاهز للاستماع التفاعلي، الإخفاء الذكي، عدسة الأجناس، الإملاء، وترجمة جوجل وحفظ الكلمات لـ Anki.`,
      readingTimeMin: analysis.readingTimeMin,
      isFreeText: true,
      grammarFocus: ["Freies Lesen"],
      paragraphs: analysis.paragraphs,
      paragraphTranslationsAr: [],
      secondaryVocab: analysis.matchedKnown, // Automatically surfaces your known words as gentle cyan hints!
      sentences: sentencesPerPara,
      vocab: [],
      exercises: null
    };

    window.LBStorage.addCustomStory(storyObj);
    return { story: storyObj, analysis };
  }

  function initFreeTextUi() {
    const tabBtns = document.querySelectorAll("[data-import-tab]");
    const batchPane = document.getElementById("importBatchPane");
    const freePane = document.getElementById("importFreeTextPane");
    if (!tabBtns.length || !batchPane || !freePane) return;

    function switchImportTab(tabName) {
      tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.importTab === tabName));
      batchPane.style.display = tabName === "batch" ? "block" : "none";
      freePane.style.display = tabName === "freetext" ? "block" : "none";
    }

    tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => switchImportTab(btn.dataset.importTab));
    });

    const freeTa = document.getElementById("freeTextBodyInput");
    const statsEl = document.getElementById("freeTextLiveStats");
    const updateStats = () => {
      if (!freeTa || !statsEl) return;
      const val = freeTa.value.trim();
      if (!val) {
        statsEl.innerHTML = `<span>الصق أي مقال أو فقرة ألمانية (DW / كتاب / خبر)</span><span>0 كلمة</span>`;
        return;
      }
      const a = analyzeFreeText(val);
      statsEl.innerHTML = `
        <span>📝 <strong>${a.wordCount}</strong> كلمة • ${a.paragraphs.length} فقرات • ~${a.readingTimeMin} د</span>
        ${a.knownMatchCount > 0 ? `<span style="color:var(--sec-accent); font-weight:700;">✨ رصدنا ${a.knownMatchCount} كلمة من معجمك السابق</span>` : `<span>جاهز للقراءة التفاعلية</span>`}
      `;
    };

    if (freeTa) freeTa.addEventListener("input", updateStats);

    const openBtn = document.getElementById("confirmFreeTextBtn");
    if (openBtn) {
      openBtn.addEventListener("click", () => {
        try {
          const titleDe = document.getElementById("freeTextTitleInput").value;
          const titleAr = document.getElementById("freeTextSubtitleInput").value;
          const category = document.getElementById("freeTextCatSelect").value;
          const level = document.getElementById("freeTextLevelSelect").value;
          const rawText = freeTa.value;

          const { story } = createStoryFromFreeText({ titleDe, titleAr, category, level, rawText });
          document.getElementById("freeTextTitleInput").value = "";
          document.getElementById("freeTextSubtitleInput").value = "";
          freeTa.value = "";
          updateStats();

          // Close import modal & open the new free-text story immediately!
          const closeBtn = document.getElementById("closeImportStoryBtn");
          if (closeBtn) closeBtn.click();
          window.LBApp.openStoryById(story.id);
          window.LBApp.showToast(`📝 تم فتح النص الحر «${story.titleDe}» في القارئ التفاعلي!`);
        } catch (err) {
          window.LBApp.showToast("خطأ: " + err.message);
        }
      });
    }

    // Expose helper to open Import Modal directly on Free-Text tab
    window.LBOpenTools._switchImportTab = switchImportTab;
  }

  function openFreeTextModal() {
    const plusBtn = document.getElementById("openImportStoryBtn");
    if (plusBtn) plusBtn.click();
    if (window.LBOpenTools._switchImportTab) {
      window.LBOpenTools._switchImportTab("freetext");
    }
    setTimeout(() => {
      const ta = document.getElementById("freeTextBodyInput");
      if (ta) ta.focus();
    }, 80);
  }

  /* =========================================================
     2. DEEP READING POMODORO TIMER (Integrated with Session Log)
     ========================================================= */
  let pomoDurationMin = 25;
  let pomoRemainingSec = 25 * 60;
  let pomoTargetEndTs = 0; // Wall-clock anchor -> ZERO drift even when Android screen locks!
  let pomoRunning = false;
  let pomoFinished = false;
  let pomoInterval = null;
  const POMO_RING_CIRC = 2 * Math.PI * 76; // r=76

  function fmtMMSS(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function syncPomodoroUI() {
    const totalSec = pomoDurationMin * 60;
    const elapsedFrac = totalSec > 0 ? Math.min(1, Math.max(0, (totalSec - pomoRemainingSec) / totalSec)) : 0;
    const offset = POMO_RING_CIRC * (1 - elapsedFrac);

    const digitsEl = document.getElementById("pomoDigitsEl");
    if (digitsEl) digitsEl.textContent = fmtMMSS(pomoRemainingSec);

    const stateEl = document.getElementById("pomoStateLabel");
    if (stateEl) {
      stateEl.textContent = pomoFinished
        ? "🎉 اكتملت الجلسة!"
        : (pomoRunning ? "تركيز عميق نشط..." : (pomoRemainingSec < totalSec ? "متوقف مؤقتاً" : `جاهز (${pomoDurationMin} دقيقة)`));
    }

    const fillEl = document.getElementById("pomoRingFill");
    if (fillEl) {
      fillEl.setAttribute("stroke-dasharray", POMO_RING_CIRC.toFixed(1));
      fillEl.setAttribute("stroke-dashoffset", offset.toFixed(1));
      fillEl.classList.toggle("finished", pomoFinished);
    }

    const startBtn = document.getElementById("pomoStartPauseBtn");
    if (startBtn) {
      startBtn.textContent = pomoRunning ? "⏸ إيقاف مؤقت" : (pomoRemainingSec < totalSec && !pomoFinished ? "▶ استئناف" : "▶ ابدأ جلسة التركيز");
    }

    const doneBanner = document.getElementById("pomoDoneBanner");
    if (doneBanner) doneBanner.classList.toggle("open", pomoFinished);

    // Header discreet pill (visible ONLY while active or paused mid-session!)
    const hdrPill = document.getElementById("headerPomoPill");
    const hdrText = document.getElementById("headerPomoText");
    if (hdrPill) {
      const showPill = pomoRunning || (pomoRemainingSec < totalSec && !pomoFinished);
      hdrPill.classList.toggle("visible", showPill);
      hdrPill.classList.toggle("running", pomoRunning);
      if (hdrText) hdrText.textContent = fmtMMSS(pomoRemainingSec);
    }

    document.querySelectorAll("[data-pomo-min]").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.pomoMin) === pomoDurationMin);
    });
  }

  function stopPomodoroInterval() {
    if (pomoInterval) { clearInterval(pomoInterval); pomoInterval = null; }
  }

  function setPomodoroMinutes(mins) {
    stopPomodoroInterval();
    pomoRunning = false;
    pomoFinished = false;
    pomoDurationMin = Math.max(5, Number(mins) || 25);
    pomoRemainingSec = pomoDurationMin * 60;
    window.LBStorage.updateSettings({ pomodoroMin: pomoDurationMin });
    syncPomodoroUI();
  }

  function onPomodoroComplete() {
    stopPomodoroInterval();
    pomoRunning = false;
    pomoFinished = true;
    pomoRemainingSec = 0;
    window.LBStorage.recordPomodoroCompleted(pomoDurationMin);
    if (window.LBSfx) window.LBSfx.playCelebrate();
    syncPomodoroUI();
    openPomodoroModal();
    window.LBApp.showToast(`🍅 أحسنت! أنهيت ${pomoDurationMin} دقيقة تركيز عميق!`);
  }

  function syncPomodoroFromWallClock() {
    if (!pomoRunning || !pomoTargetEndTs) return;
    const left = Math.ceil((pomoTargetEndTs - Date.now()) / 1000);
    if (left <= 0) {
      pomoTargetEndTs = 0;
      onPomodoroComplete();
    } else {
      pomoRemainingSec = left;
      syncPomodoroUI();
    }
  }

  function togglePomodoroStartPause() {
    if (pomoFinished) {
      pomoFinished = false;
      pomoRemainingSec = pomoDurationMin * 60;
    }
    if (pomoRunning) {
      syncPomodoroFromWallClock();
      stopPomodoroInterval();
      pomoRunning = false;
      pomoTargetEndTs = 0;
      syncPomodoroUI();
    } else {
      pomoRunning = true;
      pomoTargetEndTs = Date.now() + pomoRemainingSec * 1000;
      syncPomodoroUI();
      stopPomodoroInterval();
      pomoInterval = setInterval(syncPomodoroFromWallClock, 500);
    }
  }

  function resetPomodoro() {
    stopPomodoroInterval();
    pomoRunning = false;
    pomoFinished = false;
    pomoTargetEndTs = 0;
    pomoRemainingSec = pomoDurationMin * 60;
    syncPomodoroUI();
  }

  function openPomodoroModal() {
    syncPomodoroUI();
    const modal = document.getElementById("pomodoroModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("pomodoroModal");
    }
  }

  function closePomodoroModal(fromHistory = false) {
    const modal = document.getElementById("pomodoroModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) window.LBHistory.popOverlay("pomodoroModal");
  }

  function initPomodoroUi() {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") syncPomodoroFromWallClock();
    });
    window.addEventListener("focus", syncPomodoroFromWallClock);
    const savedMin = (window.LBStorage.getState().settings || {}).pomodoroMin || 25;
    pomoDurationMin = savedMin;
    pomoRemainingSec = savedMin * 60;
    syncPomodoroUI();

    const hdrPill = document.getElementById("headerPomoPill");
    if (hdrPill) hdrPill.addEventListener("click", openPomodoroModal);

    const closeBtn = document.getElementById("closePomoModalBtn");
    if (closeBtn) closeBtn.addEventListener("click", () => closePomodoroModal(false));

    const modal = document.getElementById("pomodoroModal");
    if (modal) modal.addEventListener("click", (e) => { if (e.target === modal) closePomodoroModal(false); });

    document.querySelectorAll("[data-pomo-min]").forEach((btn) => {
      btn.addEventListener("click", () => setPomodoroMinutes(Number(btn.dataset.pomoMin)));
    });

    const spBtn = document.getElementById("pomoStartPauseBtn");
    if (spBtn) spBtn.addEventListener("click", togglePomodoroStartPause);

    const rstBtn = document.getElementById("pomoResetBtn");
    if (rstBtn) rstBtn.addEventListener("click", resetPomodoro);

    const saveDoneBtn = document.getElementById("pomoSaveToLogBtn");
    if (saveDoneBtn) {
      saveDoneBtn.addEventListener("click", () => {
        const noteEl = document.getElementById("pomoDoneNoteInput");
        const noteVal = (noteEl && noteEl.value.trim()) || `جلسة بومودورو مكتملة (${pomoDurationMin} دقيقة تركيز)`;
        if (window.LBInsights && window.LBInsights.saveCurrentSession) {
          window.LBInsights.saveCurrentSession(noteVal);
        }
        if (noteEl) noteEl.value = "";
        resetPomodoro();
        closePomodoroModal(false);
      });
    }
  }

  /* =========================================================
     3. SHAREABLE HIGH-RES CANVAS QUOTE CARDS (100% Offline PNG)
     ========================================================= */
  const QUOTE_THEMES = {
    noir: {
      name: "AMOLED قرمزي",
      bg1: "#000000", bg2: "#14070c", glow: "rgba(225, 29, 72, 0.28)",
      border: "rgba(225, 29, 72, 0.45)", accent: "#fb7185",
      deColor: "#f8fafc", arColor: "#d4d4d8", muted: "#71717a"
    },
    midnight: {
      name: "كحلي وذهبي",
      bg1: "#070d1f", bg2: "#141f3d", glow: "rgba(245, 158, 11, 0.22)",
      border: "rgba(251, 191, 36, 0.42)", accent: "#fbbf24",
      deColor: "#f8fafc", arColor: "#cbd5e1", muted: "#94a3b8"
    },
    parchment: {
      name: "ورق كتاب فاخر",
      bg1: "#f7f1e3", bg2: "#ece1c9", glow: "rgba(180, 35, 60, 0.12)",
      border: "rgba(180, 35, 60, 0.35)", accent: "#b4233c",
      deColor: "#1c1917", arColor: "#44403c", muted: "#78716c"
    },
    emerald: {
      name: "زمرد ليلي",
      bg1: "#04120e", bg2: "#0a241d", glow: "rgba(16, 185, 129, 0.24)",
      border: "rgba(52, 211, 153, 0.4)", accent: "#34d399",
      deColor: "#f0fdf4", arColor: "#cbd5e1", muted: "#6ee7b7"
    }
  };

  let quoteData = { de: "", ar: "", storyTitle: "", level: "" };
  let quoteThemeKey = "noir";
  let quoteRatio = "portrait"; // "portrait" (1080x1350) | "square" (1080x1080)

  function wrapCanvasLines(ctx, text, maxWidth) {
    const words = String(text || "").trim().split(/\s+/);
    const lines = [];
    let current = "";
    for (let i = 0; i < words.length; i++) {
      const test = current ? `${current} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = words[i];
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function renderQuoteCanvas() {
    const canvas = document.getElementById("quoteCardCanvas");
    if (!canvas) return;
    const W = 1080;
    const H = quoteRatio === "square" ? 1080 : 1350;
    canvas.width = W;
    canvas.height = H;

    const ctx = canvas.getContext("2d");
    const pal = QUOTE_THEMES[quoteThemeKey] || QUOTE_THEMES.noir;
    const showAr = document.getElementById("optQuoteShowAr")?.checked !== false;
    const showMeta = document.getElementById("optQuoteShowMeta")?.checked !== false;

    // 1. Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, pal.bg1);
    bgGrad.addColorStop(1, pal.bg2);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Subtle atmospheric radial glows
    const g1 = ctx.createRadialGradient(W * 0.82, H * 0.16, 20, W * 0.82, H * 0.16, 460);
    g1.addColorStop(0, pal.glow);
    g1.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(W * 0.18, H * 0.86, 20, W * 0.18, H * 0.86, 420);
    g2.addColorStop(0, pal.glow);
    g2.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // 3. Editorial inner frame
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 3;
    const pad = 64;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(pad, pad, W - pad * 2, H - pad * 2, 34);
    else ctx.rect(pad, pad, W - pad * 2, H - pad * 2);
    ctx.stroke();

    // 4. Top header badge (Level + Story Title)
    if (showMeta && (quoteData.storyTitle || quoteData.level)) {
      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.font = "700 28px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = pal.accent;
      const topMeta = [quoteData.level, quoteData.storyTitle].filter(Boolean).join("  •  ");
      ctx.fillText(topMeta, pad + 56, pad + 78);
    }

    // 5. Large decorative opening quotation mark
    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.font = "800 160px Georgia, serif";
    ctx.fillStyle = pal.accent;
    ctx.globalAlpha = 0.28;
    ctx.fillText("„", pad + 44, H * 0.30);
    ctx.globalAlpha = 1;

    // 6. German Quote Typography (Auto-scales cleanly for short vs long sentences!)
    const deLen = (quoteData.de || "").length;
    const deFontSize = deLen > 140 ? 44 : (deLen > 85 ? 52 : 60);
    const deLineH = Math.round(deFontSize * 1.42);
    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.font = `700 ${deFontSize}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = pal.deColor;

    const maxTextW = W - (pad + 56) * 2;
    const deLines = wrapCanvasLines(ctx, quoteData.de, maxTextW);

    // Compute vertical center block
    let arLines = [];
    const arFontSize = 36;
    const arLineH = 58;
    if (showAr && quoteData.ar) {
      ctx.direction = "rtl";
      ctx.font = `600 ${arFontSize}px system-ui, Tahoma, Arial, sans-serif`;
      arLines = wrapCanvasLines(ctx, quoteData.ar, maxTextW);
    }

    const totalBlockH = deLines.length * deLineH + (arLines.length ? 64 + arLines.length * arLineH : 0);
    let y = Math.max(pad + 190, Math.round((H - totalBlockH) / 2) + deFontSize * 0.5);

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.font = `700 ${deFontSize}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = pal.deColor;
    deLines.forEach((line) => {
      ctx.fillText(line, pad + 56, y);
      y += deLineH;
    });

    // 7. Divider + Arabic Translation
    if (arLines.length) {
      y += 14;
      ctx.fillStyle = pal.accent;
      ctx.fillRect(W - pad - 156, y, 100, 5);
      y += 58;

      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.font = `600 ${arFontSize}px system-ui, Tahoma, Arial, sans-serif`;
      ctx.fillStyle = pal.arColor;
      arLines.forEach((line) => {
        ctx.fillText(line, W - pad - 56, y);
        y += arLineH;
      });
    }

    // 8. Bottom LeseBrücke Signature
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.font = "700 26px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = pal.muted;
    ctx.fillText("LeseBrücke  •  Deutsch lesen & leben", W / 2, H - pad - 44);
  }

  function openQuoteCardStudio(payload) {
    quoteData = {
      de: String(payload.de || "").trim(),
      ar: String(payload.ar || "").trim(),
      storyTitle: String(payload.storyTitle || "").trim(),
      level: String(payload.level || "").trim()
    };
    if (!quoteData.de) return;

    const modal = document.getElementById("quoteCardModal");
    if (!modal) return;

    document.querySelectorAll("[data-quote-pal]").forEach((b) => {
      b.classList.toggle("active", b.dataset.quotePal === quoteThemeKey);
    });
    document.querySelectorAll("[data-quote-ratio]").forEach((b) => {
      b.classList.toggle("active", b.dataset.quoteRatio === quoteRatio);
    });

    renderQuoteCanvas();
    modal.classList.add("open");
    if (window.LBHistory) window.LBHistory.pushOverlay("quoteCardModal");
  }

  function closeQuoteCardStudio(fromHistory = false) {
    const modal = document.getElementById("quoteCardModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) window.LBHistory.popOverlay("quoteCardModal");
  }

  function downloadQuotePng() {
    const canvas = document.getElementById("quoteCardCanvas");
    if (!canvas) return;
    renderQuoteCanvas();
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `LeseBruecke-Quote-${new Date().toISOString().slice(0, 10)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (window.LBSfx) window.LBSfx.playCorrect();
    window.LBApp.showToast("🖼️ تم حفظ بطاقة الاقتباس عالية الدقة (PNG) بنجاح!");
  }

  function initQuoteStudioUi() {
    const modal = document.getElementById("quoteCardModal");
    if (!modal) return;
    document.getElementById("closeQuoteModalBtn").addEventListener("click", () => closeQuoteCardStudio(false));
    modal.addEventListener("click", (e) => { if (e.target === modal) closeQuoteCardStudio(false); });

    document.querySelectorAll("[data-quote-pal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        quoteThemeKey = btn.dataset.quotePal;
        document.querySelectorAll("[data-quote-pal]").forEach((b) => b.classList.toggle("active", b === btn));
        renderQuoteCanvas();
      });
    });

    document.querySelectorAll("[data-quote-ratio]").forEach((btn) => {
      btn.addEventListener("click", () => {
        quoteRatio = btn.dataset.quoteRatio;
        document.querySelectorAll("[data-quote-ratio]").forEach((b) => b.classList.toggle("active", b === btn));
        renderQuoteCanvas();
      });
    });

    ["optQuoteShowAr", "optQuoteShowMeta"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", renderQuoteCanvas);
    });

    document.getElementById("downloadQuotePngBtn").addEventListener("click", downloadQuotePng);
  }

  function init() {
    initFreeTextUi();
    initPomodoroUi();
    initQuoteStudioUi();
  }

  return {
    init,
    openFreeTextModal,
    openPomodoroModal,
    closePomodoroModal,
    openQuoteCardStudio,
    closeQuoteCardStudio,
    isPomodoroRunning: () => pomoRunning
  };
})();
