/* LeseBrücke V12.0 Dual-Mode Standalone Single-File HTML Exporter
   - Mode 1 (Personal): Full platform + all stories + all personal progress/vocab/SRS/sessions
   - Mode 2 (Clean Share): Full platform + current stories ONLY with 0% progress + isolated storage namespace
     so even testing on your own device opens 100% clean & NEVER touches your personal database! */
window.LBHtmlExporter = (function () {
  const TAG_SC_OPEN = "<" + "script";
  const TAG_SC_CLOSE = "<" + "/script>";
  const RE_CLOSE_SC = new RegExp("<" + "/script", "gi");

  let exportMode = "personal"; // "personal" | "clean"

  function safeInlineScript(code) {
    return String(code || "").replace(RE_CLOSE_SC, "<" + "\\/script");
  }

  function gatherCssMap() {
    const order = ["theme", "reader", "components", "pdf"];
    const result = {};
    if (window.LB_BUNDLE_SOURCES && window.LB_BUNDLE_SOURCES.css) {
      order.forEach((k) => {
        if (window.LB_BUNDLE_SOURCES.css[k]) result[k] = window.LB_BUNDLE_SOURCES.css[k];
      });
      return result;
    }
    document.querySelectorAll("style[data-lb-css]").forEach((st) => {
      result[st.dataset.lbCss] = st.textContent || "";
    });
    return result;
  }

  function gatherJsMap() {
    const order = ["registry", "history", "storage", "sfx", "insights", "reader", "audio", "labs", "openTools", "science", "flow", "quiz", "ankiStudio", "vault", "anki", "pdf", "htmlExport", "aiSync", "cloudSync", "pwaManager", "app"];
    const result = {};
    if (window.LB_BUNDLE_SOURCES && window.LB_BUNDLE_SOURCES.js) {
      order.forEach((k) => {
        if (window.LB_BUNDLE_SOURCES.js[k]) result[k] = window.LB_BUNDLE_SOURCES.js[k];
      });
      return result;
    }
    document.querySelectorAll("script[data-lb-js]").forEach((sc) => {
      result[sc.dataset.lbJs] = sc.textContent || "";
    });
    return result;
  }

  function gatherBodyHtml() {
    if (window.LB_BUNDLE_SOURCES && window.LB_BUNDLE_SOURCES.bodyHtml) {
      return window.LB_BUNDLE_SOURCES.bodyHtml;
    }
    const tpl = document.getElementById("lbCleanBodyTpl");
    if (tpl) return tpl.innerHTML;
    throw new Error("تعذّر العثور على قالب الصفحة الأساسي.");
  }

  function resolveStoryForStandalone(story, includeCustomCovers) {
    const clone = JSON.parse(JSON.stringify(story));
    const cover = includeCustomCovers ? window.LBStorage.getStoryCover(story) : (story.cover || "");
    if (cover && cover.startsWith("data:")) {
      clone.cover = cover;
    } else if (window.LB_BUNDLE_SOURCES && window.LB_BUNDLE_SOURCES.images && window.LB_BUNDLE_SOURCES.images[cover]) {
      clone.cover = window.LB_BUNDLE_SOURCES.images[cover];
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

  function buildStandaloneHtml(opts = {}) {
    const mode = opts.mode || (opts === true ? "personal" : "clean");
    const includeUserState = mode === "personal";
    const includeCovers = includeUserState ? true : (opts.includeCovers !== false);

    const cssMap = gatherCssMap();
    const jsMap = gatherJsMap();
    const bodyHtml = gatherBodyHtml();
    const allStories = getStoriesForExport({ mode, excludeFreeTexts: !!opts.excludeFreeTexts })
      .map((st) => resolveStoryForStandalone(st, includeCovers));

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
      // Clean Share Mode: Fresh isolated storage namespace -> opens 100% spotless (0% progress) even on sender's own browser!
      const cleanNs = "clean_" + Date.now().toString(36);
      seedScript = `${TAG_SC_OPEN}>window.LB_STORAGE_NAMESPACE = ${JSON.stringify(cleanNs)};${TAG_SC_CLOSE}`;
    }

    const engineOrder = ["history", "storage", "sfx", "insights", "reader", "audio", "labs", "openTools", "science", "flow", "quiz", "ankiStudio", "vault", "anki", "pdf", "htmlExport", "aiSync", "cloudSync", "pwaManager", "app"];
    const engineScripts = engineOrder
      .filter((k) => jsMap[k])
      .map((k) => `${TAG_SC_OPEN} data-lb-js="${k}">\n${safeInlineScript(jsMap[k])}\n${TAG_SC_CLOSE}`)
      .join("\n");

    const registryScript = jsMap.registry
      ? `${TAG_SC_OPEN} data-lb-js="registry">\n${safeInlineScript(jsMap.registry)}\n${TAG_SC_CLOSE}`
      : "";

    const pageTitle = includeUserState
      ? "LeseBrücke V12.0 — نسختي الشخصية الأوفلاين"
      : "LeseBrücke V12.0 — منصة تعلم الألمانية الأوفلاين";

    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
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

    if (btn) {
      btn.textContent = exportMode === "personal"
        ? "⬇️ تصدير نسختي الشخصية الكاملة (.html)"
        : "🎁 تصدير نسخة نظيفة للمشاركة بدون تقدمي (.html)";
    }
  }

  function exportStandaloneFile() {
    try {
      const includeCovers = document.getElementById("optCleanIncludeCovers")?.checked !== false;
      const excludeFreeTexts = !!(document.getElementById("optCleanExcludeFree")?.checked);
      const html = buildStandaloneHtml({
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
      window.LBApp.showToast("خطأ أثناء التصدير: " + err.message);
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
