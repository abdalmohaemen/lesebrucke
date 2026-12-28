/* LeseBrücke V14.5 — Flagship German Audio Studio & Blindfold Listening Engine
   - Ultra-Reliable Dual-Engine Playback:
       1) Offline Microsoft Neural HD MP3 (Florian HD / Seraphina HD / Conrad / Katja) + Millisecond Karaoke
       2) Resilient Web Speech TTS fallback (with Android post-cancel micro-delay & self-calibrating word tracker)
   - Dedicated Blindfold Listening Studio ("وضع الاستماع الأعمى"):
       * Hides full text cleanly -> pure ear training without reading crutch
       * 1-tap "Peek Current Sentence" (with live word karaoke + optional Arabic translation)
       * Auto-hides cleanly on next sentence + tracks peeked sentences for Blindfold Comprehension %
       * 1-tap "Replay Peeked Sentences Only" drill after finishing the story!
   - Precision Touch-Draggable Scrubber, Smart Restart/Prev, A-B Loop Shadowing (3x / 5x / ∞), Wake Lock & Mutual-Exclusion Popovers */
window.LBAudioReader = (function () {
  const SPEED_PRESETS = [0.65, 0.75, 0.85, 0.95, 1.0, 1.15, 1.3];

  let isOpen = false;
  let isPlaying = false;
  let isPaused = false;
  let inLoopBreath = false;
  let isScrubbing = false;

  // A-B Sentence Shadowing Loop
  let loopMode = 0; // 0 = off, 3 = 3x, 5 = 5x, -1 = ∞
  let loopRepsDone = 0;
  let loopCompletedSentIdx = -1;

  // Blindfold Listening Studio State
  let blindfoldMode = false;
  let blindfoldQuizMode = false;
  let blindfoldPeekedCurrent = false;
  let blindfoldShowArabic = false;
  let blindfoldPeekedSet = new Set(); // Set of sentenceQueue indices peeked in this story pass
  let blindfoldCompletedSummary = false;
  let blindfoldPeekReviewList = null; // Array of sentence indices when replaying ONLY peeked sentences
  let blindfoldPeekReviewPos = 0;
  let blindfoldShowPeekLog = false;

  // Timings & Queue
  let lastRenderedProgressText = "";
  let mp3KaraokeRaf = null;
  let mp3LoopPauseTimer = null;
  let activeMp3Timings = null; // { sentences: [{idx,startMs,endMs}], words: [{sIdx,wIdx,startMs,endMs}] }
  let currentSentIdx = 0;
  let sentenceQueue = []; // [{ el, pIdx, sIdx, text, ar, words: [{el, text, start, end, weight}], totalWeight }]
  let germanVoices = [];
  let selectedVoiceURI = "";
  let rate = 0.9;
  let autoScroll = true;

  let playSessionId = 0;
  let currentUtter = null;
  let rafId = null;
  let fallbackTimer = null;
  let speakDelayTimer = null;
  let onstartWatchdogTimer = null;
  let activeWordEl = null;
  let activeSentEl = null;
  let msPerWeightUnit = 58;
  let keepAliveTimer = null;
  let wakeLockSentinel = null;

  const esc = (str) => window.LBUtils.esc(str);

  function loadSettings() {
    const s = window.LBStorage.getState().settings;
    rate = typeof s.audioRate === "number" ? Math.max(0.5, Math.min(1.5, s.audioRate)) : 0.9;
    selectedVoiceURI = s.audioVoiceURI || "";
    autoScroll = s.audioAutoScroll !== false;
  }

  function saveSettings() {
    window.LBStorage.updateSettings({
      audioRate: rate,
      audioVoiceURI: selectedVoiceURI,
      audioAutoScroll: autoScroll
    });
  }

  // Gentle Screen Wake Lock during active listening (especially valuable in Blindfold Mode!)
  async function requestWakeLock() {
    if (!("wakeLock" in navigator) || wakeLockSentinel || document.visibilityState !== "visible") return;
    try {
      wakeLockSentinel = await navigator.wakeLock.request("screen");
      wakeLockSentinel.addEventListener("release", () => { wakeLockSentinel = null; });
    } catch (e) {
      wakeLockSentinel = null;
    }
  }

  function releaseWakeLock() {
    if (!wakeLockSentinel) return;
    try { wakeLockSentinel.release(); } catch (e) {}
    wakeLockSentinel = null;
  }

  function scoreGermanVoice(v) {
    const lang = (v.lang || "").toLowerCase().replace("_", "-");
    const name = (v.name || "").toLowerCase();
    let score = 0;
    if (lang === "de-de") score += 40;
    else if (lang.startsWith("de")) score += 20;
    else return -1;

    if (name.includes("natural") || name.includes("neural") || name.includes("online")) score += 60;
    if (name.includes("google") && name.includes("deutsch")) score += 50;
    if (name.includes("katja") || name.includes("conrad") || name.includes("amala") || name.includes("anna") || name.includes("helena") || name.includes("florian") || name.includes("seraphina")) score += 42;
    if (name.includes("network") || name.includes("hq") || name.includes("enhanced") || name.includes("premium")) score += 35;
    if (name.includes("samsung") || name.includes("microsoft") || name.includes("apple")) score += 22;
    if (name.includes("de-de-x-deg") || name.includes("de-de-x-deb") || name.includes("de-de-x-nfh")) score += 32;
    if (name.includes("espeak") || name.includes("compact")) score -= 25;
    if (v.default) score += 8;
    return score;
  }

  function refreshVoices() {
    if (!("speechSynthesis" in window)) return;
    const all = window.speechSynthesis.getVoices() || [];
    germanVoices = all
      .filter((v) => v.lang && v.lang.toLowerCase().replace("_", "-").startsWith("de"))
      .map((v) => ({ voice: v, score: scoreGermanVoice(v) }))
      .sort((a, b) => b.score - a.score)
      .map((x) => x.voice);

    if (selectedVoiceURI && !germanVoices.some((v) => v.voiceURI === selectedVoiceURI)) {
      selectedVoiceURI = "";
    }
    if (!selectedVoiceURI && germanVoices.length > 0) {
      selectedVoiceURI = germanVoices[0].voiceURI;
    }
    renderVoiceSelect();
  }

  function getActiveVoice() {
    if (!germanVoices.length) refreshVoices();
    if (!germanVoices.length) return null;
    return germanVoices.find((v) => v.voiceURI === selectedVoiceURI) || germanVoices[0];
  }

  function renderVoiceSelect() {
    const sel = document.getElementById("audioVoiceSelect");
    const note = document.getElementById("audioVoiceHint");
    if (!sel) return;

    if (!germanVoices.length) {
      sel.innerHTML = `<option value="">صوت ألماني افتراضي للنظام (de-DE)</option>`;
      if (note) {
        note.style.display = "block";
        note.textContent = "💡 للحصول على صوت ألماني طبيعي وواضح جداً على أندرويد: افتح إعدادات الهاتف ← تحويل النص إلى كلام (Google TTS) ← تنزيل حزمة اللغة الألمانية.";
      }
      return;
    }

    if (note) note.style.display = "none";
    sel.innerHTML = germanVoices.map((v) => {
      const cleanName = v.name.replace(/Microsoft |Google |Online \(Natural\) - /gi, "").trim();
      const tag = v.localService === false ? "☁️" : "📱";
      return `<option value="${esc(v.voiceURI)}" ${v.voiceURI === selectedVoiceURI ? "selected" : ""}>${tag} ${esc(cleanName)} (${esc(v.lang)})</option>`;
    }).join("");
  }

  function estimateWordWeight(wordText, trailingText) {
    const w = String(wordText || "").trim();
    const vowels = (w.match(/[aeiouäöüy]+/gi) || []).length;
    let weight = Math.max(2.2, vowels * 2.1 + w.length * 0.42);
    if (/[,;:]/.test(trailingText)) weight += 2.6;
    if (/[—–]/.test(trailingText)) weight += 2.4;
    if (/[.!?]/.test(trailingText)) weight += 3.2;
    return weight;
  }

  // Extract German sentences + exact word spans + Arabic translation from current story!
  function buildSentenceQueue() {
    const container = document.getElementById("readerTextContainer");
    if (!container) {
      sentenceQueue = [];
      return;
    }
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    const spans = Array.from(container.querySelectorAll(".sent-span"));
    const queue = [];

    spans.forEach((sentEl) => {
      let text = "";
      const words = [];

      function walk(node) {
        if (node.nodeType === 3) {
          text += node.nodeValue || "";
          return;
        }
        if (node.nodeType !== 1) return;
        if (node.classList.contains("sent-syntax-dot")) return;

        if (node.classList.contains("w-tok") || node.classList.contains("target-word")) {
          const wText = (node.dataset && node.dataset.clozeOrig) ? node.dataset.clozeOrig : (node.textContent || "");
          const start = text.length;
          text += wText;
          const end = text.length;
          if (wText.trim()) {
            words.push({ el: node, start, end, text: wText.trim(), weight: 3 });
          }
          return;
        }
        for (let i = 0; i < node.childNodes.length; i++) {
          walk(node.childNodes[i]);
        }
      }

      walk(sentEl);
      const cleanText = text.replace(/\s+/g, " ").trim();
      if (!cleanText) return;

      let totalWeight = 0;
      for (let i = 0; i < words.length; i++) {
        const nextStart = i + 1 < words.length ? words[i + 1].start : text.length;
        const trailing = text.slice(words[i].end, nextStart);
        words[i].weight = estimateWordWeight(words[i].text, trailing);
        totalWeight += words[i].weight;
      }

      const pIdx = Number(sentEl.dataset.p || 0);
      const sIdx = Number(sentEl.dataset.s || 0);
      let arText = "";
      if (story && Array.isArray(story.sentences) && Array.isArray(story.sentences[pIdx]) && story.sentences[pIdx][sIdx]) {
        arText = story.sentences[pIdx][sIdx].ar || "";
      } else if (story && Array.isArray(story.paragraphTranslationsAr) && story.paragraphTranslationsAr[pIdx]) {
        arText = story.paragraphTranslationsAr[pIdx];
      }

      queue.push({
        el: sentEl,
        pIdx,
        sIdx,
        text: cleanText,
        ar: arText,
        words,
        totalWeight: Math.max(1, totalWeight)
      });
    });

    sentenceQueue = queue;
    if (currentSentIdx >= sentenceQueue.length) currentSentIdx = 0;
  }

  function clearVisualHighlights() {
    if (activeWordEl) {
      activeWordEl.classList.remove("reading-word");
      activeWordEl = null;
    }
    if (activeSentEl) {
      activeSentEl.classList.remove("reading-sent");
      activeSentEl = null;
    }
  }

  function highlightSentence(sentEl) {
    if (activeSentEl && activeSentEl !== sentEl) {
      activeSentEl.classList.remove("reading-sent");
    }
    activeSentEl = sentEl || null;
    if (activeSentEl) {
      activeSentEl.classList.add("reading-sent");
      if (autoScroll && !blindfoldMode) {
        try {
          const rect = activeSentEl.getBoundingClientRect();
          const vh = window.innerHeight || 700;
          if (rect.top < 86 || rect.bottom > vh - 190) {
            activeSentEl.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        } catch (e) {}
      }
    }
  }

  function highlightWord(wordEl, isFirstOfSentence, wordIdxInSent = -1) {
    if (activeWordEl && activeWordEl !== wordEl) {
      activeWordEl.classList.remove("reading-word");
    }
    activeWordEl = wordEl || null;
    if (activeWordEl) {
      activeWordEl.classList.add("reading-word");
      if (autoScroll && !blindfoldMode && !isFirstOfSentence) {
        try {
          const rect = activeWordEl.getBoundingClientRect();
          const vh = window.innerHeight || 700;
          if (rect.top < 78 || rect.bottom > vh - 185) {
            activeWordEl.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        } catch (e) {}
      }
    }
    // Mirror word karaoke live inside Blindfold Peek Card when current sentence is revealed!
    if (blindfoldMode && blindfoldPeekedCurrent && wordIdxInSent >= 0) {
      const bfBox = document.getElementById("bfSentenceGermanBox");
      if (bfBox) {
        const prev = bfBox.querySelector(".bf-w-active");
        const next = bfBox.querySelector(`[data-bf-w="${wordIdxInSent}"]`);
        if (prev && prev !== next) prev.classList.remove("bf-w-active");
        if (next) next.classList.add("bf-w-active");
      }
    }
  }

  function stopTimers() {
    inLoopBreath = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    if (speakDelayTimer) { clearTimeout(speakDelayTimer); speakDelayTimer = null; }
    if (onstartWatchdogTimer) { clearTimeout(onstartWatchdogTimer); onstartWatchdogTimer = null; }
    if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
    if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }
    if (mp3LoopPauseTimer) { clearTimeout(mp3LoopPauseTimer); mp3LoopPauseTimer = null; }
  }

  function closeAllPopovers(exceptId = "") {
    const optPop = document.getElementById("audioSettingsPopover");
    const mirPop = document.getElementById("audioMirrorPopover");
    if (optPop && exceptId !== "audioSettingsPopover") optPop.classList.remove("open");
    if (mirPop && exceptId !== "audioMirrorPopover") {
      if (mirPop.classList.contains("open") && window.LBLabs) window.LBLabs.cleanupMirrorRecording();
      mirPop.classList.remove("open");
    }
  }

  function setProgressVisuals(pct, curSecVal, durSecVal) {
    const clamped = Math.max(0, Math.min(100, pct || 0));
    const fill = document.getElementById("audioProgressFill");
    if (fill) fill.style.width = `${clamped}%`;
    const thumb = document.getElementById("audioProgressThumb");
    if (thumb) thumb.style.insetInlineStart = `${clamped}%`;

    const curEl = document.getElementById("audioTimeCur");
    const durEl = document.getElementById("audioTimeDur");
    if (curEl) curEl.textContent = curSecVal !== null ? fmtSec(curSecVal) : `${Math.round(clamped)}%`;
    if (durEl) durEl.textContent = durSecVal ? fmtSec(durSecVal) : "--:--";
  }

  /* =========================================================
     BLINDFOLD LISTENING STUDIO ("وضع الاستماع الأعمى" — V14.5)
     ========================================================= */
  function syncOpenMirrorPopoverIfVisible() {
    const mirPop = document.getElementById("audioMirrorPopover");
    if (!mirPop || !mirPop.classList.contains("open")) return;
    const curSent = sentenceQueue[currentSentIdx] ? sentenceQueue[currentSentIdx].text : "";
    const bar = document.getElementById("dockVoiceMirrorBar");
    if (bar && window.LBLabs && curSent) {
      window.LBLabs.wireVoiceMirrorBar(bar, curSent);
    }
  }

  function onActiveSentenceChanged(newIdx) {
    currentSentIdx = newIdx;
    syncOpenMirrorPopoverIfVisible();
    if (blindfoldMode) {
      blindfoldPeekedCurrent = false;
      blindfoldShowArabic = false;
      renderBlindfoldStage();
    }
  }

  function buildBlindfoldWordTokensHtml(sentItem) {
    if (!sentItem || !sentItem.words || !sentItem.words.length) return esc(sentItem ? sentItem.text : "");
    // Reconstruct sentence preserving punctuation cleanly while tagging each word with data-bf-w="i"
    const raw = sentItem.text;
    let out = "";
    let cursor = 0;
    sentItem.words.forEach((w, i) => {
      const pos = raw.indexOf(w.text, cursor);
      if (pos >= 0) {
        if (pos > cursor) out += esc(raw.slice(cursor, pos));
        out += `<span class="bf-w" data-bf-w="${i}">${esc(w.text)}</span>`;
        cursor = pos + w.text.length;
      }
    });
    if (cursor < raw.length) out += esc(raw.slice(cursor));
    return out || esc(raw);
  }

  function persistBlindfoldPassScore() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story || !sentenceQueue.length || !window.LBStorage.recordBlindfoldResult) return;
    const total = sentenceQueue.length;
    const peekedCount = blindfoldPeekedSet.size;
    const blindPct = Math.max(0, Math.round(((total - peekedCount) / total) * 100));
    window.LBStorage.recordBlindfoldResult(story.id, blindPct, peekedCount, {});
  }

  function dismissPostListeningPrompt() {
    const el = document.getElementById("postListeningPrompt");
    if (el) {
      el.classList.remove("open");
      el.innerHTML = "";
    }
  }

  function showPostListeningPrompt() {
    const el = document.getElementById("postListeningPrompt");
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!el || !story || !story.exercises) return;

    el.innerHTML = `
      <div class="post-listen-card">
        <div class="post-listen-head">
          <div>
            <strong>🎧 أحسنت! أنهيت الاستماع للنص بالكامل</strong>
            <div style="font-size:12px; color:var(--text-secondary);">حابب تختبر فهمك الآن وتدخل على التدريبات مباشرةً؟</div>
          </div>
          <button type="button" class="icon-btn" id="plpCloseBtn" style="width:28px;height:28px;font-size:12px;" title="إغلاق">✕</button>
        </div>
        <div class="post-listen-actions">
          <button type="button" class="btn btn-primary btn-sm" id="plpBlindQuizBtn" style="flex:1;">🙈 اختبر فهمك بالاستماع فقط (النص مخفي)</button>
          <button type="button" class="btn btn-secondary btn-sm" id="plpNormalQuizBtn">⚡ حل التدريبات مع النص</button>
        </div>
      </div>
    `;
    el.classList.add("open");
    try { el.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {}

    const closeBtn = el.querySelector("#plpCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", dismissPostListeningPrompt);

    const blindBtn = el.querySelector("#plpBlindQuizBtn");
    if (blindBtn) {
      blindBtn.addEventListener("click", () => {
        dismissPostListeningPrompt();
        enterBlindfoldQuizMode();
      });
    }

    const normBtn = el.querySelector("#plpNormalQuizBtn");
    if (normBtn) {
      normBtn.addEventListener("click", () => {
        dismissPostListeningPrompt();
        const shell = document.getElementById("storyExercisesShell");
        if (shell) {
          try { shell.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
        }
      });
    }
  }

  function enterBlindfoldQuizMode() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) return;
    dismissPostListeningPrompt();
    blindfoldMode = false;
    blindfoldQuizMode = true;
    blindfoldCompletedSummary = false;
    blindfoldPeekedCurrent = false;
    blindfoldShowArabic = false;
    renderBlindfoldStage();
    if (window.LBQuiz && window.LBQuiz.renderExercises) window.LBQuiz.renderExercises(story);
    const shell = document.getElementById("storyExercisesShell");
    if (shell) {
      setTimeout(() => {
        try { shell.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
      }, 80);
    }
    window.LBApp.showToast("🎧 وضع اختبار الفهم السماعي فقط — النص مخفي لتختبر أذنك!");
  }

  function exitBlindfoldQuizMode(showFullText = true) {
    if (!blindfoldQuizMode) return;
    blindfoldQuizMode = false;
    document.body.classList.remove("blindfold-quiz");
    renderBlindfoldStage();
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (story && window.LBQuiz && window.LBQuiz.renderExercises) window.LBQuiz.renderExercises(story);
    if (showFullText) {
      const paper = document.getElementById("readerPaper");
      if (paper) {
        try { paper.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
      }
    }
  }

  function renderBlindfoldStage() {
    const stage = document.getElementById("blindfoldStage");
    if (!stage) return;

    document.body.classList.toggle("blindfold-listening", blindfoldMode);
    document.body.classList.toggle("blindfold-quiz", blindfoldQuizMode);

    const tbBfBtn = document.getElementById("toggleBlindfoldBtn");
    if (tbBfBtn) tbBfBtn.classList.toggle("active-blindfold", blindfoldMode || blindfoldQuizMode);
    const dockBfBtn = document.getElementById("dockBlindfoldBtn");
    if (dockBfBtn) {
      dockBfBtn.classList.toggle("active", blindfoldMode || blindfoldQuizMode);
      dockBfBtn.textContent = blindfoldQuizMode ? "🎧 اختبار سمعي" : (blindfoldMode ? "🙈 أعمى ✓" : "🙈 أعمى");
    }

    // Compact Banner when inside Blind Listening Quiz Mode (Text hidden, Exercises visible!)
    if (blindfoldQuizMode) {
      const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
      const total = sentenceQueue.length;
      const peekedCount = blindfoldPeekedSet.size;
      const blindPct = total ? Math.max(0, Math.round(((total - peekedCount) / total) * 100)) : 100;
      stage.innerHTML = `
        <div class="bf-quiz-banner">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
              <div style="font-size:13.2px; font-weight:800; color:var(--accent);">🎧 اختبار الفهم بالاستماع فقط (النص مخفي)</div>
              <div style="font-size:11.8px; color:var(--text-secondary);">أجب على التدريبات بالأسفل من ذاكرتك السماعية لـ «${esc(story ? story.titleAr : "")}» • فهمك السماعي: <b class="ltr-isolate num-tab">${blindPct}%</b></div>
            </div>
          </div>
          <div style="display:flex; gap:7px; flex-wrap:wrap; margin-top:9px;">
            <button type="button" class="btn btn-info btn-sm" id="bfqReplayAudioBtn">🎧 أعد سماع النص</button>
            <button type="button" class="btn btn-secondary btn-sm" id="bfqBackToBlindBtn">🙈 العودة للاستماع الأعمى</button>
            <button type="button" class="btn btn-primary btn-sm" id="bfqShowTextBtn" style="flex:1;">📖 إظهار النص الكامل</button>
          </div>
        </div>
      `;
      const repBtn = stage.querySelector("#bfqReplayAudioBtn");
      if (repBtn) {
        repBtn.addEventListener("click", () => {
          isOpen = true;
          jumpToSentenceIndex(0, true);
        });
      }
      const backBtn = stage.querySelector("#bfqBackToBlindBtn");
      if (backBtn) {
        backBtn.addEventListener("click", () => {
          blindfoldQuizMode = false;
          setBlindfoldMode(true, false);
        });
      }
      const showBtn = stage.querySelector("#bfqShowTextBtn");
      if (showBtn) showBtn.addEventListener("click", () => exitBlindfoldQuizMode(true));
      return;
    }

    if (!blindfoldMode) {
      stage.innerHTML = "";
      return;
    }

    if (!sentenceQueue.length) buildSentenceQueue();
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    const hasExercises = !!(story && story.exercises);
    const total = sentenceQueue.length;
    const curItem = sentenceQueue[currentSentIdx] || null;
    const peekedCount = blindfoldPeekedSet.size;
    const blindPct = total ? Math.max(0, Math.round(((total - peekedCount) / total) * 100)) : 100;
    const activePlay = isPlaying && !isPaused;
    const voiceLabel = usingAttachedMp3 && activeMp3Meta
      ? (activeMp3Meta.labelAr || "صوت HD")
      : "صوت المتصفح";

    // End-of-story Blindfold Mastery Summary Card (with Prominent Blind Exercises Prompt!)
    if (blindfoldCompletedSummary) {
      const peekedIdxs = Array.from(blindfoldPeekedSet).sort((a, b) => a - b);
      const tierCls = blindPct >= 85 ? "high" : (blindPct >= 65 ? "mid" : "low");
      const peekedListHtml = peekedIdxs.length
        ? `<div class="bf-peek-review-list">
            <div style="font-size:12px; font-weight:800; color:var(--text-secondary); margin-bottom:6px;">👁️ الجمل التي كشفتها أثناء الاستماع (${peekedIdxs.length}):</div>
            ${peekedIdxs.map((idx) => {
              const s = sentenceQueue[idx];
              if (!s) return "";
              return `
                <div class="bf-peek-row">
                  <div style="min-width:0; flex:1;">
                    <div class="ltr-isolate" style="font-family:var(--font-de); font-size:14.2px; font-weight:700; text-align:left;">${esc(s.text)}</div>
                    ${s.ar ? `<div style="font-size:11.8px; color:var(--text-secondary); margin-top:2px;">${esc(s.ar)}</div>` : ""}
                  </div>
                  <button type="button" class="icon-btn" data-bf-jump="${idx}" title="استمع لهذه الجملة" style="width:32px;height:32px;font-size:13px;flex-shrink:0;">🔊</button>
                </div>
              `;
            }).join("")}
          </div>`
        : `<div style="padding:11px 14px; border-radius:12px; background:var(--success-soft); border:1px solid var(--success-border); color:var(--success); font-size:13px; font-weight:800; margin:10px 0;">🏆 إنجاز سماعي خالص! استمعت للنص كاملاً دون كشف أي جملة!</div>`;

      stage.innerHTML = `
        <div class="bf-studio-card">
          <div class="bf-summary-head">
            <span class="stability-pill ${tierCls} ltr-isolate num-tab" style="font-size:14px; padding:4px 12px;">🎯 الفهم السماعي الأعمى: ${blindPct}%</span>
            <h3 style="margin:8px 0 4px; font-size:17.5px;">🎧 أنهيت جولة الاستماع الأعمى!</h3>
            <p style="margin:0; font-size:12.8px; color:var(--text-secondary);">
              استمعت لـ <b class="ltr-isolate num-tab">${total}</b> جملة • كشفت <b class="ltr-isolate num-tab">${peekedCount}</b> ${peekedCount === 1 ? "جملة" : "جمل"} فقط
            </p>
          </div>

          ${hasExercises ? `
            <div class="bf-quiz-prompt-box">
              <strong style="display:block; font-size:14px; margin-bottom:4px;">⚡ حابب تختبر فهمك بالاستماع فقط الآن؟</strong>
              <p style="margin:0 0 10px; font-size:12.2px; color:var(--text-secondary); line-height:1.55;">
                ستُفتح لك تدريبات الدرس الآن <strong>مع إبقاء النص مخفياً</strong> حتى تختبر فهمك السماعي الحقيقي بدون قراءة!
              </p>
              <button type="button" class="btn btn-primary" id="bfStartBlindQuizBtn" style="width:100%;">⚡ نعم، ابدأ التدريبات بالاستماع فقط الآن ←</button>
            </div>
          ` : ""}

          ${peekedListHtml}

          <div class="bf-action-row" style="margin-top:8px;">
            ${peekedIdxs.length ? `<button type="button" class="btn btn-info" id="bfReplayPeekedOnlyBtn" style="flex:1;">🔁 أعد الجمل المكشوفة فقط (${peekedIdxs.length})</button>` : ""}
            <button type="button" class="btn btn-secondary" id="bfExitToFullTextBtn" style="flex:1;">📖 إظهار النص الكامل</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="bfRestartFullBlindBtn" style="width:100%; margin-top:6px;">↺ جولة استماع أعمى جديدة من البداية</button>
        </div>
      `;

      const startQuizBtn = stage.querySelector("#bfStartBlindQuizBtn");
      if (startQuizBtn) startQuizBtn.addEventListener("click", enterBlindfoldQuizMode);

      stage.querySelectorAll("[data-bf-jump]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const jIdx = Number(btn.dataset.bfJump);
          blindfoldCompletedSummary = false;
          blindfoldPeekedCurrent = true;
          jumpToSentenceIndex(jIdx, true);
          renderBlindfoldStage();
        });
      });

      const repPeekBtn = stage.querySelector("#bfReplayPeekedOnlyBtn");
      if (repPeekBtn) {
        repPeekBtn.addEventListener("click", () => {
          blindfoldPeekReviewList = peekedIdxs.slice();
          blindfoldPeekReviewPos = 0;
          blindfoldCompletedSummary = false;
          blindfoldPeekedCurrent = false;
          blindfoldShowArabic = false;
          jumpToSentenceIndex(blindfoldPeekReviewList[0], true);
          renderBlindfoldStage();
          window.LBApp.showToast(`🎯 تدريب سماعي مركّز على الجمل المكشوفة فقط (${blindfoldPeekReviewList.length})`);
        });
      }

      const exitBtn = stage.querySelector("#bfExitToFullTextBtn");
      if (exitBtn) exitBtn.addEventListener("click", () => setBlindfoldMode(false));

      const restartBtn = stage.querySelector("#bfRestartFullBlindBtn");
      if (restartBtn) {
        restartBtn.addEventListener("click", () => {
          blindfoldPeekedSet.clear();
          blindfoldPeekReviewList = null;
          blindfoldCompletedSummary = false;
          blindfoldPeekedCurrent = false;
          blindfoldShowArabic = false;
          jumpToSentenceIndex(0, true);
          renderBlindfoldStage();
        });
      }
      return;
    }

    const reviewBanner = blindfoldPeekReviewList
      ? `<div class="bf-review-mode-pill">🎯 تدريب الجمل المكشوفة فقط (${blindfoldPeekReviewPos + 1} / ${blindfoldPeekReviewList.length}) <button type="button" id="bfExitPeekReviewBtn" style="margin-right:6px; font-weight:800; color:var(--accent);">إلغاء ✕</button></div>`
      : "";

    const centerContentHtml = blindfoldPeekedCurrent && curItem
      ? `
        <div class="bf-revealed-card">
          <div class="bf-revealed-meta">
            <span>👁️ الجملة الحالية مكشوفة (ستُخفى تلقائياً في الجملة التالية)</span>
          </div>
          <div class="bf-sentence-de ltr-isolate" id="bfSentenceGermanBox" lang="de">${buildBlindfoldWordTokensHtml(curItem)}</div>
          ${blindfoldShowArabic && curItem.ar
            ? `<div class="bf-sentence-ar">${esc(curItem.ar)}</div>`
            : (curItem.ar ? `<button type="button" class="bf-ar-toggle-btn" id="bfShowArabicBtn">🌐 إظهار الترجمة العربية لهذه الجملة</button>` : "")}
        </div>
      `
      : `
        <div class="bf-hidden-focus">
          <div class="bf-wave ${activePlay ? (inLoopBreath ? "is-breath" : "is-playing") : ""}" aria-hidden="true">
            <span></span><span></span><span></span><span></span><span></span>
          </div>
          <div class="bf-focus-caption">
            ${inLoopBreath
              ? "🗣️ ردّد الجملة بصوتك الآن..."
              : (activePlay
                ? `🎧 استمع بأذنك فقط — الجملة <b class="ltr-isolate num-tab">${Math.min(currentSentIdx + 1, total)}</b> من <b class="ltr-isolate num-tab">${total}</b>`
                : `🙈 وضع الاستماع الأعمى جاهز — اضغط تشغيل ▶ للاستماع بدون نص`)}
          </div>
          <div class="bf-focus-hint">إذا التبست عليك هذه الجملة، اضغط <strong>«اكشف هذه الجملة»</strong> لثانية واحدة ثم أعد سماعها بأذنك.</div>
        </div>
      `;

    const peekLogHtml = (blindfoldShowPeekLog && blindfoldPeekedSet.size > 0)
      ? `<div class="bf-peek-review-list" style="margin-top:12px;">
          ${Array.from(blindfoldPeekedSet).sort((a, b) => a - b).map((idx) => {
            const s = sentenceQueue[idx];
            if (!s) return "";
            return `
              <div class="bf-peek-row">
                <span class="ltr-isolate" style="font-family:var(--font-de); font-size:13.2px; text-align:left; flex:1;">${esc(s.text)}</span>
                <button type="button" class="icon-btn" data-bf-jump="${idx}" title="استماع" style="width:28px;height:28px;font-size:12px;flex-shrink:0;">🔊</button>
              </div>
            `;
          }).join("")}
        </div>`
      : "";

    stage.innerHTML = `
      <div class="bf-studio-card">
        <div class="bf-studio-top">
          <div style="min-width:0; flex:1;">
            <div class="bf-eyebrow">🙈 وضع الاستماع الأعمى (تدريب الأذن بدون عكاز النص)</div>
            <div class="bf-story-ar">${esc(story ? story.titleAr : "")}</div>
          </div>
          <div class="bf-top-badges">
            <span class="bf-pill-badge ltr-isolate num-tab">${Math.min(currentSentIdx + 1, total)} / ${total}</span>
            <span class="bf-pill-badge is-score ltr-isolate num-tab" title="نسبة الجمل التي استمعت لها بدون كشف">🎯 ${blindPct}%</span>
          </div>
        </div>

        ${reviewBanner}
        ${centerContentHtml}

        <div class="bf-action-row">
          <button type="button" class="bf-main-btn ${blindfoldPeekedCurrent ? "is-revealed" : "is-peek"}" id="bfTogglePeekBtn">
            ${blindfoldPeekedCurrent ? "🔒 إخفاء الجملة" : "👁️ اكشف هذه الجملة"}
          </button>
          <button type="button" class="bf-main-btn is-replay" id="bfReplaySentenceBtn">
            ↺ أعد هذه الجملة
          </button>
        </div>

        <div class="bf-studio-footer">
          <div style="display:flex; gap:7px; align-items:center; flex-wrap:wrap;">
            <span style="font-size:11.6px; color:var(--text-secondary);">🎙️ ${esc(voiceLabel)}</span>
            ${peekedCount > 0 ? `<button type="button" class="bf-link-btn" id="bfTogglePeekLogBtn">👁️ المكشوفة (${peekedCount}) ${blindfoldShowPeekLog ? "▴" : "▾"}</button>` : ""}
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${hasExercises ? `<button type="button" class="bf-link-btn is-quiz" id="bfQuickBlindQuizBtn">⚡ حل التدريبات بدون نص</button>` : ""}
            <button type="button" class="bf-link-btn is-exit" id="bfExitModeBtn">📖 إظهار النص</button>
          </div>
        </div>

        ${peekLogHtml}
      </div>
    `;

    const peekBtn = stage.querySelector("#bfTogglePeekBtn");
    if (peekBtn) {
      peekBtn.addEventListener("click", () => {
        blindfoldPeekedCurrent = !blindfoldPeekedCurrent;
        if (blindfoldPeekedCurrent) {
          blindfoldPeekedSet.add(currentSentIdx);
          if (window.LBSfx) window.LBSfx.vibrate(10);
        } else {
          blindfoldShowArabic = false;
        }
        renderBlindfoldStage();
      });
    }

    const replayBtn = stage.querySelector("#bfReplaySentenceBtn");
    if (replayBtn) replayBtn.addEventListener("click", () => replayCurrentSentence());

    const showArBtn = stage.querySelector("#bfShowArabicBtn");
    if (showArBtn) {
      showArBtn.addEventListener("click", () => {
        blindfoldShowArabic = true;
        renderBlindfoldStage();
      });
    }

    const quickQuizBtn = stage.querySelector("#bfQuickBlindQuizBtn");
    if (quickQuizBtn) quickQuizBtn.addEventListener("click", enterBlindfoldQuizMode);

    const exitBtn = stage.querySelector("#bfExitModeBtn");
    if (exitBtn) exitBtn.addEventListener("click", () => setBlindfoldMode(false));

    const logBtn = stage.querySelector("#bfTogglePeekLogBtn");
    if (logBtn) {
      logBtn.addEventListener("click", () => {
        blindfoldShowPeekLog = !blindfoldShowPeekLog;
        renderBlindfoldStage();
      });
    }

    const exitRevBtn = stage.querySelector("#bfExitPeekReviewBtn");
    if (exitRevBtn) {
      exitRevBtn.addEventListener("click", () => {
        blindfoldPeekReviewList = null;
        renderBlindfoldStage();
      });
    }

    stage.querySelectorAll("[data-bf-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const jIdx = Number(btn.dataset.bfJump);
        blindfoldPeekedCurrent = true;
        jumpToSentenceIndex(jIdx, true);
        renderBlindfoldStage();
      });
    });
  }

  async function setBlindfoldMode(enable, autoStartPlay = false) {
    const next = !!enable;
    if (next === blindfoldMode && !autoStartPlay) return;

    // Wait for any in-flight IndexedDB HD MP3 load before starting playback!
    if (mp3LoadPromise) {
      try { await mp3LoadPromise; } catch (e) {}
    }

    blindfoldMode = next;
    blindfoldQuizMode = false;
    dismissPostListeningPrompt();
    blindfoldPeekedCurrent = false;
    blindfoldShowArabic = false;
    blindfoldCompletedSummary = false;
    blindfoldPeekReviewList = null;

    if (blindfoldMode) {
      if (!sentenceQueue.length) buildSentenceQueue();
      isOpen = true;
      renderBlindfoldStage();
      updateDockUI();
      const paper = document.getElementById("readerPaper");
      if (paper) {
        try { paper.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
      }
      if (autoStartPlay && (!isPlaying || isPaused)) {
        togglePlayPause();
      }
    } else {
      renderBlindfoldStage();
      updateDockUI();
      if (sentenceQueue[currentSentIdx] && sentenceQueue[currentSentIdx].el) {
        highlightSentence(sentenceQueue[currentSentIdx].el);
        try { sentenceQueue[currentSentIdx].el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
      }
    }
  }

  function toggleBlindfoldMode() {
    if (blindfoldQuizMode) {
      setBlindfoldMode(true, false);
      window.LBApp.showToast("🙈 عدت إلى شاشة الاستماع الأعمى");
      return;
    }
    setBlindfoldMode(!blindfoldMode, !blindfoldMode);
  }

  /* =========================================================
     DOCK UI SYNCHRONIZATION
     ========================================================= */
  function updateDockUI() {
    const dock = document.getElementById("audioPlayerDock");
    if (!dock) return;
    dock.classList.toggle("open", isOpen);
    document.body.classList.toggle("audio-dock-open", isOpen);

    const activePlay = isPlaying && !isPaused;
    if (activePlay) requestWakeLock();
    else releaseWakeLock();

    const playBtn = document.getElementById("audioPlayPauseBtn");
    if (playBtn) {
      playBtn.innerHTML = activePlay
        ? `<svg class="ui-ico" viewBox="0 0 24 24" style="fill:currentColor;stroke:none;"><rect x="6" y="4" width="4" height="16" rx="1.2"/><rect x="14" y="4" width="4" height="16" rx="1.2"/></svg>`
        : `<svg class="ui-ico" viewBox="0 0 24 24" style="fill:currentColor;stroke:none;"><polygon points="7 4 20 12 7 20 7 4"/></svg>`;
      playBtn.classList.toggle("playing", activePlay);
      playBtn.title = activePlay ? "إيقاف مؤقت" : "تشغيل القراءة الألمانية";
    }

    const speedBtn = document.getElementById("audioSpeedBtn");
    if (speedBtn) speedBtn.textContent = `${rate.toFixed(2).replace(/\.00$/, ".0").replace(/(\.\d)0$/, "$1")}x`;

    const speedSlider = document.getElementById("audioSpeedRange");
    const speedReadout = document.getElementById("audioSpeedReadout");
    if (speedSlider) speedSlider.value = String(rate);
    if (speedReadout) speedReadout.textContent = `${rate.toFixed(2)}x`;

    const repBtn = document.getElementById("audioRepeatBtn");
    if (repBtn) {
      repBtn.classList.toggle("active", loopMode !== 0);
      repBtn.textContent = loopMode === 3 ? "3×" : (loopMode === 5 ? "5×" : (loopMode === -1 ? "∞" : "🔁"));
      repBtn.title = loopMode === 0
        ? "تكرار الجملة للترديد (اضغط للتبديل: 3× ← 5× ← ∞)"
        : `تكرار A-B نشط (${loopMode === -1 ? "لانهائي" : loopMode + " مرات"}) — اضغط لتغيير النمط`;
    }

    const autoScrollCb = document.getElementById("audioAutoScrollCb");
    if (autoScrollCb) autoScrollCb.checked = autoScroll;

    const total = sentenceQueue.length;
    const shownIdx = total ? Math.min(currentSentIdx + 1, total) : 0;
    const counter = document.getElementById("audioProgressText");
    if (counter) {
      const repTag = loopMode === -1 ? " • ∞" : (loopMode > 0 ? ` • ${loopRepsDone + 1}/${loopMode}` : "");
      const txt = total ? `جملة ${shownIdx}/${total}${repTag}` : "جاهز";
      if (!usingAttachedMp3 || !activePlay) {
        counter.textContent = txt;
        lastRenderedProgressText = txt;
      }
    }

    if (!usingAttachedMp3) {
      const pct = total ? Math.round((shownIdx / total) * 100) : 0;
      setProgressVisuals(pct, null, null);
      const curEl = document.getElementById("audioTimeCur");
      const durEl = document.getElementById("audioTimeDur");
      if (curEl) curEl.textContent = `${shownIdx}`;
      if (durEl) durEl.textContent = `${total || 0}`;
    } else if (audioEl && audioEl.duration > 0) {
      const cur = audioEl.currentTime || 0;
      const dur = audioEl.duration || 0;
      setProgressVisuals((cur / dur) * 100, cur, dur);
    }

    const tbBtn = document.getElementById("toggleAudioReaderBtn");
    if (tbBtn) tbBtn.classList.toggle("active-audio", isOpen);
    const dotBtn = document.getElementById("dotAudioReaderBtn");
    if (dotBtn) dotBtn.classList.toggle("active-audio", isOpen);

    if (blindfoldMode) renderBlindfoldStage();
  }

  function findWordByCharIndex(words, charIndex) {
    if (!words.length) return null;
    for (let i = 0; i < words.length; i++) {
      if (charIndex >= words[i].start && charIndex <= words[i].end) return { w: words[i], idx: i };
    }
    for (let i = 0; i < words.length; i++) {
      if (words[i].start >= charIndex) return { w: words[i], idx: i };
    }
    return { w: words[words.length - 1], idx: words.length - 1 };
  }

  /* =========================================================
     WEB SPEECH FALLBACK ENGINE (Android-Resilient + Self-Calibrating)
     ========================================================= */
  function speakSentenceAt(idx) {
    if (!("speechSynthesis" in window)) {
      window.LBApp.showToast("المتصفح الحالي لا يدعم محرك القراءة الصوتية.");
      return;
    }

    if (!sentenceQueue.length) buildSentenceQueue();
    if (!sentenceQueue.length) return;

    if (idx < 0) idx = 0;
    if (idx >= sentenceQueue.length) {
      stopPlayback(false);
      currentSentIdx = 0;
      if (blindfoldMode) {
        persistBlindfoldPassScore();
        blindfoldCompletedSummary = true;
        renderBlindfoldStage();
      } else if (!blindfoldQuizMode) {
        window.LBApp.showToast("انتهت القراءة الصوتية للقصة بنجاح 🎧✓");
        showPostListeningPrompt();
      }
      updateDockUI();
      return;
    }

    const sentChanged = idx !== currentSentIdx;
    currentSentIdx = idx;
    if (sentChanged) {
      syncOpenMirrorPopoverIfVisible();
      if (blindfoldMode) {
        blindfoldPeekedCurrent = false;
        blindfoldShowArabic = false;
      }
    }
    if (idx === 0) window.LBStorage.recordSkillActivity("audioPlays", 1);

    const item = sentenceQueue[idx];
    const mySession = ++playSessionId;

    stopTimers();
    try { window.speechSynthesis.cancel(); } catch (e) {}

    isPlaying = true;
    isPaused = false;
    highlightSentence(item.el);
    if (item.words.length) highlightWord(item.words[0].el, true, 0);
    updateDockUI();

    const utter = new SpeechSynthesisUtterance(item.text);
    utter.lang = "de-DE";
    utter.rate = rate;
    utter.pitch = 1.0;

    const voice = getActiveVoice();
    if (voice) utter.voice = voice;

    currentUtter = utter;
    let startedAt = 0;
    let hasNativeBoundary = false;

    const timeline = [];
    let acc = 0;
    for (let i = 0; i < item.words.length; i++) {
      timeline.push({ el: item.words[i].el, idx: i, frac: acc / item.totalWeight });
      acc += item.words[i].weight;
    }

    function startFallbackTicker() {
      if (mySession !== playSessionId || hasNativeBoundary) return;
      const estimatedTotalMs = Math.max(500, (item.totalWeight * msPerWeightUnit) / Math.max(0.45, rate));

      function tick() {
        if (mySession !== playSessionId || !isPlaying || isPaused || hasNativeBoundary) return;
        const elapsed = performance.now() - startedAt;
        const progress = Math.min(0.995, elapsed / estimatedTotalMs);

        let picked = timeline[0];
        for (let i = 0; i < timeline.length; i++) {
          if (timeline[i].frac <= progress) picked = timeline[i];
          else break;
        }
        if (picked && picked.el) highlightWord(picked.el, false, picked.idx);
        rafId = requestAnimationFrame(tick);
      }
      rafId = requestAnimationFrame(tick);
    }

    utter.onstart = () => {
      if (mySession !== playSessionId) return;
      startedAt = performance.now();
      if (item.words.length) highlightWord(item.words[0].el, true, 0);
      fallbackTimer = setTimeout(() => {
        if (!hasNativeBoundary && mySession === playSessionId && isPlaying && !isPaused) {
          startFallbackTicker();
        }
      }, 180);
    };

    utter.onboundary = (e) => {
      if (mySession !== playSessionId || !isPlaying || isPaused) return;
      if (e.name && e.name !== "word") return;
      hasNativeBoundary = true;
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      const hit = findWordByCharIndex(item.words, e.charIndex);
      if (hit && hit.w && hit.w.el) highlightWord(hit.w.el, false, hit.idx);
    };

    utter.onend = () => {
      if (mySession !== playSessionId) return;
      stopTimers();

      if (startedAt > 0 && item.totalWeight > 5) {
        const actualMs = performance.now() - startedAt;
        const observedUnit = (actualMs * rate) / item.totalWeight;
        if (observedUnit >= 22 && observedUnit <= 130) {
          msPerWeightUnit = msPerWeightUnit * 0.65 + observedUnit * 0.35;
        }
      }

      if (!isPlaying || isPaused) return;

      // Handle Blindfold Peeked-Only Review Queue!
      if (blindfoldMode && blindfoldPeekReviewList && loopMode === 0) {
        blindfoldPeekReviewPos += 1;
        if (blindfoldPeekReviewPos >= blindfoldPeekReviewList.length) {
          blindfoldPeekReviewList = null;
          stopPlayback(false);
          blindfoldCompletedSummary = true;
          renderBlindfoldStage();
          window.LBApp.showToast("🎉 أنهيت مراجعة الجمل المكشوفة بأذنك!");
          return;
        }
        fallbackTimer = setTimeout(() => {
          if (mySession === playSessionId && isPlaying && !isPaused) {
            speakSentenceAt(blindfoldPeekReviewList[blindfoldPeekReviewPos]);
          }
        }, 420);
        return;
      }

      let shouldRepeat = false;
      if (loopMode === -1) shouldRepeat = true;
      else if (loopMode > 0) {
        loopRepsDone += 1;
        if (loopRepsDone < loopMode) shouldRepeat = true;
        else loopRepsDone = 0;
      }
      const nextIdx = shouldRepeat ? currentSentIdx : currentSentIdx + 1;
      if (shouldRepeat) {
        inLoopBreath = true;
        if (blindfoldMode) renderBlindfoldStage();
      }
      fallbackTimer = setTimeout(() => {
        inLoopBreath = false;
        if (mySession === playSessionId && isPlaying && !isPaused) {
          speakSentenceAt(nextIdx);
        }
      }, shouldRepeat ? 650 : 180);
    };

    utter.onerror = (err) => {
      if (mySession !== playSessionId) return;
      stopTimers();
      if (err && (err.error === "canceled" || err.error === "interrupted")) return;
      isPlaying = false;
      isPaused = false;
      updateDockUI();
      window.LBApp.showToast("تعذّر تشغيل الصوت الألماني — تأكد من تثبيت حزمة الصوت الألماني في الجهاز.");
    };

    keepAliveTimer = setInterval(() => {
      if (window.speechSynthesis && window.speechSynthesis.speaking && !isPaused) {
        try { window.speechSynthesis.resume(); } catch (e) {}
      }
    }, 9000);

    // 40ms post-cancel micro-delay prevents Android Chrome from silently dropping speak() calls!
    speakDelayTimer = setTimeout(() => {
      if (mySession !== playSessionId) return;
      try {
        window.speechSynthesis.speak(utter);
        onstartWatchdogTimer = setTimeout(() => {
          if (mySession === playSessionId && isPlaying && !isPaused && startedAt === 0 && !hasNativeBoundary) {
            startedAt = performance.now();
            startFallbackTicker();
          }
        }, 350);
      } catch (e) {
        isPlaying = false;
        updateDockUI();
      }
    }, 40);
  }

  function stopPlayback(resetIndex = false) {
    playSessionId++;
    stopTimers();
    isPlaying = false;
    isPaused = false;
    currentUtter = null;
    releaseWakeLock();
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    if (audioEl) {
      try { audioEl.pause(); if (resetIndex) audioEl.currentTime = 0; } catch (e) {}
    }
    clearVisualHighlights();
    if (resetIndex) {
      currentSentIdx = 0;
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
    }
    lastRenderedProgressText = "";
    updateDockUI();
  }

  function jumpToSentenceIndex(targetIdx, autoPlay = true) {
    if (!sentenceQueue.length) buildSentenceQueue();
    if (!sentenceQueue.length) return;
    const clamped = Math.max(0, Math.min(sentenceQueue.length - 1, targetIdx));
    loopRepsDone = 0;
    loopCompletedSentIdx = -1;
    if (usingAttachedMp3 && seekNeuralMp3ToSentence(clamped, autoPlay)) return;
    currentSentIdx = clamped;
    if (autoPlay) speakSentenceAt(clamped);
    else {
      syncOpenMirrorPopoverIfVisible();
      if (sentenceQueue[clamped]) highlightSentence(sentenceQueue[clamped].el);
      updateDockUI();
    }
  }

  function replayCurrentSentence() {
    if (!sentenceQueue.length) buildSentenceQueue();
    if (!sentenceQueue.length) return;
    isOpen = true;
    loopRepsDone = 0;
    loopCompletedSentIdx = -1;
    if (usingAttachedMp3 && seekNeuralMp3ToSentence(currentSentIdx, true)) return;
    speakSentenceAt(currentSentIdx);
  }

  async function togglePlayPause() {
    if (mp3LoadPromise) {
      try { await mp3LoadPromise; } catch (e) {}
    }
    if (blindfoldCompletedSummary) {
      blindfoldCompletedSummary = false;
      blindfoldPeekedSet.clear();
      currentSentIdx = 0;
      if (audioEl) { try { audioEl.currentTime = 0; } catch (e) {} }
    }

    if (usingAttachedMp3 && audioEl && activeMp3Url) {
      if (isPlaying && !isPaused) {
        stopTimers();
        audioEl.pause();
        isPaused = true;
        updateDockUI();
      } else {
        isOpen = true;
        audioEl.playbackRate = rate;
        if (!sentenceQueue.length) buildSentenceQueue();
        try {
          await audioEl.play();
          isPlaying = true;
          isPaused = false;
          if (currentSentIdx === 0 && (audioEl.currentTime || 0) < 1) {
            window.LBStorage.recordSkillActivity("audioPlays", 1);
          }
          startMp3KaraokeLoop();
          updateDockUI();
        } catch (err) {
          window.LBApp.showToast("تعذّر تشغيل ملف الـ MP3 — جارٍ التبديل لصوت المتصفح.");
          usingAttachedMp3 = false;
          syncMp3BarUI();
          speakSentenceAt(currentSentIdx);
        }
      }
      return;
    }

    if (!sentenceQueue.length) buildSentenceQueue();
    if (!sentenceQueue.length) {
      window.LBApp.showToast("افتح قصة أولاً لبدء القراءة التفاعلية.");
      return;
    }

    if (isPlaying && !isPaused) {
      playSessionId++;
      stopTimers();
      isPaused = true;
      if ("speechSynthesis" in window) {
        try { window.speechSynthesis.cancel(); } catch (e) {}
      }
      updateDockUI();
    } else {
      isOpen = true;
      speakSentenceAt(currentSentIdx);
    }
  }

  async function openDock(startAutoPlay = false) {
    if (mp3LoadPromise) {
      try { await mp3LoadPromise; } catch (e) {}
    }
    isOpen = true;
    buildSentenceQueue();
    refreshVoices();
    syncMp3BarUI();
    updateDockUI();
    if (startAutoPlay && !isPlaying) {
      togglePlayPause();
    }
  }

  function closeDock() {
    stopPlayback(true);
    isOpen = false;
    closeAllPopovers();
    dismissPostListeningPrompt();
    if (blindfoldMode || blindfoldQuizMode) {
      blindfoldMode = false;
      blindfoldQuizMode = false;
      blindfoldPeekedCurrent = false;
      blindfoldShowArabic = false;
      blindfoldCompletedSummary = false;
      blindfoldPeekReviewList = null;
      renderBlindfoldStage();
    }
    updateDockUI();
  }

  function toggleDock() {
    if (isOpen) closeDock();
    else openDock(true);
  }

  function seekNeuralMp3ToSentence(qIdx, autoPlay = true) {
    if (!audioEl || !activeMp3Url || !activeMp3Timings || !Array.isArray(activeMp3Timings.sentences)) return false;
    const sMeta = activeMp3Timings.sentences[qIdx];
    if (!sMeta) return false;
    stopTimers();
    const changed = qIdx !== currentSentIdx;
    currentSentIdx = qIdx;
    if (changed && blindfoldMode) {
      blindfoldPeekedCurrent = false;
      blindfoldShowArabic = false;
    }
    loopRepsDone = 0;
    loopCompletedSentIdx = -1;
    const targetSec = Math.max(0, (sMeta.startMs || 0) / 1000);
    audioEl.currentTime = targetSec;
    audioEl.playbackRate = rate;
    if (sentenceQueue[qIdx]) {
      highlightSentence(sentenceQueue[qIdx].el);
      if (sentenceQueue[qIdx].words && sentenceQueue[qIdx].words[0]) {
        highlightWord(sentenceQueue[qIdx].words[0].el, true, 0);
      }
    }
    if (audioEl.duration > 0) {
      setProgressVisuals((targetSec / audioEl.duration) * 100, targetSec, audioEl.duration);
    }
    if (autoPlay) {
      audioEl.play().then(() => {
        isPlaying = true;
        isPaused = false;
        startMp3KaraokeLoop();
        updateDockUI();
      }).catch(() => {});
    } else {
      updateDockUI();
    }
    return true;
  }

  async function startFromParagraph(pIdx) {
    if (mp3LoadPromise) { try { await mp3LoadPromise; } catch (e) {} }
    isOpen = true;
    buildSentenceQueue();
    refreshVoices();
    const targetIdx = Math.max(0, sentenceQueue.findIndex((s) => s.pIdx === pIdx));
    jumpToSentenceIndex(targetIdx, true);
  }

  async function startFromSentence(pIdx, sIdx) {
    if (mp3LoadPromise) { try { await mp3LoadPromise; } catch (e) {} }
    isOpen = true;
    buildSentenceQueue();
    refreshVoices();
    const targetIdx = Math.max(0, sentenceQueue.findIndex((s) => s.pIdx === pIdx && s.sIdx === sIdx));
    jumpToSentenceIndex(targetIdx, true);
  }

  function setSpeed(newRate) {
    rate = Math.max(0.5, Math.min(1.5, Math.round(newRate * 20) / 20));
    saveSettings();
    updateDockUI();
    if (audioEl) audioEl.playbackRate = rate;
    if (!usingAttachedMp3 && isPlaying && !isPaused) {
      speakSentenceAt(currentSentIdx);
    }
  }

  function cycleSpeed() {
    const idx = SPEED_PRESETS.findIndex((r) => r > rate + 0.01);
    const next = idx >= 0 ? SPEED_PRESETS[idx] : SPEED_PRESETS[0];
    setSpeed(next);
    window.LBApp.showToast(`سرعة القراءة: ${next}x`);
  }

  function onStoryChanged() {
    stopPlayback(true);
    dismissPostListeningPrompt();
    blindfoldMode = false;
    blindfoldQuizMode = false;
    blindfoldPeekedCurrent = false;
    blindfoldShowArabic = false;
    blindfoldPeekedSet.clear();
    blindfoldCompletedSummary = false;
    blindfoldPeekReviewList = null;
    blindfoldShowPeekLog = false;
    renderBlindfoldStage();
    mp3LoadPromise = refreshAttachedMp3ForCurrentStory();
    if (isOpen) {
      buildSentenceQueue();
      updateDockUI();
    }
  }

  function onLeaveReader() {
    if (isPlaying || isOpen || blindfoldMode || blindfoldQuizMode) {
      closeDock();
    }
  }

  /* =========================================================
     OFFLINE MP3 PLAYER & MILLISECOND KARAOKE ENGINE (IndexedDB)
     ========================================================= */
  const AUDIO_DB_NAME = "LeseBrueckeAudioDB_v1";
  const AUDIO_STORE = "story_mp3";
  let audioEl = null;
  let activeMp3Url = null;
  let activeMp3Meta = null;
  let activeVoiceKey = "";
  let audioLoadSeq = 0;
  let mp3LoadPromise = null;
  let usingAttachedMp3 = false;

  function openAudioDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("IndexedDB غير مدعوم.")); return; }
      const req = window.indexedDB.open(AUDIO_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
          db.createObjectStore(AUDIO_STORE, { keyPath: "storyId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("DB error"));
    });
  }

  function makeAudioDbKey(storyId, voiceKey) {
    return voiceKey ? `${storyId}::${voiceKey}` : storyId;
  }

  async function saveStoryMp3ToDb(storyId, blob, fileName, timingsObj = null, metaExtra = {}) {
    const voiceKey = (metaExtra && metaExtra.voiceKey) || (timingsObj && timingsObj.voiceKey) || "";
    const dbKey = makeAudioDbKey(storyId, voiceKey);
    const db = await openAudioDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE, "readwrite");
      tx.objectStore(AUDIO_STORE).put({
        storyId: dbKey,
        baseStoryId: storyId,
        voiceKey,
        labelAr: (metaExtra && metaExtra.labelAr) || (timingsObj && timingsObj.labelAr) || "",
        blob,
        fileName: fileName || `${storyId}${voiceKey ? "__" + voiceKey : ""}.mp3`,
        sizeBytes: blob.size || 0,
        timings: timingsObj || null,
        voice: (metaExtra && metaExtra.voice) || (timingsObj && timingsObj.voice) || "",
        source: (metaExtra && metaExtra.source) || "attached",
        updatedAt: Date.now()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function listStoredAudioIds() {
    try {
      const db = await openAudioDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(AUDIO_STORE, "readonly");
        const req = tx.objectStore(AUDIO_STORE).getAllKeys();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      });
    } catch (e) {
      return [];
    }
  }

  async function loadStoryMp3FromDb(storyId, preferredVoiceKey = "") {
    try {
      const db = await openAudioDb();
      const getByKey = (k) => new Promise((resolve) => {
        const tx = db.transaction(AUDIO_STORE, "readonly");
        const req = tx.objectStore(AUDIO_STORE).get(k);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });

      const pref = preferredVoiceKey || (window.LBStorage.getState().settings || {}).preferredNeuralVoice || "florian";
      const exact = await getByKey(makeAudioDbKey(storyId, pref));
      if (exact) return exact;

      for (const vk of ["florian", "seraphina", "conrad", "katja"]) {
        if (vk === pref) continue;
        const found = await getByKey(makeAudioDbKey(storyId, vk));
        if (found) return found;
      }
      return await getByKey(storyId);
    } catch (e) {
      return null;
    }
  }

  async function deleteStoryMp3FromDb(storyId) {
    try {
      const db = await openAudioDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(AUDIO_STORE, "readwrite");
        tx.objectStore(AUDIO_STORE).delete(storyId);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) {
      return false;
    }
  }

  async function deleteStoryAudioAllVoices(baseStoryId) {
    try {
      const keys = await listStoredAudioIds();
      const prefix = `${baseStoryId}::`;
      const targets = keys.filter((k) => k === baseStoryId || String(k).startsWith(prefix));
      if (!targets.length) return true;
      const db = await openAudioDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(AUDIO_STORE, "readwrite");
        const store = tx.objectStore(AUDIO_STORE);
        targets.forEach((k) => store.delete(k));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) {
      return false;
    }
  }

  // Sync visual highlights, currentSentIdx & Blindfold stage for any millisecond timestamp!
  function syncVisualsForTimeMs(nowMs, forceSentenceSync = false) {
    if (!activeMp3Timings) return;
    const sents = activeMp3Timings.sentences || [];
    const words = activeMp3Timings.words || [];
    if (!sents.length) return;
    if (!sentenceQueue.length) buildSentenceQueue();

    let sHit = 0;
    for (let i = 0; i < sents.length; i++) {
      if (nowMs >= sents[i].startMs - 30) sHit = i;
      else break;
    }

    if (sHit !== currentSentIdx && sentenceQueue[sHit]) {
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
      onActiveSentenceChanged(sHit);
      highlightSentence(sentenceQueue[sHit].el);
    } else if ((forceSentenceSync || !activeSentEl) && sentenceQueue[sHit]) {
      highlightSentence(sentenceQueue[sHit].el);
    }

    // Binary scan active word
    let lo = 0, hi = words.length - 1, wMatch = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (words[mid].startMs <= nowMs + 25) {
        wMatch = words[mid];
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (wMatch && sentenceQueue[wMatch.sIdx] && sentenceQueue[wMatch.sIdx].words[wMatch.wIdx]) {
      const wEl = sentenceQueue[wMatch.sIdx].words[wMatch.wIdx].el;
      if (wEl && wEl !== activeWordEl) highlightWord(wEl, false, wMatch.wIdx);
    }
  }

  function ensureHtmlAudioEl() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = "metadata";

    audioEl.addEventListener("loadedmetadata", () => {
      if (!usingAttachedMp3 || !audioEl) return;
      const dur = audioEl.duration || 0;
      if (dur > 0) setProgressVisuals(((audioEl.currentTime || 0) / dur) * 100, audioEl.currentTime || 0, dur);
    });

    audioEl.addEventListener("timeupdate", () => {
      if (!usingAttachedMp3 || !audioEl || isScrubbing) return;
      const cur = audioEl.currentTime || 0;
      const dur = audioEl.duration || 0;
      if (dur > 0) setProgressVisuals((cur / dur) * 100, cur, dur);
      const hasTimings = !!(activeMp3Timings && Array.isArray(activeMp3Timings.sentences) && activeMp3Timings.sentences.length);
      if (!hasTimings) {
        const counter = document.getElementById("audioProgressText");
        if (counter) counter.textContent = `🎵 MP3`;
      }
    });

    audioEl.addEventListener("waiting", () => {
      if (!usingAttachedMp3 || !isPlaying) return;
      const counter = document.getElementById("audioProgressText");
      if (counter) counter.textContent = "⏳ جارٍ التحميل...";
    });

    audioEl.addEventListener("error", () => {
      if (!usingAttachedMp3 || !isPlaying) return;
      stopTimers();
      usingAttachedMp3 = false;
      syncMp3BarUI();
      window.LBApp.showToast("⚠️ تعذّر فك تشفير الصوت — تم التبديل لصوت المتصفح تلقائياً.");
      speakSentenceAt(currentSentIdx);
    });

    audioEl.addEventListener("ended", () => {
      if (!usingAttachedMp3) return;
      if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }

      const sents = (activeMp3Timings && Array.isArray(activeMp3Timings.sentences)) ? activeMp3Timings.sentences : null;
      if (loopMode !== 0 && sents && sents[currentSentIdx] && loopCompletedSentIdx !== currentSentIdx) {
        let repeatLast = false;
        if (loopMode === -1) repeatLast = true;
        else {
          loopRepsDone += 1;
          if (loopRepsDone < loopMode) repeatLast = true;
          else {
            loopCompletedSentIdx = currentSentIdx;
            loopRepsDone = 0;
          }
        }
        if (repeatLast) {
          const loopIdx = currentSentIdx;
          inLoopBreath = true;
          if (blindfoldMode) renderBlindfoldStage();
          mp3LoopPauseTimer = setTimeout(() => {
            inLoopBreath = false;
            if (!usingAttachedMp3 || !isPlaying || isPaused || !audioEl) return;
            audioEl.currentTime = Math.max(0, (sents[loopIdx].startMs || 0) / 1000);
            audioEl.play().then(() => {
              startMp3KaraokeLoop();
              if (blindfoldMode) renderBlindfoldStage();
            }).catch(() => {});
          }, 650);
          return;
        }
      }

      if (loopMode !== 0 && !sents) {
        audioEl.currentTime = 0;
        audioEl.play().catch(() => {});
        return;
      }

      clearVisualHighlights();
      isPlaying = false;
      isPaused = false;
      releaseWakeLock();
      currentSentIdx = 0;
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
      lastRenderedProgressText = "";

      if (blindfoldMode) {
        persistBlindfoldPassScore();
        blindfoldPeekReviewList = null;
        blindfoldCompletedSummary = true;
        renderBlindfoldStage();
      } else if (!blindfoldQuizMode) {
        window.LBApp.showToast("انتهى تشغيل الصوت العصبي للقصة 🎧✓");
        showPostListeningPrompt();
      }
      updateDockUI();
    });
    return audioEl;
  }

  function startMp3KaraokeLoop() {
    if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }
    if (!usingAttachedMp3 || !audioEl || !activeMp3Timings) return;
    if (!sentenceQueue.length) buildSentenceQueue();

    const sents = activeMp3Timings.sentences || [];
    if (!sents.length) return;

    function frame() {
      if (!usingAttachedMp3 || !isPlaying || isPaused || !audioEl || !activeMp3Timings) {
        mp3KaraokeRaf = null;
        return;
      }

      const nowMs = (audioEl.currentTime || 0) * 1000;

      // 0. Blindfold Peeked-Only Review Mode: stop at end of current peeked sentence & jump to next peeked!
      if (blindfoldMode && blindfoldPeekReviewList && sents[currentSentIdx] && loopMode === 0) {
        const curB = sents[currentSentIdx];
        if (nowMs >= curB.endMs + 60) {
          audioEl.pause();
          if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }
          blindfoldPeekReviewPos += 1;
          if (blindfoldPeekReviewPos >= blindfoldPeekReviewList.length) {
            blindfoldPeekReviewList = null;
            isPlaying = false;
            isPaused = false;
            releaseWakeLock();
            blindfoldCompletedSummary = true;
            updateDockUI();
            window.LBApp.showToast("🎉 أنهيت مراجعة الجمل المكشوفة بأذنك!");
            return;
          }
          const nextPeekIdx = blindfoldPeekReviewList[blindfoldPeekReviewPos];
          mp3LoopPauseTimer = setTimeout(() => {
            if (!usingAttachedMp3 || !isPlaying || isPaused) return;
            seekNeuralMp3ToSentence(nextPeekIdx, true);
          }, 420);
          return;
        }
      }

      // 1. A-B Sentence Loop Shadowing check
      if (loopMode !== 0 && sents[currentSentIdx] && loopCompletedSentIdx !== currentSentIdx) {
        const curBound = sents[currentSentIdx];
        if (nowMs >= curBound.endMs + 40) {
          let repeatAgain = false;
          if (loopMode === -1) repeatAgain = true;
          else {
            loopRepsDone += 1;
            if (loopRepsDone < loopMode) repeatAgain = true;
            else {
              loopCompletedSentIdx = currentSentIdx;
              loopRepsDone = 0;
            }
          }
          if (repeatAgain) {
            audioEl.pause();
            if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }
            const loopIdx = currentSentIdx;
            inLoopBreath = true;
            if (blindfoldMode) renderBlindfoldStage();
            const counter = document.getElementById("audioProgressText");
            if (counter) counter.textContent = "🗣️ وقفة ترديد...";
            mp3LoopPauseTimer = setTimeout(() => {
              inLoopBreath = false;
              if (!usingAttachedMp3 || !isPlaying || isPaused || !audioEl) return;
              audioEl.currentTime = Math.max(0, (sents[loopIdx].startMs || 0) / 1000);
              audioEl.play().then(() => {
                startMp3KaraokeLoop();
                if (blindfoldMode) renderBlindfoldStage();
              }).catch(() => {});
            }, 650);
            return;
          }
        }
      }

      // 2. Sync active sentence + active word
      syncVisualsForTimeMs(nowMs, false);

      // 3. Smooth 60fps scrubber fill & diffed sentence counter
      if (!isScrubbing && audioEl.duration > 0) {
        setProgressVisuals(((audioEl.currentTime || 0) / audioEl.duration) * 100, audioEl.currentTime || 0, audioEl.duration);
      }

      const counter = document.getElementById("audioProgressText");
      if (counter) {
        const repTag = loopMode === -1 ? " • ∞" : (loopMode > 0 ? ` • ${loopRepsDone + 1}/${loopMode}` : "");
        const nextTxt = `جملة ${Math.min(currentSentIdx + 1, sents.length)}/${sents.length}${repTag}`;
        if (nextTxt !== lastRenderedProgressText) {
          lastRenderedProgressText = nextTxt;
          counter.textContent = nextTxt;
        }
      }

      mp3KaraokeRaf = requestAnimationFrame(frame);
    }

    mp3KaraokeRaf = requestAnimationFrame(frame);
  }

  function fmtSec(s) {
    s = Math.max(0, Math.floor(s || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m < 10 ? "0" : ""}${m}:${r < 10 ? "0" : ""}${r}`;
  }

  function unloadActiveMp3() {
    stopInlineGerman();
    if (clipAudioEl) {
      try { clipAudioEl.pause(); clipAudioEl.removeAttribute("src"); clipAudioEl.dataset.boundUrl = ""; clipAudioEl.load(); } catch (e) {}
    }
    if (audioEl) {
      try { audioEl.pause(); audioEl.removeAttribute("src"); audioEl.load(); } catch (e) {}
    }
    if (activeMp3Url) {
      try { URL.revokeObjectURL(activeMp3Url); } catch (e) {}
      activeMp3Url = null;
    }
    activeMp3Meta = null;
    activeMp3Timings = null;
    activeVoiceKey = "";
    usingAttachedMp3 = false;
    syncMp3BarUI();
  }

  function syncMp3BarUI() {
    const bar = document.getElementById("mp3AttachedBar");
    const nameEl = document.getElementById("mp3AttachedName");
    const switchBtn = document.getElementById("mp3SwitchSourceBtn");
    const voiceSel = document.getElementById("dockNeuralVoiceSelect");
    const srcPill = document.getElementById("dockBrowserVoicePill");
    if (!bar) return;

    const dlNeuralBtn = document.getElementById("mp3DownloadCloudNeuralBtn");
    const delBtn = document.getElementById("mp3DeleteAttachedBtn");
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    const catEntry = (story && window.LBCatalog && window.LBCatalog.getCatalogEntry) ? window.LBCatalog.getCatalogEntry(story.id) : null;
    const catVoices = (catEntry && Array.isArray(catEntry.voices)) ? catEntry.voices : [];

    if (voiceSel) {
      if (story && catVoices.length > 0) {
        voiceSel.style.display = "inline-block";
        const savedKeys = (window.LBCatalog && window.LBCatalog.getLocalVoiceKeys) ? window.LBCatalog.getLocalVoiceKeys(story.id) : new Set();
        const curSelKey = activeVoiceKey || (window.LBStorage.getState().settings || {}).preferredNeuralVoice || catVoices[0].key;
        voiceSel.innerHTML = catVoices.map((v) => {
          const isSaved = savedKeys.has(v.key);
          const tag = isSaved ? "✓" : "☁️";
          return `<option value="${esc(v.key)}" ${v.key === curSelKey ? "selected" : ""}>🎙️ ${esc(v.shortAr || v.labelAr)} ${tag}</option>`;
        }).join("");
      } else {
        voiceSel.style.display = "none";
      }
    }

    if (activeMp3Meta) {
      bar.classList.add("open");
      const hasK = !!(activeMp3Timings && activeMp3Timings.words && activeMp3Timings.words.length);
      if (nameEl) {
        const kb = Math.round((activeMp3Meta.sizeBytes || 0) / 1024);
        nameEl.textContent = hasK
          ? `🎧 ${activeMp3Meta.labelAr || "صوت HD"} (${kb} KB)`
          : `🎵 ${activeMp3Meta.fileName} (${kb} KB)`;
      }
      if (switchBtn) {
        switchBtn.style.display = "inline-flex";
        switchBtn.textContent = usingAttachedMp3 ? "🎙️ صوت المتصفح" : "🎧 صوت HD";
      }
      if (delBtn) delBtn.style.display = "inline-flex";
      if (dlNeuralBtn) dlNeuralBtn.style.display = "none";
      if (srcPill) srcPill.style.display = catVoices.length > 0 ? "none" : "inline-flex";
    } else if (catEntry && catEntry.hasAudio) {
      bar.classList.remove("open");
      if (switchBtn) switchBtn.style.display = "none";
      if (delBtn) delBtn.style.display = "none";
      if (dlNeuralBtn) dlNeuralBtn.style.display = "inline-flex";
      if (srcPill) srcPill.style.display = "none";
    } else {
      bar.classList.remove("open");
      if (dlNeuralBtn) dlNeuralBtn.style.display = "none";
      if (srcPill) srcPill.style.display = catVoices.length > 0 ? "none" : "inline-flex";
    }
  }

  async function refreshAttachedMp3ForCurrentStory(preferredVoiceKey = "") {
    const mySeq = ++audioLoadSeq;
    unloadActiveMp3();
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) return;
    const rec = await loadStoryMp3FromDb(story.id, preferredVoiceKey);
    const curNow = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (mySeq !== audioLoadSeq || !curNow || curNow.id !== story.id) return;
    if (rec && rec.blob) {
      activeMp3Url = URL.createObjectURL(rec.blob);
      activeVoiceKey = rec.voiceKey || "";
      activeMp3Meta = {
        storyId: story.id,
        dbKey: rec.storyId,
        voiceKey: rec.voiceKey || "",
        labelAr: rec.labelAr || "",
        fileName: rec.fileName,
        sizeBytes: rec.sizeBytes,
        voice: rec.voice || ""
      };
      activeMp3Timings = rec.timings || null;
      if (activeMp3Timings && Array.isArray(activeMp3Timings.words) && activeMp3Timings.words.length > 0) {
        usingAttachedMp3 = true;
      }
      const el = ensureHtmlAudioEl();
      el.src = activeMp3Url;
      el.playbackRate = rate;
    }
    syncMp3BarUI();
    if (blindfoldMode) renderBlindfoldStage();
  }

  function openMp3Modal() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) {
      window.LBApp.showToast("افتح قصة أولاً لإدارة صوتها الأوفلاين.");
      return;
    }
    const titleEl = document.getElementById("mp3ModalStoryTitle");
    if (titleEl) titleEl.textContent = `${story.titleDe} — ${story.titleAr}`;
    syncMp3BarUI();
    window.LBUtils.openModal("mp3Modal");
  }

  function closeMp3Modal(fromHistory = false) {
    window.LBUtils.closeModal("mp3Modal", fromHistory);
  }

  /* =========================================================
     INIT & INTERACTION WIRING (Pointer Scrubber, Smart Prev, Popovers, Shortcuts)
     ========================================================= */
  function init() {
    loadSettings();
    refreshVoices();
    if ("speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
      setTimeout(refreshVoices, 600);
      setTimeout(refreshVoices, 1800);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && isPlaying && !isPaused) requestWakeLock();
      else if (document.visibilityState === "hidden") releaseWakeLock();
    });

    document.getElementById("audioPlayPauseBtn").addEventListener("click", togglePlayPause);

    // Precision Touch-Draggable Scrubber (#audioProgressHitArea)
    const scrubArea = document.getElementById("audioProgressTrack");
    if (scrubArea) {
      const ratioFromEvent = (ev) => {
        const rect = scrubArea.getBoundingClientRect();
        if (!rect.width) return 0;
        const clientX = ev.touches && ev.touches[0] ? ev.touches[0].clientX : ev.clientX;
        const isRtl = getComputedStyle(scrubArea).direction === "rtl";
        const raw = isRtl ? (rect.right - clientX) / rect.width : (clientX - rect.left) / rect.width;
        return Math.max(0, Math.min(1, raw));
      };

      const applyScrubRatio = (ratio, commit) => {
        if (usingAttachedMp3 && audioEl && audioEl.duration > 0) {
          const targetSec = ratio * audioEl.duration;
          setProgressVisuals(ratio * 100, targetSec, audioEl.duration);
          if (commit) {
            stopTimers();
            audioEl.currentTime = targetSec;
            loopRepsDone = 0;
            loopCompletedSentIdx = -1;
            syncVisualsForTimeMs(targetSec * 1000, true);
            if (isPlaying && !isPaused) startMp3KaraokeLoop();
          }
        } else if (sentenceQueue.length) {
          const idx = Math.min(sentenceQueue.length - 1, Math.floor(ratio * sentenceQueue.length));
          setProgressVisuals(ratio * 100, null, null);
          if (commit) jumpToSentenceIndex(idx, isPlaying && !isPaused);
        }
      };

      scrubArea.addEventListener("pointerdown", (e) => {
        isScrubbing = true;
        scrubArea.classList.add("is-scrubbing");
        try { scrubArea.setPointerCapture(e.pointerId); } catch (err) {}
        applyScrubRatio(ratioFromEvent(e), false);
      });
      scrubArea.addEventListener("pointermove", (e) => {
        if (!isScrubbing) return;
        applyScrubRatio(ratioFromEvent(e), false);
      });
      const endScrub = (e) => {
        if (!isScrubbing) return;
        isScrubbing = false;
        scrubArea.classList.remove("is-scrubbing");
        applyScrubRatio(ratioFromEvent(e), true);
      };
      scrubArea.addEventListener("pointerup", endScrub);
      scrubArea.addEventListener("pointercancel", endScrub);
    }

    // Smart Prev Button: if >1.2s into current sentence -> restart current sentence; else jump to previous!
    document.getElementById("audioPrevBtn").addEventListener("click", () => {
      if (!sentenceQueue.length) buildSentenceQueue();
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
      if (usingAttachedMp3 && audioEl) {
        if (activeMp3Timings && Array.isArray(activeMp3Timings.sentences) && activeMp3Timings.sentences[currentSentIdx]) {
          const curStartMs = activeMp3Timings.sentences[currentSentIdx].startMs || 0;
          const nowMs = (audioEl.currentTime || 0) * 1000;
          const target = (nowMs - curStartMs > 1250) ? currentSentIdx : Math.max(0, currentSentIdx - 1);
          seekNeuralMp3ToSentence(target, isPlaying && !isPaused);
          return;
        }
        audioEl.currentTime = Math.max(0, (audioEl.currentTime || 0) - 5);
        return;
      }
      speakSentenceAt(Math.max(0, currentSentIdx - 1));
    });

    document.getElementById("audioNextBtn").addEventListener("click", () => {
      if (!sentenceQueue.length) buildSentenceQueue();
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
      if (usingAttachedMp3 && audioEl) {
        if (activeMp3Timings && seekNeuralMp3ToSentence(Math.min(sentenceQueue.length - 1, currentSentIdx + 1), isPlaying && !isPaused)) return;
        audioEl.currentTime = Math.min(audioEl.duration || 9999, (audioEl.currentTime || 0) + 5);
        return;
      }
      speakSentenceAt(Math.min(sentenceQueue.length - 1, currentSentIdx + 1));
    });

    document.getElementById("audioSpeedBtn").addEventListener("click", cycleSpeed);
    document.getElementById("audioRepeatBtn").addEventListener("click", () => {
      const cycle = [0, 3, 5, -1];
      const nextPos = (cycle.indexOf(loopMode) + 1) % cycle.length;
      loopMode = cycle[nextPos];
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
      updateDockUI();
      const labels = {
        0: "تم إيقاف تكرار الجملة (A-B Loop)",
        3: "🔁 تكرار الجملة الحالية 3 مرات للترديد (Shadowing 3×)",
        5: "🔁 تكرار الجملة الحالية 5 مرات لإتقان النطق (Shadowing 5×)",
        "-1": "🔁 تكرار لانهائي للجملة الحالية (∞ Shadowing)"
      };
      window.LBApp.showToast(labels[String(loopMode)]);
    });
    document.getElementById("audioCloseBtn").addEventListener("click", closeDock);

    // Blindfold Listening Triggers (Toolbar + Audio Dock)
    const tbBlindBtn = document.getElementById("toggleBlindfoldBtn");
    if (tbBlindBtn) tbBlindBtn.addEventListener("click", toggleBlindfoldMode);
    const dockBlindBtn = document.getElementById("dockBlindfoldBtn");
    if (dockBlindBtn) dockBlindBtn.addEventListener("click", toggleBlindfoldMode);

    // Settings Popover (Mutually Exclusive with Mirror Popover!)
    const optBtn = document.getElementById("audioOptBtn");
    const optPop = document.getElementById("audioSettingsPopover");
    if (optBtn && optPop) {
      optBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeAllPopovers("audioSettingsPopover");
        refreshVoices();
        optPop.classList.toggle("open");
      });
      document.addEventListener("click", (e) => {
        if (optPop.classList.contains("open") && !optPop.contains(e.target) && !optBtn.contains(e.target)) {
          optPop.classList.remove("open");
        }
      });
    }

    document.getElementById("audioVoiceSelect").addEventListener("change", (e) => {
      selectedVoiceURI = e.target.value;
      saveSettings();
      if (!usingAttachedMp3 && isPlaying && !isPaused) speakSentenceAt(currentSentIdx);
    });
    document.getElementById("audioSpeedRange").addEventListener("input", (e) => setSpeed(parseFloat(e.target.value)));
    document.getElementById("audioAutoScrollCb").addEventListener("change", (e) => {
      autoScroll = e.target.checked;
      saveSettings();
    });

    document.getElementById("toggleAudioReaderBtn").addEventListener("click", toggleDock);

    // Mirror Popover (Mutually Exclusive!)
    const dockMirrorBtn = document.getElementById("audioMirrorBtn");
    const dockMirrorPop = document.getElementById("audioMirrorPopover");
    if (dockMirrorBtn && dockMirrorPop) {
      dockMirrorBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeAllPopovers("audioMirrorPopover");
        const opening = !dockMirrorPop.classList.contains("open");
        dockMirrorPop.classList.toggle("open", opening);
        if (opening) {
          if (!sentenceQueue.length) buildSentenceQueue();
          const curSent = sentenceQueue[currentSentIdx] ? sentenceQueue[currentSentIdx].text : "";
          const bar = document.getElementById("dockVoiceMirrorBar");
          if (bar && window.LBLabs && curSent) window.LBLabs.wireVoiceMirrorBar(bar, curSent);
        } else if (window.LBLabs) {
          window.LBLabs.cleanupMirrorRecording();
        }
      });
      document.addEventListener("click", (e) => {
        if (dockMirrorPop.classList.contains("open") && !dockMirrorPop.contains(e.target) && !dockMirrorBtn.contains(e.target)) {
          dockMirrorPop.classList.remove("open");
          if (window.LBLabs) window.LBLabs.cleanupMirrorRecording();
        }
      });
    }

    // Local MP3 Attach Modal
    const openMp3Btn = document.getElementById("audioMp3Btn");
    if (openMp3Btn) {
      openMp3Btn.addEventListener("click", () => {
        closeAllPopovers();
        openMp3Modal();
      });
    }
    const tbMp3Btn = document.getElementById("toolbarMp3Btn");
    if (tbMp3Btn) tbMp3Btn.addEventListener("click", openMp3Modal);

    if (window.LBUtils) {
      window.LBUtils.wireModal("mp3Modal", { closeBtnId: "closeMp3ModalBtn", onClose: closeMp3Modal });
    }
    const attachBtn = document.getElementById("mp3AttachFileBtn");
    const attachInput = document.getElementById("mp3AttachFileInput");
    if (attachBtn && attachInput) {
      attachBtn.addEventListener("click", () => attachInput.click());
      attachInput.addEventListener("change", async (e) => {
        const f = e.target.files[0];
        const story = window.LBReader.getCurrentStory();
        if (!f || !story) return;
        try {
          await saveStoryMp3ToDb(story.id, f, f.name);
          await refreshAttachedMp3ForCurrentStory();
          usingAttachedMp3 = true;
          syncMp3BarUI();
          closeMp3Modal(false);
          openDock(false);
          togglePlayPause();
          window.LBApp.showToast(`تم إرفاق «${f.name}» وحفظه أوفلاين للقصة 🎵✓`);
        } catch (err) {
          window.LBApp.showToast("تعذّر حفظ ملف الصوت: " + err.message);
        }
        attachInput.value = "";
      });
    }

    const switchSrcBtn = document.getElementById("mp3SwitchSourceBtn");
    if (switchSrcBtn) {
      switchSrcBtn.addEventListener("click", () => {
        if (!activeMp3Meta) return;
        stopPlayback(false);
        usingAttachedMp3 = !usingAttachedMp3;
        syncMp3BarUI();
        updateDockUI();
        window.LBApp.showToast(usingAttachedMp3 ? "تم التبديل إلى الصوت البشري HD 🎧" : "تم التبديل إلى صوت المتصفح 🎙️");
      });
    }

    const dlNeuralBtn = document.getElementById("mp3DownloadCloudNeuralBtn");
    if (dlNeuralBtn) {
      dlNeuralBtn.addEventListener("click", async () => {
        const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
        if (!story || !window.LBCatalog) return;
        dlNeuralBtn.disabled = true;
        dlNeuralBtn.textContent = "⏳ جارٍ التحميل...";
        const prefVk = (document.getElementById("dockNeuralVoiceSelect")?.value) || (window.LBStorage.getState().settings || {}).preferredNeuralVoice || "florian";
        await window.LBCatalog.downloadNeuralAudioForStoryId(story.id, prefVk);
        dlNeuralBtn.disabled = false;
        dlNeuralBtn.textContent = "⬇️ تحميل صوت HD";
      });
    }

    const voiceSel = document.getElementById("dockNeuralVoiceSelect");
    if (voiceSel) {
      voiceSel.addEventListener("change", async () => {
        const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
        const chosenKey = voiceSel.value;
        if (!story || !chosenKey) return;
        window.LBStorage.updateSettings({ preferredNeuralVoice: chosenKey });
        const wasPlaying = isPlaying && !isPaused;
        const resumeSentIdx = currentSentIdx;
        stopPlayback(false);

        const existingRec = await loadStoryMp3FromDb(story.id, chosenKey);
        if (existingRec && existingRec.voiceKey === chosenKey) {
          await refreshAttachedMp3ForCurrentStory(chosenKey);
          usingAttachedMp3 = true;
          syncMp3BarUI();
          window.LBApp.showToast(`🎙️ تم التبديل إلى ${existingRec.labelAr || chosenKey}`);
          if (wasPlaying) {
            if (!seekNeuralMp3ToSentence(resumeSentIdx, true)) togglePlayPause();
          }
        } else if (window.LBCatalog && window.LBCatalog.downloadNeuralAudioForStoryId) {
          voiceSel.disabled = true;
          const ok = await window.LBCatalog.downloadNeuralAudioForStoryId(story.id, chosenKey);
          voiceSel.disabled = false;
          if (ok) {
            await refreshAttachedMp3ForCurrentStory(chosenKey);
            usingAttachedMp3 = true;
            syncMp3BarUI();
            if (wasPlaying) {
              if (!seekNeuralMp3ToSentence(resumeSentIdx, true)) togglePlayPause();
            }
          }
        }
      });
    }

    const delMp3Btn = document.getElementById("mp3DeleteAttachedBtn");
    if (delMp3Btn) {
      delMp3Btn.addEventListener("click", async () => {
        const story = window.LBReader.getCurrentStory();
        if (!story) return;
        const targetKey = (activeMp3Meta && activeMp3Meta.dbKey) || story.id;
        stopPlayback(true);
        await deleteStoryMp3FromDb(targetKey);
        if (window.LBCatalog && window.LBCatalog.refreshLocalAudioPresence) {
          await window.LBCatalog.refreshLocalAudioPresence();
        }
        await refreshAttachedMp3ForCurrentStory();
        window.LBApp.showToast("تم حذف هذا الصوت من ذاكرة الجهاز.");
      });
    }

    // Ergonomic Desktop Keyboard Shortcuts when Reader Audio Dock is open!
    document.addEventListener("keydown", (e) => {
      if (!isOpen) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
      if (e.key === "Escape") { closeAllPopovers(); return; }
      if (e.code === "Space") { e.preventDefault(); togglePlayPause(); }
      else if (e.key === "r" || e.key === "R") { e.preventDefault(); replayCurrentSentence(); }
      else if (e.key === "b" || e.key === "B") { e.preventDefault(); toggleBlindfoldMode(); }
      else if ((e.key === "p" || e.key === "P") && blindfoldMode) {
        e.preventDefault();
        blindfoldPeekedCurrent = !blindfoldPeekedCurrent;
        if (blindfoldPeekedCurrent) blindfoldPeekedSet.add(currentSentIdx);
        renderBlindfoldStage();
      }
    });
  }

  /* =========================================================
     HYBRID HD NEURAL CLIP + INLINE GERMAN SPEAKER (V14.5)
     - Automatically plays the studio-pure Florian/Seraphina HD MP3 clip (exact millisecond slice!)
       inside Dictation, Shadowing Mirror, Sentence Inspector & Back-Translation whenever available!
     - Uses a dedicated secondary `clipAudioEl` so main reader playback position is NEVER disturbed!
     - Falls back smoothly to Web Speech TTS for AI examples or stories without downloaded HD audio.
     ========================================================= */
  let inlineSessionId = 0;
  let inlinePlaying = false;
  let inlineRaf = null;
  let inlineTimer = null;
  let inlineOnEndCb = null;
  let clipAudioEl = null;

  function normClipText(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[^a-zäöüßéèêàáâîïôû0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function findHdClipForGermanText(rawText) {
    if (!activeMp3Url || !activeMp3Timings || !Array.isArray(activeMp3Timings.sentences) || !activeMp3Timings.sentences.length) {
      return null;
    }
    if (!sentenceQueue.length) buildSentenceQueue();
    if (!sentenceQueue.length) return null;

    const target = normClipText(rawText);
    if (!target) return null;

    let hitIdx = -1;
    for (let i = 0; i < sentenceQueue.length; i++) {
      if (normClipText(sentenceQueue[i].text) === target) {
        hitIdx = i;
        break;
      }
    }
    // High-confidence fuzzy match in case of minor punctuation/whitespace difference
    if (hitIdx < 0 && target.length >= 16) {
      for (let i = 0; i < sentenceQueue.length; i++) {
        const cand = normClipText(sentenceQueue[i].text);
        if (!cand) continue;
        const ratio = Math.min(cand.length, target.length) / Math.max(cand.length, target.length);
        if (ratio >= 0.88 && (cand.includes(target) || target.includes(cand))) {
          hitIdx = i;
          break;
        }
      }
    }
    if (hitIdx < 0 || !activeMp3Timings.sentences[hitIdx]) return null;

    const sBound = activeMp3Timings.sentences[hitIdx];
    const sWords = Array.isArray(activeMp3Timings.words)
      ? activeMp3Timings.words.filter((w) => w.sIdx === hitIdx)
      : [];
    return { sIdx: hitIdx, startMs: Number(sBound.startMs || 0), endMs: Number(sBound.endMs || 0), words: sWords };
  }

  function ensureClipAudioEl() {
    if (!clipAudioEl) {
      clipAudioEl = new Audio();
      clipAudioEl.preload = "auto";
    }
    return clipAudioEl;
  }

  function stopInlineGerman() {
    inlineSessionId++;
    inlinePlaying = false;
    if (inlineRaf) { cancelAnimationFrame(inlineRaf); inlineRaf = null; }
    if (inlineTimer) { clearTimeout(inlineTimer); inlineTimer = null; }
    if (clipAudioEl) {
      try { clipAudioEl.pause(); } catch (e) {}
    }
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    if (inlineOnEndCb) {
      const cb = inlineOnEndCb;
      inlineOnEndCb = null;
      try { cb(); } catch (e) {}
    }
  }

  function speakInlineViaWebSpeech(cleanText, opts, myId) {
    if (!("speechSynthesis" in window)) {
      if (myId === inlineSessionId) {
        inlinePlaying = false;
        const cb = inlineOnEndCb;
        inlineOnEndCb = null;
        if (cb) try { cb(); } catch (e) {}
      }
      return;
    }

    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = "de-DE";
    utter.rate = typeof opts.rate === "number" ? opts.rate : rate;
    const voice = getActiveVoice();
    if (voice) utter.voice = voice;

    const wordEls = Array.isArray(opts.wordEls) ? opts.wordEls : [];
    const tokens = Array.isArray(opts.tokens) && opts.tokens.length
      ? opts.tokens
      : wordEls.map((el) => ({
          text: (el.textContent || "").trim(),
          start: Number(el.dataset.chStart || 0),
          end: Number(el.dataset.chEnd || 0)
        }));
    const onWord = typeof opts.onWord === "function"
      ? opts.onWord
      : (typeof opts.onWordEl === "function" ? (idx) => { if (wordEls[idx]) opts.onWordEl(wordEls[idx]); } : null);

    let startedAt = 0;
    let hasBoundary = false;

    const timeline = [];
    let totalW = 0;
    if (tokens.length && onWord) {
      const weights = tokens.map((t) => estimateWordWeight(t.text || "", ""));
      totalW = weights.reduce((a, b) => a + b, 0) || 1;
      let acc = 0;
      tokens.forEach((t, i) => {
        timeline.push({ idx: i, frac: acc / totalW });
        acc += weights[i];
      });
    }

    function runFallback() {
      if (myId !== inlineSessionId || hasBoundary || !timeline.length) return;
      const estMs = Math.max(450, (totalW * msPerWeightUnit) / Math.max(0.45, utter.rate));
      function tick() {
        if (myId !== inlineSessionId || !inlinePlaying || hasBoundary) return;
        const frac = Math.min(0.995, (performance.now() - startedAt) / estMs);
        let pick = 0;
        for (let i = 0; i < timeline.length; i++) {
          if (timeline[i].frac <= frac) pick = timeline[i].idx;
          else break;
        }
        onWord(pick);
        inlineRaf = requestAnimationFrame(tick);
      }
      inlineRaf = requestAnimationFrame(tick);
    }

    utter.onstart = () => {
      if (myId !== inlineSessionId) return;
      startedAt = performance.now();
      if (typeof opts.onStart === "function") try { opts.onStart(); } catch (e) {}
      if (onWord && tokens.length) onWord(0);
      inlineTimer = setTimeout(() => {
        if (!hasBoundary && myId === inlineSessionId && inlinePlaying) runFallback();
      }, 170);
    };

    utter.onboundary = (e) => {
      if (myId !== inlineSessionId || !inlinePlaying || !onWord || !tokens.length) return;
      if (e.name && e.name !== "word") return;
      hasBoundary = true;
      if (inlineRaf) { cancelAnimationFrame(inlineRaf); inlineRaf = null; }
      const ci = e.charIndex;
      let hitIdx = 0;
      for (let i = 0; i < tokens.length; i++) {
        if (ci >= tokens[i].start && ci <= tokens[i].end) { hitIdx = i; break; }
        if (tokens[i].start <= ci) hitIdx = i;
      }
      onWord(hitIdx);
    };

    const finish = () => {
      if (myId !== inlineSessionId) return;
      inlinePlaying = false;
      if (inlineRaf) { cancelAnimationFrame(inlineRaf); inlineRaf = null; }
      if (inlineTimer) { clearTimeout(inlineTimer); inlineTimer = null; }
      if (inlineOnEndCb) {
        const cb = inlineOnEndCb;
        inlineOnEndCb = null;
        try { cb(); } catch (e) {}
      }
    };

    utter.onend = finish;
    utter.onerror = finish;
    try { window.speechSynthesis.speak(utter); } catch (e) { finish(); }
  }

  function speakInlineGerman(text, opts = {}) {
    if (!text) return false;
    if (isPlaying) stopPlayback(false);
    stopInlineGerman();

    const myId = ++inlineSessionId;
    inlinePlaying = true;
    inlineOnEndCb = opts.onEnd || null;

    const cleanText = String(text).replace(/\s+/g, " ").trim();
    const hdClip = (opts.forceDeviceTts !== true) ? findHdClipForGermanText(cleanText) : null;

    // PATH 1: Studio-Pure Florian/Seraphina HD MP3 Exact Sentence Slice!
    if (hdClip && activeMp3Url) {
      const cel = ensureClipAudioEl();
      const targetRate = Math.max(0.5, Math.min(1.5, typeof opts.rate === "number" ? opts.rate : rate));
      const startSec = Math.max(0, (hdClip.startMs - 25) / 1000);
      const endMsLimit = hdClip.endMs + 95;
      const wordEls = Array.isArray(opts.wordEls) ? opts.wordEls : [];
      const onWord = typeof opts.onWord === "function"
        ? opts.onWord
        : (typeof opts.onWordEl === "function" ? (idx) => { if (wordEls[idx]) opts.onWordEl(wordEls[idx]); } : null);
      const clipWords = hdClip.words || [];

      const finishHdClip = () => {
        if (myId !== inlineSessionId) return;
        inlinePlaying = false;
        if (inlineRaf) { cancelAnimationFrame(inlineRaf); inlineRaf = null; }
        try { cel.pause(); } catch (e) {}
        if (inlineOnEndCb) {
          const cb = inlineOnEndCb;
          inlineOnEndCb = null;
          try { cb(); } catch (e) {}
        }
      };

      const startSlicePlayback = () => {
        if (myId !== inlineSessionId || !inlinePlaying) return;
        try {
          cel.playbackRate = targetRate;
          cel.currentTime = startSec;
        } catch (e) {}
        cel.play().then(() => {
          if (myId === inlineSessionId && inlinePlaying && typeof opts.onStart === "function") {
            try { opts.onStart(); } catch (e) {}
          }
          if (myId !== inlineSessionId || !inlinePlaying) {
            try { cel.pause(); } catch (e) {}
            return;
          }
          let lastW = -1;
          const step = () => {
            if (myId !== inlineSessionId || !inlinePlaying) return;
            const nowMs = (cel.currentTime || 0) * 1000;
            if (onWord && clipWords.length) {
              let hitW = 0;
              for (let i = 0; i < clipWords.length; i++) {
                if (nowMs >= clipWords[i].startMs - 20) hitW = clipWords[i].wIdx;
                else break;
              }
              if (hitW !== lastW) {
                lastW = hitW;
                onWord(hitW);
              }
            }
            if (cel.ended || nowMs >= endMsLimit) {
              finishHdClip();
              return;
            }
            inlineRaf = requestAnimationFrame(step);
          };
          inlineRaf = requestAnimationFrame(step);
        }).catch(() => {
          if (myId === inlineSessionId && inlinePlaying) {
            speakInlineViaWebSpeech(cleanText, opts, myId);
          }
        });
      };

      if (cel.dataset.boundUrl !== activeMp3Url) {
        cel.dataset.boundUrl = activeMp3Url;
        cel.src = activeMp3Url;
        cel.load();
      }
      if (cel.readyState >= 1) {
        startSlicePlayback();
      } else {
        const onReady = () => {
          cel.removeEventListener("loadedmetadata", onReady);
          startSlicePlayback();
        };
        cel.addEventListener("loadedmetadata", onReady);
      }
      return true;
    }

    // PATH 2: Seamless Web Speech Fallback (AI examples or stories without downloaded HD MP3)
    speakInlineViaWebSpeech(cleanText, opts, myId);
    return false;
  }

  return {
    init,
    openMp3Modal,
    closeMp3Modal,
    saveStoryAudioBundle: saveStoryMp3ToDb,
    listStoredAudioIds,
    deleteStoryAudioAllVoices,
    refreshBarUI: syncMp3BarUI,
    refreshForStory: refreshAttachedMp3ForCurrentStory,
    hasActiveTimings: () => !!(activeMp3Timings && activeMp3Timings.words && activeMp3Timings.words.length),
    speakInlineGerman,
    stopInlineGerman,
    hasHdClipForText: (txt) => !!findHdClipForGermanText(txt),
    isUsingHdAudio: () => !!(activeMp3Url && activeMp3Meta),
    isInlinePlaying: () => inlinePlaying,
    openDock,
    closeDock,
    toggleDock,
    togglePlayPause,
    stopPlayback,
    replayCurrentSentence,
    setBlindfoldMode,
    toggleBlindfoldMode,
    isBlindfoldMode: () => blindfoldMode,
    isBlindfoldQuizMode: () => blindfoldQuizMode,
    enterBlindfoldQuizMode,
    exitBlindfoldQuizMode,
    startFromParagraph,
    startFromSentence,
    onStoryChanged,
    onLeaveReader,
    isOpen: () => isOpen,
    isPlaying: () => isPlaying
  };
})();
