/* LeseBrücke V13.6 Dual-Mode Standalone Single-File HTML Exporter
   - Zero startup bloat: fetches CSS, JS, HTML template & SVG images ON DEMAND at export time (works 100% offline via SW cache!)
   - Infinite Self-Replication: also reads inline data-lb-css styles, data-lb-js scripts, and #lbCleanBodyTpl inside Standalone files!
   - Mode 1 (Personal): Full platform + all stories + all personal progress/vocab/SRS/sessions
   - Mode 2 (Clean Share): Full platform + current stories ONLY with 0% progress + isolated storage namespace */
window.LBHtmlExporter = (function () {
  const TAG_SC_OPEN = "<" + "script";
  const TAG_SC_CLOSE = "<" + "/script>";
  const RE_CLOSE_SC = new RegExp("<" + "/script", "gi");

  const CSS_PATHS = {
    theme: "./assets/css/theme.css",
    reader: "./assets/css/reader.css",
    components: "./assets/css/components.css",
    pdf: "./assets/css/pdf.css"
  };

  const JS_ORDER = [
    "registry", "history", "storage", "sfx", "insights", "reader", "audio",
    "labs", "openTools", "science", "flow", "quiz", "ankiStudio", "vault",
    "anki", "pdf", "htmlExport", "aiSync", "cloudSync", "catalogManager", "aiTutor", "pwaManager", "app"
  ];

  const JS_PATHS = {
    registry: "./content/registry.js",
    history: "./assets/js/history-nav.js",
    storage: "./assets/js/storage.js",
    sfx: "./assets/js/sfx-engine.js",
    insights: "./assets/js/insights-tracker.js",
    reader: "./assets/js/reader-engine.js",
    audio: "./assets/js/audio-reader.js",
    labs: "./assets/js/labs-engine.js",
    openTools: "./assets/js/open-tools.js",
    science: "./assets/js/science-engine.js",
    flow: "./assets/js/flow-engine.js",
    quiz: "./assets/js/quiz-engine.js",
    ankiStudio: "./assets/js/built-in-anki.js",
    vault: "./assets/js/vocab-vault.js",
    anki: "./assets/js/anki-exporter.js",
    pdf: "./assets/js/pdf-exporter.js",
    htmlExport: "./assets/js/html-exporter.js",
    aiSync: "./assets/js/ai-sync.js",
    cloudSync: "./assets/js/cloud-sync.js",
    catalogManager: "./assets/js/catalog-manager.js",
    aiTutor: "./assets/js/ai-tutor.js",
    pwaManager: "./assets/js/pwa-manager.js",
    app: "./assets/js/app.js"
  };

  let exportMode = "personal"; // "personal" | "clean"
  let exporting = false;

  function safeInlineScript(code) {
    return String(code || "").replace(RE_CLOSE_SC, "<" + "\\/script");
  }

  function isRunningInsideStandalone() {
    return !!document.getElementById("lbCleanBodyTpl");
  }

  async function fetchTextAsset(relPath) {
    const res = await fetch(relPath);
    if (!res.ok) throw new Error(`تعذّر تحميل الملف المطلوب للتصدير: ${relPath}`);
    return await res.text();
  }

  async function fetchSvgAsDataUri(relPath) {
    try {
      const normalized = relPath.startsWith("./") ? relPath : `./${relPath}`;
      const res = await fetch(normalized);
      if (!res.ok) return null;
      const svgText = await res.text();
      return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText);
    } catch (e) {
      return null;
    }
  }

  async function gatherCssMap() {
    const result = {};
    if (isRunningInsideStandalone()) {
      document.querySelectorAll("style[data-lb-css]").forEach((st) => {
        result[st.dataset.lbCss] = st.textContent || "";
      });
      return result;
    }
    const keys = Object.keys(CSS_PATHS);
    const texts = await Promise.all(keys.map((k) => fetchTextAsset(CSS_PATHS[k])));
    keys.forEach((k, i) => { result[k] = texts[i]; });
    return result;
  }

  async function gatherJsMap() {
    const result = {};
    if (isRunningInsideStandalone()) {
      document.querySelectorAll("script[data-lb-js]").forEach((sc) => {
        result[sc.dataset.lbJs] = sc.textContent || "";
      });
      return result;
    }
    const texts = await Promise.all(JS_ORDER.map((k) => fetchTextAsset(JS_PATHS[k])));
    JS_ORDER.forEach((k, i) => { result[k] = texts[i]; });
    return result;
  }

  async function gatherBodyHtml() {
    const tpl = document.getElementById("lbCleanBodyTpl");
    if (tpl) return tpl.innerHTML;

    const indexHtml = await fetchTextAsset("./index.html");
    const m = indexHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (!m) throw new Error("تعذّر استخراج قالب الصفحة من index.html.");
    const reExtScript = new RegExp("\\s*<" + 'script\\s+src="[^"]+"><' + "\\/script>\\s*", "gi");
    return m[1].replace(reExtScript, "\n").trim();
  }

  async function resolveStoryForStandalone(story, includeCustomCovers, coverCache) {
    const clone = JSON.parse(JSON.stringify(story));
    const cover = includeCustomCovers ? window.LBStorage.getStoryCover(story) : (story.cover || "");
    if (cover && cover.startsWith("data:")) {
      clone.cover = cover;
    } else if (cover && !cover.startsWith("http") && !isRunningInsideStandalone()) {
      if (!coverCache.has(cover)) {
        coverCache.set(cover, await fetchSvgAsDataUri(cover));
      }
      clone.cover = coverCache.get(cover) || window.LBStorage.DEFAULT_COVER_SVG;
    } else {
      clone.cover = window.LBStorage.DEFAULT_COVER_SVG;
    }
    return clone;
  }

  function getStoriesForExport(opts) {
    let stories = window.LBStorage.getAllStories();
    if (opts.mode === "clean" && opts.excludeFreeTexts) {
      stories = stories.filter((s) => !s.isFreeText);
    }
    return stories;
  }

  async function buildStandaloneHtml(opts = {}) {
    const mode = opts.mode || (opts === true ? "personal" : "clean");
    const includeUserState = mode === "personal";
    const includeCovers = includeUserState ? true : (opts.includeCovers !== false);

    const [cssMap, jsMap, bodyHtml] = await Promise.all([
      gatherCssMap(),
      gatherJsMap(),
      gatherBodyHtml()
    ]);

    const coverCache = new Map();
    const rawStories = getStoriesForExport({ mode, excludeFreeTexts: !!opts.excludeFreeTexts });
    const allStories = await Promise.all(rawStories.map((st) => resolveStoryForStandalone(st, includeCovers, coverCache)));

    const cssOrder = ["theme", "reader", "components", "pdf"];
    const styleTags = cssOrder
      .filter((k) => cssMap[k])
      .map((k) => `<style data-lb-css="${k}">\n${cssMap[k]}\n</style>`)
      .join("\n");

    const storyScripts = allStories
      .map((st) => `window.LeseBrueckeRegistry.register(${safeInlineScript(JSON.stringify(st))});`)
      .join("\n");

    const defaultCoverScript = `${TAG_SC_OPEN}>window.LB_DEFAULT_COVER = ${safeInlineScript(JSON.stringify(window.LBStorage.DEFAULT_COVER_SVG))};${TAG_SC_CLOSE}`;

    let seedScript = "";
    if (includeUserState) {
      const stateCopy = JSON.parse(JSON.stringify(window.LBStorage.getState()));
      stateCopy.customStories = [];
      stateCopy.customCovers = {};
      stateCopy.lastUpdatedAt = Date.now();
      seedScript = `${TAG_SC_OPEN}>window.LB_SEED_EXPORTED_AT = ${Date.now()}; window.LB_SEED_STATE = ${safeInlineScript(JSON.stringify(stateCopy))};${TAG_SC_CLOSE}`;
    } else {
      const cleanNs = "clean_" + Date.now().toString(36);
      seedScript = `${TAG_SC_OPEN}>window.LB_STORAGE_NAMESPACE = ${JSON.stringify(cleanNs)};${TAG_SC_CLOSE}`;
    }

    const engineOrder = JS_ORDER.filter((k) => k !== "registry");
    const engineScripts = engineOrder
      .filter((k) => jsMap[k])
      .map((k) => `${TAG_SC_OPEN} data-lb-js="${k}">\n${safeInlineScript(jsMap[k])}\n${TAG_SC_CLOSE}`)
      .join("\n");

    const registryScript = jsMap.registry
      ? `${TAG_SC_OPEN} data-lb-js="registry">\n${safeInlineScript(jsMap.registry)}\n${TAG_SC_CLOSE}`
      : "";

    const pageTitle = includeUserState
      ? "LeseBrücke V13.6 — نسختي الشخصية الأوفلاين"
      : "LeseBrücke V13.6 — منصة تعلم الألمانية الأوفلاين";

    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${pageTitle}</title>
  ${styleTags}
</head>
<body>
${bodyHtml}
<template id="lbCleanBodyTpl">${bodyHtml}</template>
${defaultCoverScript}
${seedScript}
${registryScript}
${TAG_SC_OPEN} data-lb-stories="embedded">
${storyScripts}
${TAG_SC_CLOSE}
${engineScripts}
</body>
</html>`;
  }

  function refreshExportSummary() {
    const bar = document.getElementById("standaloneSummaryBar");
    const cleanOpts = document.getElementById("standaloneCleanOpts");
    const btn = document.getElementById("exportStandaloneHtmlBtn");
    if (cleanOpts) cleanOpts.classList.toggle("open", exportMode === "clean");

    document.querySelectorAll("[data-standalone-mode]").forEach((card) => {
      card.classList.toggle("active", card.dataset.standaloneMode === exportMode);
    });

    const excludeFree = !!(document.getElementById("optCleanExcludeFree")?.checked);
    const stories = getStoriesForExport({ mode: exportMode, excludeFreeTexts: excludeFree });

    if (bar) {
      if (exportMode === "personal") {
        bar.innerHTML = `
          <span>📦 سيُضمّن: <strong>${stories.length} قصص</strong> + كل تقدمك وكلماتك وAnki وجلساتك</span>
          <span style="color:var(--accent); font-weight:800;">نسخة شخصية كاملة</span>
        `;
      } else {
        bar.innerHTML = `
          <span>🎁 سيُضمّن: <strong>${stories.length} قصص حالية فقط</strong> — سجل فارغ تماماً (0% تقدم) بمساحة تخزين معزولة</span>
          <span style="color:var(--success); font-weight:800;">جاهزة للمشاركة ✓</span>
        `;
      }
    }

    if (btn && !exporting) {
      btn.textContent = exportMode === "personal"
        ? "⬇️ تصدير نسختي الشخصية الكاملة (.html)"
        : "🎁 تصدير نسخة نظيفة للمشاركة بدون تقدمي (.html)";
    }
  }

  async function exportStandaloneFile() {
    if (exporting) return;
    if (location.protocol === "file:" && !isRunningInsideStandalone()) {
      window.LBApp.showToast("تصدير HTML المستقل يعمل من رابط GitHub Pages أو الخادم المحلي (127.0.0.1) بسبب قيود file://.");
      return;
    }

    const btn = document.getElementById("exportStandaloneHtmlBtn");
    exporting = true;
    if (btn) { btn.disabled = true; btn.textContent = "⏳ جارٍ تجميع صفحة HTML المستقلة..."; }

    try {
      const includeCovers = document.getElementById("optCleanIncludeCovers")?.checked !== false;
      const excludeFreeTexts = !!(document.getElementById("optCleanExcludeFree")?.checked);
      const html = await buildStandaloneHtml({
        mode: exportMode,
        includeCovers,
        excludeFreeTexts
      });
      const dateStr = new Date().toISOString().slice(0, 10);
      const fileName = exportMode === "personal"
        ? `LeseBruecke-Personal-${dateStr}.html`
        : `LeseBruecke-Share-Clean-${dateStr}.html`;

      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const kb = Math.round(html.length / 1024);
      window.LBApp.showToast(
        exportMode === "personal"
          ? `تم تصدير نسختك الشخصية الكاملة (${kb} KB) بنجاح 📦✓`
          : `🎁 تم تصدير النسخة النظيفة للمشاركة بدون تقدمك (${kb} KB) بنجاح ✓`
      );
    } catch (err) {
      window.LBApp.showToast("خطأ أثناء التصدير: " + (err && err.message ? err.message : err));
    } finally {
      exporting = false;
      if (btn) btn.disabled = false;
      refreshExportSummary();
    }
  }

  function init() {
    document.querySelectorAll("[data-standalone-mode]").forEach((card) => {
      card.addEventListener("click", () => {
        exportMode = card.dataset.standaloneMode;
        refreshExportSummary();
      });
    });

    ["optCleanIncludeCovers", "optCleanExcludeFree"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", refreshExportSummary);
    });

    const btn = document.getElementById("exportStandaloneHtmlBtn");
    if (btn) btn.addEventListener("click", exportStandaloneFile);
    refreshExportSummary();
  }

  return { init, render: refreshExportSummary, buildStandaloneHtml, exportStandaloneFile };
})();
