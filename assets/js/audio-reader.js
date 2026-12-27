/* LeseBrücke V4.4 Interactive German Read-Aloud Engine
   - Reads strictly German text (zero Arabic) with smart natural German voice ranking + user voice selector
   - Word-by-word karaoke highlighting using Hybrid Sync:
       1) Exact native SpeechSynthesis `onboundary` word tracking when supported
       2) Self-calibrating syllable/punctuation-weighted tracker on Android browsers where `onboundary` is absent
   - Speed control (0.5x - 1.5x), sentence prev/next, loop sentence (shadowing), auto-scroll, & jump-from-paragraph */
window.LBAudioReader = (function () {
  const SPEED_PRESETS = [0.65, 0.75, 0.85, 0.95, 1.0, 1.15, 1.3];

  let isOpen = false;
  let isPlaying = false;
  let isPaused = false;
  let loopMode = 0; // 0 = off, 3 = 3x Shadowing, 5 = 5x Shadowing, -1 = ∞
  let loopRepsDone = 0;
  let loopCompletedSentIdx = -1; // Prevents re-triggering A-B loop during inter-sentence silence!
  let lastRenderedProgressText = "";
  let mp3KaraokeRaf = null;
  let mp3LoopPauseTimer = null;
  let activeMp3Timings = null; // { sentences: [{idx,startMs,endMs}], words: [{sIdx,wIdx,startMs,endMs}] }
  let currentSentIdx = 0;
  let sentenceQueue = []; // [{ el, pIdx, sIdx, text, words: [{el, start, end, weight}] }]
  let germanVoices = [];
  let selectedVoiceURI = "";
  let rate = 0.9;
  let autoScroll = true;

  let playSessionId = 0;
  let currentUtter = null;
  let rafId = null;
  let fallbackTimer = null;
  let activeWordEl = null;
  let activeSentEl = null;
  let msPerWeightUnit = 58; // Self-calibrates automatically from real German speech rate!
  let keepAliveTimer = null;

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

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

  // Score German voices so the most natural/clear voice wins automatically
  function scoreGermanVoice(v) {
    const lang = (v.lang || "").toLowerCase().replace("_", "-");
    const name = (v.name || "").toLowerCase();
    let score = 0;

    if (lang === "de-de") score += 40;
    else if (lang.startsWith("de")) score += 20;
    else return -1;

    if (name.includes("natural") || name.includes("neural") || name.includes("online")) score += 60;
    if (name.includes("google") && name.includes("deutsch")) score += 50;
    if (name.includes("katja") || name.includes("conrad") || name.includes("amala") || name.includes("anna") || name.includes("helena") || name.includes("florian")) score += 42;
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

  // Phonetic speaking weight for a German word + trailing punctuation pause
  function estimateWordWeight(wordText, trailingText) {
    const w = String(wordText || "").trim();
    const vowels = (w.match(/[aeiouäöüy]+/gi) || []).length;
    let weight = Math.max(2.2, vowels * 2.1 + w.length * 0.42);
    if (/[,;:]/.test(trailingText)) weight += 2.6;
    if (/[—–]/.test(trailingText)) weight += 2.4;
    if (/[.!?]/.test(trailingText)) weight += 3.2;
    return weight;
  }

  // Extract strictly German sentences & word DOM elements from #readerTextContainer
  function buildSentenceQueue() {
    const container = document.getElementById("readerTextContainer");
    if (!container) {
      sentenceQueue = [];
      return;
    }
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
        if (node.classList.contains("sent-syntax-dot")) return; // Never read ✦ marker!

        if (node.classList.contains("w-tok") || node.classList.contains("target-word")) {
          // V8.0 Fix: Read original German word even when Active Cloze hides it as "_____"!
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

      // Compute phonetic weights using trailing punctuation between words
      let totalWeight = 0;
      for (let i = 0; i < words.length; i++) {
        const nextStart = i + 1 < words.length ? words[i + 1].start : text.length;
        const trailing = text.slice(words[i].end, nextStart);
        words[i].weight = estimateWordWeight(words[i].text, trailing);
        totalWeight += words[i].weight;
      }

      queue.push({
        el: sentEl,
        pIdx: Number(sentEl.dataset.p || 0),
        sIdx: Number(sentEl.dataset.s || 0),
        text: text,
        words,
        totalWeight: Math.max(1, totalWeight)
      });
    });

    sentenceQueue = queue;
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

  function highlightWord(wordEl, forceScroll = false) {
    if (!wordEl || wordEl === activeWordEl) return;
    if (activeWordEl) activeWordEl.classList.remove("reading-word");
    activeWordEl = wordEl;
    activeWordEl.classList.add("reading-word");

    if (autoScroll) {
      const r = wordEl.getBoundingClientRect();
      const vh = window.innerHeight || 700;
      if (forceScroll || r.top < 95 || r.bottom > vh - 145) {
        try {
          wordEl.scrollIntoView({ behavior: "smooth", block: "center" });
        } catch (e) {}
      }
    }
  }

  function highlightSentence(sentEl) {
    if (activeSentEl && activeSentEl !== sentEl) {
      activeSentEl.classList.remove("reading-sent");
    }
    activeSentEl = sentEl;
    if (activeSentEl) activeSentEl.classList.add("reading-sent");
  }

  function stopTimers() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
    if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }
    if (mp3LoopPauseTimer) { clearTimeout(mp3LoopPauseTimer); mp3LoopPauseTimer = null; }
  }

  function updateDockUI() {
    const dock = document.getElementById("audioPlayerDock");
    if (!dock) return;
    dock.classList.toggle("open", isOpen);
    document.body.classList.toggle("audio-dock-open", isOpen);

    const playBtn = document.getElementById("audioPlayPauseBtn");
    if (playBtn) {
      const activePlay = isPlaying && !isPaused;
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
    if (counter) counter.textContent = total ? `الجملة ${shownIdx} / ${total}` : "جاهز للقراءة";

    const fill = document.getElementById("audioProgressFill");
    if (fill) {
      const pct = total ? Math.round((shownIdx / total) * 100) : 0;
      fill.style.width = `${pct}%`;
    }

    // Highlight toolbar toggle button
    const tbBtn = document.getElementById("toggleAudioReaderBtn");
    if (tbBtn) tbBtn.classList.toggle("active-audio", isOpen);
    const dotBtn = document.getElementById("dotAudioReaderBtn");
    if (dotBtn) dotBtn.classList.toggle("active-audio", isOpen);
  }

  function findWordByCharIndex(words, charIndex) {
    if (!words.length) return null;
    for (let i = 0; i < words.length; i++) {
      if (charIndex >= words[i].start && charIndex <= words[i].end) return words[i];
    }
    // Nearest upcoming/preceding word if charIndex lands on whitespace/quote
    for (let i = 0; i < words.length; i++) {
      if (words[i].start >= charIndex) return words[i];
    }
    return words[words.length - 1];
  }

  function speakSentenceAt(idx) {
    if (!("speechSynthesis" in window)) {
      window.LBApp.showToast("المتصفح الحالي لا يدعم محرك القراءة الصوتية.");
      return;
    }

    if (!sentenceQueue.length) buildSentenceQueue();
    if (!sentenceQueue.length) return;

    if (idx < 0) idx = 0;
    if (idx >= sentenceQueue.length) {
      // Finished entire story cleanly!
      stopPlayback(false);
      currentSentIdx = 0;
      updateDockUI();
      window.LBApp.showToast("انتهت القراءة الصوتية للقصة بنجاح 🎧✓");
      return;
    }

    currentSentIdx = idx;
    if (idx === 0) window.LBStorage.recordSkillActivity("audioPlays", 1);
    const item = sentenceQueue[idx];
    const mySession = ++playSessionId;

    stopTimers();
    try { window.speechSynthesis.cancel(); } catch (e) {}

    isPlaying = true;
    isPaused = false;
    highlightSentence(item.el);
    if (item.words.length) highlightWord(item.words[0].el, true);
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

    // Build cumulative weight timeline for smooth Android fallback tracking
    const timeline = [];
    let acc = 0;
    for (let i = 0; i < item.words.length; i++) {
      timeline.push({ el: item.words[i].el, frac: acc / item.totalWeight });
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
        if (picked && picked.el) highlightWord(picked.el, false);
        rafId = requestAnimationFrame(tick);
      }
      rafId = requestAnimationFrame(tick);
    }

    utter.onstart = () => {
      if (mySession !== playSessionId) return;
      startedAt = performance.now();
      if (item.words.length) highlightWord(item.words[0].el, true);
      // Give native `onboundary` 180ms to announce itself; otherwise engage adaptive Android word tracker!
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
      if (hit && hit.el) highlightWord(hit.el, false);
    };

    utter.onend = () => {
      if (mySession !== playSessionId) return;
      stopTimers();

      // Self-calibrate timing model from actual German TTS duration (keeps Android fallback razor-sharp!)
      if (startedAt > 0 && item.totalWeight > 5) {
        const actualMs = performance.now() - startedAt;
        const observedUnit = (actualMs * rate) / item.totalWeight;
        if (observedUnit >= 22 && observedUnit <= 130) {
          msPerWeightUnit = msPerWeightUnit * 0.65 + observedUnit * 0.35;
        }
      }

      if (!isPlaying || isPaused) return;
      let shouldRepeat = false;
      if (loopMode === -1) {
        shouldRepeat = true;
      } else if (loopMode > 0) {
        loopRepsDone += 1;
        if (loopRepsDone < loopMode) shouldRepeat = true;
        else loopRepsDone = 0;
      }
      const nextIdx = shouldRepeat ? currentSentIdx : currentSentIdx + 1;
      fallbackTimer = setTimeout(() => {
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

    // Chrome Desktop long-utterance watchdog bug workaround
    keepAliveTimer = setInterval(() => {
      if (window.speechSynthesis && window.speechSynthesis.speaking && !isPaused) {
        try { window.speechSynthesis.resume(); } catch (e) {}
      }
    }, 9000);

    try {
      window.speechSynthesis.speak(utter);
    } catch (e) {
      isPlaying = false;
      updateDockUI();
    }
  }

  function stopPlayback(resetIndex = false) {
    playSessionId++;
    stopTimers();
    isPlaying = false;
    isPaused = false;
    currentUtter = null;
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

  function togglePlayPause() {
    if (usingAttachedMp3 && audioEl && activeMp3Url) {
      if (isPlaying && !isPaused) {
        audioEl.pause();
        isPaused = true;
        updateDockUI();
      } else {
        isOpen = true;
        audioEl.playbackRate = rate;
        if (!sentenceQueue.length) buildSentenceQueue();
        audioEl.play().then(() => {
          isPlaying = true;
          isPaused = false;
          startMp3KaraokeLoop();
          updateDockUI();
        }).catch(() => window.LBApp.showToast("تعذّر تشغيل ملف الـ MP3."));
      }
      return;
    }

    if (!sentenceQueue.length) buildSentenceQueue();
    if (!sentenceQueue.length) {
      window.LBApp.showToast("افتح قصة أولاً لبدء القراءة التفاعلية.");
      return;
    }

    if (isPlaying && !isPaused) {
      // Pause cleanly (re-speaking the current sentence on resume is 100% reliable on Android where speechSynthesis.pause() is buggy!)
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

  function openDock(startAutoPlay = false) {
    isOpen = true;
    buildSentenceQueue();
    refreshVoices();
    updateDockUI();
    if (startAutoPlay && !isPlaying) {
      if (usingAttachedMp3 && activeMp3Url) togglePlayPause();
      else speakSentenceAt(currentSentIdx);
    }
  }

  function closeDock() {
    stopPlayback(true);
    isOpen = false;
    const panel = document.getElementById("audioSettingsPopover");
    if (panel) panel.classList.remove("open");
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
    currentSentIdx = qIdx;
    loopRepsDone = 0;
    loopCompletedSentIdx = -1;
    audioEl.currentTime = Math.max(0, (sMeta.startMs || 0) / 1000);
    audioEl.playbackRate = rate;
    if (sentenceQueue[qIdx]) {
      highlightSentence(sentenceQueue[qIdx].el);
      if (sentenceQueue[qIdx].words && sentenceQueue[qIdx].words[0]) {
        highlightWord(sentenceQueue[qIdx].words[0].el, true);
      }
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

  function startFromParagraph(pIdx) {
    isOpen = true;
    buildSentenceQueue();
    refreshVoices();
    const targetIdx = Math.max(0, sentenceQueue.findIndex((s) => s.pIdx === pIdx));
    loopRepsDone = 0;
    if (usingAttachedMp3 && seekNeuralMp3ToSentence(targetIdx, true)) return;
    speakSentenceAt(targetIdx);
  }

  function startFromSentence(pIdx, sIdx) {
    isOpen = true;
    buildSentenceQueue();
    refreshVoices();
    const targetIdx = Math.max(0, sentenceQueue.findIndex((s) => s.pIdx === pIdx && s.sIdx === sIdx));
    loopRepsDone = 0;
    if (usingAttachedMp3 && seekNeuralMp3ToSentence(targetIdx, true)) return;
    speakSentenceAt(targetIdx);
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
    refreshAttachedMp3ForCurrentStory();
    if (isOpen) {
      buildSentenceQueue();
      updateDockUI();
    }
  }

  function onLeaveReader() {
    if (isPlaying || isOpen) {
      closeDock();
    }
  }

  function init() {
    loadSettings();
    refreshVoices();
    if ("speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
      // Android WebView delayed voice list load safety check
      setTimeout(refreshVoices, 600);
      setTimeout(refreshVoices, 1800);
    }

    document.getElementById("audioPlayPauseBtn").addEventListener("click", togglePlayPause);
    const progTrack = document.getElementById("audioProgressTrack");
    if (progTrack) {
      progTrack.addEventListener("click", (e) => {
        const rect = progTrack.getBoundingClientRect();
        if (!rect.width) return;
        const isRtl = getComputedStyle(progTrack).direction === "rtl";
        const rawRatio = isRtl ? (rect.right - e.clientX) / rect.width : (e.clientX - rect.left) / rect.width;
        const ratio = Math.max(0, Math.min(1, rawRatio));
        if (usingAttachedMp3 && audioEl && audioEl.duration > 0) {
          audioEl.currentTime = ratio * audioEl.duration;
          loopRepsDone = 0;
          loopCompletedSentIdx = -1;
        } else if (sentenceQueue.length) {
          const idx = Math.min(sentenceQueue.length - 1, Math.floor(ratio * sentenceQueue.length));
          speakSentenceAt(idx);
        }
      });
    }
    document.getElementById("audioPrevBtn").addEventListener("click", () => {
      if (!sentenceQueue.length) buildSentenceQueue();
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
      if (usingAttachedMp3 && audioEl) {
        if (activeMp3Timings && seekNeuralMp3ToSentence(Math.max(0, currentSentIdx - 1), isPlaying && !isPaused)) return;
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

    const optBtn = document.getElementById("audioOptBtn");
    const optPop = document.getElementById("audioSettingsPopover");
    optBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      refreshVoices();
      optPop.classList.toggle("open");
    });
    document.addEventListener("click", (e) => {
      if (optPop.classList.contains("open") && !optPop.contains(e.target) && e.target !== optBtn) {
        optPop.classList.remove("open");
      }
    });

    document.getElementById("audioVoiceSelect").addEventListener("change", (e) => {
      selectedVoiceURI = e.target.value;
      saveSettings();
      if (isPlaying && !isPaused) speakSentenceAt(currentSentIdx);
    });

    document.getElementById("audioSpeedRange").addEventListener("input", (e) => {
      setSpeed(parseFloat(e.target.value));
    });

    document.getElementById("audioAutoScrollCb").addEventListener("change", (e) => {
      autoScroll = e.target.checked;
      saveSettings();
    });

    document.getElementById("toggleAudioReaderBtn").addEventListener("click", toggleDock);

    // V7.0 Audio Dock Voice Shadowing Mirror Button
    const dockMirrorBtn = document.getElementById("audioMirrorBtn");
    const dockMirrorPop = document.getElementById("audioMirrorPopover");
    if (dockMirrorBtn && dockMirrorPop) {
      dockMirrorBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const opening = !dockMirrorPop.classList.contains("open");
        dockMirrorPop.classList.toggle("open", opening);
        if (opening) {
          if (!sentenceQueue.length) buildSentenceQueue();
          const curSent = sentenceQueue[currentSentIdx] ? sentenceQueue[currentSentIdx].text : "";
          const bar = document.getElementById("dockVoiceMirrorBar");
          if (bar && window.LBLabs && curSent) {
            window.LBLabs.wireVoiceMirrorBar(bar, curSent);
          }
        } else if (window.LBLabs) {
          window.LBLabs.cleanupMirrorRecording();
        }
      });
      document.addEventListener("click", (e) => {
        if (dockMirrorPop.classList.contains("open") && !dockMirrorPop.contains(e.target) && e.target !== dockMirrorBtn) {
          dockMirrorPop.classList.remove("open");
          if (window.LBLabs) window.LBLabs.cleanupMirrorRecording();
        }
      });
    }


    // V5.1 MP3 Export & Offline Attachment Wires
    const openMp3Btn = document.getElementById("audioMp3Btn");
    if (openMp3Btn) {
      openMp3Btn.addEventListener("click", () => {
        const pop = document.getElementById("audioSettingsPopover");
        if (pop) pop.classList.remove("open");
        openMp3Modal();
      });
    }
    const tbMp3Btn = document.getElementById("toolbarMp3Btn");
    if (tbMp3Btn) tbMp3Btn.addEventListener("click", openMp3Modal);

    const mp3Modal = document.getElementById("mp3Modal");
    if (mp3Modal) {
      document.getElementById("closeMp3ModalBtn").addEventListener("click", () => closeMp3Modal(false));
      mp3Modal.addEventListener("click", (e) => { if (e.target === mp3Modal) closeMp3Modal(false); });
      document.getElementById("mp3GenerateDownloadBtn").addEventListener("click", exportCurrentStoryAsMp3);

      const attachBtn = document.getElementById("mp3AttachFileBtn");
      const attachInput = document.getElementById("mp3AttachFileInput");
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

      document.getElementById("mp3CopyCleanFallbackBtn").addEventListener("click", () => {
        window.LBReader.copyGermanOnly(null);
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
        window.LBApp.showToast(usingAttachedMp3 ? "تم التبديل إلى ملف الـ MP3 المرفق 🎵" : "تم التبديل إلى محرك النطق التفاعلي 🎙️");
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
        dlNeuralBtn.textContent = "⬇️ تحميل Neural MP3";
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

        // Try local cache first; if not saved offline yet, download instantly from GitHub!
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

  }


  // Speak a single German sentence directly INSIDE a popup (like Sentence Inspector) with word highlighting!
  let inlineSessionId = 0;
  let inlinePlaying = false;
  let inlineRaf = null;
  let inlineFallback = null;

  function stopInlineGerman() {
    inlineSessionId++;
    inlinePlaying = false;
    if (inlineRaf) { cancelAnimationFrame(inlineRaf); inlineRaf = null; }
    if (inlineFallback) { clearTimeout(inlineFallback); inlineFallback = null; }
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    if (audioEl) {
      try { audioEl.pause(); } catch (e) {}
    }
  }

  function speakInlineGerman(text, callbacks = {}) {
    if (!("speechSynthesis" in window)) {
      window.LBApp.showToast("النطق الصوتي غير مدعوم في هذا المتصفح.");
      return false;
    }
    // Pause main story dock cleanly if playing
    if (isPlaying) stopPlayback(false);
    stopInlineGerman();

    const clean = String(text || "").trim();
    if (!clean) return false;

    const myInline = ++inlineSessionId;
    inlinePlaying = true;

    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = "de-DE";
    utter.rate = rate;
    utter.pitch = 1.0;
    const voice = getActiveVoice();
    if (voice) utter.voice = voice;

    // Build word offsets for live highlighting inside popup if wordEls provided
    const wordEls = Array.isArray(callbacks.wordEls) ? callbacks.wordEls : [];
    const timeline = [];
    let totalW = 0;
    if (wordEls.length) {
      wordEls.forEach((el) => {
        const w = estimateWordWeight(el.textContent || "", "");
        timeline.push({ el, acc: totalW });
        totalW += w;
      });
      timeline.forEach((t) => { t.frac = t.acc / Math.max(1, totalW); });
    }

    let startedAt = 0;
    let hasBoundary = false;

    utter.onstart = () => {
      if (myInline !== inlineSessionId) return;
      startedAt = performance.now();
      if (callbacks.onStart) callbacks.onStart();
      if (wordEls.length) {
        if (callbacks.onWordEl) callbacks.onWordEl(wordEls[0]);
        inlineFallback = setTimeout(() => {
          if (hasBoundary || myInline !== inlineSessionId || !inlinePlaying) return;
          const estMs = Math.max(450, (totalW * msPerWeightUnit) / Math.max(0.45, rate));
          const tick = () => {
            if (hasBoundary || myInline !== inlineSessionId || !inlinePlaying) return;
            const prog = Math.min(0.995, (performance.now() - startedAt) / estMs);
            let picked = timeline[0];
            for (let i = 0; i < timeline.length; i++) {
              if (timeline[i].frac <= prog) picked = timeline[i];
              else break;
            }
            if (picked && callbacks.onWordEl) callbacks.onWordEl(picked.el);
            inlineRaf = requestAnimationFrame(tick);
          };
          inlineRaf = requestAnimationFrame(tick);
        }, 180);
      }
    };

    utter.onboundary = (e) => {
      if (myInline !== inlineSessionId || !inlinePlaying) return;
      if (e.name && e.name !== "word") return;
      hasBoundary = true;
      if (inlineRaf) { cancelAnimationFrame(inlineRaf); inlineRaf = null; }
      if (wordEls.length && callbacks.onCharIndex) callbacks.onCharIndex(e.charIndex);
    };

    const finish = () => {
      if (myInline !== inlineSessionId) return;
      inlinePlaying = false;
      if (inlineRaf) { cancelAnimationFrame(inlineRaf); inlineRaf = null; }
      if (inlineFallback) { clearTimeout(inlineFallback); inlineFallback = null; }
      if (callbacks.onEnd) callbacks.onEnd();
    };

    utter.onend = finish;
    utter.onerror = finish;

    try {
      window.speechSynthesis.speak(utter);
      return true;
    } catch (e) {
      finish();
      return false;
    }
  }


  /* =========================================================
     V5.1 MP3 EXPORT (Spoken German -> .mp3) & OFFLINE MP3 PLAYER (IndexedDB)
     ========================================================= */
  const AUDIO_DB_NAME = "LeseBrueckeAudioDB_v1";
  const AUDIO_STORE = "story_mp3";
  let audioEl = null;
  let activeMp3Url = null;
  let activeMp3Meta = null; // { storyId, voiceKey, dbKey, fileName, sizeBytes, labelAr }
  let activeVoiceKey = "";
  let usingAttachedMp3 = false;
  let mp3ExportAbort = false;

  function openAudioDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB غير مدعوم في هذا المتصفح."));
        return;
      }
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
      // 1. Try exact preferred voice key first!
      const exact = await getByKey(makeAudioDbKey(storyId, pref));
      if (exact) return exact;

      // 2. Try other HD voices in priority order
      for (const vk of ["florian", "seraphina", "conrad", "katja"]) {
        if (vk === pref) continue;
        const found = await getByKey(makeAudioDbKey(storyId, vk));
        if (found) return found;
      }

      // 3. Fallback to legacy single-key storyId (manual attached MP3 or V13.1 audio)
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

  function ensureHtmlAudioEl() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = "metadata";
    audioEl.addEventListener("timeupdate", () => {
      if (!usingAttachedMp3 || !audioEl) return;
      const cur = audioEl.currentTime || 0;
      const dur = audioEl.duration || 0;
      const fill = document.getElementById("audioProgressFill");
      if (fill && dur > 0) fill.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
      // Prevent flicker: when Neural Karaoke timings are active, startMp3KaraokeLoop owns #audioProgressText!
      const hasTimings = !!(activeMp3Timings && Array.isArray(activeMp3Timings.sentences) && activeMp3Timings.sentences.length);
      if (!hasTimings) {
        const counter = document.getElementById("audioProgressText");
        if (counter) counter.textContent = `MP3 • ${fmtSec(cur)} / ${dur ? fmtSec(dur) : "--:--"}`;
      }
    });
    audioEl.addEventListener("ended", () => {
      if (!usingAttachedMp3) return;
      if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }

      // Handle A-B Loop cleanly on the LAST sentence of Neural MP3 (where audio ends right at curBound.endMs!)
      const sents = (activeMp3Timings && Array.isArray(activeMp3Timings.sentences)) ? activeMp3Timings.sentences : null;
      if (loopMode !== 0 && sents && sents[currentSentIdx] && loopCompletedSentIdx !== currentSentIdx) {
        let repeatLast = false;
        if (loopMode === -1) {
          repeatLast = true;
        } else {
          loopRepsDone += 1;
          if (loopRepsDone < loopMode) repeatLast = true;
          else {
            loopCompletedSentIdx = currentSentIdx;
            loopRepsDone = 0;
          }
        }
        if (repeatLast) {
          const loopIdx = currentSentIdx;
          mp3LoopPauseTimer = setTimeout(() => {
            if (!usingAttachedMp3 || !isPlaying || isPaused || !audioEl) return;
            audioEl.currentTime = Math.max(0, (sents[loopIdx].startMs || 0) / 1000);
            audioEl.play().then(() => startMp3KaraokeLoop()).catch(() => {});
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
      currentSentIdx = 0;
      loopRepsDone = 0;
      loopCompletedSentIdx = -1;
      lastRenderedProgressText = "";
      updateDockUI();
      window.LBApp.showToast("انتهى تشغيل الصوت العصبي للقصة 🎧✓");
    });
    return audioEl;
  }

  // Millisecond-Exact Neural MP3 Karaoke Tracker + A-B Sentence Loop Shadowing!
  function startMp3KaraokeLoop() {
    if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }
    if (!usingAttachedMp3 || !audioEl || !activeMp3Timings) return;
    if (!sentenceQueue.length) buildSentenceQueue();

    const sents = activeMp3Timings.sentences || [];
    const words = activeMp3Timings.words || [];
    if (!sents.length) return;

    function frame() {
      if (!usingAttachedMp3 || !isPlaying || isPaused || !audioEl || !activeMp3Timings) {
        mp3KaraokeRaf = null;
        return;
      }

      const nowMs = (audioEl.currentTime || 0) * 1000;

      // 1. A-B Sentence Loop Shadowing check (guarded by loopCompletedSentIdx so inter-sentence silence NEVER re-triggers!)
      if (loopMode !== 0 && sents[currentSentIdx] && loopCompletedSentIdx !== currentSentIdx) {
        const curBound = sents[currentSentIdx];
        if (nowMs >= curBound.endMs + 40) {
          let repeatAgain = false;
          if (loopMode === -1) {
            repeatAgain = true;
          } else {
            loopRepsDone += 1;
            if (loopRepsDone < loopMode) {
              repeatAgain = true;
            } else {
              // All finite repetitions complete for this sentence -> allow playback to cross silence into next sentence!
              loopCompletedSentIdx = currentSentIdx;
              loopRepsDone = 0;
            }
          }
          if (repeatAgain) {
            audioEl.pause();
            if (mp3KaraokeRaf) { cancelAnimationFrame(mp3KaraokeRaf); mp3KaraokeRaf = null; }
            const loopIdx = currentSentIdx;
            mp3LoopPauseTimer = setTimeout(() => {
              if (!usingAttachedMp3 || !isPlaying || isPaused || !audioEl) return;
              audioEl.currentTime = Math.max(0, (sents[loopIdx].startMs || 0) / 1000);
              audioEl.play().then(() => startMp3KaraokeLoop()).catch(() => {});
            }, 650);
            return;
          }
        }
      }

      // 2. Locate active sentence by millisecond timestamp
      let sHit = currentSentIdx;
      for (let i = 0; i < sents.length; i++) {
        if (nowMs >= sents[i].startMs - 30) sHit = i;
        else break;
      }
      if (sHit !== currentSentIdx && sentenceQueue[sHit]) {
        currentSentIdx = sHit;
        loopRepsDone = 0;
        loopCompletedSentIdx = -1;
        highlightSentence(sentenceQueue[sHit].el);
      } else if (!activeSentEl && sentenceQueue[sHit]) {
        highlightSentence(sentenceQueue[sHit].el);
      }

      // 3. Locate active word by millisecond timestamp (binary-fast scan)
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
        if (wEl && wEl !== activeWordEl) highlightWord(wEl, false);
      }

      const counter = document.getElementById("audioProgressText");
      if (counter) {
        const repTag = loopMode === -1 ? " • 🔁∞" : (loopMode > 0 ? ` • 🔁${loopRepsDone + 1}/${loopMode}` : "");
        const nextTxt = `🎧 Neural • ${fmtSec(audioEl.currentTime)} • جملة ${Math.min(currentSentIdx + 1, sents.length)}/${sents.length}${repTag}`;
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
    if (!bar) return;

    const dlNeuralBtn = document.getElementById("mp3DownloadCloudNeuralBtn");
    const delBtn = document.getElementById("mp3DeleteAttachedBtn");
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    const catEntry = (story && window.LBCatalog && window.LBCatalog.getCatalogEntry) ? window.LBCatalog.getCatalogEntry(story.id) : null;
    const catVoices = (catEntry && Array.isArray(catEntry.voices)) ? catEntry.voices : [];

    // Populate Multi-Voice HD Switcher whenever story has >= 1 cloud neural voices!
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
        if (catVoices.length > 0) {
          nameEl.textContent = hasK ? "🎧 صوت HD" : "🎵 MP3";
        } else {
          const kb = Math.round((activeMp3Meta.sizeBytes || 0) / 1024);
          nameEl.textContent = hasK
            ? `🎧 Neural HD (${kb} KB)`
            : `🎵 ${activeMp3Meta.fileName} (${kb} KB)`;
        }
      }
      if (switchBtn) {
        switchBtn.style.display = "inline-flex";
        switchBtn.textContent = usingAttachedMp3 ? "🎙️ المتصفح" : "🎧 HD";
        switchBtn.title = usingAttachedMp3 ? "التبديل إلى صوت المتصفح" : "التبديل إلى الصوت البشري HD";
      }
      if (delBtn) delBtn.style.display = "inline-flex";
      if (dlNeuralBtn) dlNeuralBtn.style.display = "none";
    } else if (catEntry && catEntry.hasAudio) {
      bar.classList.add("open");
      if (nameEl) nameEl.textContent = `✨ صوت HD جاهز`;
      if (switchBtn) switchBtn.style.display = "none";
      if (delBtn) delBtn.style.display = "none";
      if (dlNeuralBtn) dlNeuralBtn.style.display = "inline-flex";
    } else {
      bar.classList.remove("open");
    }
  }

  async function refreshAttachedMp3ForCurrentStory(preferredVoiceKey = "") {
    unloadActiveMp3();
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) return;
    const rec = await loadStoryMp3FromDb(story.id, preferredVoiceKey);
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
  }

  // Split German text cleanly into sentence chunks <= maxLen chars for MP3 TTS synthesis
  function chunkGermanForMp3(cleanText, maxLen = 175) {
    const rawSents = cleanText.match(/[^.!?]+[.!?]+["”»„“]?|[^.!?]+$/g) || [cleanText];
    const chunks = [];
    rawSents.forEach((sent) => {
      const s = sent.replace(/\s+/g, " ").trim();
      if (!s) return;
      if (s.length <= maxLen) {
        chunks.push(s);
      } else {
        const parts = s.split(/(?<=[,;:])\s+/);
        let buf = "";
        parts.forEach((p) => {
          if ((buf + " " + p).trim().length <= maxLen) {
            buf = (buf + " " + p).trim();
          } else {
            if (buf) chunks.push(buf);
            if (p.length <= maxLen) buf = p;
            else {
              const words = p.split(" ");
              let wb = "";
              words.forEach((w) => {
                if ((wb + " " + w).trim().length <= maxLen) wb = (wb + " " + w).trim();
                else { if (wb) chunks.push(wb); wb = w; }
              });
              buf = wb;
            }
          }
        });
        if (buf) chunks.push(buf);
      }
    });
    return chunks;
  }

  // Validate that returned bytes are REAL MP3 audio (ID3 tag or MPEG sync frame 0xFF 0xE0) — never save HTML error pages!
  function isValidMp3Bytes(bytes) {
    if (!bytes || bytes.byteLength < 256) return false;
    // Check ID3v2 header ("ID3")
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
    // Scan first 64 bytes for MPEG frame sync (11 set bits: 0xFF followed by >= 0xE0)
    const lim = Math.min(bytes.byteLength - 1, 64);
    for (let i = 0; i < lim; i++) {
      if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) return true;
    }
    return false;
  }

  // Strip leading ID3v2 header from chunks 2..N so concatenated MP3 has clean duration & zero clicks!
  function stripLeadingId3v2(bytes) {
    if (bytes.byteLength > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const size =
        ((bytes[6] & 0x7f) << 21) |
        ((bytes[7] & 0x7f) << 14) |
        ((bytes[8] & 0x7f) << 7) |
        (bytes[9] & 0x7f);
      const headerLen = 10 + size;
      if (headerLen < bytes.byteLength - 64) {
        return bytes.subarray(headerLen);
      }
    }
    return bytes;
  }

  function base64ToUint8Array(b64) {
    const clean = String(b64 || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
    const bin = atob(clean);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function fetchWithTimeout(url, options, timeoutMs = 9500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, Object.assign({}, options || {}, { signal: controller.signal }));
      clearTimeout(timer);
      return res;
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  }

  // 5-Provider CORS-Safe German MP3 Failover Pipeline
  async function fetchMp3FromProvider(provider, textChunk, voiceCode) {
    const encoded = encodeURIComponent(textChunk);

    if (provider === "tiktok_weilnet") {
      const ttVoice = voiceCode === "neural_m" ? "de_002" : "de_001";
      const res = await fetchWithTimeout("https://tiktok-tts.weilnet.workers.dev/api/generation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: textChunk, voice: ttVoice })
      }, 10000);
      if (!res.ok) throw new Error("TT1 HTTP " + res.status);
      const data = await res.json();
      if (!data || !data.data) throw new Error("TT1 empty");
      const bytes = base64ToUint8Array(data.data);
      if (!isValidMp3Bytes(bytes)) throw new Error("TT1 invalid mp3");
      return { bytes, label: "Neural DE (Server 1)" };
    }

    if (provider === "tiktok_weilbyte") {
      const ttVoice = voiceCode === "neural_m" ? "de_002" : "de_001";
      const res = await fetchWithTimeout("https://tiktok-tts.weilbyte.dev/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: textChunk, voice: ttVoice })
      }, 10000);
      if (!res.ok) throw new Error("TT2 HTTP " + res.status);
      const data = await res.json();
      if (!data || !data.data) throw new Error("TT2 empty");
      const bytes = base64ToUint8Array(data.data);
      if (!isValidMp3Bytes(bytes)) throw new Error("TT2 invalid mp3");
      return { bytes, label: "Neural DE (Server 2)" };
    }

    if (provider === "google_codetabs") {
      const gUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=de&q=${encoded}`;
      const res = await fetchWithTimeout(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(gUrl)}`, {}, 11000);
      if (!res.ok) throw new Error("CT HTTP " + res.status);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!isValidMp3Bytes(bytes)) throw new Error("CT invalid mp3");
      return { bytes, label: "Google Deutsch (Proxy A)" };
    }

    if (provider === "google_corsproxy") {
      const gUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=de&q=${encoded}`;
      const res = await fetchWithTimeout(`https://corsproxy.io/?url=${encodeURIComponent(gUrl)}`, {}, 11000);
      if (!res.ok) throw new Error("CP HTTP " + res.status);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!isValidMp3Bytes(bytes)) throw new Error("CP invalid mp3");
      return { bytes, label: "Google Deutsch (Proxy B)" };
    }

    if (provider === "google_gtx_direct") {
      const gUrl = `https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=de&q=${encoded}`;
      const res = await fetchWithTimeout(gUrl, {}, 8500);
      if (!res.ok) throw new Error("GTX HTTP " + res.status);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!isValidMp3Bytes(bytes)) throw new Error("GTX invalid mp3");
      return { bytes, label: "Google Deutsch Direct" };
    }

    throw new Error("Unknown provider");
  }

  function getProviderOrderForVoice(voiceCode) {
    if (voiceCode === "google_de") {
      return ["google_codetabs", "google_corsproxy", "google_gtx_direct", "tiktok_weilnet", "tiktok_weilbyte"];
    }
    // neural_f or neural_m -> try Neural German servers first, then seamlessly fail over to Google Deutsch
    return ["tiktok_weilnet", "tiktok_weilbyte", "google_codetabs", "google_corsproxy", "google_gtx_direct"];
  }

  function concatMp3ChunksCleanly(arrays) {
    const cleaned = arrays.map((arr, idx) => (idx === 0 ? arr : stripLeadingId3v2(arr)));
    const total = cleaned.reduce((sum, a) => sum + a.byteLength, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    cleaned.forEach((a) => {
      merged.set(a, offset);
      offset += a.byteLength;
    });
    return merged;
  }

  async function exportCurrentStoryAsMp3() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) {
      window.LBApp.showToast("افتح قصة أولاً لتصدير صوتها كـ MP3.");
      return;
    }

    const cleanText = window.LBReader.getPureGermanText(story);
    const chunks = chunkGermanForMp3(cleanText, 165);
    if (!chunks.length) return;

    const voiceSel = document.getElementById("dockNeuralVoiceSelect");
    const chosenVoice = voiceSel ? voiceSel.value : "google_de";
    const autoAttach = document.getElementById("mp3AutoAttachCb")?.checked;
    const progWrap = document.getElementById("mp3ProgressWrap");
    const progText = document.getElementById("mp3ProgressText");
    const progFill = document.getElementById("mp3ProgressFill");
    const fallbackBox = document.getElementById("mp3FallbackBox");
    const genBtn = document.getElementById("mp3GenerateDownloadBtn");

    mp3ExportAbort = false;
    if (fallbackBox) fallbackBox.style.display = "none";
    if (progWrap) progWrap.classList.add("open");
    if (genBtn) genBtn.disabled = true;

    try {
      const providers = getProviderOrderForVoice(chosenVoice);
      let pinnedProvider = null;
      let usedLabel = "";
      const buffers = [];

      for (let i = 0; i < chunks.length; i++) {
        if (mp3ExportAbort) throw new Error("ABORTED");
        const pct = Math.round(((i + 1) / chunks.length) * 100);
        if (progText) {
          progText.textContent = `⏳ جارٍ توليد الصوت (${i + 1}/${chunks.length})${usedLabel ? ` • ${usedLabel}` : ""}...`;
        }
        if (progFill) progFill.style.width = `${pct}%`;

        let result = null;
        const tryOrder = pinnedProvider
          ? [pinnedProvider].concat(providers.filter((p) => p !== pinnedProvider))
          : providers;

        for (let pi = 0; pi < tryOrder.length; pi++) {
          const prov = tryOrder[pi];
          try {
            result = await fetchMp3FromProvider(prov, chunks[i], chosenVoice);
            pinnedProvider = prov;
            usedLabel = result.label;
            break;
          } catch (e) {}
        }

        if (!result || !result.bytes) throw new Error("ALL_PROVIDERS_FAILED");
        buffers.push(result.bytes);
      }

      const merged = concatMp3ChunksCleanly(buffers);
      const mp3Blob = new Blob([merged], { type: "audio/mpeg" });
      const safeName = (story.titleDe || story.id).replace(/[^A-Za-z0-9ÄÖÜäöüß_-]+/g, "_");
      const fileName = `${safeName}-DE.mp3`;

      const dlUrl = URL.createObjectURL(mp3Blob);
      const a = document.createElement("a");
      a.href = dlUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);

      if (autoAttach) {
        await saveStoryMp3ToDb(story.id, mp3Blob, fileName);
        await refreshAttachedMp3ForCurrentStory();
      }

      if (progText) progText.textContent = `✅ تم توليد وتحميل الـ MP3 (${Math.round(mp3Blob.size / 1024)} KB • ${usedLabel})!`;
      if (window.LBSfx) window.LBSfx.playCorrect();
      window.LBApp.showToast(`تم تصدير «${fileName}» بنجاح 🎵✓`);
    } catch (err) {
      if (err && err.message === "ABORTED") {
        if (progWrap) progWrap.classList.remove("open");
      } else {
        if (progWrap) progWrap.classList.remove("open");
        if (fallbackBox) fallbackBox.style.display = "block";
        window.LBApp.showToast("تعذّر الاتصال بخوادم MP3 — تأكد من الإنترنت أو استخدم الخيار البديل.");
      }
    } finally {
      if (genBtn) genBtn.disabled = false;
    }
  }

  function openMp3Modal() {
    const story = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
    if (!story) {
      window.LBApp.showToast("افتح قصة أولاً للوصول إلى خيارات الـ MP3.");
      return;
    }
    const modal = document.getElementById("mp3Modal");
    const titleEl = document.getElementById("mp3ModalStoryTitle");
    if (titleEl) titleEl.textContent = `${story.titleDe} — ${story.titleAr}`;
    const fb = document.getElementById("mp3FallbackBox");
    if (fb) fb.style.display = "none";
    const pw = document.getElementById("mp3ProgressWrap");
    if (pw) pw.classList.remove("open");
    syncMp3BarUI();
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("mp3Modal");
    }
  }

  function closeMp3Modal(fromHistory = false) {
    mp3ExportAbort = true;
    const modal = document.getElementById("mp3Modal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) {
      window.LBHistory.popOverlay("mp3Modal");
    }
  }

  return {
    init,
    openMp3Modal,
    closeMp3Modal,
    saveStoryAudioBundle: saveStoryMp3ToDb,
    listStoredAudioIds,
    refreshBarUI: syncMp3BarUI,
    refreshForStory: refreshAttachedMp3ForCurrentStory,
    hasActiveTimings: () => !!(activeMp3Timings && activeMp3Timings.words && activeMp3Timings.words.length),
    speakInlineGerman,
    stopInlineGerman,
    isInlinePlaying: () => inlinePlaying,
    openDock,
    closeDock,
    toggleDock,
    togglePlayPause,
    stopPlayback,
    startFromParagraph,
    startFromSentence,
    onStoryChanged,
    onLeaveReader,
    isOpen: () => isOpen,
    isPlaying: () => isPlaying
  };
})();
