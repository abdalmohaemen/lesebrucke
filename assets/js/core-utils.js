/* LeseBrücke V14.1 Core Shared Utilities, Event Bus, Unified LCS Word-Diff & Modal Helper
   - Single source of truth for escaping, shuffling, German word regex (incl. Café/accented loanwords),
     Blob downloading, LCS word comparison, modal lifecycle, and decoupled pub/sub events! */
window.LBUtils = (function () {
  // Unified German + loanword tokenizer (matches scripts/build_library.py 1-to-1!)
  const GERMAN_WORD_RE_SRC = "[A-Za-zÄÖÜäöüßéèêàáâîïôûÉÈÊÀÁÂÎÏÔÛ]+(?:-[A-Za-zÄÖÜäöüßéèêàáâîïôûÉÈÊÀÁÂÎÏÔÛ]+)*";

  function makeGermanWordRegex() {
    return new RegExp(GERMAN_WORD_RE_SRC, "g");
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function shuffle(arr) {
    const a = Array.isArray(arr) ? arr.slice() : [];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function cleanWord(w) {
    return String(w || "").replace(/[.,!?;:„“"«»()—–-]/g, "");
  }

  function downloadBlob(contentOrBlob, filename, mimeType = "text/plain;charset=utf-8") {
    const blob = contentOrBlob instanceof Blob ? contentOrBlob : new Blob([contentOrBlob], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  // Unified Word-Level LCS Diff (used by Dictation, Adaptive Back-Translation, and Built-In Anki!)
  function lcsWordDiff(userText, targetText, opts = {}) {
    const expWords = String(targetText || "").trim() ? String(targetText).trim().split(/\s+/).filter(Boolean) : [];
    const usrWords = String(userText || "").trim() ? String(userText).trim().split(/\s+/).filter(Boolean) : [];
    const m = expWords.length;
    const n = usrWords.length;
    const normFn = typeof opts.normFn === "function" ? opts.normFn : (w) => cleanWord(w).toLowerCase();
    const fuzzySimFn = typeof opts.fuzzySimFn === "function" ? opts.fuzzySimFn : null;
    const fuzzyThreshold = opts.fuzzyThreshold || 0.75;
    const checkCase = opts.checkCase !== false && !fuzzySimFn;

    const expN = expWords.map(normFn);
    const usrN = usrWords.map(normFn);
    const isMatch = (a, b) => !!(a && b && (a === b || (fuzzySimFn && fuzzySimFn(a, b) >= fuzzyThreshold)));

    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = isMatch(expN[i], usrN[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    let i = 0, j = 0, exactCount = 0, extraWrong = 0;
    const parts = [];
    while (i < m || j < n) {
      if (i < m && j < n && isMatch(expN[i], usrN[j])) {
        if (fuzzySimFn) {
          if (expN[i] === usrN[j]) {
            exactCount++;
            parts.push(`<span class="diff-ok">${esc(expWords[i])}</span>`);
          } else {
            exactCount += 0.85;
            parts.push(`<span class="diff-exp" title="قريبة جداً من: ${esc(expWords[i])}">${esc(expWords[i])}</span>`);
          }
        } else if (!checkCase || cleanWord(expWords[i]) === cleanWord(usrWords[j])) {
          exactCount++;
          parts.push(`<span class="diff-ok">${esc(expWords[i])}</span>`);
        } else {
          parts.push(`<span class="diff-err" title="انتبه للحرف الكبير (Großschreibung)">${esc(usrWords[j])}</span><span class="diff-exp">${esc(expWords[i])}</span>`);
        }
        i++; j++;
      } else if (i < m && (j === n || dp[i + 1][j] >= dp[i][j + 1])) {
        parts.push(`<span class="diff-exp" title="كلمة ناقصة">${esc(expWords[i])}</span>`);
        i++;
      } else {
        extraWrong++;
        parts.push(`<span class="diff-err" title="كلمة زائدة أو مختلفة">${esc(usrWords[j])}</span>`);
        j++;
      }
    }

    const penalty = opts.penalizeExtra ? extraWrong * 0.25 : 0;
    const pct = m ? Math.max(0, Math.min(100, Math.round(((exactCount - penalty) / m) * 100))) : 0;
    return { html: parts.join(" "), pct, exactCount, extraWrong, isPerfect: exactCount === m && extraWrong === 0 };
  }

  // Lightweight Decoupled Event Bus
  const listeners = new Map();
  function on(eventName, fn) {
    if (!eventName || typeof fn !== "function") return () => {};
    if (!listeners.has(eventName)) listeners.set(eventName, new Set());
    listeners.get(eventName).add(fn);
    return () => { const set = listeners.get(eventName); if (set) set.delete(fn); };
  }

  function emit(eventName, detail) {
    const set = listeners.get(eventName);
    if (!set) return;
    set.forEach((fn) => {
      try { fn(detail); } catch (e) { console.warn(`LBUtils event [${eventName}] handler error:`, e); }
    });
  }

  // Unified Declarative Modal Manager (backdrop + closeBtn + Escape + LBHistory in ONE place!)
  const wiredModals = new Map(); // modalId -> { historyName, closeFn }

  function openModal(modalId, opts = {}) {
    const el = document.getElementById(modalId);
    if (!el) return false;
    el.classList.add("open");
    const meta = wiredModals.get(modalId);
    const histName = opts.historyName || (meta && meta.historyName) || modalId;
    if (window.LBHistory) {
      if (opts.replaceFrom) window.LBHistory.replaceOverlay(opts.replaceFrom, histName);
      else window.LBHistory.pushOverlay(histName);
    }
    return true;
  }

  function closeModal(modalId, fromHistory = false, historyName = null) {
    const el = document.getElementById(modalId);
    const wasOpen = !!(el && el.classList.contains("open"));
    if (el) el.classList.remove("open");
    const meta = wiredModals.get(modalId);
    const histName = historyName || (meta && meta.historyName) || modalId;
    if (wasOpen && fromHistory !== true && window.LBHistory) {
      window.LBHistory.popOverlay(histName);
    }
    return wasOpen;
  }

  function wireModal(modalId, opts = {}) {
    const el = document.getElementById(modalId);
    if (!el) return null;
    const historyName = opts.historyName || modalId;
    const closeFn = typeof opts.onClose === "function"
      ? (fromHistory = false) => opts.onClose(fromHistory)
      : (fromHistory = false) => closeModal(modalId, fromHistory, historyName);

    wiredModals.set(modalId, { historyName, closeFn });

    if (opts.closeBtnId) {
      const btn = document.getElementById(opts.closeBtnId);
      if (btn) btn.addEventListener("click", () => closeFn(false));
    }
    if (opts.backdropClose !== false) {
      el.addEventListener("click", (e) => { if (e.target === el) closeFn(false); });
    }
    if (window.LBHistory && window.LBHistory.registerOverlayCloser) {
      window.LBHistory.registerOverlayCloser(historyName, () => closeFn(true));
    }
    return closeFn;
  }

  function closeAllWiredModals() {
    wiredModals.forEach((meta, modalId) => {
      const el = document.getElementById(modalId);
      if (el && el.classList.contains("open")) {
        try { meta.closeFn(false); } catch (e) {}
      }
    });
  }

  function formatDurationCompact(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}س ${m}د`;
    if (m > 0) return `${m}د`;
    return `${s}ث`;
  }

  return {
    GERMAN_WORD_RE_SRC,
    makeGermanWordRegex,
    esc,
    shuffle,
    cleanWord,
    downloadBlob,
    lcsWordDiff,
    on,
    emit,
    openModal,
    closeModal,
    wireModal,
    closeAllWiredModals,
    formatDurationCompact
  };
})();
