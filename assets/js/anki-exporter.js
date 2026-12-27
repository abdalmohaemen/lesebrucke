/* LeseBrücke V4.1 Anki Bidirectional Exporter — Separable Verb Dual-Part Highlighting, Large Fonts & Zero Delimiter Leaks */
window.LBAnki = (function () {
  let lastGeneratedText = "";
  let lastExportedUids = [];

  const SEP_PREFIXES = [
    "zurück", "zusammen", "weiter", "heraus", "herein", "hinaus", "hinein", "vorbei",
    "fern", "fest", "fort", "nach", "hoch", "teil", "statt",
    "auf", "aus", "bei", "ein", "her", "hin", "los", "mit", "vor", "weg",
    "ab", "an", "zu"
  ];

  function escRegex(s) {
    return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function escHtmlSafeForSep(str, sep) {
    if (sep === ";") {
      return String(str || "")
        .replace(/</g, "‹")
        .replace(/>/g, "›")
        .replace(/;/g, "،");
    }
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sanitizeField(text, sep, isHtml) {
    let clean = String(text || "").replace(/\r?\n/g, " ").trim();
    if (isHtml) clean = escHtmlSafeForSep(clean, sep);

    if (sep === ":") clean = clean.replace(/:/g, isHtml ? "&#58;" : " - ");
    else if (sep === ";") clean = clean.replace(/;/g, "،");
    else if (sep === "\t") clean = clean.replace(/\t/g, " ");
    return clean;
  }

  // Build umlaut-tolerant stem pattern (e.g., fall -> f[aä]ll, fahr -> f[aä]hr, seh -> s(?:e|ie|i)h)
  function buildStemPattern(stem) {
    const chars = stem.split("");
    let mutatedFirstVowel = false;
    return chars.map((ch) => {
      const low = ch.toLowerCase();
      if (!mutatedFirstVowel && "aoue".includes(low)) {
        mutatedFirstVowel = true;
        if (low === "a") return "[aä]";
        if (low === "o") return "[oö]";
        if (low === "u") return "[uü]";
        if (low === "e") return "(?:e|ie|i)";
      }
      return escRegex(ch);
    }).join("");
  }

  function wrapColor(text, colorHex) {
    return `<font color="${colorHex}"><b>${text}</b></font>`;
  }

  // Highlights target German word inside sentence — INCLUDING split separable verbs (e.g., auffallen -> fällt ... auf)!
  function highlightTargetInSentence(sentenceSafe, rawWordDe, colorHex) {
    if (!sentenceSafe || !rawWordDe || !colorHex) return sentenceSafe;

    const isReflexive = /^sich\s+/i.test(rawWordDe);
    const core = rawWordDe.replace(/^(der|die|das|ein|eine|sich)\s+/i, "").trim();
    if (!core || core.length < 3) return sentenceSafe;

    // 1. Exact whole-word match (handles nouns, adverbs, unsplit verbs like zurückbringen)
    const exactRe = new RegExp(`(?<![A-Za-zÄÖÜäöüß])(${escRegex(core)})(?![A-Za-zÄÖÜäöüß])`, "i");
    if (exactRe.test(sentenceSafe)) {
      let res = sentenceSafe.replace(exactRe, wrapColor("$1", colorHex));
      if (isReflexive) {
        res = res.replace(/(?<![A-Za-zÄÖÜäöüß])(sich|mich|dich|uns|euch)(?![A-Za-zÄÖÜäöüß])/i, wrapColor("$1", colorHex));
      }
      return res;
    }

    // 2. Inflected / conjugated whole-word match (e.g., entdecken -> entdeckt, unbekannt -> unbekannten, beschließen -> beschließt)
    const stem = core.replace(/(en|n)$/i, "");
    if (stem.length >= 4) {
      const stemPrefix = stem.slice(0, Math.min(stem.length, Math.max(4, stem.length - 1)));
      const stemRe = new RegExp(`(?<![A-Za-zÄÖÜäöüß])(${buildStemPattern(stemPrefix)}[A-Za-zÄÖÜäöüß]*)(?![A-Za-zÄÖÜäöüß])`, "i");
      if (stemRe.test(sentenceSafe)) {
        let res = sentenceSafe.replace(stemRe, wrapColor("$1", colorHex));
        if (isReflexive) {
          res = res.replace(/(?<![A-Za-zÄÖÜäöüß])(sich|mich|dich|uns|euch)(?![A-Za-zÄÖÜäöüß])/i, wrapColor("$1", colorHex));
        }
        return res;
      }
    }

    // 3. Split Separable Verb Dual-Part Highlight (e.g., auffallen -> "Sofort fällt ihr etwas Seltsames auf.")
    const lowCore = core.toLowerCase();
    for (let i = 0; i < SEP_PREFIXES.length; i++) {
      const pref = SEP_PREFIXES[i];
      if (lowCore.startsWith(pref) && lowCore.length > pref.length + 3) {
        const baseVerb = core.slice(pref.length);
        const baseStem = baseVerb.replace(/(en|n)$/i, "");
        if (baseStem.length < 3) continue;

        const baseRoot = baseStem.slice(0, Math.min(baseStem.length, Math.max(3, baseStem.length - 1)));
        const verbRe = new RegExp(`(?<![A-Za-zÄÖÜäöüß])(${buildStemPattern(baseRoot)}[A-Za-zÄÖÜäöüß]*)(?![A-Za-zÄÖÜäöüß])`, "i");
        const prefRe = new RegExp(`(?<![A-Za-zÄÖÜäöüß])(${escRegex(pref)})(?![A-Za-zÄÖÜäöüß])`, "i");

        if (verbRe.test(sentenceSafe) && prefRe.test(sentenceSafe)) {
          // Highlight the conjugated verb AND the LAST standalone occurrence of the detached prefix!
          let res = sentenceSafe.replace(verbRe, wrapColor("$1", colorHex));
          const allPrefRe = new RegExp(`(?<![A-Za-zÄÖÜäöüß])(${escRegex(pref)})(?![A-Za-zÄÖÜäöüß])`, "gi");
          let lastMatch = null;
          let m;
          while ((m = allPrefRe.exec(res)) !== null) {
            lastMatch = { idx: m.index, text: m[1] };
          }
          if (lastMatch) {
            res =
              res.slice(0, lastMatch.idx) +
              wrapColor(lastMatch.text, colorHex) +
              res.slice(lastMatch.idx + lastMatch.text.length);
          }
          return res;
        }
      }
    }

    return sentenceSafe;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function buildSpacedBidirectionalCards(items) {
    const N = items.length;
    if (N === 0) return [];
    if (N === 1) {
      return [
        { item: items[0], dir: "DE_AR" },
        { item: items[0], dir: "AR_DE" }
      ];
    }

    const half1 = [];
    const half2 = [];
    items.forEach((item) => {
      if (Math.random() < 0.5) {
        half1.push({ item, dir: "DE_AR" });
        half2.push({ item, dir: "AR_DE" });
      } else {
        half1.push({ item, dir: "AR_DE" });
        half2.push({ item, dir: "DE_AR" });
      }
    });

    const seq1 = shuffle(half1);
    const posIn1 = new Map();
    seq1.forEach((c, idx) => posIn1.set(c.item.uid, idx));

    const minGap = Math.max(2, Math.floor(N * 0.72));
    let bestSeq2 = shuffle(half2);
    let bestMinDist = -1;

    for (let attempt = 0; attempt < 250; attempt++) {
      const candidate = shuffle(half2);
      let currentMinDist = Infinity;
      for (let j = 0; j < N; j++) {
        const dist = (N + j) - posIn1.get(candidate[j].item.uid);
        if (dist < currentMinDist) currentMinDist = dist;
      }
      if (currentMinDist > bestMinDist) {
        bestMinDist = currentMinDist;
        bestSeq2 = candidate;
      }
      if (bestMinDist >= minGap) break;
    }

    return seq1.concat(bestSeq2);
  }

  function formatCardParts(v, sep, format) {
    const isHtml = format !== "plain";
    const includeMnem = document.getElementById("optAnkiIncludeMnemonic")?.checked !== false;
    const rawMnem = includeMnem && window.LBStorage.getMnemonic ? window.LBStorage.getMnemonic(v.uid) : "";
    const deWord = sanitizeField(v.wordDe, sep, isHtml);
    const deSentRaw = sanitizeField(v.sentenceDe, sep, isHtml);
    const arWord = sanitizeField(v.meaningAr, sep, isHtml);
    const arSent = sanitizeField(v.sentenceAr, sep, isHtml);
    const mnemSafe = rawMnem ? sanitizeField(rawMnem, sep, isHtml) : "";

    if (!isHtml) {
      const arPlain = [arWord, arSent, mnemSafe ? `(${mnemSafe})` : ""].filter(Boolean).join(" — ");
      return {
        deBlock: deSentRaw ? `${deWord} — ${deSentRaw}` : deWord,
        arBlock: arPlain
      };
    }

    const useColors = format !== "html_plain_color";
    const wordSize = "6";
    const sentSize = format === "html_xl" ? "6" : "5";
    let deColor = useColors ? "#fb7185" : "";
    if (useColors && window.LBLabs && window.LBLabs.getGenderFromLemma) {
      const g = window.LBLabs.getGenderFromLemma(v.wordDe, v.lemma);
      if (g === "m") deColor = "#38bdf8";
      else if (g === "f") deColor = "#fb7185";
      else if (g === "n") deColor = "#34d399";
    }
    const arColor = useColors ? "#34d399" : "";

    const deSentFormatted = useColors
      ? highlightTargetInSentence(deSentRaw, v.wordDe, deColor)
      : deSentRaw;

    const deTitleTag = deColor
      ? `<font color="${deColor}" size="${wordSize}"><b>${deWord}</b></font>`
      : `<font size="${wordSize}"><b>${deWord}</b></font>`;

    const arTitleTag = arColor
      ? `<font color="${arColor}" size="${wordSize}"><b>${arWord}</b></font>`
      : `<font size="${wordSize}"><b>${arWord}</b></font>`;

    const deBlock = deSentFormatted
      ? `<div dir="ltr">${deTitleTag}<br><br><font size="${sentSize}">${deSentFormatted}</font></div>`
      : `<div dir="ltr">${deTitleTag}</div>`;

    const mnemTag = mnemSafe
      ? (useColors ? `<br><br><font color="#fbbf24" size="4">💡 ${mnemSafe}</font>` : `<br><br><font size="4">💡 ${mnemSafe}</font>`)
      : "";

    const arBlock = arSent
      ? `<div dir="rtl">${arTitleTag}<br><br><font size="${sentSize}">${arSent}</font>${mnemTag}</div>`
      : `<div dir="rtl">${arTitleTag}${mnemTag}</div>`;

    return { deBlock, arBlock };
  }

  function formatCardLine(card, sep, format) {
    const { deBlock, arBlock } = formatCardParts(card.item, sep, format);
    return card.dir === "DE_AR" ? `${deBlock}${sep}${arBlock}` : `${arBlock}${sep}${deBlock}`;
  }

  let selectedStoryIds = null; // null = all stories

  function getPhraseItemsAsAnki() {
    return window.LBStorage.getPhrases().map((p) => ({
      uid: `phrase::${p.id}`,
      phraseId: p.id,
      isPhrase: true,
      storyId: p.storyId || "",
      wordDe: p.de,
      meaningAr: p.ar || p.note || "قالب ألماني",
      sentenceDe: "",
      sentenceAr: p.note || "",
      ankiExported: !!p.ankiExported
    }));
  }

  function getSelectedItems() {
    const scope = document.getElementById("ankiScopeSelect").value;
    if (scope === "phrases") {
      return getPhraseItemsAsAnki();
    }

    const all = window.LBStorage.getAllVocabWithStory();
    const vocabItems = all.filter((v) => {
      if (selectedStoryIds !== null && !selectedStoryIds.has(v.storyId)) return false;
      const prog = window.LBStorage.getVocabProgress(v.uid);
      if (scope === "all_platform") return true;
      if (scope === "custom") return !!v.isCustom;
      if (!prog || !prog.solved) return false;
      if (scope === "unexported") return !prog.ankiExported;
      if (scope === "review") return prog.status === "review";
      return true;
    });

    if (scope === "unlocked_and_phrases") {
      return vocabItems.concat(getPhraseItemsAsAnki());
    }
    return vocabItems;
  }

  function renderVisualPreview(sampleItem, sep, format) {
    const previewEl = document.getElementById("ankiVisualPreview");
    if (!previewEl) return;
    if (!sampleItem || format === "plain") {
      previewEl.style.display = "none";
      return;
    }
    const { deBlock, arBlock } = formatCardParts(sampleItem, sep, format);
    previewEl.style.display = "block";
    previewEl.innerHTML = `
      <div class="anki-preview-label">معاينة حية لشكل البطاقة داخل AnkiDroid</div>
      ${deBlock}
      <div class="anki-preview-divider"></div>
      ${arBlock}
    `;
  }

  function renderStoriesChecklist() {
    const wrap = document.getElementById("ankiStoriesGrid");
    const summaryEl = document.getElementById("ankiStoriesSummary");
    if (!wrap) return;
    const allStories = window.LBStorage.getAllStories();

    if (selectedStoryIds === null) {
      selectedStoryIds = new Set(allStories.map((s) => s.id));
    } else {
      const validIds = new Set(allStories.map((s) => s.id));
      Array.from(selectedStoryIds).forEach((id) => { if (!validIds.has(id)) selectedStoryIds.delete(id); });
    }

    if (summaryEl) {
      summaryEl.textContent = selectedStoryIds.size === allStories.length
        ? `الكل (${allStories.length})`
        : `${selectedStoryIds.size} من ${allStories.length}`;
    }

    wrap.innerHTML = allStories.map((st) => {
      const done = window.LBStorage.isStoryCompleted(st.id);
      const checked = selectedStoryIds.has(st.id);
      return `
        <label class="check-pill" style="padding:7px 10px;">
          <input type="checkbox" data-anki-story="${escHtmlSafeForSep(st.id, ":")}" ${checked ? "checked" : ""} />
          <span style="flex:1; min-width:0;">
            <span style="display:block; direction:ltr; text-align:left; font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtmlSafeForSep(st.titleDe, ":")}</span>
            <span style="display:block; font-size:11px; color:var(--text-secondary);">
              ${escHtmlSafeForSep(st.level, ":")}
              ${done ? '<span class="anki-story-done-tag">✓ مقروءة</span>' : ""}
            </span>
          </span>
        </label>
      `;
    }).join("");

    wrap.querySelectorAll("[data-anki-story]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) selectedStoryIds.add(cb.dataset.ankiStory);
        else selectedStoryIds.delete(cb.dataset.ankiStory);
        if (summaryEl) {
          summaryEl.textContent = selectedStoryIds.size === allStories.length
            ? `الكل (${allStories.length})`
            : `${selectedStoryIds.size} من ${allStories.length}`;
        }
        generatePreview();
      });
    });
  }

  function generatePreview() {
    const items = getSelectedItems();
    const rawDelim = document.getElementById("ankiDelimiterSelect").value;
    const sep = rawDelim === "\\t" ? "\t" : rawDelim;
    const format = document.getElementById("ankiFormatSelect").value;
    const box = document.getElementById("ankiPreviewBox");
    const info = document.getElementById("ankiMetaInfo");

    if (items.length === 0) {
      lastGeneratedText = "";
      lastExportedUids = [];
      box.value = "";
      renderVisualPreview(null, sep, format);
      info.textContent = "لا توجد كلمات ضمن القصص والنطاق المختار حالياً. جرّب اختيار قصص أخرى أو تغيير النطاق.";
      return;
    }

    const cards = buildSpacedBidirectionalCards(items);
    const sepHeaderName = sep === ":" ? "Colon" : sep === ";" ? "Semicolon" : "Tab";
    const headers = [
      `#separator:${sepHeaderName}`,
      `#html:${format !== "plain" ? "true" : "false"}`
    ];
    const lines = cards.map((c) => formatCardLine(c, sep, format));

    lastGeneratedText = headers.concat(lines).join("\n");
    lastExportedUids = items.map((i) => i.uid);
    box.value = lastGeneratedText;
    renderVisualPreview(items[0], sep, format);

    const posMap = new Map();
    let minGapFound = Infinity;
    cards.forEach((c, idx) => {
      if (posMap.has(c.item.uid)) minGapFound = Math.min(minGapFound, idx - posMap.get(c.item.uid));
      else posMap.set(c.item.uid, idx);
    });

    info.innerHTML = `✅ تم توليد <strong>${cards.length} بطاقة</strong> (من ${items.length} كلمة × اتجاهين) — أقل مسافة فاصلة بين الكلمة وعكسها: <strong>${minGapFound === Infinity ? 1 : minGapFound} بطاقات</strong>.`;
  }

  function downloadFile(filename, content) {
    const blob = new Blob(["\uFEFF" + content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openForSingleStory(storyId) {
    selectedStoryIds = new Set([storyId]);
    window.LBApp.switchView("anki");
  }

  function render() {
    renderStoriesChecklist();
    generatePreview();
  }

  function init() {
    ["ankiScopeSelect", "ankiDelimiterSelect", "ankiFormatSelect", "optAnkiIncludeMnemonic"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", generatePreview);
    });

    document.getElementById("ankiPickAllBtn").addEventListener("click", () => {
      selectedStoryIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
      render();
    });

    document.getElementById("ankiPickCompletedBtn").addEventListener("click", () => {
      const completed = window.LBStorage.getAllStories()
        .filter((s) => window.LBStorage.isStoryCompleted(s.id))
        .map((s) => s.id);
      selectedStoryIds = new Set(completed);
      render();
      if (!completed.length) {
        window.LBApp.showToast("لا توجد قصص مكتملة/مقروءة بعد — أنهِ قصة أولاً أو حدّد يدوياً.");
      } else {
        window.LBApp.showToast(`تم تحديد القصص المقروءة فقط (${completed.length}) ✓`);
      }
    });

    document.getElementById("ankiPickNoneBtn").addEventListener("click", () => {
      selectedStoryIds = new Set();
      render();
    });

    document.getElementById("generateAnkiBtn").addEventListener("click", () => {
      generatePreview();
      window.LBApp.showToast("تم إعادة الخلط المتباعد بنجاح 🎲");
    });

    document.getElementById("downloadAnkiBtn").addEventListener("click", () => {
      if (!lastGeneratedText) generatePreview();
      if (!lastGeneratedText) {
        window.LBApp.showToast("لا توجد بطاقات لتحميلها حالياً.");
        return;
      }
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadFile(`LeseBruecke-V5-Anki-${dateStr}.txt`, lastGeneratedText);
      window.LBStorage.markAnkiExported(lastExportedUids.filter((u) => !u.startsWith("phrase::")));
      window.LBStorage.markPhrasesAnkiExported(lastExportedUids.filter((u) => u.startsWith("phrase::")).map((u) => u.slice(8)));
      generatePreview();
      window.LBApp.showToast("تم تحميل ملف Anki وتعليم الكلمات كمُصدَّرة ✓");
    });

    document.getElementById("copyAnkiBtn").addEventListener("click", async () => {
      if (!lastGeneratedText) generatePreview();
      if (!lastGeneratedText) return;
      const ok = await window.LBReader.copyTextReliably(lastGeneratedText);
      if (ok) {
        window.LBStorage.markAnkiExported(lastExportedUids.filter((u) => !u.startsWith("phrase::")));
      window.LBStorage.markPhrasesAnkiExported(lastExportedUids.filter((u) => u.startsWith("phrase::")).map((u) => u.slice(8)));
        generatePreview();
        window.LBApp.showToast("تم نسخ محتوى بطاقات Anki بنجاح ✓");
      }
    });

    document.getElementById("resetAnkiFlagsBtn").addEventListener("click", () => {
      window.LBStorage.resetAnkiExported();
      generatePreview();
      window.LBApp.showToast("تم تصفير علامات التصدير السابق ↺");
    });
  }

  return { init, render, openForSingleStory, buildSpacedBidirectionalCards, formatCardLine, highlightTargetInSentence };
})();
