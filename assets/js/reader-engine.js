/* LeseBrücke V3 Reader Engine — Primary Words, Instant Secondary Words, Sentence Analysis + Syntax Mini-Exercises, Clean Copy */
window.LBReader = (function () {
  let currentStory = null;
  let activeWordEl = null;
  let activeSentEl = null;
  let allParaTransOpen = false;
  let suppressClickUntil = 0;

  const escapeHtml = (str) => window.LBUtils.esc(str);

  function extractCleanGermanParagraphs(story) {
    return (story.paragraphs || []).map((p) =>
      p.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1").trim()
    );
  }

  function getPureGermanText(story) {
    return extractCleanGermanParagraphs(story).join("\n\n");
  }

  function getFullStoryText(story) {
    const header = `${story.titleDe}\n(${story.level} — ${story.titleAr})\n${"—".repeat(32)}`;
    return `${header}\n\n${getPureGermanText(story)}`;
  }

  function countWords(text) {
    return (text.trim().match(/\S+/g) || []).length;
  }

  function extractContainingSentence(story, pIdx, snippet) {
    const cleanParas = extractCleanGermanParagraphs(story);
    const para = cleanParas[pIdx] || "";
    if (!para) return snippet;
    const sentences = para.match(/[^.!?]+[.!?]+["”»„“]?|[^.!?]+$/g) || [para];
    const needle = String(snippet || "").trim().toLowerCase();
    const hit = sentences.find((s) => s.toLowerCase().includes(needle));
    return (hit || para).trim();
  }

  async function copyTextReliably(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function animateCopyButton(btn, successText) {
    if (!btn) return;
    const originalHTML = btn.dataset.origHtml || btn.innerHTML;
    btn.dataset.origHtml = originalHTML;
    btn.classList.add("copied");
    btn.innerHTML = `<span>✓</span><span>${successText}</span>`;
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.classList.remove("copied");
      btn.innerHTML = originalHTML;
    }, 1800);
  }

  // Offline TTS Voices
  let cachedVoices = [];
  function loadVoices() {
    if ("speechSynthesis" in window) {
      cachedVoices = window.speechSynthesis.getVoices() || [];
    }
  }
  if ("speechSynthesis" in window) {
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  function speakGerman(text) {
    if (!("speechSynthesis" in window)) {
      window.LBApp.showToast("النطق الصوتي غير مدعوم في هذا المتصفح.");
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "de-DE";
      utter.rate = 0.92;
      const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices();
      const deVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("de"));
      if (deVoice) utter.voice = deVoice;
      window.speechSynthesis.speak(utter);
    } catch (e) {
      window.LBApp.showToast("تعذّر تشغيل الصوت الأوفلاين.");
    }
  }

  function spawnSparkles(x, y) {
    const burst = document.createElement("div");
    burst.className = "sparkle-burst";
    burst.style.left = `${x}px`;
    burst.style.top = `${y}px`;
    const colors = ["#10b981", "#34d399", "#fbbf24", "#f43f5e", "#ffffff"];
    for (let i = 0; i < 14; i++) {
      const dot = document.createElement("span");
      dot.className = "sparkle-dot";
      const angle = (Math.PI * 2 * i) / 14 + (Math.random() - 0.5) * 0.35;
      const dist = 34 + Math.random() * 44;
      dot.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
      dot.style.setProperty("--ty", `${Math.sin(angle) * dist}px`);
      dot.style.background = colors[i % colors.length];
      burst.appendChild(dot);
    }
    document.body.appendChild(burst);
    setTimeout(() => burst.remove(), 700);
  }

  function launchGoogleTranslateExternal(text, forceWeb = false) {
    const clean = String(text || "").trim();
    if (!clean) return;
    const encoded = encodeURIComponent(clean);
    // Dedicated mobile web URL (/m?q=) ALWAYS displays the German text pre-translated to Arabic!
    const mobileWebUrl = `https://translate.google.com/m?sl=de&tl=ar&hl=ar&q=${encoded}`;
    const desktopWebUrl = `https://translate.google.com/?sl=de&tl=ar&text=${encoded}&op=translate`;
    const isAndroid = /android/i.test(navigator.userAgent || "");

    // Always copy word to clipboard silently as a safety net
    copyTextReliably(clean);

    if (isAndroid && !forceWeb) {
      // Classic #de/ar/TEXT deep-link parsed directly by Google Translate Android App (unlike ?op=translate which opens blank!)
      const intentUrl = `intent://translate.google.com/m/translate#de/ar/${encoded}#Intent;scheme=https;package=com.google.android.apps.translate;S.browser_fallback_url=${encodeURIComponent(mobileWebUrl)};end`;
      const a = document.createElement("a");
      a.href = intentUrl;
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    const targetUrl = isAndroid ? mobileWebUrl : desktopWebUrl;
    const w = 480;
    const h = 660;
    const left = Math.max(0, Math.round((window.screen.width - w) / 2));
    const top = Math.max(0, Math.round((window.screen.height - h) / 2));
    const win = window.open(
      targetUrl,
      "LeseBrueckeGoogleTranslate",
      `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes,popup=yes`
    );
    if (!win) window.open(targetUrl, "_blank", "noopener,noreferrer");
  }

  // Case-tolerant secondary word lookup
  function buildSecondaryLookup(secObj) {
    const exact = new Map();
    const lower = new Map();
    Object.entries(secObj || {}).forEach(([k, v]) => {
      exact.set(k, v);
      lower.set(k.toLowerCase(), v);
    });
    return (word) => exact.get(word) || lower.get(word.toLowerCase()) || null;
  }

  // Parse raw paragraph into flat segments with clean-text character offsets
  function parseRawParagraphSegments(rawPara) {
    const tokenRe = /\[\[([^|\]]+)\|([^\]]+)\]\]/g;
    const segments = [];
    let cleanPos = 0;
    let last = 0;
    let m;

    while ((m = tokenRe.exec(rawPara)) !== null) {
      if (m.index > last) {
        const txt = rawPara.slice(last, m.index);
        segments.push({ type: "text", text: txt, start: cleanPos, end: cleanPos + txt.length });
        cleanPos += txt.length;
      }
      const surface = m[2];
      segments.push({ type: "primary", wordId: m[1], text: surface, start: cleanPos, end: cleanPos + surface.length });
      cleanPos += surface.length;
      last = tokenRe.lastIndex;
    }

    if (last < rawPara.length) {
      const txt = rawPara.slice(last);
      segments.push({ type: "text", text: txt, start: cleanPos, end: cleanPos + txt.length });
      cleanPos += txt.length;
    }

    const cleanText = segments.map((s) => s.text).join("");
    return { segments, cleanText };
  }

  function tokenizePlainFragment(fragment, pIdx, counterObj, lookupSec, customTokSet) {
    const wordRe = window.LBUtils.makeGermanWordRegex();
    let out = "";
    let last = 0;
    let m;
    while ((m = wordRe.exec(fragment)) !== null) {
      if (m.index > last) out += escapeHtml(fragment.slice(last, m.index));
      const word = m[0];
      const wIdx = counterObj.n++;
      const tokKey = `${pIdx}:${wIdx}`;
      const secMeaning = lookupSec(word);
      const cls = ["w-tok"];
      if (customTokSet.has(tokKey)) cls.push("user-note");
      else if (secMeaning) cls.push("sec-word");
      const secAttr = secMeaning ? ` data-sec-ar="${escapeHtml(secMeaning)}"` : "";
      out += `<span class="${cls.join(" ")}" data-p="${pIdx}" data-w="${wIdx}" data-tok="${tokKey}"${secAttr}>${escapeHtml(word)}</span>`;
      last = wordRe.lastIndex;
    }
    if (last < fragment.length) out += escapeHtml(fragment.slice(last));
    return out;
  }

  function renderSliceHtml(segments, sliceStart, sliceEnd, pIdx, counterObj, story, lookupSec, customTokSet) {
    let html = "";
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.end <= sliceStart || seg.start >= sliceEnd) continue;

      if (seg.type === "primary") {
        const uid = `${story.id}::${seg.wordId}`;
        const prog = window.LBStorage.getVocabProgress(uid);
        const solvedCls = prog && prog.solved ? " solved" : "";
        html += `<span class="target-word${solvedCls}" data-word-id="${escapeHtml(seg.wordId)}" data-p="${pIdx}" tabindex="0" role="button">${escapeHtml(seg.text)}</span>`;
      } else {
        const from = Math.max(0, sliceStart - seg.start);
        const to = Math.min(seg.text.length, sliceEnd - seg.start);
        const sub = seg.text.slice(from, to);
        html += tokenizePlainFragment(sub, pIdx, counterObj, lookupSec, customTokSet);
      }
    }
    return html;
  }

  function getSentencesForParagraph(story, pIdx, cleanText) {
    if (Array.isArray(story.sentences) && Array.isArray(story.sentences[pIdx]) && story.sentences[pIdx].length) {
      return story.sentences[pIdx];
    }
    // Auto-fallback for future custom stories without explicit sentences array
    const rawMatches = cleanText.match(/[^.!?]+[.!?]+["”»„“]?|[^.!?]+$/g) || [cleanText];
    return rawMatches.map((s) => ({ de: s.trim(), ar: "" })).filter((s) => s.de);
  }

  // Resilient sentence matcher: exact match first, then quote/whitespace-tolerant fallback
  function findSentenceRange(cleanText, targetDe, cursor) {
    if (!targetDe) return null;
    const exactIdx = cleanText.indexOf(targetDe, cursor);
    if (exactIdx !== -1) {
      return { start: exactIdx, end: exactIdx + targetDe.length };
    }
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const normPattern = targetDe
      .trim()
      .replace(/\s+/g, " ")
      .split("")
      .map((ch) => {
        if (ch === " ") return "\\s+";
        if (['"', "„", "“", "”", "«", "»"].includes(ch)) return '["„“”«»]';
        if (["'", "’", "‘"].includes(ch)) return "['’‘]";
        if (["—", "–", "-"].includes(ch)) return "[—–-]";
        return esc(ch);
      })
      .join("");
    try {
      const re = new RegExp(normPattern);
      const slice = cleanText.slice(cursor);
      const m = re.exec(slice);
      if (m) return { start: cursor + m.index, end: cursor + m.index + m[0].length };
    } catch (e) {}
    return null;
  }

  function renderParagraphWithSentences(rawPara, pIdx, story, lookupSec, customTokSet) {
    const { segments, cleanText } = parseRawParagraphSegments(rawPara);
    const sentences = getSentencesForParagraph(story, pIdx, cleanText);
    const counterObj = { n: 0 };

    let cursor = 0;
    let out = "";

    sentences.forEach((sentObj, sIdx) => {
      const range = findSentenceRange(cleanText, sentObj.de, cursor);
      if (!range) return;

      if (range.start > cursor) {
        out += renderSliceHtml(segments, cursor, range.start, pIdx, counterObj, story, lookupSec, customTokSet);
      }
      const inner = renderSliceHtml(segments, range.start, range.end, pIdx, counterObj, story, lookupSec, customTokSet);
      const syntaxCls = sentObj.isComplex ? " has-syntax" : "";
      const dot = sentObj.isComplex ? `<span class="sent-syntax-dot" title="جملة تحتوي شرحاً للتركيب">✦</span>` : "";
      out += `<span class="sent-span${syntaxCls}" data-p="${pIdx}" data-s="${sIdx}">${inner}${dot}</span>`;
      cursor = range.end;
    });

    if (cursor < cleanText.length) {
      out += renderSliceHtml(segments, cursor, cleanText.length, pIdx, counterObj, story, lookupSec, customTokSet);
    }
    return out;
  }

  function refreshTokenVisualStates() {
    if (!currentStory) return;
    const customList = window.LBStorage.getCustomVocabForStory(currentStory.id);
    const customTokSet = new Set();
    customList.forEach((cv) => (cv.tokenKeys || []).forEach((k) => customTokSet.add(k)));

    document.querySelectorAll("#readerTextContainer .w-tok").forEach((el) => {
      const k = el.dataset.tok;
      const hasNote = customTokSet.has(k);
      el.classList.toggle("user-note", hasNote);
      el.classList.toggle("sec-word", !hasNote && !!el.dataset.secAr);
    });
  }

  function syncReaderModeClasses() {
    const settings = window.LBStorage.getState().settings;
    const isSimple = !!settings.simpleMode;
    const showSec = !isSimple && !!settings.showSecondaryWords;
    const sentMode = !isSimple && !!settings.sentenceMode;

    document.body.classList.toggle("simple-mode", isSimple);

    const paper = document.getElementById("readerPaper");
    const container = document.getElementById("readerTextContainer");
    if (container) container.classList.toggle("show-secondary", showSec);
    if (paper) paper.classList.toggle("sentence-mode-on", sentMode);

    const secBtn = document.getElementById("toggleSecondaryBtn");
    if (secBtn) secBtn.classList.toggle("active-sec", showSec);

    const sentBtn = document.getElementById("toggleSentenceModeBtn");
    if (sentBtn) sentBtn.classList.toggle("active-syntax", sentMode);

    const simpleBtn = document.getElementById("toggleSimpleModeBtn");
    if (simpleBtn) simpleBtn.classList.toggle("active-simple", isSimple);

    const dotSimpleBtn = document.getElementById("dotSimpleModeBtn");
    const dotSimpleState = document.getElementById("dotSimpleState");
    if (dotSimpleBtn) dotSimpleBtn.classList.toggle("active-simple", isSimple);
    if (dotSimpleState) dotSimpleState.textContent = isSimple ? "مُفعّل" : "مُغلق";

    const dotSecBtn = document.getElementById("dotToggleSecondaryBtn");
    const dotSecState = document.getElementById("dotSecState");
    if (dotSecBtn) dotSecBtn.classList.toggle("active-toggle", showSec);
    if (dotSecState) dotSecState.textContent = showSec ? "مُفعّل" : "مُخفي";

    const dotSentBtn = document.getElementById("dotToggleSentenceModeBtn");
    const dotSentState = document.getElementById("dotSentState");
    if (dotSentBtn) dotSentBtn.classList.toggle("active-syntax", sentMode);
    if (dotSentState) dotSentState.textContent = sentMode ? "مُفعّل" : "مُغلق";
  }

  function renderStory(storyId) {
    const story = window.LBStorage.getStoryById(storyId);
    if (!story) return;
    currentStory = story;
    allParaTransOpen = false;
    closeSecMiniPill();
    closeVocabPopup(true);

    const coverSrc = window.LBStorage.getStoryCover(story);
    const cleanWords = countWords(getPureGermanText(story));
    const cat = window.LeseBrueckeRegistry.getCategoryById(story.category);
    const secCount = Object.keys(story.secondaryVocab || {}).length;

    const banner = document.getElementById("readerBanner");
    banner.innerHTML = `
      <img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(story.titleDe)}" />
      <div class="reader-banner-overlay">
        <h2>${escapeHtml(story.titleDe)}</h2>
        <p class="subtitle-ar">${escapeHtml(story.titleAr)}</p>
        <div class="banner-meta-chips">
          <span class="banner-chip ltr-isolate">${escapeHtml(story.level)}</span>
          <span class="banner-chip">${cat.icon} ${escapeHtml(cat.labelAr)}</span>
          <span class="banner-chip">📝 ${cleanWords} كلمة</span>
          <span class="banner-chip">🔴 ${(story.vocab || []).length} أساسية</span>
          ${secCount ? `<span class="banner-chip">💠 ${secCount} ثانوية</span>` : ""}
          ${(() => {
            const fl = window.LBStorage.getStoryFluencyScore ? window.LBStorage.getStoryFluencyScore(story) : null;
            return fl ? `<span class="banner-chip" id="bannerFluencyChip">🎯 سلاسة: <b class="ltr-isolate num-tab">${fl.pct}%</b></span>` : "";
          })()}
        </div>
      </div>
    `;

    updateDoneButton();
    syncReaderModeClasses();

    const lookupSec = buildSecondaryLookup(story.secondaryVocab);
    const customList = window.LBStorage.getCustomVocabForStory(story.id);
    const customTokSet = new Set();
    customList.forEach((cv) => (cv.tokenKeys || []).forEach((k) => customTokSet.add(k)));

    const container = document.getElementById("readerTextContainer");
    const transList = Array.isArray(story.paragraphTranslationsAr) ? story.paragraphTranslationsAr : [];

    const htmlParagraphs = (story.paragraphs || []).map((para, pIdx) => {
      const innerHtml = renderParagraphWithSentences(para, pIdx, story, lookupSec, customTokSet);
      const arTrans = transList[pIdx] || "";
      const hasComplexInPara = Array.isArray(story.sentences) && Array.isArray(story.sentences[pIdx])
        && story.sentences[pIdx].some((s) => s.isComplex);

      const transBtn = arTrans
        ? `<button class="para-trans-btn" data-toggle-para="${pIdx}" aria-expanded="false"><span>🌐</span><span>ترجمة الفقرة</span><span class="para-trans-chevron">▾</span></button>`
        : `<button class="para-trans-btn" data-gt-para="${pIdx}"><span>🌐</span><span>ترجمة بجوجل</span></button>`;

      const sentInspectBtn = `<button class="para-trans-btn syntax-pill" data-inspect-para="${pIdx}"><span>🔍</span><span>${hasComplexInPara ? "تحليل الجمل ✦" : "ترجمة الجمل"}</span></button>`;

      return `
        <div class="paragraph-block" data-p-idx="${pIdx}">
          <p class="de-para">${innerHtml}</p>
          <div class="para-tools-row">
            <button class="para-trans-btn audio-pill" data-read-para="${pIdx}" title="بدء القراءة الصوتية التفاعلية من هذه الفقرة"><span>▶</span><span>استمع</span></button>
            ${sentInspectBtn}
            ${transBtn}
          </div>
          ${arTrans ? `
            <div class="para-trans-drawer" id="paraTrans-${pIdx}">
              <div class="para-trans-inner">
                <div class="para-trans-card">${escapeHtml(arTrans)}</div>
              </div>
            </div>
          ` : ""}
        </div>
      `;
    });

    container.innerHTML = htmlParagraphs.join("");

    // Wire per-paragraph translation drawers
    container.querySelectorAll("[data-toggle-para]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = btn.dataset.togglePara;
        const drawer = document.getElementById(`paraTrans-${idx}`);
        if (!drawer) return;
        const isOpen = drawer.classList.toggle("open");
        btn.classList.toggle("open", isOpen);
        btn.setAttribute("aria-expanded", String(isOpen));
      });
    });

    // Wire per-paragraph interactive German read-aloud trigger
    container.querySelectorAll("[data-read-para]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (window.LBAudioReader) window.LBAudioReader.startFromParagraph(Number(btn.dataset.readPara));
      });
    });

    // Wire per-paragraph sentence analyzer button (opens first complex sentence or sentence 0)
    container.querySelectorAll("[data-inspect-para]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pIdx = Number(btn.dataset.inspectPara);
        const cleanPara = extractCleanGermanParagraphs(story)[pIdx] || "";
        const targetIdx = 0; // Always start calmly from the FIRST sentence of the paragraph!
        const sentEl = container.querySelector(`.sent-span[data-p="${pIdx}"][data-s="0"]`);
        openSentenceInspector(pIdx, targetIdx, sentEl || btn);
      });
    });

    // Fallback Google Translate for future custom stories lacking paragraphTranslationsAr
    container.querySelectorAll("[data-gt-para]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pIdx = Number(btn.dataset.gtPara);
        const cleanText = extractCleanGermanParagraphs(story)[pIdx] || "";
        openGoogleTranslatePopup({
          text: cleanText,
          sentenceDe: cleanText,
          sentenceAr: "",
          pIdx,
          tokenKeys: [],
          anchorEl: btn
        });
      });
    });

    updateReaderWordProgress();
    window.LBQuiz.renderExercises(story);
    if (window.LBAudioReader) window.LBAudioReader.onStoryChanged();
    if (window.LBLabs) window.LBLabs.onStoryRendered(story);
  }

  // Delegated single-bind interaction listener for the entire reader container (zero duplicate listeners!)
  function wireReaderDelegatedEvents(container) {
    let pressTimer = null;
    let startX = 0;
    let startY = 0;
    let pressedEl = null;

    function cancelPress() {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      if (pressedEl) { pressedEl.classList.remove("pressing"); pressedEl = null; }
    }

    container.addEventListener("pointerdown", (e) => {
      const settings = window.LBStorage.getState().settings;
      if (settings.simpleMode || settings.sentenceMode || settings.longPressAction === "off") return;
      const tok = e.target.closest(".w-tok");
      if (!tok || e.button === 2) return;

      cancelPress();
      pressedEl = tok;
      startX = e.clientX;
      startY = e.clientY;
      tok.classList.add("pressing");

      pressTimer = setTimeout(() => {
        const el = pressedEl;
        cancelPress();
        if (!el) return;
        suppressClickUntil = Date.now() + 600;
        if (navigator.vibrate) {
          try { navigator.vibrate(18); } catch (err) {}
        }
        try { window.getSelection().removeAllRanges(); } catch (err) {}
        handleWordLongPress(el);
      }, 340);
    }, { passive: true });

    container.addEventListener("pointermove", (e) => {
      if (!pressTimer) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 12) cancelPress();
    }, { passive: true });

    container.addEventListener("pointerup", cancelPress, { passive: true });
    container.addEventListener("pointercancel", cancelPress, { passive: true });

    container.addEventListener("contextmenu", (e) => {
      const settings = window.LBStorage.getState().settings;
      if (settings.longPressAction !== "off" && e.target.closest(".w-tok")) {
        e.preventDefault();
      }
    });

    // Click router: Sentence Mode -> Primary Word -> Manual Note -> Secondary Word -> Instant Word Translate!
    container.addEventListener("click", (e) => {
      if (Date.now() < suppressClickUntil) return;
      const selStr = (window.getSelection() || "").toString().trim();
      if (selStr.length > 0) return;

      if (!currentStory) return;
      const settings = window.LBStorage.getState().settings;
      if (settings.simpleMode) return;

      // 0. If Active Cloze / Kasus Trainer blank clicked
      if (window.LBLabs && window.LBLabs.handleReaderBlankClick(e.target)) {
        e.stopPropagation();
        return;
      }

      // 1. If Sentence Mode is ON -> tapping any sentence opens Sentence Inspector
      if (settings.sentenceMode) {
        const sentEl = e.target.closest(".sent-span");
        if (sentEl) {
          e.stopPropagation();
          closeSecMiniPill();
          openSentenceInspector(Number(sentEl.dataset.p), Number(sentEl.dataset.s), sentEl);
          return;
        }
      }

      // 2. Primary target word (3-choice interactive quiz)
      const primaryEl = e.target.closest(".target-word");
      if (primaryEl) {
        e.stopPropagation();
        closeSecMiniPill();
        openVocabPopup(primaryEl, primaryEl.dataset.wordId);
        return;
      }

      // 3. Regular word token: Manual Note -> Secondary Pill -> Instant Google/Manual Action on Tap!
      const tok = e.target.closest(".w-tok");
      if (!tok) return;

      const tokKey = tok.dataset.tok;
      const customEntry = window.LBStorage.findCustomVocabByToken(currentStory.id, tokKey);
      if (customEntry) {
        e.stopPropagation();
        closeSecMiniPill();
        openCustomNoteViewPopup(tok, customEntry);
        return;
      }

      if (settings.showSecondaryWords && tok.dataset.secAr) {
        e.stopPropagation();
        window.LBStorage.recordStoryFriction(currentStory.id, "secondary", tok.textContent.trim());
        openSecMiniPill(tok, tok.textContent.trim(), tok.dataset.secAr);
        return;
      }

      // Single-tap instant translation on any plain German word when enabled!
      if (settings.tapTranslatePlain !== false && settings.longPressAction !== "off") {
        e.stopPropagation();
        handleWordLongPress(tok);
      }
    });

    container.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const primaryEl = e.target.closest(".target-word");
      if (primaryEl) {
        e.preventDefault();
        openVocabPopup(primaryEl, primaryEl.dataset.wordId);
      }
    });
  }

  // Ultra-Minimal Secondary Word Translation Pill (Strictly Meaning Only, Zero Explanation)
  function openSecMiniPill(anchorEl, wordDe, meaningAr) {
    const pill = document.getElementById("secMiniPill");
    if (!pill) return;

    pill.innerHTML = `
      <span class="sec-pill-de">${escapeHtml(wordDe)}</span>
      <span class="sec-pill-sep">•</span>
      <span class="sec-pill-ar">${escapeHtml(meaningAr)}</span>
      <button class="sec-pill-gt" id="secPillGtBtn" title="ترجمة جوجل وحفظ الكلمة">🌐</button>
    `;
    pill.querySelector("#secPillGtBtn").addEventListener("click", (ev) => {
      ev.stopPropagation();
      closeSecMiniPill();
      const ctx = buildContextFromWordEl(anchorEl, Number(anchorEl.dataset.p || 0));
      openGoogleTranslatePopup(ctx);
    });
    pill.classList.add("open");

    const rect = anchorEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pw = pill.offsetWidth || 160;
    const ph = pill.offsetHeight || 36;

    let left = rect.left + rect.width / 2 - pw / 2;
    left = Math.max(10, Math.min(left, vw - pw - 10));

    let top = rect.top - ph - 10;
    if (top < 10) top = Math.min(vh - ph - 10, rect.bottom + 10);

    pill.style.left = `${left}px`;
    pill.style.top = `${top}px`;
  }

  function closeSecMiniPill() {
    const pill = document.getElementById("secMiniPill");
    if (pill) pill.classList.remove("open");
  }

  // V14.5: Continuous Whole-Story Sentence Index + Rich Vocab Highlighting + Touch Swipe!
  let activeSentNavState = null; // { pIdx, sIdx, flatIdx, totalCount, goPrev, goNext }
  let sentSwipeWired = false;

  function getAllStorySentencesFlat(story) {
    if (!story) return [];
    const cleanParas = extractCleanGermanParagraphs(story);
    const flat = [];
    cleanParas.forEach((cleanPara, pIdx) => {
      const sents = getSentencesForParagraph(story, pIdx, cleanPara);
      sents.forEach((sentObj, sIdx) => {
        flat.push({
          globalIdx: flat.length,
          pIdx,
          sIdx,
          paraSentCount: sents.length,
          sentObj
        });
      });
    });
    return flat;
  }

  function buildRichSentenceInspectorHtml(story, pIdx, sIdx, sentsInPara, sentObj) {
    const sentenceDe = String((sentObj && sentObj.de) || "");
    const vocabById = new Map((story.vocab || []).map((v) => [v.id, v]));
    const lookupSec = buildSecondaryLookup(story.secondaryVocab || {});
    const customList = window.LBStorage.getCustomVocabForStory(story.id) || [];
    const customByWord = new Map();
    customList.forEach((cv) => {
      if (cv && cv.wordDe) customByWord.set(cv.wordDe.trim().toLowerCase(), cv);
    });

    const rawPara = (story.paragraphs || [])[pIdx] || "";
    const parsedPara = parseRawParagraphSegments(rawPara);
    const segments = (parsedPara && Array.isArray(parsedPara.segments)) ? parsedPara.segments : [];
    const cleanPara = (parsedPara && typeof parsedPara.cleanText === "string") ? parsedPara.cleanText : segments.map((s) => s.text).join("");

    // Cumulative offset search handles even identical repeated sentences inside the same paragraph!
    let searchCursor = 0;
    if (Array.isArray(sentsInPara) && sIdx > 0) {
      for (let i = 0; i < sIdx; i++) {
        const prevDe = String((sentsInPara[i] && sentsInPara[i].de) || "");
        if (!prevDe) continue;
        const pos = cleanPara.indexOf(prevDe, searchCursor);
        if (pos >= 0) searchCursor = pos + prevDe.length;
      }
    }
    let sentOffsetInPara = cleanPara.indexOf(sentenceDe, searchCursor);
    if (sentOffsetInPara < 0) sentOffsetInPara = cleanPara.indexOf(sentenceDe);

    const primarySpans = [];
    if (sentOffsetInPara >= 0) {
      const sentEndInPara = sentOffsetInPara + sentenceDe.length;
      segments.forEach((seg) => {
        if (seg.type !== "primary") return;
        if (seg.start >= sentOffsetInPara && seg.end <= sentEndInPara) {
          const vObj = vocabById.get(seg.wordId || seg.id);
          if (vObj) {
            primarySpans.push({
              start: seg.start - sentOffsetInPara,
              end: seg.end - sentOffsetInPara,
              vocabObj: vObj,
              surface: seg.text
            });
          }
        }
      });
    }
    primarySpans.sort((a, b) => a.start - b.start);

    const foundItems = [];
    const seenKeys = new Map();
    const pushItem = (item) => {
      const k = `${item.kind}::${item.key.toLowerCase()}`;
      if (seenKeys.has(k)) return seenKeys.get(k);
      item.idx = foundItems.length;
      seenKeys.set(k, item.idx);
      foundItems.push(item);
      return item.idx;
    };

    const renderPlainSlice = (sliceText, baseOffset) => {
      const wordRe = window.LBUtils.makeGermanWordRegex();
      let html = "";
      let last = 0;
      let m;
      while ((m = wordRe.exec(sliceText)) !== null) {
        if (m.index > last) html += escapeHtml(sliceText.slice(last, m.index));
        const w = m[0];
        const chStart = baseOffset + m.index;
        const chEnd = baseOffset + wordRe.lastIndex;
        const customHit = customByWord.get(w.toLowerCase()) || null;
        const secMeaning = lookupSec(w);

        if (customHit) {
          const itemIdx = pushItem({
            kind: "note",
            key: customHit.wordDe,
            wordDe: customHit.wordDe,
            surface: w,
            meaningAr: customHit.meaningAr || "",
            lemma: "ملاحظتك المحفوظة",
            grammarNote: customHit.grammarNote || ""
          });
          html += `<span class="inline-read-tok sent-tok-note" data-ch-start="${chStart}" data-ch-end="${chEnd}" data-sent-vocab-idx="${itemIdx}" title="اضغط لمعنى الكلمة">${escapeHtml(w)}</span>`;
        } else if (secMeaning) {
          const itemIdx = pushItem({
            kind: "secondary",
            key: w,
            wordDe: w,
            surface: w,
            meaningAr: secMeaning,
            lemma: "كلمة مساعدة / صعبة",
            grammarNote: ""
          });
          html += `<span class="inline-read-tok sent-tok-sec" data-ch-start="${chStart}" data-ch-end="${chEnd}" data-sent-vocab-idx="${itemIdx}" title="اضغط لمعنى الكلمة">${escapeHtml(w)}</span>`;
        } else {
          html += `<span class="inline-read-tok" data-ch-start="${chStart}" data-ch-end="${chEnd}">${escapeHtml(w)}</span>`;
        }
        last = wordRe.lastIndex;
      }
      if (last < sliceText.length) html += escapeHtml(sliceText.slice(last));
      return html;
    };

    let outHtml = "";
    let cursor = 0;
    primarySpans.forEach((ps) => {
      if (ps.start < cursor) return;
      if (ps.start > cursor) {
        outHtml += renderPlainSlice(sentenceDe.slice(cursor, ps.start), cursor);
      }
      const v = ps.vocabObj;
      const itemIdx = pushItem({
        kind: "primary",
        key: v.id,
        wordDe: v.wordDe || ps.surface,
        surface: ps.surface,
        meaningAr: v.meaningAr || "",
        lemma: v.lemma || "",
        grammarNote: v.grammarNote || "",
        contextNoteAr: v.contextNoteAr || ""
      });
      outHtml += `<span class="inline-read-tok sent-tok-primary" data-ch-start="${ps.start}" data-ch-end="${ps.end}" data-sent-vocab-idx="${itemIdx}" title="كلمة أساسية — اضغط للتفاصيل">${escapeHtml(ps.surface)}</span>`;
      cursor = ps.end;
    });

    if (cursor < sentenceDe.length) {
      outHtml += renderPlainSlice(sentenceDe.slice(cursor), cursor);
    }

    const rank = { primary: 0, note: 1, secondary: 2 };
    const sortedItems = foundItems.slice().sort((a, b) => rank[a.kind] - rank[b.kind]);
    return { html: outHtml, items: foundItems, sortedItems };
  }

  function ensureSentenceSwipeListeners(popup) {
    if (!popup || sentSwipeWired) return;
    sentSwipeWired = true;

    let startX = 0, startY = 0, curDx = 0, tracking = false, horizontalLocked = false;

    popup.addEventListener("touchstart", (e) => {
      if (!popup.classList.contains("syntax-theme") || !popup.classList.contains("open") || !activeSentNavState) return;
      if (e.touches.length !== 1) return;
      const tgt = e.target;
      if (tgt && tgt.closest("input, textarea, select, .sent-stepper-strip, .sent-vocab-chips")) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      curDx = 0;
      tracking = true;
      horizontalLocked = false;
      popup.style.transition = "none";
    }, { passive: true });

    popup.addEventListener("touchmove", (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (!horizontalLocked) {
        if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) {
          tracking = false;
          popup.style.transform = "";
          popup.style.transition = "";
          return;
        }
        if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          horizontalLocked = true;
        }
      }
      if (horizontalLocked) {
        curDx = dx;
        const damped = Math.max(-72, Math.min(72, dx * 0.45));
        popup.style.transform = `translateX(${damped}px)`;
      }
    }, { passive: true });

    const finishSwipe = () => {
      if (!tracking) return;
      tracking = false;
      popup.style.transition = "transform 0.18s ease";
      popup.style.transform = "";
      if (horizontalLocked && activeSentNavState) {
        // Swipe Left (dx < -52) -> Next sentence (`التالية ←`) | Swipe Right (dx > 52) -> Prev sentence (`→ السابقة`)
        if (curDx < -52 && activeSentNavState.goNext) {
          if (window.LBSfx) window.LBSfx.vibrate(10);
          activeSentNavState.goNext();
        } else if (curDx > 52 && activeSentNavState.goPrev) {
          if (window.LBSfx) window.LBSfx.vibrate(10);
          activeSentNavState.goPrev();
        }
      }
      setTimeout(() => { popup.style.transition = ""; }, 190);
    };

    popup.addEventListener("touchend", finishSwipe, { passive: true });
    popup.addEventListener("touchcancel", finishSwipe, { passive: true });

    document.addEventListener("keydown", (e) => {
      if (!activeSentNavState || !popup.classList.contains("open") || !popup.classList.contains("syntax-theme")) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft" && activeSentNavState.goNext) {
        e.preventDefault();
        activeSentNavState.goNext();
      } else if (e.key === "ArrowRight" && activeSentNavState.goPrev) {
        e.preventDefault();
        activeSentNavState.goPrev();
      }
    });
  }

  function openSentenceInspector(pIdx, sIdx, anchorEl, slideDir = null) {
    try {
      openSentenceInspectorCore(pIdx, sIdx, anchorEl, slideDir);
    } catch (fatalErr) {
      console.error("[LeseBrücke SentenceInspector fatal]", fatalErr);
      try {
        const cleanPara = currentStory ? (extractCleanGermanParagraphs(currentStory)[pIdx] || "") : "";
        const sents = currentStory ? getSentencesForParagraph(currentStory, pIdx, cleanPara) : [];
        const fallbackObj = sents[sIdx] || { de: cleanPara, ar: "" };
        const popup = document.getElementById("vocabPopup");
        const backdrop = document.getElementById("vocabPopupBackdrop");
        if (popup && backdrop) {
          popup.classList.add("syntax-theme", "open");
          backdrop.classList.add("open");
          popup.innerHTML = `
            <div class="popup-header" style="margin-bottom:10px;">
              <strong style="color:var(--syntax-accent);">💬 ترجمة الجملة</strong>
              <button class="icon-btn" id="sentFallbackCloseBtn" style="width:32px;height:32px;">✕</button>
            </div>
            <div class="sent-inspect-de">${escapeHtml(fallbackObj.de || "")}</div>
            <div class="sent-inspect-ar">${escapeHtml(fallbackObj.ar || "اضغط إغلاق أو جرّب تحديث التطبيق.")}</div>
          `;
          const cb = popup.querySelector("#sentFallbackCloseBtn");
          if (cb) cb.addEventListener("click", () => closeVocabPopup(false));
          positionPopup(anchorEl, popup);
        }
      } catch (e2) {}
      if (window.LBApp && window.LBApp.showToast) {
        window.LBApp.showToast("⚠️ حدث خطأ عرضي في نافذة الجملة: " + (fatalErr && fatalErr.message ? fatalErr.message : ""));
      }
    }
  }

  function openSentenceInspectorCore(pIdx, sIdx, anchorEl, slideDir = null) {
    if (!currentStory) return;
    if (window.LBAudioReader && window.LBAudioReader.stopInlineGerman) window.LBAudioReader.stopInlineGerman();
    if (window.LBLabs && window.LBLabs.cleanupMirrorRecording) window.LBLabs.cleanupMirrorRecording();

    const flatList = getAllStorySentencesFlat(currentStory);
    const curFlatPos = flatList.findIndex((x) => x.pIdx === pIdx && x.sIdx === sIdx);
    if (curFlatPos < 0) return;

    const cleanPara = extractCleanGermanParagraphs(currentStory)[pIdx] || "";
    const sents = getSentencesForParagraph(currentStory, pIdx, cleanPara);
    const sentObj = sents[sIdx];
    if (!sentObj) return;

    const prevEntry = curFlatPos > 0 ? flatList[curFlatPos - 1] : null;
    const nextEntry = curFlatPos < flatList.length - 1 ? flatList[curFlatPos + 1] : null;

    const goPrev = prevEntry ? () => openSentenceInspector(prevEntry.pIdx, prevEntry.sIdx, null, "prev") : null;
    const goNext = nextEntry ? () => openSentenceInspector(nextEntry.pIdx, nextEntry.sIdx, null, "next") : null;
    activeSentNavState = { pIdx, sIdx, flatIdx: curFlatPos, totalCount: flatList.length, goPrev, goNext };

    if (activeSentEl) activeSentEl.classList.remove("active-sent");
    const realSentEl = document.querySelector(`#readerTextContainer .sent-span[data-p="${pIdx}"][data-s="${sIdx}"]`);
    activeSentEl = realSentEl || null;
    if (activeSentEl) {
      activeSentEl.classList.add("active-sent");
      if (slideDir) {
        try { activeSentEl.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
      }
    }

    const popup = document.getElementById("vocabPopup");
    const backdrop = document.getElementById("vocabPopupBackdrop");
    const wasAlreadyOpen = popup.classList.contains("open");
    popup.classList.add("syntax-theme");
    ensureSentenceSwipeListeners(popup);

    let richSent;
    try {
      richSent = buildRichSentenceInspectorHtml(currentStory, pIdx, sIdx, sents, sentObj);
    } catch (err) {
      console.error("[LeseBrücke SentenceInspector] fallback:", err);
      richSent = { html: escapeHtml(sentObj.de || ""), items: [], sortedItems: [] };
    }
    const hasSyntax = !!sentObj.isComplex && !!sentObj.explanationAr;
    const chunksHtml = (sentObj.chunks || []).map((ch) => `
      <div class="syntax-chunk">
        <span class="part">${escapeHtml(ch.part)}</span>
        <span class="role">${escapeHtml(ch.role)}</span>
      </div>
    `).join("");

    const sentPillsHtml = sents.length > 1 ? `
      <div class="sent-stepper-strip" id="sentStepperStrip">
        ${sents.map((s, idx) => `
          <button type="button" class="sent-step-chip ${idx === sIdx ? "active" : ""} ${s.isComplex ? "has-rule" : ""}" data-jump-sent="${idx}" title="الجملة ${idx + 1}${s.isComplex ? " — بها شرح تركيب" : ""}">
            <span class="num-tab">${idx + 1}</span>${s.isComplex ? `<span class="sent-step-star">✦</span>` : ""}
          </button>
        `).join("")}
      </div>
    ` : "";

    const sentVocabStripHtml = richSent.sortedItems.length ? `
      <div class="sent-vocab-strip" id="sentVocabStrip">
        <div class="sent-vocab-strip-head">
          <span>💎 كلمات الجملة (${richSent.sortedItems.length}) — اضغط لأي كلمة للتفاصيل:</span>
        </div>
        <div class="sent-vocab-chips">
          ${richSent.sortedItems.map((it) => `
            <button type="button" class="sent-vocab-chip is-${it.kind}" data-sent-vocab-idx="${it.idx}">
              <strong class="ltr-isolate">${escapeHtml(it.wordDe)}</strong>
              <span>${escapeHtml(it.meaningAr)}</span>
            </button>
          `).join("")}
        </div>
        <div class="sent-vocab-detail" id="sentVocabDetailBox" style="display:none;"></div>
      </div>
    ` : "";

    const syntaxDropdownHtml = hasSyntax ? `
      <div class="sent-accordion" id="sentSyntaxAccordion">
        <button type="button" class="sent-accordion-trigger" id="sentSyntaxToggleBtn" aria-expanded="false">
          <span class="sent-acc-title">
            <span>🔎</span>
            <span>تقسيم وشرح تركيب الجملة${sentObj.ruleTitle ? ` <small class="sent-acc-sub">(${escapeHtml(sentObj.ruleTitle)})</small>` : ""}</span>
          </span>
          <span class="sent-acc-chevron">▾</span>
        </button>
        <div class="sent-accordion-body">
          <div class="sent-accordion-inner">
            <div class="syntax-box" style="margin:0; border:none; border-radius:0 0 13px 13px;">
              ${sentObj.ruleTitle ? `<div style="font-size:12.6px; font-weight:800; color:var(--syntax-accent); margin-bottom:8px;">${escapeHtml(sentObj.ruleTitle)}</div>` : ""}
              ${chunksHtml ? `<div class="syntax-chunks">${chunksHtml}</div>` : ""}
              <p class="syntax-explain">${escapeHtml(sentObj.explanationAr)}</p>
            </div>
          </div>
        </div>
      </div>
    ` : "";

    const miniExHtml = sentObj.miniExercise ? `
      <div class="sent-accordion ex-accordion" id="sentMiniExAccordion">
        <button type="button" class="sent-accordion-trigger" id="sentMiniExToggleBtn" aria-expanded="false">
          <span class="sent-acc-title">
            <span>⚡</span>
            <span>تمرين اختياري سريع على هذا التركيب</span>
          </span>
          <span class="sent-acc-chevron">▾</span>
        </button>
        <div class="sent-accordion-body">
          <div class="sent-accordion-inner">
            <div class="mini-ex-box" id="sentMiniExBox" style="margin:0; border:none; border-radius:0 0 13px 13px;">
              <p class="quiz-q-de" style="font-size:14.2px; margin-bottom:4px;">${escapeHtml(sentObj.miniExercise.promptDe)}</p>
              <p class="quiz-q-ar" style="font-size:12.4px; margin-bottom:8px;">${escapeHtml(sentObj.miniExercise.promptAr)}</p>
              <div class="popup-options" style="gap:6px;">
                ${(sentObj.miniExercise.options || []).map((opt, idx) => `
                  <button class="quiz-choice-btn" style="padding:8px 11px; font-size:13.5px;" data-mini-opt="${idx}">${escapeHtml(opt)}</button>
                `).join("")}
              </div>
              <div class="quiz-feedback" id="sentMiniExFb"></div>
            </div>
          </div>
        </div>
      </div>
    ` : "";

    const arBlock = sentObj.ar
      ? `<div class="sent-inspect-ar">${escapeHtml(sentObj.ar)}</div>`
      : `<div class="sent-inspect-ar" style="color:var(--text-secondary); font-size:13.5px;">لا توجد ترجمة مدمجة لهذه الجملة — اضغط زر 🌐 لترجمتها فوراً عبر جوجل.</div>`;

    const slideCls = slideDir === "next" ? "sent-slide-next" : (slideDir === "prev" ? "sent-slide-prev" : "");

    popup.innerHTML = `
      <div class="sent-inspector-body ${slideCls}">
        <div class="popup-header" style="margin-bottom:8px;">
          <div>
            <div style="font-size:15px; font-weight:800; color:var(--syntax-accent);">
              ${hasSyntax ? "🧩 ترجمة وتحليل الجملة" : "💬 ترجمة الجملة"}
            </div>
            <div style="font-size:11.5px; color:var(--text-secondary);">
              الفقرة ${pIdx + 1} • جملة <span class="ltr-isolate num-tab">${sIdx + 1}/${sents.length}</span> • النص <span class="ltr-isolate num-tab" style="color:var(--syntax-accent); font-weight:800;">${curFlatPos + 1}/${flatList.length}</span>
            </div>
          </div>
          <div class="popup-tools">
            <button class="icon-btn" id="sentQuoteCardBtn" title="حفظ الجملة كبطاقة اقتباس مصوّرة PNG" style="width:32px;height:32px;font-size:14px;">🖼️</button>
            <button class="icon-btn ${window.LBStorage.isPhraseSaved(sentObj.de) ? "starred" : ""}" id="sentStarPhraseBtn" title="حفظ الجملة كقالب جاهز في بنك التعبيرات" style="width:32px;height:32px;font-size:15px;">${window.LBStorage.isPhraseSaved(sentObj.de) ? "★" : "☆"}</button>
            <button class="icon-btn" id="sentGtBtn" title="ترجمة جوجل" style="width:32px;height:32px;font-size:14px;">🌐</button>
            <button class="icon-btn" id="sentSpeakBtn" title="استماع للجملة" style="width:32px;height:32px;font-size:14px;">🔊</button>
            <button class="icon-btn" id="sentCloseBtn" title="إغلاق" style="width:32px;height:32px;font-size:13px;">✕</button>
          </div>
        </div>

        ${sentPillsHtml}

        <div class="sent-inspect-de sent-de-tappable" id="sentInspectDeBox" title="اضغط على أي كلمة ملوّنة لمعناها، أو على المساحة الفارغة للاستماع">${richSent.html}</div>
        ${sentVocabStripHtml}
        ${arBlock}
        <div class="mirror-bar" id="sentVoiceMirrorBar"></div>

        ${syntaxDropdownHtml}
        ${miniExHtml}
        <div class="ai-inline-explain-wrap">
          <button type="button" class="btn btn-info btn-sm" id="popupAiExplainBtn" style="width:100%;">🤖 لماذا جاءت هكذا؟ (شرح المعلم الذكي للإعراب والتركيب)</button>
          <div id="popupAiExplainBox" style="display:none; margin-top:8px;"></div>
        </div>

        <div class="sent-swipe-hint">↔ اسحب يميناً أو يساراً للتنقل المتصل عبر جميع جمل النص (${curFlatPos + 1}/${flatList.length})</div>

        <div class="sent-nav-row">
          <button class="btn btn-secondary btn-sm" id="sentPrevBtn" ${!prevEntry ? "disabled style='opacity:.4;'" : ""}>→ السابقة</button>
          <button class="btn btn-secondary btn-sm" id="sentCopyBtn">📋 نسخ الجملة</button>
          <button class="btn btn-secondary btn-sm" id="sentNextBtn" ${!nextEntry ? "disabled style='opacity:.4;'" : ""}>التالية ←</button>
        </div>
      </div>
    `;

    backdrop.classList.add("open");
    popup.classList.add("open");
    popup.scrollTop = 0;
    if (!wasAlreadyOpen && window.LBHistory) window.LBHistory.pushOverlay("vocabPopup");
    // Keep desktop popup calmly anchored during continuous swipe/arrow navigation (avoids jumping during smooth scroll!)
    if (!wasAlreadyOpen || !slideDir || window.innerWidth <= 640) {
      positionPopup(anchorEl || realSentEl, popup);
    }

    popup.querySelector("#sentCloseBtn").addEventListener("click", () => closeVocabPopup(false));
    const sentSpeakBtn = popup.querySelector("#sentSpeakBtn");
    const sentDeBox = popup.querySelector("#sentInspectDeBox");
    const detailBox = popup.querySelector("#sentVocabDetailBox");
    let inlineActiveEl = null;
    let activeVocabIdx = -1;

    const clearInlineWordHl = () => {
      if (inlineActiveEl) {
        inlineActiveEl.classList.remove("reading-word");
        inlineActiveEl = null;
      }
    };

    const showInlineVocabDetail = (vIdx) => {
      const item = richSent.items[vIdx];
      if (!item || !detailBox) return;
      if (activeVocabIdx === vIdx && detailBox.style.display === "block") {
        detailBox.style.display = "none";
        activeVocabIdx = -1;
        popup.querySelectorAll(".sent-vocab-chip.active").forEach((c) => c.classList.remove("active"));
        return;
      }
      activeVocabIdx = vIdx;
      popup.querySelectorAll(".sent-vocab-chip").forEach((c) => c.classList.toggle("active", Number(c.dataset.sentVocabIdx) === vIdx));
      const kindBadge = item.kind === "primary" ? "🔴 أساسية" : (item.kind === "note" ? "⭐ ملاحظتك" : "💠 مساعدة");
      detailBox.style.display = "block";
      detailBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <strong class="ltr-isolate" style="font-family:var(--font-de); font-size:15px;">${escapeHtml(item.wordDe)}</strong>
            <span class="sent-v-kind is-${item.kind}">${kindBadge}</span>
          </div>
          <button type="button" class="icon-btn" id="sentVocabDetailSpeakBtn" title="نطق الكلمة" style="width:28px;height:28px;font-size:12px;">🔊</button>
        </div>
        <div style="font-size:13.8px; font-weight:800; color:var(--accent); margin-bottom:3px;">${escapeHtml(item.meaningAr)}</div>
        ${item.lemma ? `<div class="ltr-isolate" style="font-size:11.6px; color:var(--text-secondary); text-align:left; font-family:var(--font-de);">${escapeHtml(item.lemma)}</div>` : ""}
        ${item.grammarNote ? `<div style="font-size:11.8px; color:var(--text-secondary); margin-top:3px; line-height:1.5;">📌 ${escapeHtml(item.grammarNote)}</div>` : ""}
        ${item.contextNoteAr ? `<div style="font-size:11.8px; color:var(--text-secondary); margin-top:2px; line-height:1.5;">💡 ${escapeHtml(item.contextNoteAr)}</div>` : ""}
      `;
      const spk = detailBox.querySelector("#sentVocabDetailSpeakBtn");
      if (spk) spk.addEventListener("click", (ev) => { ev.stopPropagation(); speakGerman(item.wordDe); });
    };

    popup.querySelectorAll("[data-sent-vocab-idx]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        showInlineVocabDetail(Number(el.dataset.sentVocabIdx));
      });
    });

    sentSpeakBtn.addEventListener("click", () => {
      if (!window.LBAudioReader || !window.LBAudioReader.speakInlineGerman) {
        speakGerman(sentObj.de);
        return;
      }
      if (window.LBAudioReader.isInlinePlaying()) {
        window.LBAudioReader.stopInlineGerman();
        clearInlineWordHl();
        sentSpeakBtn.textContent = "🔊";
        sentSpeakBtn.classList.remove("inline-speaking");
        return;
      }
      const wordEls = sentDeBox ? Array.from(sentDeBox.querySelectorAll(".inline-read-tok")) : [];
      const setActive = (el) => {
        if (!el || el === inlineActiveEl) return;
        clearInlineWordHl();
        inlineActiveEl = el;
        inlineActiveEl.classList.add("reading-word");
      };

      window.LBAudioReader.speakInlineGerman(sentObj.de, {
        wordEls,
        onStart: () => {
          sentSpeakBtn.textContent = "⏹";
          sentSpeakBtn.classList.add("inline-speaking");
        },
        onWordEl: (el) => setActive(el),
        onCharIndex: (ci) => {
          const hit = wordEls.find((el) => ci >= Number(el.dataset.chStart) && ci <= Number(el.dataset.chEnd))
            || wordEls.find((el) => Number(el.dataset.chStart) >= ci)
            || wordEls[wordEls.length - 1];
          if (hit) setActive(hit);
        },
        onEnd: () => {
          clearInlineWordHl();
          sentSpeakBtn.textContent = "🔊";
          sentSpeakBtn.classList.remove("inline-speaking");
        }
      });
    });

    if (sentDeBox) {
      sentDeBox.addEventListener("click", (e) => {
        if (e.target && e.target.closest("[data-sent-vocab-idx]")) return;
        sentSpeakBtn.click();
      });
    }

    popup.querySelectorAll("[data-jump-sent]").forEach((pill) => {
      pill.addEventListener("click", () => {
        const nextIdx = Number(pill.dataset.jumpSent);
        if (nextIdx !== sIdx) openSentenceInspector(pIdx, nextIdx, null, nextIdx > sIdx ? "next" : "prev");
      });
    });

    const synBtn = popup.querySelector("#sentSyntaxToggleBtn");
    const synAcc = popup.querySelector("#sentSyntaxAccordion");
    if (synBtn && synAcc) {
      synBtn.addEventListener("click", () => {
        const isOpen = synAcc.classList.toggle("open");
        synBtn.setAttribute("aria-expanded", String(isOpen));
      });
    }

    const exBtn = popup.querySelector("#sentMiniExToggleBtn");
    const exAcc = popup.querySelector("#sentMiniExAccordion");
    if (exBtn && exAcc) {
      exBtn.addEventListener("click", () => {
        const isOpen = exAcc.classList.toggle("open");
        exBtn.setAttribute("aria-expanded", String(isOpen));
      });
    }

    if (window.LBAiTutor && window.LBAiTutor.wireInlineExplainTrigger) {
      window.LBAiTutor.wireInlineExplainTrigger(popup, {
        kind: "sentence",
        targetText: sentObj.de,
        contextSentence: sentObj.de
      });
    }

    popup.querySelector("#sentGtBtn").addEventListener("click", () => launchGoogleTranslateExternal(sentObj.de, false));
    const quoteBtn = popup.querySelector("#sentQuoteCardBtn");
    if (quoteBtn) {
      quoteBtn.addEventListener("click", () => {
        if (window.LBOpenTools) {
          window.LBOpenTools.openQuoteCardStudio({
            de: sentObj.de,
            ar: sentObj.ar || "",
            storyTitle: currentStory ? currentStory.titleDe : "",
            level: currentStory ? currentStory.level : ""
          });
        }
      });
    }
    const starBtn = popup.querySelector("#sentStarPhraseBtn");
    if (starBtn) {
      starBtn.addEventListener("click", () => {
        if (window.LBStorage.isPhraseSaved(sentObj.de)) {
          window.LBStorage.deletePhraseByDe(sentObj.de);
          starBtn.classList.remove("starred");
          starBtn.textContent = "☆";
          window.LBApp.showToast("تمت إزالة الجملة من بنك التعبيرات.");
        } else {
          window.LBStorage.savePhrase({
            de: sentObj.de,
            ar: sentObj.ar || "",
            ruleTag: sentObj.ruleTitle || "",
            storyId: currentStory ? currentStory.id : "",
            storyTitle: currentStory ? currentStory.titleDe : ""
          });
          starBtn.classList.add("starred");
          starBtn.textContent = "★";
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast("★ تم حفظ الجملة في بنك التعبيرات (Phrasebook) ✓");
        }
        window.LBApp.refreshCounters();
      });
    }

    const mirrorBar = popup.querySelector("#sentVoiceMirrorBar");
    if (mirrorBar && window.LBLabs && window.LBLabs.wireVoiceMirrorBar) {
      window.LBLabs.wireVoiceMirrorBar(mirrorBar, sentObj.de);
    }

    popup.querySelector("#sentCopyBtn").addEventListener("click", async () => {
      const ok = await copyTextReliably(sentObj.de);
      if (ok) window.LBApp.showToast("تم نسخ الجملة الألمانية ✓");
    });

    if (goPrev) popup.querySelector("#sentPrevBtn").addEventListener("click", goPrev);
    if (goNext) popup.querySelector("#sentNextBtn").addEventListener("click", goNext);

    if (sentObj.miniExercise) {
      const ex = sentObj.miniExercise;
      const fb = popup.querySelector("#sentMiniExFb");
      popup.querySelectorAll("[data-mini-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const chosen = Number(btn.dataset.miniOpt);
          const isOk = chosen === ex.correctIndex;
          popup.querySelectorAll("[data-mini-opt]").forEach((b) => {
            b.disabled = true;
            if (Number(b.dataset.miniOpt) === ex.correctIndex) b.classList.add("correct");
          });
          if (!isOk) btn.classList.add("wrong");
          if (window.LBSfx) { if (isOk) window.LBSfx.playCorrect(); else window.LBSfx.playWrong(); }
          if (sentObj.ruleTitle) window.LBStorage.recordGrammarAttempt(sentObj.ruleTitle, isOk);
          fb.className = `quiz-feedback show ${isOk ? "ok" : "err"}`;
          fb.textContent = (isOk ? "✓ " : "✕ ") + (ex.feedbackAr || "");
        });
      });
    }
  }

  function buildContextFromWordEl(tokEl, pIdx) {
    const text = tokEl.textContent.trim();
    const tokKey = tokEl.dataset.tok;
    const customEntry = currentStory ? window.LBStorage.findCustomVocabByToken(currentStory.id, tokKey) : null;

    // Extract the EXACT containing sentence (German + its exact Arabic translation, NEVER the entire paragraph!)
    let exactDe = extractContainingSentence(currentStory, pIdx, text);
    let exactAr = "";

    const sentSpan = tokEl.closest ? tokEl.closest(".sent-span") : null;
    if (sentSpan && currentStory && Array.isArray(currentStory.sentences)) {
      const sp = Number(sentSpan.dataset.p);
      const ss = Number(sentSpan.dataset.s);
      const sentObj = currentStory.sentences[sp] && currentStory.sentences[sp][ss];
      if (sentObj) {
        if (sentObj.de) exactDe = sentObj.de;
        if (sentObj.ar) exactAr = sentObj.ar;
      }
    }

    // Fallback: match exactDe inside story.sentences[pIdx] if sentSpan wasn't found
    if (!exactAr && currentStory && Array.isArray(currentStory.sentences) && Array.isArray(currentStory.sentences[pIdx])) {
      const lowWord = text.toLowerCase();
      const hit = currentStory.sentences[pIdx].find(
        (s) => s && s.de && (s.de === exactDe || s.de.toLowerCase().includes(lowWord))
      );
      if (hit) {
        if (hit.de) exactDe = hit.de;
        if (hit.ar) exactAr = hit.ar;
      }
    }

    return {
      text: customEntry ? customEntry.wordDe : text,
      sentenceDe: exactDe,
      sentenceAr: exactAr,
      pIdx,
      tokenKeys: customEntry && customEntry.tokenKeys && customEntry.tokenKeys.length ? customEntry.tokenKeys : [tokKey],
      anchorEl: tokEl,
      anchorRect: tokEl.getBoundingClientRect(),
      customEntry
    };
  }

  function handleWordLongPress(tokEl) {
    if (!currentStory) return;
    const pIdx = Number(tokEl.dataset.p);
    const ctx = buildContextFromWordEl(tokEl, pIdx);
    const action = window.LBStorage.getState().settings.longPressAction || "google_popup";

    closeSecMiniPill();
    if (action === "google_popup") {
      openGoogleTranslatePopup(ctx);
    } else if (action === "google_app") {
      launchGoogleTranslateExternal(ctx.text, false);
    } else if (action === "manual") {
      openManualTranslationPopup(ctx);
    }
  }

  async function openGoogleTranslatePopup(ctx) {
    if (!currentStory) return;
    window.LBStorage.recordStoryFriction(currentStory.id, "manual");
    const popup = document.getElementById("vocabPopup");
    const backdrop = document.getElementById("vocabPopupBackdrop");
    popup.classList.remove("syntax-theme");
    const existing = ctx.customEntry || null;

    popup.innerHTML = `
      <div class="popup-header">
        <div>
          <div class="popup-word-de">${escapeHtml(ctx.text)}</div>
          <div class="popup-lemma-sub">🌐 ترجمة جوجل الفورية (DE → AR)</div>
        </div>
        <div class="popup-tools">
          <button class="icon-btn" id="gtSpeakBtn" title="نطق" style="width:34px;height:34px;font-size:15px;">🔊</button>
          <button class="icon-btn" id="gtCloseBtn" title="إغلاق" style="width:34px;height:34px;font-size:14px;">✕</button>
        </div>
      </div>

      <div class="gt-result-card" id="gtLiveBox">
        <div style="font-size:13.5px; color:var(--text-secondary);">⏳ جارٍ جلب الترجمة من جوجل...</div>
      </div>

      <div class="gt-launch-row">
        <button class="btn btn-info btn-sm" id="gtOpenAppBtn" style="flex:1;">📱 فتح في تطبيق جوجل ↗</button>
        <button class="btn btn-secondary btn-sm" id="gtOpenWebBtn">🌐 نافذة ويب</button>
      </div>

      <div class="manual-form-group">
        <label class="field-label" style="margin:0;">✏️ حفظ / تعديل الترجمة يدوياً في المنصة و Anki:</label>
        <input type="text" class="input-control" id="gtManualMeaningInput" placeholder="اكتب المعنى العربي هنا أو اختره من نتائج جوجل..." value="${escapeHtml(existing ? existing.meaningAr : "")}" />
        <input type="text" class="input-control" id="gtManualNoteInput" placeholder="ملاحظة نحوية اختيارية (مثلاً: der / die / فعل منفصل...)" value="${escapeHtml(existing ? existing.grammarNote : "")}" />
        <button class="btn btn-primary btn-sm" id="gtSaveCustomBtn" style="margin-top:4px;">💾 حفظ الكلمة في المنصة و Anki</button>
      </div>
    `;

    backdrop.classList.add("open");
    popup.classList.add("open");
    if (window.LBHistory) window.LBHistory.pushOverlay("vocabPopup");
    positionPopup(ctx.anchorEl || null, popup, ctx.anchorRect);

    popup.querySelector("#gtCloseBtn").addEventListener("click", () => closeVocabPopup(false));
    popup.querySelector("#gtSpeakBtn").addEventListener("click", () => speakGerman(ctx.text));
    popup.querySelector("#gtOpenAppBtn").addEventListener("click", () => launchGoogleTranslateExternal(ctx.text, false));
    popup.querySelector("#gtOpenWebBtn").addEventListener("click", () => launchGoogleTranslateExternal(ctx.text, true));

    const meaningInput = popup.querySelector("#gtManualMeaningInput");
    const noteInput = popup.querySelector("#gtManualNoteInput");

    popup.querySelector("#gtSaveCustomBtn").addEventListener("click", () => {
      const mVal = meaningInput.value.trim();
      if (!mVal) {
        window.LBApp.showToast("اكتب الترجمة العربية أولاً قبل الحفظ.");
        meaningInput.focus();
        return;
      }
      if (window.LBInsights && window.LBInsights.recordSessionWord) window.LBInsights.recordSessionWord();
      window.LBStorage.saveCustomVocab({
        uid: existing ? existing.uid : null,
        storyId: currentStory.id,
        wordDe: ctx.text,
        meaningAr: mVal,
        grammarNote: noteInput.value.trim(),
        sentenceDe: ctx.sentenceDe,
        sentenceAr: ctx.sentenceAr,
        tokenKeys: ctx.tokenKeys
      });
      refreshTokenVisualStates();
      updateReaderWordProgress();
      window.LBApp.refreshCounters();
      closeVocabPopup();
      window.LBApp.showToast(`تم حفظ «${ctx.text}» في ركن الكلمات و Anki ✓`);
    });

    const liveBox = popup.querySelector("#gtLiveBox");
    async function fetchTranslationWithFallback(queryText) {
      // Provider 1: Google Translate Direct Endpoint
      try {
        const c1 = new AbortController();
        const t1 = setTimeout(() => c1.abort(), 4500);
        const u1 = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=de&tl=ar&dt=t&dt=bd&q=${encodeURIComponent(queryText)}`;
        const r1 = await fetch(u1, { signal: c1.signal });
        clearTimeout(t1);
        if (r1.ok) {
          const data = await r1.json();
          const primary = Array.isArray(data[0]) ? data[0].map((p) => p[0]).filter(Boolean).join("") : "";
          const alts = [];
          if (Array.isArray(data[1])) {
            data[1].forEach((group) => {
              (Array.isArray(group[1]) ? group[1].slice(0, 4) : []).forEach((t) => alts.push(t));
            });
          }
          if (primary) return { primary, alts, source: "Google Translate" };
        }
      } catch (e1) {}

      // Provider 2: MyMemory Fallback (CORS-friendly even from file://)
      try {
        const c2 = new AbortController();
        const t2 = setTimeout(() => c2.abort(), 5000);
        const u2 = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(queryText)}&langpair=de|ar`;
        const r2 = await fetch(u2, { signal: c2.signal });
        clearTimeout(t2);
        if (r2.ok) {
          const d2 = await r2.json();
          const primary = d2 && d2.responseData ? d2.responseData.translatedText : "";
          const alts = Array.isArray(d2 && d2.matches)
            ? Array.from(new Set(d2.matches.map((m) => m.translation).filter((x) => x && x !== primary))).slice(0, 4)
            : [];
          if (primary) return { primary, alts, source: "MyMemory Fallback" };
        }
      } catch (e2) {}

      return null;
    }

    const trResult = await fetchTranslationWithFallback(ctx.text);
    if (trResult && trResult.primary) {
      if (!meaningInput.value.trim()) meaningInput.value = trResult.primary;
      liveBox.innerHTML = `
        <div class="gt-result-main">${escapeHtml(trResult.primary)}</div>
        ${trResult.alts.length ? `
          <div style="font-size:11.8px; color:var(--text-muted);">معانٍ إضافية (اضغط لاختيارها):</div>
          <div class="gt-alt-chips">
            ${trResult.alts.map((t) => `<button class="gt-alt-chip" data-pick-alt="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join("")}
          </div>
        ` : `<div style="font-size:12px; color:var(--text-muted);">تم الجلب مباشرة من ${escapeHtml(trResult.source)} ✓</div>`}
      `;
      liveBox.querySelectorAll("[data-pick-alt]").forEach((chip) => {
        chip.addEventListener("click", () => {
          meaningInput.value = chip.dataset.pickAlt;
          window.LBApp.showToast("تم اختيار المعنى — اضغط حفظ لتثبيته ✓");
        });
      });
    } else {
      liveBox.innerHTML = `
        <div style="font-size:13px; color:var(--text-secondary); line-height:1.6;">
          📡 <strong>لا يوجد اتصال فوري:</strong> اضغط <strong>«🌐 نافذة ويب»</strong> للترجمة الفورية في جوجل، أو <strong>«📱 فتح في تطبيق جوجل»</strong> (تم نسخ الكلمة تلقائياً للحافظة)، أو اكتب ترجمتك بالأسفل.
        </div>
      `;
    }
    positionPopup(ctx.anchorEl || null, popup, ctx.anchorRect);
  }

  function openManualTranslationPopup(ctx) {
    if (!currentStory) return;
    const popup = document.getElementById("vocabPopup");
    const backdrop = document.getElementById("vocabPopupBackdrop");
    popup.classList.remove("syntax-theme");
    const existing = ctx.customEntry || null;

    popup.innerHTML = `
      <div class="popup-header">
        <div>
          <div class="popup-word-de">${escapeHtml(ctx.text)}</div>
          <div class="popup-lemma-sub">✏️ إضافة ترجمة يدوية مخصصة</div>
        </div>
        <div class="popup-tools">
          <button class="icon-btn" id="manSpeakBtn" title="نطق" style="width:34px;height:34px;font-size:15px;">🔊</button>
          <button class="icon-btn" id="manCloseBtn" title="إغلاق" style="width:34px;height:34px;font-size:14px;">✕</button>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:9px;">
        <div>
          <label class="field-label">الكلمة / التعبير الألماني:</label>
          <input type="text" class="input-control ltr-isolate" id="manWordInput" style="width:100%;" value="${escapeHtml(existing ? existing.wordDe : ctx.text)}" />
        </div>
        <div>
          <label class="field-label">الترجمة العربية:</label>
          <input type="text" class="input-control" id="manMeaningInput" style="width:100%;" placeholder="اكتب المعنى العربي..." value="${escapeHtml(existing ? existing.meaningAr : "")}" />
        </div>
        <div>
          <label class="field-label">ملاحظة نحوية (اختياري):</label>
          <input type="text" class="input-control" id="manNoteInput" style="width:100%;" placeholder="مثلاً: die Fensterbank, -bänke" value="${escapeHtml(existing ? existing.grammarNote : "")}" />
        </div>
        <div>
          <label class="field-label">جملة السياق (لـ Anki):</label>
          <input type="text" class="input-control ltr-isolate" id="manSentDeInput" style="width:100%;" value="${escapeHtml(existing ? existing.sentenceDe : ctx.sentenceDe)}" />
        </div>
        <div>
          <label class="field-label">ترجمة جملة السياق (اختياري):</label>
          <input type="text" class="input-control" id="manSentArInput" style="width:100%;" placeholder="ترجمة الجملة..." value="${escapeHtml(existing ? existing.sentenceAr : ctx.sentenceAr)}" />
        </div>
        <div style="display:flex; gap:8px; justify-content:space-between; flex-wrap:wrap; margin-top:4px;">
          <button class="btn btn-primary btn-sm" id="manSaveBtn" style="flex:1;">💾 حفظ في المنصة و Anki</button>
          <button class="btn btn-info btn-sm" id="manSwitchGtBtn">🌐 جوجل</button>
        </div>
      </div>
    `;

    backdrop.classList.add("open");
    popup.classList.add("open");
    if (window.LBHistory) window.LBHistory.pushOverlay("vocabPopup");
    positionPopup(ctx.anchorEl || null, popup, ctx.anchorRect);

    const meaningEl = popup.querySelector("#manMeaningInput");
    setTimeout(() => meaningEl.focus(), 60);

    popup.querySelector("#manCloseBtn").addEventListener("click", () => closeVocabPopup(false));
    popup.querySelector("#manSpeakBtn").addEventListener("click", () => speakGerman(popup.querySelector("#manWordInput").value));
    popup.querySelector("#manSwitchGtBtn").addEventListener("click", () => openGoogleTranslatePopup(ctx));

    popup.querySelector("#manSaveBtn").addEventListener("click", () => {
      const wVal = popup.querySelector("#manWordInput").value.trim();
      const mVal = meaningEl.value.trim();
      if (!wVal || !mVal) {
        window.LBApp.showToast("يرجى إدخال الكلمة وترجمتها العربية.");
        return;
      }
      if (window.LBInsights && window.LBInsights.recordSessionWord) window.LBInsights.recordSessionWord();
      window.LBStorage.saveCustomVocab({
        uid: existing ? existing.uid : null,
        storyId: currentStory.id,
        wordDe: wVal,
        meaningAr: mVal,
        grammarNote: popup.querySelector("#manNoteInput").value.trim(),
        sentenceDe: popup.querySelector("#manSentDeInput").value.trim() || wVal,
        sentenceAr: popup.querySelector("#manSentArInput").value.trim(),
        tokenKeys: ctx.tokenKeys
      });
      refreshTokenVisualStates();
      updateReaderWordProgress();
      window.LBApp.refreshCounters();
      closeVocabPopup();
      window.LBApp.showToast(`تم حفظ الترجمة اليدوية لـ «${wVal}» ✓`);
    });
  }

  function openCustomNoteViewPopup(anchorEl, entry) {
    if (activeWordEl) activeWordEl.classList.remove("active-focus");
    activeWordEl = anchorEl;
    activeWordEl.classList.add("active-focus");

    const popup = document.getElementById("vocabPopup");
    const backdrop = document.getElementById("vocabPopupBackdrop");
    popup.classList.remove("syntax-theme");

    popup.innerHTML = `
      <div class="popup-header">
        <div>
          <div class="popup-word-de">${escapeHtml(entry.wordDe)}</div>
          <div class="popup-lemma-sub">✏️ ترجمتك المخصصة ${entry.grammarNote ? "• " + escapeHtml(entry.grammarNote) : ""}</div>
        </div>
        <div class="popup-tools">
          <button class="icon-btn" id="cnSpeakBtn" title="نطق" style="width:34px;height:34px;font-size:15px;">🔊</button>
          <button class="icon-btn" id="cnCloseBtn" title="إغلاق" style="width:34px;height:34px;font-size:14px;">✕</button>
        </div>
      </div>

      <p class="reveal-meaning" style="color:var(--info);">${escapeHtml(entry.meaningAr)}</p>
      <div class="reveal-sentence">
        <div class="de">${escapeHtml(entry.sentenceDe)}</div>
        ${entry.sentenceAr ? `<div class="ar">${escapeHtml(entry.sentenceAr)}</div>` : ""}
      </div>
      ${window.LBFlow ? window.LBFlow.renderWortbildungCardHtml(entry.wordDe) : ""}
      <div class="ai-inline-explain-wrap">
        <button type="button" class="btn btn-info btn-sm" id="popupAiExplainBtn" style="width:100%;">🤖 لماذا جاءت هكذا في الجملة؟ (شرح فوري)</button>
        <div id="popupAiExplainBox" style="display:none; margin-top:8px;"></div>
      </div>
      ${renderMnemonicEditorHtml(entry.uid)}
      ${renderCrossStoryBox(entry.wordDe)}

      <div class="popup-footer-actions">
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="cnEditBtn">✏️ تعديل</button>
          <button class="btn btn-info btn-sm" id="cnGtBtn">🌐 جوجل</button>
        </div>
        <button class="btn btn-danger-soft btn-sm" id="cnDeleteBtn">🗑️ حذف</button>
      </div>
    `;

    backdrop.classList.add("open");
    popup.classList.add("open");
    if (window.LBHistory) window.LBHistory.pushOverlay("vocabPopup");
    positionPopup(anchorEl, popup);

    const makeCtx = () => ({
      text: entry.wordDe,
      sentenceDe: entry.sentenceDe,
      sentenceAr: entry.sentenceAr,
      pIdx: Number(anchorEl.dataset.p || 0),
      tokenKeys: entry.tokenKeys || [],
      anchorEl,
      anchorRect: anchorEl.getBoundingClientRect(),
      customEntry: entry
    });

    if (window.LBFlow) window.LBFlow.wireWortbildungCard(popup);
    if (window.LBAiTutor && window.LBAiTutor.wireInlineExplainTrigger) {
      window.LBAiTutor.wireInlineExplainTrigger(popup, {
        kind: "word",
        targetText: entry.wordDe,
        contextSentence: entry.sentenceDe || entry.wordDe
      });
    }
    wireMnemonicEditor(popup, entry.uid, { wordDe: entry.wordDe, lemma: entry.wordDe, meaningAr: entry.meaningAr, grammarNote: entry.grammarNote || "", sentenceDe: entry.sentenceDe || "" });
    wireCrossStoryLinks(popup);
    popup.querySelector("#cnCloseBtn").addEventListener("click", () => closeVocabPopup(false));
    popup.querySelector("#cnSpeakBtn").addEventListener("click", () => speakGerman(entry.wordDe));
    popup.querySelector("#cnEditBtn").addEventListener("click", () => openManualTranslationPopup(makeCtx()));
    popup.querySelector("#cnGtBtn").addEventListener("click", () => openGoogleTranslatePopup(makeCtx()));
    popup.querySelector("#cnDeleteBtn").addEventListener("click", () => {
      window.LBStorage.deleteCustomVocab(entry.uid);
      refreshTokenVisualStates();
      updateReaderWordProgress();
      window.LBApp.refreshCounters();
      closeVocabPopup();
      window.LBApp.showToast("تم حذف الترجمة المخصصة.");
    });
  }

  function updateDoneButton() {
    if (!currentStory) return;
    const btn = document.getElementById("markStoryDoneBtn");
    const done = window.LBStorage.isStoryCompleted(currentStory.id);
    btn.textContent = done ? "✓ مكتملة (إلغاء)" : "✓ تحديد كمكتملة";
    btn.classList.toggle("btn-success", done);
    btn.classList.toggle("btn-secondary", !done);
    const barFill = document.getElementById("readingProgressFill");
    if (barFill) barFill.classList.toggle("is-done", done);
  }

  function updateReaderWordProgress() {
    if (!currentStory) return;
    const total = (currentStory.vocab || []).length;
    let solved = 0;
    (currentStory.vocab || []).forEach((v) => {
      const p = window.LBStorage.getVocabProgress(`${currentStory.id}::${v.id}`);
      if (p && p.solved) solved++;
    });
    const customCount = window.LBStorage.getCustomVocabForStory(currentStory.id).length;
    const el = document.getElementById("readerWordProgress");
    if (el) el.innerHTML = `الأساسية: <span class="ltr-isolate num-tab">${solved}/${total}</span>` + (customCount ? ` • يدوية: <span class="num-tab">${customCount}</span>` : "");
  }

  function positionPopup(anchorEl, popupEl, fallbackRect = null) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw <= 640) {
      popupEl.style.left = "12px";
      popupEl.style.right = "12px";
      popupEl.style.bottom = "14px";
      popupEl.style.top = "auto";
      return;
    }
    popupEl.style.right = "auto";
    popupEl.style.bottom = "auto";
    const rect = anchorEl ? anchorEl.getBoundingClientRect() : (fallbackRect || { left: vw / 2, top: vh / 3, width: 0, bottom: vh / 3 });
    const popW = Math.min(440, vw - 24);
    const popH = Math.min(popupEl.offsetHeight || 340, vh * 0.8);

    let left = rect.left + (rect.width || 0) / 2 - popW / 2;
    left = Math.max(12, Math.min(left, vw - popW - 12));

    let top = (rect.bottom || rect.top) + 12;
    if (top + popH > vh - 16) top = Math.max(14, (rect.top || vh / 2) - popH - 12);
    popupEl.style.left = `${left}px`;
    popupEl.style.top = `${top}px`;
  }

  const shuffleArray = (arr) => window.LBUtils.shuffle(arr);

  // Primary Vocabulary Interactive 3-Choice Pop-up
  function openVocabPopup(anchorEl, wordId, forceQuiz = false) {
    if (!currentStory) return;
    const vocab = (currentStory.vocab || []).find((v) => v.id === wordId);
    if (!vocab) return;

    if (activeWordEl) activeWordEl.classList.remove("active-focus");
    activeWordEl = anchorEl;
    activeWordEl.classList.add("active-focus");

    const uid = `${currentStory.id}::${vocab.id}`;
    const prog = window.LBStorage.getVocabProgress(uid);
    const alreadySolved = !forceQuiz && prog && prog.solved;

    const popup = document.getElementById("vocabPopup");
    const backdrop = document.getElementById("vocabPopupBackdrop");
    popup.classList.remove("syntax-theme");

    const headerHtml = `
      <div class="popup-header">
        <div>
          <div class="popup-word-de">${escapeHtml(vocab.wordDe)}</div>
          <div class="popup-lemma-sub">${escapeHtml(vocab.lemma)}</div>
        </div>
        <div class="popup-tools">
          <button class="icon-btn" id="popupGtBtn" title="ترجمة جوجل" style="width:34px;height:34px;font-size:14px;">🌐</button>
          <button class="icon-btn" id="popupSpeakBtn" title="نطق ألماني" style="width:34px;height:34px;font-size:15px;">🔊</button>
          <button class="icon-btn" id="popupCloseBtn" title="إغلاق" style="width:34px;height:34px;font-size:14px;">✕</button>
        </div>
      </div>
    `;

    if (alreadySolved) {
      popup.innerHTML = headerHtml + renderRevealBody(vocab, uid, false);
    } else {
      const shuffledOpts = shuffleArray(vocab.optionsAr || [vocab.meaningAr]);
      const optsHtml = shuffledOpts.map((opt) => `
        <button class="popup-opt-btn" data-opt="${escapeHtml(opt)}">
          <span>${escapeHtml(opt)}</span>
          <span class="opt-icon"></span>
        </button>
      `).join("");

      popup.innerHTML = `
        ${headerHtml}
        <p class="popup-prompt">خمّن المعنى الأقرب للكلمة الأساسية من سياق الجملة:</p>
        <div class="popup-options" id="popupOptionsWrap">${optsHtml}</div>
        <div id="popupDynamicArea"></div>
      `;
    }

    backdrop.classList.add("open");
    popup.classList.add("open");
    if (window.LBHistory) window.LBHistory.pushOverlay("vocabPopup");
    positionPopup(anchorEl, popup);

    popup.querySelector("#popupCloseBtn").addEventListener("click", () => closeVocabPopup(false));
    popup.querySelector("#popupSpeakBtn").addEventListener("click", () => speakGerman(vocab.wordDe));
    popup.querySelector("#popupGtBtn").addEventListener("click", () => launchGoogleTranslateExternal(vocab.wordDe, false));

    if (alreadySolved) {
      wireRevealActions(popup, vocab, uid, anchorEl);
    } else {
      popup.querySelectorAll(".popup-opt-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const chosen = btn.dataset.opt;
          const isCorrect = chosen === vocab.meaningAr;
          window.LBStorage.recordVocabGuess(uid, currentStory.id, isCorrect);

          if (isCorrect) {
            if (window.LBSfx) window.LBSfx.playCorrect();
            if (window.LBInsights && window.LBInsights.recordSessionWord) window.LBInsights.recordSessionWord();
            btn.classList.add("correct");
            btn.querySelector(".opt-icon").textContent = "✓";
            popup.querySelectorAll(".popup-opt-btn").forEach((b) => (b.disabled = true));

            const rect = btn.getBoundingClientRect();
            spawnSparkles(rect.left + rect.width / 2, rect.top + rect.height / 2);

            document.querySelectorAll("#readerTextContainer .target-word").forEach((t) => {
              if (t.dataset.wordId === vocab.id) t.classList.add("solved");
            });

            updateReaderWordProgress();
            window.LBApp.refreshCounters();

            const dyn = popup.querySelector("#popupDynamicArea");
            dyn.innerHTML = renderRevealBody(vocab, uid, true);
            wireRevealActions(popup, vocab, uid, anchorEl);
            positionPopup(anchorEl, popup);
          } else {
            if (window.LBSfx) window.LBSfx.playWrong();
            btn.classList.add("wrong");
            btn.disabled = true;
            btn.querySelector(".opt-icon").textContent = "✕";
            const dyn = popup.querySelector("#popupDynamicArea");
            const userMnem = window.LBStorage.getMnemonic ? window.LBStorage.getMnemonic(uid) : "";
            dyn.innerHTML = `<div class="popup-hint">💡 ${escapeHtml(vocab.hintAr || "أعد قراءة الجملة ببطء وحاول مجدداً!")}${userMnem ? `<br/><strong>جسر تذكّرك:</strong> ${escapeHtml(userMnem)}` : ""}</div>`;
            positionPopup(anchorEl, popup);
          }
        });
      });
    }
  }

  function renderMnemonicEditorHtml(uid) {
    const cur = window.LBStorage.getMnemonic ? window.LBStorage.getMnemonic(uid) : "";
    return `
      <div class="mnemonic-box">
        <div class="mnemonic-label">
          <span>💡 جسر التذكّر الشخصي (Mnemonic)</span>
          <button type="button" class="btn btn-info btn-sm" id="popupAiMnemonicBtn" style="padding:2px 9px; font-size:11px; border-radius:999px;" title="دع المعلم الذكي يبتكر لك ربطاً صوتياً وبصرياً عبقرياً">✨ ربط عبقري بالـ AI</button>
        </div>
        <div class="mnemonic-row">
          <input type="text" class="input-control" id="popupMnemonicInput" placeholder="ربط صوتي أو صورة ذهنية لتثبيت الكلمة..." value="${escapeHtml(cur)}" />
          <button type="button" class="btn btn-secondary btn-sm" id="popupMnemonicSaveBtn" style="padding:5px 10px;">حفظ</button>
        </div>
      </div>
    `;
  }

  function wireMnemonicEditor(popup, uid, wordCtx = null) {
    const inp = popup.querySelector("#popupMnemonicInput");
    const btn = popup.querySelector("#popupMnemonicSaveBtn");
    const aiBtn = popup.querySelector("#popupAiMnemonicBtn");
    if (!inp || !btn) return;
    const doSave = () => {
      window.LBStorage.saveMnemonic(uid, inp.value);
      window.LBApp.showToast(inp.value.trim() ? "💡 تم حفظ جسر التذكّر بنجاح!" : "تم مسح جسر التذكّر.");
    };
    btn.addEventListener("click", doSave);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doSave(); } });

    if (aiBtn && wordCtx) {
      aiBtn.addEventListener("click", async () => {
        if (!window.LBAiTutor || !window.LBAiTutor.generateGeniusMnemonic) return;
        if (!window.LBAiTutor.isConfigured()) {
          window.LBAiTutor.openTutorConfigModal();
          window.LBApp.showToast("أضف مفتاح المعلم الذكي أولاً لتوليد روابط عبقرية ✨");
          return;
        }
        aiBtn.disabled = true;
        const orig = aiBtn.textContent;
        aiBtn.textContent = "⏳ يبتكر...";
        try {
          const res = await window.LBAiTutor.generateGeniusMnemonic(wordCtx);
          const text = String((res && res.compactMnemonicAr) || "").trim();
          if (text) {
            const full = (res.genderCueAr && !text.includes(res.genderCueAr)) ? `${text} (${res.genderCueAr})` : text;
            inp.value = full;
            window.LBStorage.saveMnemonic(uid, full);
            if (window.LBSfx) window.LBSfx.playCorrect();
            window.LBApp.showToast(`🧠 تم ابتكار وحفظ ربط عبقري${res.techniqueAr ? " (" + res.techniqueAr + ")" : ""} ✓`);
          }
        } catch (err) {
          window.LBApp.showToast("⚠️ " + (err && err.message ? err.message : "تعذّر التوليد"));
        } finally {
          aiBtn.disabled = false;
          aiBtn.textContent = orig;
        }
      });
    }
  }

  function renderCrossStoryBox(wordDe) {
    if (!currentStory || !window.LBStorage.getCrossStoryMatches) return "";
    const matches = window.LBStorage.getCrossStoryMatches(wordDe, currentStory.id);
    if (!matches.length) return "";
    return `
      <div class="cross-memory-box">
        <div class="cross-memory-head">🔗 الرابط المعرفي — ظهرت أيضاً في (${matches.length}):</div>
        ${matches.slice(0, 3).map((m) => `
          <button type="button" class="cross-memory-item" data-cross-story="${escapeHtml(m.storyId)}">
            <div class="cross-memory-story">
              <span class="ltr-isolate">${escapeHtml(m.storyTitleDe)}</span>
              <span class="ltr-isolate" style="opacity:.8;">${escapeHtml(m.level)} ←</span>
            </div>
            ${m.sentenceDe ? `<div class="cross-memory-sent">${escapeHtml(m.sentenceDe)}</div>` : ""}
          </button>
        `).join("")}
      </div>
    `;
  }

  function wireCrossStoryLinks(popup) {
    popup.querySelectorAll("[data-cross-story]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.crossStory;
        closeVocabPopup(true);
        window.LBApp.openStoryById(sid);
      });
    });
  }

  function renderRevealBody(vocab, uid, justSolved) {
    const prog = window.LBStorage.getVocabProgress(uid);
    const status = prog ? prog.status : "new";
    return `
      <div class="popup-reveal">
        ${justSolved ? `<div class="celebrate-banner">✨ إجابة دقيقة! أُضيفت لركن الكلمات</div>` : ""}
        <p class="reveal-meaning">${escapeHtml(vocab.meaningAr)}</p>
        <p class="reveal-context-note">${escapeHtml(vocab.contextNoteAr)}</p>
        <div class="reveal-grammar-box">${escapeHtml(vocab.grammarNote)}</div>
        <div class="reveal-sentence">
          <div class="de">${escapeHtml(vocab.sentenceDe)}</div>
          <div class="ar">${escapeHtml(vocab.sentenceAr)}</div>
        </div>
        ${window.LBFlow ? window.LBFlow.renderWortbildungCardHtml(vocab.wordDe) : ""}
        <div class="ai-inline-explain-wrap">
          <button type="button" class="btn btn-info btn-sm" id="popupAiExplainBtn" style="width:100%;">🤖 لماذا جاءت هكذا في الجملة؟ (شرح فوري)</button>
          <div id="popupAiExplainBox" style="display:none; margin-top:8px;"></div>
        </div>
        ${renderMnemonicEditorHtml(uid)}
        ${renderCrossStoryBox(vocab.wordDe)}
        <div class="popup-footer-actions">
          <div class="status-pills" style="margin:0;">
            <button class="status-btn ${status === "review" ? "active-review" : ""}" data-set-status="review">🔖 للمراجعة</button>
            <button class="status-btn ${status === "mastered" ? "active-mastered" : ""}" data-set-status="mastered">✓ متقنة</button>
          </div>
          ${!justSolved ? `<button class="btn btn-secondary btn-sm" id="popupRequizBtn">🎲 اختبرني</button>` : ""}
        </div>
      </div>
    `;
  }

  function wireRevealActions(popup, vocab, uid, anchorEl) {
    popup.querySelectorAll("[data-set-status]").forEach((b) => {
      b.addEventListener("click", () => {
        const st = b.dataset.setStatus;
        window.LBStorage.setVocabStatus(uid, currentStory.id, st);
        popup.querySelectorAll("[data-set-status]").forEach((x) => x.classList.remove("active-review", "active-mastered"));
        b.classList.add(st === "mastered" ? "active-mastered" : "active-review");
        window.LBApp.showToast(st === "mastered" ? "تم تحديد الكلمة كمتقنة ✓" : "تم تمييز الكلمة للمراجعة 🔖");
      });
    });
    if (window.LBFlow) window.LBFlow.wireWortbildungCard(popup);
    if (window.LBAiTutor && window.LBAiTutor.wireInlineExplainTrigger) {
      window.LBAiTutor.wireInlineExplainTrigger(popup, {
        kind: "word",
        targetText: vocab.wordDe,
        contextSentence: vocab.sentenceDe || vocab.wordDe
      });
    }
    wireMnemonicEditor(popup, uid, { wordDe: vocab.wordDe, lemma: vocab.lemma, meaningAr: vocab.meaningAr, grammarNote: vocab.grammarNote, sentenceDe: vocab.sentenceDe });
    wireCrossStoryLinks(popup);
    const requiz = popup.querySelector("#popupRequizBtn");
    if (requiz) requiz.addEventListener("click", () => openVocabPopup(anchorEl, vocab.id, true));
  }

  function closeVocabPopup(fromHistory = false) {
    activeSentNavState = null;
    if (window.LBAudioReader && window.LBAudioReader.stopInlineGerman) window.LBAudioReader.stopInlineGerman();
    if (window.LBLabs && window.LBLabs.cleanupMirrorRecording) window.LBLabs.cleanupMirrorRecording();
    const popup = document.getElementById("vocabPopup");
    const wasOpen = popup && popup.classList.contains("open");
    if (popup) {
      popup.classList.remove("open", "syntax-theme");
      popup.style.transform = "";
      popup.style.transition = "";
    }
    const bd = document.getElementById("vocabPopupBackdrop");
    if (bd) bd.classList.remove("open");
    if (activeWordEl) { activeWordEl.classList.remove("active-focus"); activeWordEl = null; }
    if (activeSentEl) { activeSentEl.classList.remove("active-sent"); activeSentEl = null; }
    if (wasOpen && fromHistory !== true && window.LBHistory) {
      window.LBHistory.popOverlay("vocabPopup");
    }
  }

  function toggleSimpleMode(forceVal) {
    const cur = !!window.LBStorage.getState().settings.simpleMode;
    const next = typeof forceVal === "boolean" ? forceVal : !cur;
    window.LBStorage.updateSettings({ simpleMode: next });
    closeSecMiniPill();
    closeVocabPopup(true);
    syncReaderModeClasses();
    window.LBApp.showToast(next ? "🍃 الوضع البسيط مُفعّل — نص ألماني نقي + استماع فقط" : "تم الرجوع للوضع التفاعلي الكامل");
  }

  function toggleSecondaryWords() {
    const cur = !!window.LBStorage.getState().settings.showSecondaryWords;
    window.LBStorage.updateSettings({ showSecondaryWords: !cur });
    closeSecMiniPill();
    syncReaderModeClasses();
    window.LBApp.showToast(!cur ? "تم إظهار الكلمات الثانوية 💠" : "تم إخفاء تظليل الكلمات الثانوية");
  }

  function toggleSentenceMode(forceVal) {
    const cur = !!window.LBStorage.getState().settings.sentenceMode;
    const next = typeof forceVal === "boolean" ? forceVal : !cur;
    window.LBStorage.updateSettings({ sentenceMode: next });
    closeSecMiniPill();
    syncReaderModeClasses();
    window.LBApp.showToast(next ? "وضع ترجمة وتحليل الجمل مُفعّل — اضغط أي جملة 🔍" : "تم إغلاق وضع الجمل");
  }

  function toggleAllParagraphTranslations() {
    const drawers = document.querySelectorAll("#readerTextContainer .para-trans-drawer");
    if (!drawers.length) return;
    allParaTransOpen = !allParaTransOpen;
    drawers.forEach((d) => d.classList.toggle("open", allParaTransOpen));
    document.querySelectorAll("#readerTextContainer [data-toggle-para]").forEach((b) => {
      b.classList.toggle("open", allParaTransOpen);
      b.setAttribute("aria-expanded", String(allParaTransOpen));
    });
    window.LBApp.showToast(allParaTransOpen ? "تم فتح ترجمة كل الفقرات 🌐" : "تم إخفاء ترجمة الفقرات");
  }

  async function copyGermanOnly(triggerBtn) {
    if (!currentStory) return;
    const text = getPureGermanText(currentStory);
    const ok = await copyTextReliably(text);
    if (ok) {
      if (triggerBtn) animateCopyButton(triggerBtn, "تم نسخ الألماني ✓");
      window.LBApp.showToast(`تم نسخ النص الألماني الصافي (${countWords(text)} كلمة) بنجاح ✓`);
    }
  }

  async function copyFullStory(triggerBtn) {
    if (!currentStory) return;
    const text = getFullStoryText(currentStory);
    const ok = await copyTextReliably(text);
    if (ok) {
      if (triggerBtn) animateCopyButton(triggerBtn, "تم نسخ القصة كاملة ✓");
      window.LBApp.showToast(`تم نسخ القصة كاملة (${countWords(getPureGermanText(currentStory))} كلمة) بنجاح ✓`);
    }
  }


  let resumeSaveTimer = null;
  function trackVisibleParagraphForResume() {
    if (!currentStory || !document.body.classList.contains("in-reader")) return;
    clearTimeout(resumeSaveTimer);
    resumeSaveTimer = setTimeout(() => {
      if (!currentStory || !document.body.classList.contains("in-reader")) return;
      const blocks = Array.from(document.querySelectorAll("#readerTextContainer .paragraph-block"));
      if (!blocks.length) return;
      let pickedIdx = 0;
      for (let i = 0; i < blocks.length; i++) {
        const r = blocks[i].getBoundingClientRect();
        if (r.bottom > 110) {
          pickedIdx = Number(blocks[i].dataset.pIdx || i);
          break;
        }
      }
      window.LBStorage.setLastResume(currentStory.id, pickedIdx);
    }, 550);
  }

  function jumpToParagraph(pIdx) {
    const target = document.querySelector(`#readerTextContainer .paragraph-block[data-p-idx="${pIdx}"]`);
    if (!target) return;
    requestAnimationFrame(() => {
      try { target.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
      target.classList.remove("para-resume-flash");
      void target.offsetWidth;
      target.classList.add("para-resume-flash");
    });
  }

  function init() {
    wireReaderDelegatedEvents(document.getElementById("readerTextContainer"));
    document.getElementById("vocabPopupBackdrop").addEventListener("click", () => closeVocabPopup(false));

    document.addEventListener("pointerdown", (e) => {
      const pill = document.getElementById("secMiniPill");
      if (pill && pill.classList.contains("open") && !pill.contains(e.target) && !e.target.closest(".sec-word")) {
        closeSecMiniPill();
      }
    });
    window.addEventListener("scroll", closeSecMiniPill, { passive: true });
    window.addEventListener("scroll", trackVisibleParagraphForResume, { passive: true });

    if (window.LBUtils) {
      window.LBUtils.on("data:synced", () => {
        if (currentStory && document.getElementById("view-reader")?.classList.contains("active")) {
          const fresh = window.LBStorage.getStoryById(currentStory.id);
          if (fresh) {
            currentStory = fresh;
            updateReaderWordProgress(); updateDoneButton(); refreshTokenVisualStates();
            if (window.LBQuiz && window.LBQuiz.renderExercises) window.LBQuiz.renderExercises(fresh);
          }
        }
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeVocabPopup();
        closeSecMiniPill();
      }
    });

    const copyDeBtn = document.getElementById("copyGermanOnlyBtn");
    copyDeBtn.addEventListener("click", () => copyGermanOnly(copyDeBtn));

    const copyFullBtn = document.getElementById("copyFullStoryBtn");
    copyFullBtn.addEventListener("click", () => copyFullStory(copyFullBtn));

    document.getElementById("toggleSimpleModeBtn").addEventListener("click", () => toggleSimpleMode());
    document.getElementById("exitSimpleModeBtn").addEventListener("click", () => toggleSimpleMode(false));
    document.getElementById("simpleListenBtn").addEventListener("click", () => {
      if (window.LBAudioReader) window.LBAudioReader.toggleDock();
    });
    document.getElementById("toggleSecondaryBtn").addEventListener("click", toggleSecondaryWords);
    document.getElementById("toggleSentenceModeBtn").addEventListener("click", () => toggleSentenceMode());
    document.getElementById("exitSentenceModeBtn").addEventListener("click", () => toggleSentenceMode(false));
    document.getElementById("toggleAllParaTransBtn").addEventListener("click", toggleAllParagraphTranslations);

    document.getElementById("markStoryDoneBtn").addEventListener("click", () => {
      if (!currentStory) return;
      const nowDone = window.LBStorage.toggleStoryCompleted(currentStory.id);
      updateDoneButton();
      if (nowDone && window.LBSfx) window.LBSfx.playCelebrate();
      window.LBApp.showToast(nowDone ? "أحسنت! تم تسجيل القصة كمكتملة 🎉" : "تم إلغاء حالة الاكتمال.");
    });
  }

  function isSecMiniPillOpen() {
    const pill = document.getElementById("secMiniPill");
    return !!(pill && pill.classList.contains("open"));
  }

  return {
    ENGINE_BUILD: "14.5.3",
    init,
    renderStory,
    syncReaderModeClasses,
    toggleSimpleMode,
    toggleSecondaryWords,
    toggleSentenceMode,
    toggleAllParagraphTranslations,
    positionPopup,
    closeVocabPopup,
    closeSecMiniPill,
    isSecMiniPillOpen,
    getCurrentStory: () => currentStory,
    jumpToParagraph,
    getPureGermanText,
    updateDoneButton,
    copyTextReliably,
    copyGermanOnly,
    copyFullStory,
    speakGerman
  };
})();
