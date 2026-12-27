/* LeseBrücke V4.1 Professional PDF Studio — Android Blank-Page Fix & Dark Margin Support */
window.LBPdf = (function () {
  let currentMode = "pro";
  let selectedStoryIds = null;
  
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function resolveInlineCover(story) {
    const cover = window.LBStorage.getStoryCover(story);
    if (cover && cover.startsWith("data:")) return cover;
    return cover || window.LBStorage.DEFAULT_COVER_SVG;
  }

  async function resolvePdfCssForSheet() {
    const inlineStyle = document.querySelector('style[data-lb-css="pdf"]');
    if (inlineStyle && inlineStyle.textContent.trim()) return inlineStyle.textContent;
    try {
      const res = await fetch("./assets/css/pdf.css");
      if (res && res.ok) return await res.text();
    } catch (e) {}
    try {
      for (const sheet of Array.from(document.styleSheets || [])) {
        if (sheet.href && sheet.href.includes("pdf.css")) {
          return Array.from(sheet.cssRules || []).map((r) => r.cssText).join("\n");
        }
      }
    } catch (e) {}
    return "";
  }

  async function inlineRelativeImagesInHtml(htmlStr) {
    const srcMatches = Array.from(htmlStr.matchAll(/<img[^>]+src="([^"]+)"/gi));
    const uniqueRel = Array.from(new Set(
      srcMatches
        .map((m) => m[1])
        .filter((s) => s && !s.startsWith("data:") && !s.startsWith("http://") && !s.startsWith("https://"))
    ));
    if (!uniqueRel.length) return htmlStr;

    const replacements = new Map();
    await Promise.all(uniqueRel.map(async (relPath) => {
      try {
        const fetchUrl = relPath.startsWith("./") ? relPath : `./${relPath}`;
        const res = await fetch(fetchUrl);
        if (!res || !res.ok) return;
        const ctype = (res.headers.get("content-type") || "").toLowerCase();
        if (relPath.toLowerCase().endsWith(".svg") || ctype.includes("svg")) {
          const svgText = await res.text();
          replacements.set(relPath, "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText));
        } else {
          const blob = await res.blob();
          const dataUrl = await new Promise((resolve) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || ""));
            r.onerror = () => resolve("");
            r.readAsDataURL(blob);
          });
          if (dataUrl) replacements.set(relPath, dataUrl);
        }
      } catch (e) {}
    }));

    let out = htmlStr;
    replacements.forEach((dataUri, relPath) => {
      out = out.split(`src="${relPath}"`).join(`src="${dataUri}"`);
    });
    return out;
  }

  function buildSecondaryLookup(secObj) {
    const exact = new Map();
    const lower = new Map();
    Object.entries(secObj || {}).forEach(([k, v]) => {
      exact.set(k, v);
      lower.set(k.toLowerCase(), v);
    });
    return (w) => exact.get(w) || lower.get(w.toLowerCase()) || null;
  }

  function renderPdfParagraphDe(rawPara, story, hlPrimary, hlSecondary) {
    const lookupSec = hlSecondary ? buildSecondaryLookup(story.secondaryVocab) : () => null;
    const tokenRe = /\[\[([^|\]]+)\|([^\]]+)\]\]/g;
    const wordRe = /[A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*/g;

    function formatPlain(seg) {
      if (!hlSecondary) return esc(seg);
      let out = "";
      let last = 0;
      let m;
      wordRe.lastIndex = 0;
      while ((m = wordRe.exec(seg)) !== null) {
        if (m.index > last) out += esc(seg.slice(last, m.index));
        const w = m[0];
        if (lookupSec(w)) out += `<span class="pdf-hl-sec">${esc(w)}</span>`;
        else out += esc(w);
        last = wordRe.lastIndex;
      }
      if (last < seg.length) out += esc(seg.slice(last));
      return out;
    }

    let out = "";
    let last = 0;
    let m;
    while ((m = tokenRe.exec(rawPara)) !== null) {
      if (m.index > last) out += formatPlain(rawPara.slice(last, m.index));
      const surface = m[2];
      out += hlPrimary ? `<span class="pdf-hl-primary">${esc(surface)}</span>` : esc(surface);
      last = tokenRe.lastIndex;
    }
    if (last < rawPara.length) out += formatPlain(rawPara.slice(last));
    return out;
  }

  function getSelectedStories() {
    const all = window.LBStorage.getAllStories();
    if (!selectedStoryIds) return all;
    return all.filter((s) => selectedStoryIds.has(s.id));
  }

  function collectOptions() {
    return {
      mode: currentMode,
      basicTransPos: document.getElementById("pdfBasicTransPos").value,
      basicFontSize: document.getElementById("pdfBasicFontSize").value,
      proFocus: document.getElementById("pdfProFocusSelect").value,
      palette: document.getElementById("pdfPaletteSelect").value,
      proFontSize: document.getElementById("pdfProFontSize").value,
      showCover: document.getElementById("optPdfCover").checked,
      hlPrimary: document.getElementById("optPdfHlPrimary").checked,
      hlSecondary: document.getElementById("optPdfHlSecondary").checked,
      paraTrans: document.getElementById("optPdfParaTrans").checked,
      vocabCards: document.getElementById("optPdfVocabCards").checked,
      secTable: document.getElementById("optPdfSecTable").checked,
      grammarSyntax: document.getElementById("optPdfGrammarSyntax").checked,
      exercises: document.getElementById("optPdfExercises").checked,
      answerKey: document.getElementById("optPdfAnswerKey").checked,
      customVocab: document.getElementById("optPdfCustomVocab").checked
    };
  }

  function renderBasicStoryHtml(story, opts) {
    const paras = story.paragraphs || [];
    const trans = story.paragraphTranslationsAr || [];
    let bodyHtml = "";

    if (opts.basicTransPos === "after_story") {
      bodyHtml += paras.map((p) => `<div class="pdf-para-card"><p class="pdf-para-de">${renderPdfParagraphDe(p, story, false, false)}</p></div>`).join("");
      if (trans.length) {
        bodyHtml += `<div class="pdf-sec-heading">الترجمة العربية</div>`;
        bodyHtml += trans.map((t) => `<div class="pdf-para-ar" style="margin-bottom:8px;">${esc(t)}</div>`).join("");
      }
    } else {
      bodyHtml += paras.map((p, i) => `
        <div class="pdf-para-card">
          <p class="pdf-para-de">${renderPdfParagraphDe(p, story, false, false)}</p>
          ${opts.basicTransPos === "under_para" && trans[i] ? `<div class="pdf-para-ar">${esc(trans[i])}</div>` : ""}
        </div>
      `).join("");
    }

    return `
      <section class="pdf-story-block">
        <div class="pdf-story-header">
          <div class="pdf-story-title-bar">
            <h2 class="pdf-story-title-de">${esc(story.titleDe)}</h2>
            <p class="pdf-story-title-ar">${esc(story.titleAr)}</p>
            <div class="pdf-badges-row"><span class="pdf-badge ltr-isolate">${esc(story.level)}</span></div>
          </div>
        </div>
        ${bodyHtml}
      </section>
    `;
  }

  function renderGrammarBlockForStory(story) {
    let html = "";
    const complexSents = [];
    (story.sentences || []).forEach((pSents) => {
      (pSents || []).forEach((s) => {
        if (s.isComplex) complexSents.push(s);
      });
    });

    if (story.grammarFocus && story.grammarFocus.length) {
      html += `
        <div class="pdf-badges-row" style="margin-bottom:10px;">
          ${story.grammarFocus.map((g) => `<span class="pdf-badge ltr-isolate" style="background:var(--pdf-syntax-soft); color:var(--pdf-syntax); border-color:var(--pdf-syntax-border);">${esc(g)}</span>`).join("")}
        </div>
      `;
    }

    complexSents.forEach((s) => {
      const chunksHtml = (s.chunks || []).map((ch) => `
        <div class="pdf-chunk">
          <strong>${esc(ch.part)}</strong>
          <small>${esc(ch.role)}</small>
        </div>
      `).join("");
      const exHint = s.miniExercise
        ? `<div style="margin-top:7px; padding-top:6px; border-top:1px dashed var(--pdf-syntax-border); font-size:12px;">
             <strong>مثال تطبيقي:</strong> <span dir="ltr">${esc(s.miniExercise.promptDe)}</span> ← <strong>${esc(s.miniExercise.options[s.miniExercise.correctIndex])}</strong>
           </div>`
        : "";
      html += `
        <div class="pdf-syntax-card">
          ${s.ruleTitle ? `<div class="pdf-syntax-rule">✦ ${esc(s.ruleTitle)}</div>` : ""}
          <div class="pdf-syntax-de">${esc(s.de)}</div>
          ${s.ar ? `<div class="pdf-syntax-ar">${esc(s.ar)}</div>` : ""}
          ${chunksHtml ? `<div class="pdf-chunks-row">${chunksHtml}</div>` : ""}
          <div style="font-size:12.6px; line-height:1.7;">${esc(s.explanationAr)}</div>
          ${exHint}
        </div>
      `;
    });

    const gramEx = (story.exercises && story.exercises.grammar) || [];
    if (gramEx.length) {
      html += `<div style="font-size:13px; font-weight:800; color:var(--pdf-syntax); margin:10px 0 6px;">أمثلة قواعدية إضافية محلولة:</div>`;
      gramEx.forEach((g) => {
        const solvedLine = g.type === "order"
          ? g.answer
          : (g.promptDe || "").replace("____", `【${g.options[g.correctIndex]}】`);
        html += `
          <div class="pdf-ex-item">
            <div style="font-size:11px; font-weight:700; color:var(--pdf-syntax); direction:ltr; text-align:left;">${esc(g.tag)}</div>
            <div style="direction:ltr; text-align:left; font-size:13.5px; font-weight:700; margin:3px 0;">${esc(solvedLine)}</div>
            <div style="font-size:12px; color:var(--pdf-muted);">${esc(g.explanationAr)}</div>
          </div>
        `;
      });
    }
    return html;
  }

  function renderVocabCardsHtml(vocabList, isCustomBlock = false) {
    if (!vocabList || !vocabList.length) return "";
    return `
      <div class="pdf-vocab-grid">
        ${vocabList.map((v) => `
          <div class="pdf-vocab-item" ${isCustomBlock ? 'style="border-right-color:var(--pdf-sec);"' : ""}>
            <div class="pdf-vocab-word" ${isCustomBlock ? 'style="color:var(--pdf-sec);"' : ""}>${esc(v.wordDe)}</div>
            <div class="pdf-vocab-ar">${esc(v.meaningAr)}</div>
            ${v.grammarNote ? `<div class="pdf-vocab-note">${esc(v.grammarNote)}</div>` : ""}
            ${v.sentenceDe ? `<div class="pdf-vocab-ex">${esc(v.sentenceDe)}</div>` : ""}
            ${v.sentenceAr ? `<div class="pdf-vocab-ex-ar">${esc(v.sentenceAr)}</div>` : ""}
          </div>
        `).join("")}
      </div>
    `;
  }

  function renderProStoryHtml(story, opts) {
    const cat = window.LeseBrueckeRegistry.getCategoryById(story.category);
    const paras = story.paragraphs || [];
    const trans = story.paragraphTranslationsAr || [];
    const coverUrl = resolveInlineCover(story);
    const customVocab = opts.customVocab ? window.LBStorage.getCustomVocabForStory(story.id) : [];

    let sectionsHtml = "";

    if (opts.proFocus === "grammar_only") {
      sectionsHtml += `<div class="pdf-sec-heading">🧩 القواعد المهمة وتحليل تركيب الجمل الصعبة والأمثلة</div>`;
      sectionsHtml += renderGrammarBlockForStory(story);
    } else if (opts.proFocus === "vocab_only") {
      sectionsHtml += `<div class="pdf-sec-heading">📖 معجم الكلمات الأساسية والأمثلة (${(story.vocab || []).length})</div>`;
      sectionsHtml += renderVocabCardsHtml(story.vocab || [], false);
      if (opts.secTable && story.secondaryVocab && Object.keys(story.secondaryVocab).length) {
        sectionsHtml += `<div class="pdf-sec-heading">💠 الكلمات الثانوية السريعة</div>`;
        sectionsHtml += `<div class="pdf-sec-table">${Object.entries(story.secondaryVocab).map(([de, ar]) => `<div class="pdf-sec-chip"><b>${esc(de)}</b><span>${esc(ar)}</span></div>`).join("")}</div>`;
      }
      if (customVocab.length) {
        sectionsHtml += `<div class="pdf-sec-heading">✏️ كلماتي المضافة يدوياً</div>`;
        sectionsHtml += renderVocabCardsHtml(customVocab, true);
      }
    } else {
      if (opts.hlPrimary || opts.hlSecondary) {
        sectionsHtml += `
          <div class="pdf-legend-bar">
            <span>دليل الألوان:</span>
            ${opts.hlPrimary ? `<span><span class="pdf-hl-primary">كلمة أساسية (B1)</span></span>` : ""}
            ${opts.hlSecondary ? `<span><span class="pdf-hl-sec">كلمة ثانوية مساعدة</span></span>` : ""}
          </div>
        `;
      }

      sectionsHtml += paras.map((p, i) => `
        <div class="pdf-para-card">
          <p class="pdf-para-de">${renderPdfParagraphDe(p, story, opts.hlPrimary, opts.hlSecondary)}</p>
          ${opts.paraTrans && trans[i] ? `<div class="pdf-para-ar">${esc(trans[i])}</div>` : ""}
        </div>
      `).join("");

      if (opts.vocabCards && (story.vocab || []).length) {
        sectionsHtml += `<div class="pdf-sec-heading">📖 معجم الكلمات الأساسية والسياق (${story.vocab.length})</div>`;
        sectionsHtml += renderVocabCardsHtml(story.vocab, false);
      }

      if (opts.secTable && story.secondaryVocab && Object.keys(story.secondaryVocab).length) {
        sectionsHtml += `<div class="pdf-sec-heading">💠 معجم الكلمات الثانوية السريع</div>`;
        sectionsHtml += `<div class="pdf-sec-table">${Object.entries(story.secondaryVocab).map(([de, ar]) => `<div class="pdf-sec-chip"><b>${esc(de)}</b><span>${esc(ar)}</span></div>`).join("")}</div>`;
      }

      if (customVocab.length) {
        sectionsHtml += `<div class="pdf-sec-heading">✏️ كلماتي المضافة يدوياً</div>`;
        sectionsHtml += renderVocabCardsHtml(customVocab, true);
      }

      if (opts.grammarSyntax) {
        sectionsHtml += `<div class="pdf-sec-heading">🧩 القواعد المهمة وتحليل الجمل الصعبة والأمثلة</div>`;
        sectionsHtml += renderGrammarBlockForStory(story);
      }

      if (opts.exercises && story.exercises) {
        const answers = [];
        sectionsHtml += `<div class="pdf-sec-heading">⚡ تمارين التثبيت والمراجعة</div>`;
        const ex = story.exercises;
        (ex.comprehension || []).forEach((q, idx) => {
          answers.push(`فهم ${idx + 1}: ${q.options[q.correctIndex]}`);
          sectionsHtml += `
            <div class="pdf-ex-item">
              <div style="direction:ltr; text-align:left; font-weight:700; font-size:13.5px;">${idx + 1}. ${esc(q.qDe)}</div>
              <div style="font-size:12px; color:var(--pdf-muted); margin-bottom:5px;">${esc(q.qAr)}</div>
              <div style="direction:ltr; text-align:left; font-size:12.5px;">${q.options.map((o, oi) => `(${String.fromCharCode(65 + oi)}) ${esc(o)}`).join(" &nbsp;•&nbsp; ")}</div>
            </div>
          `;
        });
        (ex.transfer || []).forEach((q, idx) => {
          answers.push(`سياق ${idx + 1}: ${q.options[q.correctIndex]}`);
          sectionsHtml += `
            <div class="pdf-ex-item">
              <div style="direction:ltr; text-align:left; font-weight:700; font-size:13.5px;">${idx + 1}. ${esc(q.promptDe)}</div>
              <div style="direction:ltr; text-align:left; font-size:12.5px; margin-top:4px;">${q.options.map((o, oi) => `(${String.fromCharCode(65 + oi)}) ${esc(o)}`).join(" &nbsp;•&nbsp; ")}</div>
            </div>
          `;
        });
        if (opts.answerKey && answers.length) {
          sectionsHtml += `<div class="pdf-answer-key"><strong>🔑 مفتاح الإجابات:</strong><br/>${answers.map((a) => esc(a)).join(" &nbsp;|&nbsp; ")}</div>`;
        }
      }
    }

    return `
      <section class="pdf-story-block">
        <div class="pdf-story-header">
          ${opts.showCover && opts.proFocus === "full" && coverUrl ? `<img class="pdf-story-cover" src="${esc(coverUrl)}" alt="${esc(story.titleDe)}" />` : ""}
          <div class="pdf-story-title-bar">
            <h2 class="pdf-story-title-de">${esc(story.titleDe)}</h2>
            <p class="pdf-story-title-ar">${esc(story.titleAr)}</p>
            <div class="pdf-badges-row">
              <span class="pdf-badge ltr-isolate">${esc(story.level)}</span>
              <span class="pdf-badge">${cat.icon} ${esc(cat.labelAr)}</span>
            </div>
          </div>
        </div>
        ${sectionsHtml}
      </section>
    `;
  }

  function buildDocumentHtml() {
    const stories = getSelectedStories();
    if (!stories.length) return "";
    const opts = collectOptions();

    const paletteCls = opts.mode === "basic" ? "palette-crimson" : opts.palette;
    const sizeCls = opts.mode === "basic" ? opts.basicFontSize : opts.proFontSize;
    const dateStr = new Date().toISOString().slice(0, 10);
    const modeTitle = opts.mode === "basic"
      ? "نسخة القراءة البسيطة (Basic)"
      : (opts.proFocus === "grammar_only" ? "دليل القواعد والجمل الصعبة والأمثلة"
        : opts.proFocus === "vocab_only" ? "كتيّب المفردات والأمثلة"
        : "النسخة التعليمية الاحترافية (Pro Editorial)");

    const body = stories.map((st) =>
      opts.mode === "basic" ? renderBasicStoryHtml(st, opts) : renderProStoryHtml(st, opts)
    ).join("");

    return `
      <div class="lb-pdf-doc ${paletteCls} ${sizeCls}" dir="rtl">
        <div class="pdf-doc-masthead">
          <div>
            <h1>LeseBrücke — ${esc(modeTitle)}</h1>
            <div class="meta">منصة القراءة الألمانية التفاعلية (A2+ → B1) • ${stories.length} ${stories.length === 1 ? "نص" : "نصوص"}</div>
          </div>
          <div class="meta ltr-isolate">${dateStr}</div>
        </div>
        ${body}
      </div>
    `;
  }

  function updateOptionsSummaryChip() {
    const chip = document.getElementById("pdfOptionsSummaryChip");
    const label = document.getElementById("pdfOptionsToggleLabel");
    if (!chip) return;
    const opts = collectOptions();
    if (opts.mode === "basic") {
      if (label) label.textContent = "⚙️ تخصيص الوضع البسيط";
      const posMap = { under_para: "ترجمة تحت الفقرة", after_story: "ترجمة بالنهاية", de_only: "ألماني فقط" };
      chip.textContent = posMap[opts.basicTransPos] || "بسيط";
    } else {
      if (label) label.textContent = "⚙️ خيارات التصدير الاحترافي";
      const palMap = { "palette-crimson": "قرمزي", "palette-navy": "أزرق", "palette-dark": "ليلي" };
      const focMap = { full: "كامل", grammar_only: "قواعد فقط", vocab_only: "مفردات فقط" };
      chip.textContent = `${palMap[opts.palette] || "قرمزي"} • ${focMap[opts.proFocus] || "كامل"}`;
    }
  }

  // Always keep #pdfPrintMount silently synced in the background!
  // On Android / Samsung Internet, afterprint fires BEFORE the print spooler captures pages,
  // so NEVER wiping #pdfPrintMount on afterprint guarantees crisp, distortion-free PDFs every single time!
  function syncPrintMount(docHtml) {
    const mount = document.getElementById("pdfPrintMount");
    if (!mount) return;
    if (!docHtml) {
      mount.innerHTML = "";
      document.body.classList.remove("has-pdf-ready");
      document.documentElement.classList.remove("printing-dark-pdf");
      return;
    }
    const opts = collectOptions();
    mount.innerHTML = docHtml;
    document.body.classList.add("has-pdf-ready");
    document.documentElement.classList.toggle("printing-dark-pdf", opts.mode === "pro" && opts.palette === "palette-dark");
  }

  function renderPreview(forceHeavy = false) {
    updateOptionsSummaryChip();
    const stage = document.getElementById("pdfPreviewStage");
    const stories = getSelectedStories();
    if (!stories.length) {
      syncPrintMount("");
      if (stage) stage.innerHTML = `<div class="empty-state" style="color:#a1a1aa;">اختر قصة واحدة على الأقل بالأعلى لعرض معاينة الـ PDF.</div>`;
      return;
    }

    if (!forceHeavy && stories.length > 5) {
      if (stage) {
        stage.innerHTML = `
          <div class="empty-state" style="color:#d4d4d8; padding:26px 14px;">
            <p style="font-size:15px; font-weight:800; margin:0 0 6px;">📄 تم تحديد ${stories.length} قصص للتصدير</p>
            <p style="font-size:12.8px; color:#a1a1aa; margin:0 0 14px;">تم إيقاف المعاينة التلقائية حفاظاً على سرعة الهاتف — يمكنك الضغط مباشرةً على <strong>«🖨️ تصدير وحفظ كـ PDF الآن»</strong> أو عرض المعاينة يدوياً.</p>
            <button type="button" class="btn btn-secondary btn-sm" id="pdfForceHeavyPreviewBtn">👁️ عرض المعاينة الحية الآن (${stories.length} قصص)</button>
          </div>
        `;
        const fBtn = stage.querySelector("#pdfForceHeavyPreviewBtn");
        if (fBtn) fBtn.addEventListener("click", () => renderPreview(true));
      }
      return;
    }

    const docHtml = buildDocumentHtml();
    syncPrintMount(docHtml);
    if (stage) stage.innerHTML = docHtml;
  }

  // Straightforward 1-Tap Direct Print (Zero distortion on Samsung Internet, Chrome Android & Desktop!)
  function triggerPrintPdf() {
    const docHtml = buildDocumentHtml();
    if (!docHtml) {
      window.LBApp.showToast("اختر قصة واحدة على الأقل أولاً.");
      return;
    }
    syncPrintMount(docHtml);
    // Call window.print() synchronously inside the user gesture so Android Print Spooler captures #pdfPrintMount cleanly!
    window.print();
  }

  async function downloadPrintableHtmlSheet() {
    const rawDocHtml = buildDocumentHtml();
    if (!rawDocHtml) {
      window.LBApp.showToast("اختر قصة واحدة على الأقل أولاً.");
      return;
    }
    const btn = document.getElementById("pdfDownloadSheetBtn");
    const origLabel = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "⏳ جارٍ تجهيز صفحة الطباعة..."; }

    try {
      const opts = collectOptions();
      const isDark = opts.mode === "pro" && opts.palette === "palette-dark";
      const [pdfCssText, docHtml] = await Promise.all([
        resolvePdfCssForSheet(),
        inlineRelativeImagesInHtml(rawDocHtml)
      ]);

      const sheet = `<!DOCTYPE html>
<html lang="ar" dir="rtl" class="${isDark ? "printing-dark-pdf" : ""}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LeseBrücke PDF Sheet</title>
  <style>
    body { margin: 0; padding: 18px; background: ${isDark ? "#000000" : "#e5e7eb"}; font-family: system-ui, -apple-system, sans-serif; }
    .print-bar { max-width: 820px; margin: 0 auto 14px; display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #18181b; color: #fff; padding: 11px 16px; border-radius: 12px; }
    .print-bar button { background: #e11d48; color: #fff; border: none; border-radius: 10px; padding: 9px 18px; font-weight: 700; cursor: pointer; font-size: 14px; }
    .ltr-isolate { direction: ltr; unicode-bidi: isolate; }
    ${pdfCssText}
    @media print {
      html, body { padding: 0 !important; background: ${isDark ? "#09090b" : "#ffffff"} !important; }
      .print-bar { display: none !important; }
      .lb-pdf-doc { box-shadow: none !important; max-width: none !important; border-radius: 0 !important; padding: ${isDark ? "14px" : "0"} !important; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <span>📄 جاهز للحفظ كـ PDF بألوان وتظليل كامل</span>
    <button onclick="window.print()">🖨️ حفظ كـ PDF الآن</button>
  </div>
  ${docHtml}
</body>
</html>`;

    const blob = new Blob([sheet], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LeseBruecke-PDF-${opts.mode}-${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
      window.LBApp.showToast("تم تحميل نسخة الطباعة المستقلة ✓");
    } catch (err) {
      window.LBApp.showToast("تعذّر تجهيز ورقة الطباعة: " + (err && err.message ? err.message : err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = origLabel; }
    }
  }

  function renderStoriesChecklist() {
    const wrap = document.getElementById("pdfStoriesChecklist");
    if (!wrap) return;
    const all = window.LBStorage.getAllStories();
    if (!selectedStoryIds) {
      // V10.1 Performance Guard: Default to the active/most-recent story instead of all 100+ stories at once!
      const curReader = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
      const resume = window.LBStorage.getLastResume ? window.LBStorage.getLastResume() : null;
      const defaultId = (curReader && curReader.id) || (resume && resume.storyId) || (all[0] && all[0].id);
      selectedStoryIds = defaultId ? new Set([defaultId]) : new Set();
    } else {
      const validIds = new Set(all.map((s) => s.id));
      Array.from(selectedStoryIds).forEach((id) => { if (!validIds.has(id)) selectedStoryIds.delete(id); });
    }

    wrap.innerHTML = all.map((st) => `
      <label class="check-pill">
        <input type="checkbox" data-pdf-story="${esc(st.id)}" ${selectedStoryIds.has(st.id) ? "checked" : ""} />
        <span style="flex:1; min-width:0;">
          <span style="display:block; direction:ltr; text-align:left; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(st.titleDe)}</span>
          <span style="display:block; font-size:11px; color:var(--text-secondary);">${esc(st.titleAr)} • ${esc(st.level)}</span>
        </span>
      </label>
    `).join("");

    wrap.querySelectorAll("[data-pdf-story]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) selectedStoryIds.add(cb.dataset.pdfStory);
        else selectedStoryIds.delete(cb.dataset.pdfStory);
        renderPreview();
      });
    });
  }

  function setMode(mode) {
    currentMode = mode;
    document.querySelectorAll("[data-pdf-mode]").forEach((c) => {
      c.classList.toggle("active", c.dataset.pdfMode === mode);
    });
    document.getElementById("pdfBasicOptionsPanel").style.display = mode === "basic" ? "block" : "none";
    document.getElementById("pdfProOptionsPanel").style.display = mode === "pro" ? "block" : "none";
    renderPreview();
  }

  function openForSingleStory(storyId) {
    selectedStoryIds = new Set([storyId]);
    window.LBApp.switchView("pdf");
  }

  function render() {
    renderStoriesChecklist();
    renderPreview();
  }

  function init() {
    document.querySelectorAll("[data-pdf-mode]").forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.pdfMode));
    });

    // Collapsible Options Dropdown Toggle (Closed by Default!)
    const optToggleBtn = document.getElementById("pdfOptionsToggleBtn");
    const optDrawer = document.getElementById("pdfOptionsDrawer");
    if (optToggleBtn && optDrawer) {
      optToggleBtn.addEventListener("click", () => {
        const isOpen = optDrawer.classList.toggle("open");
        optToggleBtn.classList.toggle("open", isOpen);
        optToggleBtn.setAttribute("aria-expanded", String(isOpen));
      });
    }

    // Preview Show/Hide Toggle
    const prevBtn = document.getElementById("pdfTogglePreviewBtn");
    const prevStage = document.getElementById("pdfPreviewStage");
    if (prevBtn && prevStage) {
      prevBtn.addEventListener("click", () => {
        const hidden = prevStage.style.display === "none";
        prevStage.style.display = hidden ? "block" : "none";
        prevBtn.textContent = hidden ? "إخفاء المعاينة" : "إظهار المعاينة";
      });
    }

    document.getElementById("pdfSelectAllStoriesBtn").addEventListener("click", () => {
      selectedStoryIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
      render();
    });

    document.getElementById("pdfClearStoriesBtn").addEventListener("click", () => {
      selectedStoryIds = new Set();
      render();
    });

    const liveInputs = [
      "pdfBasicTransPos", "pdfBasicFontSize", "pdfProFocusSelect", "pdfPaletteSelect", "pdfProFontSize",
      "optPdfCover", "optPdfHlPrimary", "optPdfHlSecondary", "optPdfParaTrans", "optPdfVocabCards",
      "optPdfSecTable", "optPdfGrammarSyntax", "optPdfExercises", "optPdfAnswerKey", "optPdfCustomVocab"
    ];
    liveInputs.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", renderPreview);
    });

    document.getElementById("pdfPrintSaveBtn").addEventListener("click", triggerPrintPdf);
    document.getElementById("pdfDownloadSheetBtn").addEventListener("click", downloadPrintableHtmlSheet);
  }

  return { init, render, openForSingleStory };
})();
