/* LeseBrücke V4.1 Main App Coordinator — Multi-Filter Library, Custom Story CRUD & Duplicate ID Guard */
window.LBApp = (function () {
  const ICO_SUN = '<svg class="ui-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  const ICO_MOON = '<svg class="ui-ico" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const ICO_FS_ENTER = '<svg class="ui-ico" viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
  const ICO_FS_EXIT = '<svg class="ui-ico" viewBox="0 0 24 24"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>';

  let toastTimer = null;
  let activeView = "library";
  let activeCategoryFilter = "all";
  let shelfTabMode = "categories"; // "categories" | "tracks"
  let currentRandomSuggestionId = null;
  let libraryVisibleLimit = 24;
  const expandedShelfCats = new Set(["daily", "reflective"]);

  const esc = (str) => window.LBUtils.esc(str);

  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2900);
  }

  function applySettings() {
    const s = window.LBStorage.getState().settings;
    const theme = s.theme || "dark";
    document.body.classList.remove("theme-light", "theme-slate", "theme-sepia");
    if (theme === "light") document.body.classList.add("theme-light");
    else if (theme === "slate") document.body.classList.add("theme-slate");
    else if (theme === "sepia") document.body.classList.add("theme-sepia");

    document.body.classList.toggle("custom-lp-hold", s.longPressAction !== "off");
    document.body.classList.toggle("custom-word-tap", s.longPressAction !== "off" && s.tapTranslatePlain !== false);
    document.body.classList.toggle("gender-lens-on", !!s.genderLens);
    if (window.LBPwa && window.LBPwa.syncThemeColorMeta) window.LBPwa.syncThemeColorMeta(theme);
    const showWidgets = !!s.showHomeWidgets;
    const widgetsWrap = document.getElementById("homeOptionalWidgets");
    if (widgetsWrap) widgetsWrap.style.display = showWidgets ? "block" : "none";
    const widgetsBtn = document.getElementById("toggleHomeWidgetsBtn");
    if (widgetsBtn) {
      widgetsBtn.classList.toggle("is-open", showWidgets);
      widgetsBtn.innerHTML = showWidgets
        ? `<span>📊 إخفاء لوحة الإنجاز والمهام اليومية</span><span class="widgets-chevron">▴</span>`
        : `<span>📊 إظهار لوحة الإنجاز والمهام اليومية</span><span class="widgets-chevron">▾</span>`;
    }

    const isLightFamily = theme === "light" || theme === "sepia";
    document.getElementById("themeToggleBtn").innerHTML = isLightFamily ? ICO_MOON : ICO_SUN;
    document.documentElement.style.setProperty("--reader-size", `${s.fontSize || 20}px`);
    document.documentElement.style.setProperty("--reader-lh", String(s.lineHeight || 1.95));

    const paper = document.getElementById("readerPaper");
    if (paper) {
      paper.classList.remove("col-narrow", "col-normal", "col-wide");
      paper.classList.add(`col-${s.readerWidth || "normal"}`);
    }

    const rt = document.getElementById("readerTextContainer");
    if (rt) rt.classList.toggle("serif-font", !!s.serif);

    document.querySelectorAll("[data-pick-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.pickTheme === theme);
    });

    if (window.LBReader && window.LBReader.syncReaderModeClasses) {
      window.LBReader.syncReaderModeClasses();
    }
  }

  function isTrueFullscreenActive() {
    return document.body.classList.contains("true-fullscreen") || document.body.classList.contains("focus-mode");
  }

  function updateSideDotVisibility() {
    const shell = document.getElementById("sideDotShell");
    const focusBtn = document.getElementById("dotFocusToggleBtn");
    const hdrFsBtn = document.getElementById("headerFullscreenBtn");
    if (!shell) return;
    const isFs = isTrueFullscreenActive();
    const inReader = activeView === "reader";
    const show = isFs || (inReader && window.scrollY > 200);
    shell.classList.toggle("visible", show);
    if (!show) shell.classList.remove("expanded");
    if (focusBtn) {
      focusBtn.innerHTML = isFs
        ? "<span>✕ خروج من ملء الشاشة</span>"
        : "<span>⛶ وضع ملء الشاشة الحقيقي</span>";
    }
    if (hdrFsBtn) {
      hdrFsBtn.classList.toggle("fs-active", isFs);
      hdrFsBtn.innerHTML = isFs ? ICO_FS_EXIT : ICO_FS_ENTER;
    }
  }

  function refreshCounters() {
    const allVocab = window.LBStorage.getAllVocabWithStory();
    let unlocked = 0;
    let mastered = 0;
    allVocab.forEach((v) => {
      const p = window.LBStorage.getVocabProgress(v.uid);
      if (p && p.solved) {
        unlocked++;
        if (p.status === "mastered") mastered++;
      }
    });
    const dc = document.getElementById("navVocabCount"); if (dc) dc.textContent = unlocked;
    const mc = document.getElementById("mobileNavVocabCount"); if (mc) { mc.textContent = unlocked; mc.style.display = unlocked > 0 ? "grid" : "none"; }

    if (window.LBInsights && window.LBInsights.renderDashboard) {
      window.LBInsights.renderDashboard();
    }
  }

  /* Side Shelf Drawer */
  function openShelf() {
    renderShelf();
    document.getElementById("shelfBackdrop").classList.add("open");
    document.getElementById("shelfDrawer").classList.add("open");
    document.body.classList.add("shelf-open");
    if (window.LBHistory) window.LBHistory.pushOverlay("shelf");
  }

  function closeShelf(fromHistory = false) {
    const drawer = document.getElementById("shelfDrawer");
    const wasOpen = drawer && drawer.classList.contains("open");
    document.getElementById("shelfBackdrop").classList.remove("open");
    if (drawer) drawer.classList.remove("open");
    document.body.classList.remove("shelf-open");
    if (wasOpen && fromHistory !== true && window.LBHistory) {
      window.LBHistory.popOverlay("shelf");
    }
  }

  function renderShelf() {
    const body = document.getElementById("shelfScrollBody");
    if (!body) return;
    const search = (document.getElementById("shelfSearchInput").value || "").trim().toLowerCase();
    const categories = window.LeseBrueckeRegistry.getCategories();
    const allStories = window.LBStorage.getAllStories();
    const currentOpenStory = window.LBReader.getCurrentStory();
    const currentId = currentOpenStory ? currentOpenStory.id : null;
    const sessionsCount = window.LBStorage.getStudySessions().length;
    const doneTotal = allStories.filter((s) => window.LBStorage.isStoryCompleted(s.id)).length;

    const matchingStories = allStories.filter((s) => {
      if (!search) return true;
      return `${s.titleDe} ${s.titleAr} ${s.level} ${s.summaryAr || ""}`.toLowerCase().includes(search);
    });

    const catHtml = categories.map((cat) => {
      const catStories = matchingStories.filter((s) => (s.category || "daily") === cat.id);
      const isExpanded = search.length > 0 ? catStories.length > 0 : expandedShelfCats.has(cat.id);
      const isActiveCat = activeCategoryFilter === cat.id;

      const itemsHtml = catStories.length > 0
        ? catStories.map((st) => {
            const perf = window.LBStorage.getStoryPerformance(st);
            const statusCls = `status-${perf.status}`;
            const chipHtml = perf.isDone
              ? `<span class="shelf-status-chip done">✓ منتهي</span>`
              : (perf.isOpened
                ? `<span class="shelf-status-chip in_progress">جاري <span class="ltr-isolate num-tab">${perf.overallPct}%</span></span>`
                : `<span class="shelf-status-chip unopened">جديد</span>`);

            return `
              <button class="shelf-story-item ${statusCls} ${st.id === currentId ? "current" : ""}" data-shelf-story="${esc(st.id)}">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                  <div class="shelf-story-de" style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(st.titleDe)}</div>
                  ${chipHtml}
                </div>
                <div class="shelf-story-sub">
                  <span>${esc(st.titleAr)}</span>
                  <span class="ltr-isolate">${esc(st.level)}</span>
                </div>
                <div class="shelf-story-prog-track">
                  <div class="shelf-story-prog-fill" style="width:${perf.overallPct}%"></div>
                </div>
              </button>
            `;
          }).join("") + `
            <button class="shelf-filter-link" data-shelf-filter="${esc(cat.id)}">عرض هذا التصنيف في المكتبة ←</button>
          `
        : `<div class="shelf-empty-note">${esc(cat.descAr)}<br/>— تصنيف جاهز لإضافة نصوص جديدة —</div>`;

      return `
        <div class="shelf-cat-group ${isExpanded ? "expanded" : ""} ${isActiveCat ? "active-cat" : ""}" data-cat-group="${esc(cat.id)}">
          <button class="shelf-cat-head" data-toggle-cat="${esc(cat.id)}">
            <span class="shelf-cat-title"><span>${cat.icon}</span><span>${esc(cat.labelAr)}</span></span>
            <span class="shelf-cat-meta">
              <span class="shelf-count-pill ${catStories.length ? "has-items" : ""}">${catStories.length}</span>
              <span class="shelf-chevron">▾</span>
            </span>
          </button>
          <div class="shelf-cat-items">${itemsHtml}</div>
        </div>
      `;
    }).join("");

    const showShelfInstall = !!(window.LBPwa && window.LBPwa.canInstall && window.LBPwa.canInstall());
    body.innerHTML = `
      <button class="shelf-install-card" id="shelfInstallPwaBtn" style="${showShelfInstall ? "display:flex;" : ""}">
        <span>📲 تثبيت LeseBrücke كتطبيق على جهازك</span>
        <span>←</span>
      </button>

      <button class="shelf-insights-card ${activeView === "insights" ? "active" : ""}" id="shelfOpenInsightsBtn">
        <div>
          <strong style="display:block; font-size:14px;">📊 الإحصاءات وسجل الجلسات</strong>
          <small style="font-size:11.3px; color:var(--text-secondary);">المؤقّت، حفظ الجلسات، وتحليل الأخطاء</small>
        </div>
        <span class="shelf-count-pill has-items">${sessionsCount} جلسة</span>
      </button>

      <button class="shelf-insights-card" id="shelfOpenCatalogBtn" style="background:linear-gradient(135deg, var(--bg-card) 0%, var(--info-soft) 100%); border-color:var(--info-border); margin-bottom:9px;">
        <div>
          <strong style="display:block; font-size:13.8px;">🌐 المكتبة السحابية (Neural MP3)</strong>
          <small style="font-size:11.2px; color:var(--text-secondary);">حمّل قصص المستودع + الصوت البشري أوفلاين</small>
        </div>
        <span class="shelf-count-pill" id="shelfCatalogBadge">🌐</span>
      </button>

      <button class="shelf-insights-card ${activeView === "grammar" ? "active" : ""}" id="shelfOpenGrammarBtn" style="background:linear-gradient(135deg, var(--bg-card) 0%, var(--syntax-soft) 100%); border-color:var(--syntax-border); margin-bottom:9px;">
        <div>
          <strong style="display:block; font-size:13.8px;">📐 موسوعة القواعد الشخصية</strong>
          <small style="font-size:11.2px; color:var(--text-secondary);">كل القواعد المحلّلة والأفعال في فهرس واحد</small>
        </div>
        <span class="shelf-count-pill has-items" style="background:var(--syntax-soft); border-color:var(--syntax-border); color:var(--syntax-accent);">${window.LBScience ? window.LBScience.harvestGrammarEncyclopedia().length : 0}</span>
      </button>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:7px; margin-bottom:10px;">
        <button class="btn btn-secondary btn-sm" id="shelfFreeTextBtn" style="padding:8px 6px; font-size:12px;">📝 قراءة نص حر</button>
        <button class="btn btn-secondary btn-sm" id="shelfPomodoroBtn" style="padding:8px 6px; font-size:12px;">🍅 بومودورو</button>
      </div>

            <div class="shelf-mode-tabs">
        <button type="button" class="shelf-mode-tab ${shelfTabMode === "categories" ? "active" : ""}" data-shelf-tab="categories">🗂️ التصنيفات</button>
        <button type="button" class="shelf-mode-tab ${shelfTabMode === "tracks" ? "active" : ""}" data-shelf-tab="tracks">🛤️ المسارات (A2→B2)</button>
      </div>

      ${shelfTabMode === "tracks"
        ? (window.LBFlow ? window.LBFlow.buildTracksHtml(matchingStories, currentId) : "")
        : `
          <button class="shelf-all-btn ${activeView === "library" && activeCategoryFilter === "all" ? "active" : ""}" id="shelfAllStoriesBtn">
            <span>📚 كل النصوص في المنصة</span>
            <span class="shelf-count-pill has-items ltr-isolate">${doneTotal}/${allStories.length}</span>
          </button>
          ${catHtml}
        `}
    `;

    const shelfCatBtn = body.querySelector("#shelfOpenCatalogBtn");
    if (shelfCatBtn) {
      shelfCatBtn.addEventListener("click", () => {
        closeShelf(true);
        if (window.LBCatalog) window.LBCatalog.openCatalogModal(true);
      });
    }
    if (window.LBCatalog) window.LBCatalog.updateCatalogBadges();
    body.querySelector("#shelfOpenGrammarBtn").addEventListener("click", () => {
      closeShelf(true);
      switchView("grammar");
    });
    body.querySelector("#shelfFreeTextBtn").addEventListener("click", () => {
      closeShelf(true);
      if (window.LBOpenTools) window.LBOpenTools.openFreeTextModal();
    });
    body.querySelector("#shelfPomodoroBtn").addEventListener("click", () => {
      closeShelf(true);
      if (window.LBOpenTools) window.LBOpenTools.openPomodoroModal();
    });
    const shelfInstBtn = body.querySelector("#shelfInstallPwaBtn");
    if (shelfInstBtn) {
      shelfInstBtn.addEventListener("click", () => {
        closeShelf(true);
        if (window.LBPwa) window.LBPwa.triggerInstallPrompt();
      });
    }
    body.querySelector("#shelfOpenInsightsBtn").addEventListener("click", () => {
      closeShelf(true);
      switchView("insights");
    });

    body.querySelectorAll("[data-shelf-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        shelfTabMode = btn.dataset.shelfTab;
        renderShelf();
      });
    });

    const allStoriesBtn = body.querySelector("#shelfAllStoriesBtn");
    if (allStoriesBtn) {
      allStoriesBtn.addEventListener("click", () => {
        activeCategoryFilter = "all";
        closeShelf(true);
        switchView("library");
      });
    }

    body.querySelectorAll("[data-toggle-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = btn.dataset.toggleCat;
        if (expandedShelfCats.has(cid)) expandedShelfCats.delete(cid);
        else expandedShelfCats.add(cid);
        btn.closest(".shelf-cat-group").classList.toggle("expanded");
      });
    });

    body.querySelectorAll("[data-shelf-story]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeShelf(true);
        openStory(btn.dataset.shelfStory);
      });
    });

    body.querySelectorAll("[data-shelf-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategoryFilter = btn.dataset.shelfFilter;
        closeShelf(true);
        switchView("library");
      });
    });
  }

  function populateLibraryLevelFilter(allStories) {
    const sel = document.getElementById("libLevelFilter");
    if (!sel) return;
    const prev = sel.value || "all";
    const levels = Array.from(new Set(allStories.map((s) => s.level).filter(Boolean)));
    sel.innerHTML = `<option value="all">كل المستويات</option>` +
      levels.map((lv) => `<option value="${esc(lv)}">${esc(lv)}</option>`).join("");
    sel.value = levels.includes(prev) ? prev : "all";
  }

  function renderRandomSuggestion(forceRoll = false) {
    const slot = document.getElementById("randomSuggestionSlot");
    if (!slot) return;
    const allStories = window.LBStorage.getAllStories();
    if (!allStories.length) { slot.innerHTML = ""; return; }

    const perfs = allStories.map((s) => ({ story: s, perf: window.LBStorage.getStoryPerformance(s) }));
    const unreadPool = perfs.filter((x) => !x.perf.isDone);

    let picked = null;
    let isReviewMode = false;

    if (unreadPool.length > 0) {
      let existing = !forceRoll && currentRandomSuggestionId
        ? unreadPool.find((x) => x.story.id === currentRandomSuggestionId)
        : null;
      if (existing) {
        picked = existing;
      } else {
        // Pick randomly, avoiding repeating the same card if >1 unread exists
        const filteredPool = unreadPool.length > 1 && currentRandomSuggestionId
          ? unreadPool.filter((x) => x.story.id !== currentRandomSuggestionId)
          : unreadPool;
        picked = filteredPool[Math.floor(Math.random() * filteredPool.length)];
      }
    } else {
      // All stories completed -> recommend the highest error-rate lesson for smart review!
      isReviewMode = true;
      const smart = window.LBStorage.getSmartNextLesson(null);
      if (smart) picked = { story: smart.story, perf: smart.perf, reasonAr: smart.reasonAr };
    }

    if (!picked) { slot.innerHTML = ""; return; }
    currentRandomSuggestionId = picked.story.id;

    const st = picked.story;
    const perf = picked.perf;
    const cat = window.LeseBrueckeRegistry.getCategoryById(st.category);
    const eyebrow = isReviewMode
      ? `🎯 أنهيت كل النصوص — اقتراح مراجعة ذكي (${perf.totalErrors > 0 ? `${perf.errorRate}% أخطاء` : "تثبيت"})`
      : (perf.isOpened ? `🎲 اقتراح عشوائي — أكمل ما بدأته (${perf.overallPct}%)` : "🎲 اقتراح عشوائي لك — نص لم تقرأه بعد");

    slot.innerHTML = `
      <div class="random-pick-card ${isReviewMode ? "review-mode" : ""}">
        <div style="flex:1; min-width:200px;">
          <div class="random-pick-eyebrow">${esc(eyebrow)}</div>
          <h3 class="random-pick-title-de">${esc(st.titleDe)}</h3>
          <p class="random-pick-meta">${esc(st.titleAr)} • ${cat.icon} ${esc(cat.labelAr)} • <span class="ltr-isolate">${esc(st.level)}</span> • ⏱️ ${st.readingTimeMin || 3} د</p>
        </div>
        <div class="random-pick-actions">
          <button type="button" class="btn btn-primary btn-sm" id="openRandomPickBtn">ابدأ القراءة ←</button>
          ${unreadPool.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm" id="rerollRandomPickBtn" title="اقترح نصاً عشوائياً آخر">🔀 اقتراح آخر</button>` : ""}
        </div>
      </div>
    `;

    const openBtn = slot.querySelector("#openRandomPickBtn");
    if (openBtn) openBtn.addEventListener("click", () => openStory(st.id));

    const rerollBtn = slot.querySelector("#rerollRandomPickBtn");
    if (rerollBtn) rerollBtn.addEventListener("click", () => renderRandomSuggestion(true));
  }


  function renderHomeSmartRow() {
    const row = document.getElementById("homeSmartRow");
    if (!row) return;

    const resume = window.LBStorage.getLastResume();
    const resumeStory = resume ? window.LBStorage.getStoryById(resume.storyId) : null;
    const weakPool = window.LBStorage.getWeakItemsPool();

    let html = "";

    if (resumeStory) {
      const pNum = (resume.pIdx || 0) + 1;
      html += `
        <button type="button" class="resume-strip-card" id="homeResumeContinueBtn">
          <div style="min-width:0;">
            <div class="smart-strip-eyebrow" style="color:var(--success);">▶ تابع القراءة من حيث توقفت</div>
            <div class="smart-strip-title ltr-isolate" style="text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(resumeStory.titleDe)}</div>
            <div class="smart-strip-sub">الفقرة ${pNum} • ${esc(resumeStory.titleAr)}</div>
          </div>
          <span style="font-size:18px; color:var(--success); font-weight:800;">←</span>
        </button>
      `;
    }

    const blitzSub = weakPool.weakCount > 0
      ? `${weakPool.weakCount} نقطة ضعف جاهزة للمراجعة السريعة`
      : "جولة تنشيط سريعة للكلمات والقواعد (3 دقائق)";
    html += `
      <button type="button" class="blitz-cta-card" id="homeStartBlitzBtn">
        <div style="min-width:0;">
          <div class="smart-strip-eyebrow" style="color:var(--warning);">⚡ تحدي الـ 3 دقائق لنقاط الضعف</div>
          <div class="smart-strip-title">جلسة مراجعة مركّزة وممتعة</div>
          <div class="smart-strip-sub">${esc(blitzSub)}</div>
        </div>
        <span style="font-size:18px; color:var(--warning); font-weight:800;">⚡</span>
      </button>
    `;

    row.innerHTML = html;

    const resBtn = row.querySelector("#homeResumeContinueBtn");
    if (resBtn && resumeStory) {
      resBtn.addEventListener("click", () => {
        openStory(resumeStory.id, { resumeParagraph: resume.pIdx || 0 });
      });
    }

    const blitzBtn = row.querySelector("#homeStartBlitzBtn");
    if (blitzBtn) {
      blitzBtn.addEventListener("click", () => {
        if (window.LBLabs) window.LBLabs.startWeaknessBlitz();
      });
    }
  }

  function renderLibrary() {
    refreshCounters();
    if (window.LBScience) window.LBScience.renderHomeScienceBlocks();
    if (window.LBFlow) window.LBFlow.renderHomeFlowStrip();
    renderHomeSmartRow();
    renderRandomSuggestion(false);

    const grid = document.getElementById("storiesGrid");
    const catBar = document.getElementById("libraryCatBar");
    const catLabel = document.getElementById("libraryCatLabel");
    const allStories = window.LBStorage.getAllStories();
    const categories = window.LeseBrueckeRegistry.getCategories();

    populateLibraryLevelFilter(allStories);

    const searchQ = (document.getElementById("libSearchInput")?.value || "").trim().toLowerCase();
    const levelF = document.getElementById("libLevelFilter")?.value || "all";
    const statusF = document.getElementById("libStatusFilter")?.value || "unread";

    const storiesWithPerf = allStories.map((s) => ({ story: s, perf: window.LBStorage.getStoryPerformance(s) }));

    const filtered = storiesWithPerf.filter(({ story: s, perf }) => {
      if (activeCategoryFilter !== "all" && (s.category || "daily") !== activeCategoryFilter) return false;
      if (levelF !== "all" && s.level !== levelF) return false;
      if (statusF === "unread" && perf.isDone) return false;
      if (statusF === "in_progress" && perf.status !== "in_progress") return false;
      if (statusF === "unopened" && perf.status !== "unopened") return false;
      if (statusF === "done" && !perf.isDone) return false;
      if (searchQ) {
        const hay = `${s.titleDe} ${s.titleAr} ${s.summaryAr || ""} ${s.level}`.toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    // Sort: In-progress first when viewing unread so active lessons stay right at the top!
    if (statusF === "unread") {
      filtered.sort((a, b) => {
        if (a.perf.status === "in_progress" && b.perf.status !== "in_progress") return -1;
        if (b.perf.status === "in_progress" && a.perf.status !== "in_progress") return 1;
        return (a.story.order || 999) - (b.story.order || 999);
      });
    }

    if (activeCategoryFilter !== "all") {
      const cat = window.LeseBrueckeRegistry.getCategoryById(activeCategoryFilter);
      catBar.style.display = "flex";
      catLabel.textContent = `${cat.icon} التصنيف الحالي: ${cat.labelAr} (${filtered.length})`;
    } else {
      catBar.style.display = "none";
    }

    if (filtered.length === 0) {
      const allDoneInPlatform = allStories.length > 0 && storiesWithPerf.every((x) => x.perf.isDone);
      if (statusF === "unread" && allDoneInPlatform && !searchQ && activeCategoryFilter === "all") {
        const reviewRec = window.LBStorage.getSmartNextLesson(null);
        grid.innerHTML = `
          <div class="empty-state" style="grid-column:1/-1; background:var(--bg-card); border:1px solid var(--success-border); border-radius:20px; padding:30px 18px;">
            <p style="font-size:18px; font-weight:800; color:var(--success); margin:0 0 6px;">🎉 رائع! أنهيت جميع الدروس المتاحة حالياً</p>
            <p style="font-size:13.5px; margin:0 0 16px;">يمكنك مراجعة الدرس صاحب أعلى معدل أخطاء أو استعراض الدروس المنتهية أو إضافة نصوص جديدة عبر <strong>＋</strong>.</p>
            <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
              ${reviewRec ? `<button type="button" class="btn btn-primary btn-sm" id="emptyReviewErrBtn">🔁 مراجعة أعلى أخطاء (${esc(reviewRec.story.titleDe)})</button>` : ""}
              <button type="button" class="btn btn-secondary btn-sm" id="emptyShowAllBtn">📚 عرض كل الدروس المنتهية</button>
            </div>
          </div>
        `;
        const revBtn = grid.querySelector("#emptyReviewErrBtn");
        if (revBtn && reviewRec) revBtn.addEventListener("click", () => openStory(reviewRec.story.id));
        const showBtn = grid.querySelector("#emptyShowAllBtn");
        if (showBtn) {
          showBtn.addEventListener("click", () => {
            const sel = document.getElementById("libStatusFilter");
            if (sel) sel.value = "all";
            renderLibrary();
          });
        }
        return;
      }

      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <p style="font-size:16px; font-weight:700; margin-bottom:6px;">لا توجد نصوص مطابقة للفلاتر الحالية</p>
          <p style="font-size:13.5px; margin:0 0 12px;">جرّب التبديل إلى «كل الدروس» أو إضافة نصوص جديدة عبر زر (＋).</p>
          ${statusF !== "all" ? `<button type="button" class="btn btn-secondary btn-sm" id="emptyResetStatusBtn">عرض كل الدروس</button>` : ""}
        </div>
      `;
      const rstBtn = grid.querySelector("#emptyResetStatusBtn");
      if (rstBtn) {
        rstBtn.addEventListener("click", () => {
          document.getElementById("libStatusFilter").value = "all";
          renderLibrary();
        });
      }
      return;
    }

    const visibleSlice = filtered.slice(0, libraryVisibleLimit);
    const remainingStories = filtered.length - visibleSlice.length;

    grid.innerHTML = visibleSlice.map(({ story, perf }) => {
      try {
      const cover = window.LBStorage.getStoryCover(story);
      const cat = window.LeseBrueckeRegistry.getCategoryById(story.category);
      const isCustom = window.LBStorage.isCustomStory(story.id);
      const mast = window.LBStorage.getStoryMastery ? window.LBStorage.getStoryMastery(story.id) : {};
      const stTime = window.LBStorage.getStoryTimeBreakdown ? window.LBStorage.getStoryTimeBreakdown(story.id) : { totalSec: 0, readingSec: 0, listeningSec: 0, practiceSec: 0 };
      const checkCount = mast.diamondStarAt ? "✓✓✓" : (mast.whiteStarAt ? "✓✓" : "✓");
      const statusBadge = perf.isDone
        ? `<span class="story-done-badge">${checkCount} منتهي</span>`
        : (perf.isOpened
          ? `<span class="story-progress-badge in_progress">⏳ قيد القراءة</span>`
          : `<span class="story-progress-badge unopened">✨ جديد</span>`);

      const starBadges = [];
      if (mast.whiteStarAt) starBadges.push(`<span class="m-star-pill is-white" title="نجمة بيضاء: Cloze + الأجناس">☆ ✓✓</span>`);
      if (mast.orangeStarAt) starBadges.push(`<span class="m-star-pill is-orange" title="نجمة برتقالية: حروف الجر + الكلمات الأساسية">🟠★</span>`);
      if (mast.diamondStarAt) starBadges.push(`<span class="m-star-pill is-diamond" title="نجمة ماسية: الإملاء + الاسترجاع العكسي">💎 ✓✓✓</span>`);
      if (typeof mast.blindfoldBestPct === "number") starBadges.push(`<span class="m-star-pill is-blindfold" title="أعلى نسبة فهم سماعي أعمى">🙈 ${mast.blindfoldBestPct}%${mast.blindfoldQuizPassed ? " ✓" : ""}</span>`);

      const masteryTimeRowHtml = (starBadges.length || stTime.totalSec >= 5)
        ? `<div class="story-card-mastery-row">
            ${starBadges.length ? `<div class="story-card-stars">${starBadges.join("")}</div>` : ""}
            ${stTime.totalSec >= 5 ? `<span class="story-card-time" title="الوقت الإجمالي في النص (قراءة / استماع / حل)">⏱️ <b class="ltr-isolate num-tab">${window.LBUtils.formatDurationCompact(stTime.totalSec)}</b> <small>(📖 ${window.LBUtils.formatDurationCompact(stTime.readingSec)} • 🎧 ${window.LBUtils.formatDurationCompact(stTime.listeningSec)} • ✍️ ${window.LBUtils.formatDurationCompact(stTime.practiceSec)})</small></span>` : ""}
          </div>`
        : "";

      const manageRow = isCustom ? `
        <div class="story-card-manage-row" data-no-open="1">
          <select class="select-control" data-change-cat="${esc(story.id)}" style="padding:4px 8px; font-size:11.5px; flex:1;" title="نقل لتصنيف آخر">
            ${categories.map((c) => `<option value="${esc(c.id)}" ${c.id === (story.category || "daily") ? "selected" : ""}>${c.icon} ${esc(c.labelAr)}</option>`).join("")}
          </select>
          <button class="btn btn-danger-soft btn-sm" data-del-story="${esc(story.id)}" style="padding:4px 9px; font-size:11.5px;" title="حذف هذه القصة المضافة">🗑️ حذف</button>
        </div>
      ` : "";

      return `
        <article class="story-card status-${perf.status}" data-open-story="${esc(story.id)}">
          <div class="story-card-cover">
            <img src="${esc(cover)}" alt="${esc(story.titleDe)}" loading="lazy" />
            <span class="story-level-badge">${esc(story.level)}</span>
            <span class="story-cat-pill">${cat.icon} ${esc(cat.labelAr)}</span>
            ${statusBadge}
          </div>
          <div class="story-card-body">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
              <h3 class="story-card-de">${esc(story.titleDe)}</h3>
              ${isCustom ? `<span class="story-custom-pill">مضافة</span>` : ""}
            </div>
            <p class="story-card-ar">${esc(story.titleAr)}</p>
            <p class="story-card-desc">${esc(story.summaryAr)}</p>
            ${masteryTimeRowHtml}
            <div>
              <div style="display:flex; justify-content:space-between; font-size:11.8px; color:var(--text-secondary); gap:6px;">
                <span>التقدم: <span class="ltr-isolate num-tab">${perf.overallPct}%</span> • كلمات <span class="ltr-isolate num-tab">${perf.vocabSolved}/${perf.vocabTotal}</span></span>
                ${perf.totalErrors > 0 ? `<span style="color:var(--warning); font-weight:700;">أخطاء ${perf.errorRate}%</span>` : ""}
              </div>
              <div class="progress-bar-track">
                <div class="progress-bar-fill" style="width:${perf.overallPct}%"></div>
              </div>
            </div>
            <div class="story-card-footer">
              <span>⏱️ ${story.readingTimeMin || 3} دقائق</span>
              <span style="color:${perf.isDone ? "var(--success)" : "var(--accent)"}; font-weight:800;">${perf.isDone ? "مراجعة الدرس ←" : (perf.isOpened ? "أكمل القراءة ←" : "ابدأ القراءة ←")}</span>
            </div>
            ${manageRow}
          </div>
        </article>
      `;
      } catch (renderErr) {
        return `<article class="story-card" style="padding:16px;"><strong style="color:var(--danger);">⚠️ تعذّر عرض القصة (${esc(story && story.id)})</strong><p style="font-size:12px; color:var(--text-secondary);">يمكنك حذفها أو إعادة استيرادها.</p></article>`;
      }
    }).join("") + (remainingStories > 0 ? `<div class="load-more-wrap"><button type="button" class="btn btn-secondary btn-sm" id="libLoadMoreBtn">⬇️ عرض المزيد من الدروس (${Math.min(24, remainingStories)} من أصل ${remainingStories} متبقية)</button></div>` : "");

    const libLmBtn = grid.querySelector("#libLoadMoreBtn");
    if (libLmBtn) {
      libLmBtn.addEventListener("click", () => {
        libraryVisibleLimit += 24;
        renderLibrary();
      });
    }

    grid.querySelectorAll("[data-open-story]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-no-open]")) return;
        openStory(card.dataset.openStory);
      });
    });

    grid.querySelectorAll("[data-change-cat]").forEach((sel) => {
      sel.addEventListener("change", (e) => {
        e.stopPropagation();
        window.LBStorage.updateCustomStoryCategory(sel.dataset.changeCat, sel.value);
        expandedShelfCats.add(sel.value);
        renderLibrary();
        showToast("تم نقل القصة إلى التصنيف الجديد ✓");
      });
    });

    grid.querySelectorAll("[data-del-story]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const sid = btn.dataset.delStory;
        const st = window.LBStorage.getStoryById(sid);
        if (!confirm(`هل تريد حذف القصة المضافة «${st ? st.titleDe : sid}» نهائياً؟`)) return;
        window.LBStorage.deleteCustomStory(sid);
        renderLibrary();
        showToast("تم حذف القصة المضافة ✓");
      });
    });
  }

  function updateReadingScrollBar() {
    const fill = document.getElementById("readingProgressFill");
    if (!fill || activeView !== "reader") return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const pct = Math.min(100, Math.max(0, Math.round(((window.scrollY || 0) / maxScroll) * 100)));
    fill.style.width = `${pct}%`;
  }

  function openStory(storyId, opts = {}) {
    const fromHistory = !!(opts && opts.fromHistory);
    window.LBStorage.markStoryOpened(storyId);
    const stObj = window.LBStorage.getStoryById(storyId);
    if (stObj && window.LBInsights && window.LBInsights.recordSessionStory) {
      window.LBInsights.recordSessionStory(stObj);
    }
    switchView("reader", { fromHistory: true });
    const current = window.LBReader.getCurrentStory();
    if (!fromHistory || !current || current.id !== storyId) {
      window.LBReader.renderStory(storyId);
    }
    if (fromHistory !== true && window.LBHistory) {
      window.LBHistory.pushView({ view: "reader", storyId, cat: activeCategoryFilter });
    }
    if (typeof opts.resumeParagraph === "number" && window.LBReader && window.LBReader.jumpToParagraph) {
      setTimeout(() => window.LBReader.jumpToParagraph(opts.resumeParagraph), 80);
    } else if (typeof opts.scrollY === "number") {
      requestAnimationFrame(() => window.scrollTo(0, opts.scrollY));
    } else if (!fromHistory) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    updateSideDotVisibility();
  }

  function switchView(viewName, opts = {}) {
    const fromHistory = !!(opts && opts.fromHistory);
    if (viewName !== "reader" && window.LBAudioReader) {
      window.LBAudioReader.onLeaveReader();
    }
    if (viewName !== "vault" && window.LBAnkiStudio && window.LBAnkiStudio.isStudyActive()) {
      window.LBAnkiStudio.exitStudySession(true);
    }
    activeView = viewName;
    const hdr = document.querySelector(".app-header");
    if (hdr) hdr.classList.remove("header-hidden");
    document.body.classList.remove("focus-mode", "true-fullscreen");
    document.querySelectorAll(".view-section").forEach((s) => s.classList.remove("active"));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add("active");

    document.body.classList.toggle("in-reader", viewName === "reader");
    document.querySelectorAll(".nav-tab, .m-nav-item").forEach((tab) => {
      const isMatch = tab.dataset.view === viewName || (viewName === "reader" && tab.dataset.view === "library");
      tab.classList.toggle("active", isMatch);
    });

    updateSideDotVisibility();

    if (viewName === "library") renderLibrary();
    if (viewName === "vault") window.LBVault.render();
    if (viewName === "anki") window.LBAnki.render();
    if (viewName === "pdf") window.LBPdf.render();
    if (viewName === "sync") { window.LBAiSync.render(); if (window.LBHtmlExporter && window.LBHtmlExporter.render) window.LBHtmlExporter.render(); if (window.LBCloudSync) window.LBCloudSync.updateAllCloudUI(); }
    if (viewName === "insights" && window.LBInsights) window.LBInsights.renderFullInsightsPage();
    if (viewName === "grammar" && window.LBScience) window.LBScience.renderGrammarEncyclopedia();

    if (fromHistory !== true && window.LBHistory) {
      const curStory = viewName === "reader" ? window.LBReader.getCurrentStory() : null;
      window.LBHistory.pushView({
        view: viewName,
        storyId: curStory ? curStory.id : null,
        cat: activeCategoryFilter
      });
    }

    if (typeof opts.scrollY === "number") {
      requestAnimationFrame(() => window.scrollTo(0, opts.scrollY));
    }
  }

  function extractStoriesFromStandaloneHtml(htmlText) {
    const extracted = [];
    const reBlock = new RegExp('<' + 'script[^>]*data-lb-stories="embedded"[^>]*>([\\s\\S]*?)<' + '\\/script>', 'i');
    const blockMatch = htmlText.match(reBlock);
    const sourceChunk = blockMatch ? blockMatch[1] : htmlText;

    const mockRegistry = {
      register(item) {
        if (Array.isArray(item)) item.forEach((x) => { if (x && x.id && Array.isArray(x.paragraphs)) extracted.push(x); });
        else if (item && typeof item === "object" && item.id && Array.isArray(item.paragraphs)) extracted.push(item);
      }
    };

    if (blockMatch) {
      try {
        const mockWin = { LeseBrueckeRegistry: mockRegistry };
        const runner = new Function("LeseBrueckeRegistry", "window", sourceChunk);
        runner(mockRegistry, mockWin);
      } catch (e) {}
    }

    if (extracted.length === 0) {
      const lines = sourceChunk.split(/\r?\n/);
      lines.forEach((ln) => {
        const idx = ln.indexOf("LeseBrueckeRegistry.register(");
        if (idx < 0) return;
        const startJson = ln.indexOf("{", idx);
        const endJson = ln.lastIndexOf("}");
        if (startJson >= 0 && endJson > startJson) {
          try {
            const obj = JSON.parse(ln.slice(startJson, endJson + 1).replace(/<\\\//g, "</"));
            if (obj && obj.id && Array.isArray(obj.paragraphs)) extracted.push(obj);
          } catch (e) {}
        }
      });
    }

    const seedIdx = htmlText.indexOf("window.LB_SEED_STATE = ");
    if (seedIdx >= 0) {
      const startObj = htmlText.indexOf("{", seedIdx);
      const endTag = htmlText.indexOf("<" + "/script>", startObj);
      if (startObj >= 0 && endTag > startObj) {
        const rawSeed = htmlText.slice(startObj, endTag).trim().replace(/;\s*$/, "");
        try {
          const parsedSeed = JSON.parse(rawSeed.replace(/<\\\//g, "</"));
          if (parsedSeed && Array.isArray(parsedSeed.customStories)) {
            parsedSeed.customStories.forEach((cs) => {
              if (cs && cs.id && Array.isArray(cs.paragraphs)) extracted.push(cs);
            });
          }
        } catch (e) {}
      }
    }

    const byId = new Map();
    extracted.forEach((s) => byId.set(s.id, s));
    const allFound = Array.from(byId.values());
    const builtInIds = new Set(window.LeseBrueckeRegistry.getBuiltInStories().map((s) => s.id));
    const nonBuiltIn = allFound.filter((s) => !builtInIds.has(s.id));
    return nonBuiltIn.length > 0 ? nonBuiltIn : allFound;
  }

  function parseImportedStoriesBatch(rawText) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed) throw new Error("الصندوق فارغ.");

    if (/<!doctype\s+html|<html[\s>]|data-lb-stories="embedded"/i.test(trimmed)) {
      const htmlStories = extractStoriesFromStandaloneHtml(trimmed);
      if (htmlStories.length > 0) return htmlStories;
      throw new Error("لم يتم العثور على قصص إضافية داخل ملف الـ HTML المختار.");
    }

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.customStories)) {
        if (parsed.customStories.length > 0) return parsed.customStories;
        throw new Error("ملف النسخة الاحتياطية لا يحتوي على قصص مضافة (customStories فارغة) — اختر ملف صفحة الـ HTML المستقلة القديمة مباشرةً!");
      }
      if (parsed && typeof parsed === "object") return [parsed];
    } catch (e) {
      if (e && e.message && e.message.includes("customStories")) throw e;
    }

    if (/register\s*\(/.test(trimmed)) {
      const collected = [];
      const mockRegistry = {
        register(item) {
          if (Array.isArray(item)) item.forEach((x) => collected.push(x));
          else if (item && typeof item === "object") collected.push(item);
        }
      };
      const mockWin = { LeseBrueckeRegistry: mockRegistry };
      const runner = new Function("LeseBrueckeRegistry", "window", trimmed);
      runner(mockRegistry, mockWin);
      if (collected.length > 0) return collected;
    }

    try {
      const val = new Function(`return (${trimmed});`)();
      if (Array.isArray(val)) return val;
      if (val && typeof val === "object") return [val];
    } catch (e) {
      try {
        const arrVal = new Function(`return ([${trimmed}]);`)();
        if (Array.isArray(arrVal) && arrVal.length) return arrVal;
      } catch (e2) {}
    }

    throw new Error("تعذّر قراءة النصوص. تأكد من لصق مصفوفة JSON أو أوامر register({...}) كاملة.");
  }

  function compressImageToDataUrl(file, maxWidth = 880, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("تعذّر قراءة الصورة."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("ملف الصورة غير صالح."));
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function openSettingsModal(replaceFromSideDot = false) {
    const settings = window.LBStorage.getState().settings;
    const modal = document.getElementById("settingsModal");
    modal.querySelectorAll('input[name="longPressAction"]').forEach((r) => {
      const checked = r.value === (settings.longPressAction || "google_popup");
      r.checked = checked;
      r.closest(".radio-card").classList.toggle("selected", checked);
    });
    const tapCb = document.getElementById("optTapTranslatePlain");
    if (tapCb) tapCb.checked = settings.tapTranslatePlain !== false;
    const sfxCb = document.getElementById("optSoundEffects");
    if (sfxCb) sfxCb.checked = settings.soundEffects !== false;
    const goalSel = document.getElementById("optDailyGoalMin");
    if (goalSel) goalSel.value = String(settings.dailyGoalMin || 15);
    const lhSel = document.getElementById("optLineHeight");
    if (lhSel) lhSel.value = String(settings.lineHeight || 1.95);
    const rwSel = document.getElementById("optReaderWidth");
    if (rwSel) rwSel.value = settings.readerWidth || "normal";
    const hapCb = document.getElementById("optHaptics");
    if (hapCb) hapCb.checked = settings.haptics !== false;
    const hwCb = document.getElementById("optShowHomeWidgets");
    if (hwCb) hwCb.checked = !!settings.showHomeWidgets;
    document.querySelectorAll("[data-pick-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.pickTheme === (settings.theme || "dark"));
    });
    modal.classList.add("open");
    if (window.LBHistory) {
      if (replaceFromSideDot) window.LBHistory.replaceOverlay("sideDot", "settings");
      else window.LBHistory.pushOverlay("settings");
    }
  }

  // Fault-Isolated Module Bootstrapper: one failing module can NEVER freeze the whole platform!
  function safeInit(modName, fn) {
    if (typeof fn !== "function") return;
    try {
      fn();
    } catch (err) {
      window.__LB_INIT_ERRORS = window.__LB_INIT_ERRORS || [];
      window.__LB_INIT_ERRORS.push({ module: modName, message: (err && err.message) || String(err) });
      console.error(`[LeseBrücke safeInit] ${modName} failed:`, err);
    }
  }

  function init() {
    safeInit("applySettings", applySettings);
    safeInit("LBReader", () => window.LBReader && window.LBReader.init());
    safeInit("LBAudioReader", () => window.LBAudioReader && window.LBAudioReader.init());
    safeInit("LBLabs", () => window.LBLabs && window.LBLabs.init());
    safeInit("LBOpenTools", () => window.LBOpenTools && window.LBOpenTools.init());
    safeInit("LBScience", () => window.LBScience && window.LBScience.init());
    safeInit("LBFlow", () => window.LBFlow && window.LBFlow.init());
    safeInit("LBInsights", () => window.LBInsights && window.LBInsights.init());
    safeInit("LBAnkiStudio", () => window.LBAnkiStudio && window.LBAnkiStudio.init());
    safeInit("LBVault", () => window.LBVault && window.LBVault.init());
    safeInit("LBAnki", () => window.LBAnki && window.LBAnki.init());
    safeInit("LBPdf", () => window.LBPdf && window.LBPdf.init());
    safeInit("LBHtmlExporter", () => window.LBHtmlExporter && window.LBHtmlExporter.init());
    safeInit("LBAiSync", () => window.LBAiSync && window.LBAiSync.init());
    safeInit("LBCloudSync", () => window.LBCloudSync && window.LBCloudSync.init());
    safeInit("LBCatalog", () => window.LBCatalog && window.LBCatalog.init());
    safeInit("LBAiTutor", () => window.LBAiTutor && window.LBAiTutor.init());
    if (window.LBUtils) window.LBUtils.on("mastery:updated", () => { renderLibrary(); });
    safeInit("LBPwa", () => window.LBPwa && window.LBPwa.init());

    // Navigation & Library Filters
    document.querySelectorAll(".nav-tab, .m-nav-item").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });
    const backInsBtn = document.getElementById("backFromInsightsBtn");
    if (backInsBtn) {
      backInsBtn.addEventListener("click", () => {
        if (window.LBHistory) window.LBHistory.goBackOrHome(() => switchView("library"));
        else switchView("library");
      });
    }
    const openBuiltInFromExp = document.getElementById("openBuiltInAnkiFromExportBtn");
    if (openBuiltInFromExp) {
      openBuiltInFromExp.addEventListener("click", () => {
        if (window.LBVault) window.LBVault.switchTab("studio");
        switchView("vault");
      });
    }
    document.getElementById("backToLibraryBtn").addEventListener("click", () => {
      if (window.LBHistory) window.LBHistory.goBackOrHome(() => switchView("library"));
      else switchView("library");
    });
    document.getElementById("quickExportStoryPdfBtn").addEventListener("click", () => {
      const cur = window.LBReader.getCurrentStory();
      if (cur) window.LBPdf.openForSingleStory(cur.id);
    });
    document.getElementById("clearCatFilterBtn").addEventListener("click", () => {
      activeCategoryFilter = "all";
      renderLibrary();
      if (window.LBHistory) window.LBHistory.pushView({ view: "library", storyId: null, cat: "all" });
    });

    ["libSearchInput", "libLevelFilter", "libStatusFilter"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(id === "libSearchInput" ? "input" : "change", () => { libraryVisibleLimit = 24; renderLibrary(); });
    });

    // Side Shelf Drawer
    document.getElementById("openShelfBtn").addEventListener("click", openShelf);
    document.getElementById("closeShelfBtn").addEventListener("click", () => closeShelf(false));
    document.getElementById("shelfBackdrop").addEventListener("click", () => closeShelf(false));
    document.getElementById("shelfSearchInput").addEventListener("input", renderShelf);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeShelf(false);
        closeSettings(false);
        closeModal(false);
        closeSideDot(false);
        if (window.LBUtils && window.LBUtils.closeAllWiredModals) window.LBUtils.closeAllWiredModals();
        if (window.LBOpenTools) { window.LBOpenTools.closePomodoroModal(false); window.LBOpenTools.closeQuoteCardStudio(false); }
        if (window.LBFlow) { window.LBFlow.closeAutopilotModal(false); window.LBFlow.closeSprintModal(false); }
      }
    });

    // Theme Toggle
    const THEME_CYCLE = ["dark", "slate", "sepia", "light"];
    const THEME_NAMES = { dark: "AMOLED أسود خالص", slate: "كحلي ليلي هادئ", sepia: "ورق كتاب دافئ", light: "أبيض نقي" };
    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      const cur = window.LBStorage.getState().settings.theme || "dark";
      const next = THEME_CYCLE[(THEME_CYCLE.indexOf(cur) + 1) % THEME_CYCLE.length];
      window.LBStorage.updateSettings({ theme: next });
      applySettings();
      showToast(`🎨 المظهر: ${THEME_NAMES[next]}`);
    });

    // Typography & Focus
    const incFont = () => {
      const cur = window.LBStorage.getState().settings.fontSize;
      window.LBStorage.updateSettings({ fontSize: Math.min(28, cur + 2) });
      applySettings();
    };
    const decFont = () => {
      const cur = window.LBStorage.getState().settings.fontSize;
      window.LBStorage.updateSettings({ fontSize: Math.max(15, cur - 2) });
      applySettings();
    };
    const toggleSerif = () => {
      const cur = window.LBStorage.getState().settings.serif;
      window.LBStorage.updateSettings({ serif: !cur });
      applySettings();
    };
    const dotShell = document.getElementById("sideDotShell");
    const closeSideDot = (fromHistory = false) => {
      const wasOpen = dotShell.classList.contains("expanded");
      dotShell.classList.remove("expanded");
      if (wasOpen && fromHistory !== true && window.LBHistory) {
        window.LBHistory.popOverlay("sideDot");
      }
    };

    const requestNativeFullscreen = () => {
      const el = document.documentElement;
      try {
        if (el.requestFullscreen) {
          const p = el.requestFullscreen({ navigationUI: "hide" });
          if (p && p.catch) p.catch(() => {});
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        }
      } catch (e) {}
    };

    const exitNativeFullscreen = () => {
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          const p = document.exitFullscreen();
          if (p && p.catch) p.catch(() => {});
        } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      } catch (e) {}
    };

    const exitFocusMode = (fromHistory = false) => {
      const wasFs = isTrueFullscreenActive();
      const wasDot = dotShell.classList.contains("expanded");
      document.body.classList.remove("focus-mode", "true-fullscreen");
      dotShell.classList.remove("expanded");
      exitNativeFullscreen();
      updateSideDotVisibility();
      if (fromHistory !== true && window.LBHistory) {
        if (wasDot && wasFs) window.LBHistory.popOverlays(["sideDot", "focusMode"]);
        else if (wasFs) window.LBHistory.popOverlay("focusMode");
      }
    };

    const toggleFocus = () => {
      if (isTrueFullscreenActive()) {
        exitFocusMode(false);
      } else {
        const wasDot = dotShell.classList.contains("expanded");
        dotShell.classList.remove("expanded");
        document.body.classList.add("focus-mode", "true-fullscreen");
        requestNativeFullscreen();
        updateSideDotVisibility();
        if (window.LBHistory) {
          if (wasDot) window.LBHistory.replaceOverlay("sideDot", "focusMode");
          else window.LBHistory.pushOverlay("focusMode");
        }
        showToast("⛶ وضع ملء الشاشة الحقيقي مُفعّل — اضغط النقطة الجانبية أو اسحب للرجوع للخروج");
      }
    };

    // Sync cleanly if user exits browser fullscreen via OS swipe-down / ESC key
    const onNativeFsChange = () => {
      const nativeActive = !!(document.fullscreenElement || document.webkitFullscreenElement);
      if (!nativeActive && isTrueFullscreenActive()) {
        exitFocusMode(false);
      }
    };
    document.addEventListener("fullscreenchange", onNativeFsChange);
    document.addEventListener("webkitfullscreenchange", onNativeFsChange);

    document.getElementById("fontIncBtn").addEventListener("click", incFont);
    document.getElementById("fontDecBtn").addEventListener("click", decFont);
    document.getElementById("fontStyleBtn").addEventListener("click", toggleSerif);
    document.getElementById("focusModeBtn").addEventListener("click", toggleFocus);
    document.getElementById("headerFullscreenBtn").addEventListener("click", toggleFocus);
    document.getElementById("simpleFullscreenBtn").addEventListener("click", toggleFocus);
    document.getElementById("simpleFontIncBtn").addEventListener("click", incFont);
    document.getElementById("simpleFontDecBtn").addEventListener("click", decFont);

    // Right-Edge Side-Dot Controller
    const dotTrigger = document.getElementById("sideDotTrigger");
    dotTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      if (dotShell.classList.contains("expanded")) {
        closeSideDot(false);
      } else {
        dotShell.classList.add("expanded");
        if (window.LBHistory) window.LBHistory.pushOverlay("sideDot");
      }
    });
    document.addEventListener("click", (e) => {
      if (dotShell.classList.contains("expanded") && !dotShell.contains(e.target)) {
        closeSideDot(false);
      }
    });
    window.addEventListener("scroll", updateSideDotVisibility, { passive: true });
    // V10.2 Global VisualViewport + Fullscreen Soft-Keyboard Guard (Prevents Android Keyboard Covering Inputs!)
    const updateKeyboardOffset = () => {
      const vv = window.visualViewport;
      const ae = document.activeElement;
      const isTypingEl = !!(ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA"));
      let kbHeight = 0;
      if (vv) {
        kbHeight = Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)));
      }
      // On Android True Fullscreen, visualViewport.height occasionally lags behind keyboard slide
      if (isTypingEl && kbHeight < 120 && (document.body.classList.contains("true-fullscreen") || document.body.classList.contains("anki-studying"))) {
        kbHeight = 310;
      }
      document.documentElement.style.setProperty("--kb-offset", `${kbHeight}px`);
      document.body.classList.toggle("kb-open", isTypingEl && kbHeight >= 100);
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateKeyboardOffset);
      window.visualViewport.addEventListener("scroll", updateKeyboardOffset);
    }
    document.addEventListener("focusin", (e) => {
      const el = e.target;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) {
        updateKeyboardOffset();
        if (document.body.classList.contains("true-fullscreen") || document.body.classList.contains("anki-studying")) {
          setTimeout(() => { try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (err) {} }, 240);
        }
      }
    });
    document.addEventListener("focusout", () => {
      setTimeout(updateKeyboardOffset, 180);
    });

    window.addEventListener("scroll", updateReadingScrollBar, { passive: true });
    // V5.1 Smart Auto-Hide Top Header on Scroll Down (Full Reading Immersion even outside Simple Mode!)
    const appHeaderEl = document.querySelector(".app-header");
    let lastScrollY = window.scrollY || 0;
    let scrollDownAcc = 0;
    let scrollUpAcc = 0;

    window.addEventListener("scroll", () => {
      if (!appHeaderEl) return;
      const y = Math.max(0, window.scrollY || 0);
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (maxScroll > 120 && y >= maxScroll - 24) {
        lastScrollY = y;
        return; // Prevent header bounce flicker at very bottom of page
      }
      if (y < 60 || document.body.classList.contains("shelf-open")) {
        appHeaderEl.classList.remove("header-hidden");
        scrollDownAcc = 0;
        scrollUpAcc = 0;
        lastScrollY = y;
        return;
      }
      const delta = y - lastScrollY;
      if (delta > 0) {
        scrollDownAcc += delta;
        scrollUpAcc = 0;
        if (scrollDownAcc > 22) {
          appHeaderEl.classList.add("header-hidden");
        }
      } else if (delta < 0) {
        scrollUpAcc += -delta;
        scrollDownAcc = 0;
        if (scrollUpAcc > 18) {
          appHeaderEl.classList.remove("header-hidden");
        }
      }
      lastScrollY = y;
    }, { passive: true });


    document.getElementById("dotCopyDeBtn").addEventListener("click", () => {
      closeSideDot(false);
      window.LBReader.copyGermanOnly(null);
    });
    document.getElementById("dotCopyFullBtn").addEventListener("click", () => {
      closeSideDot(false);
      window.LBReader.copyFullStory(null);
    });
    document.getElementById("dotSimpleModeBtn").addEventListener("click", () => {
      closeSideDot(false);
      window.LBReader.toggleSimpleMode();
    });
    document.getElementById("dotAudioReaderBtn").addEventListener("click", () => {
      closeSideDot(false);
      if (window.LBAudioReader) window.LBAudioReader.toggleDock();
    });
    document.getElementById("dotToggleSecondaryBtn").addEventListener("click", () => {
      window.LBReader.toggleSecondaryWords();
    });
    document.getElementById("dotToggleSentenceModeBtn").addEventListener("click", () => {
      closeSideDot(false);
      window.LBReader.toggleSentenceMode();
    });
    document.getElementById("dotToggleAllTransBtn").addEventListener("click", () => {
      closeSideDot(false);
      window.LBReader.toggleAllParagraphTranslations();
    });
    document.getElementById("dotFontDecBtn").addEventListener("click", decFont);
    document.getElementById("dotFontIncBtn").addEventListener("click", incFont);
    document.getElementById("dotFontStyleBtn").addEventListener("click", toggleSerif);
    const dotBtBtn = document.getElementById("dotBackTransBtn");
    if (dotBtBtn) {
      dotBtBtn.addEventListener("click", () => {
        closeSideDot(false);
        if (window.LBScience) window.LBScience.openBackTransModal();
      });
    }
    const dotPomoBtn = document.getElementById("dotPomodoroBtn");
    if (dotPomoBtn) {
      dotPomoBtn.addEventListener("click", () => {
        closeSideDot(false);
        if (window.LBOpenTools) window.LBOpenTools.openPomodoroModal();
      });
    }
    const dotSaveSess = document.getElementById("dotSaveSessionBtn");
    if (dotSaveSess) {
      dotSaveSess.addEventListener("click", () => {
        closeSideDot(false);
        if (window.LBInsights) window.LBInsights.saveCurrentSession("");
      });
    }
    document.getElementById("dotOpenShelfBtn").addEventListener("click", () => {
      dotShell.classList.remove("expanded");
      renderShelf();
      document.getElementById("shelfBackdrop").classList.add("open");
      document.getElementById("shelfDrawer").classList.add("open");
      document.body.classList.add("shelf-open");
      if (window.LBHistory) window.LBHistory.replaceOverlay("sideDot", "shelf");
    });
    document.getElementById("dotSettingsBtn").addEventListener("click", () => {
      dotShell.classList.remove("expanded");
      openSettingsModal(true);
    });
    document.getElementById("dotFocusToggleBtn").addEventListener("click", toggleFocus);

    // Settings Modal
    const settingsModal = document.getElementById("settingsModal");
    const closeSettings = (fromHistory = false) => {
      const wasOpen = settingsModal.classList.contains("open");
      settingsModal.classList.remove("open");
      if (wasOpen && fromHistory !== true && window.LBHistory) {
        window.LBHistory.popOverlay("settings");
      }
    };
    document.getElementById("openSettingsBtn").addEventListener("click", () => openSettingsModal(false));
    document.getElementById("closeSettingsBtn").addEventListener("click", () => closeSettings(false));
    settingsModal.addEventListener("click", (e) => { if (e.target === settingsModal) closeSettings(false); });

    settingsModal.querySelectorAll('input[name="longPressAction"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        settingsModal.querySelectorAll(".radio-card").forEach((c) => c.classList.remove("selected"));
        radio.closest(".radio-card").classList.add("selected");
        window.LBStorage.updateSettings({ longPressAction: radio.value });
        applySettings();
      });
    });

    const tapCbEl = document.getElementById("optTapTranslatePlain");
    if (tapCbEl) {
      tapCbEl.addEventListener("change", () => {
        window.LBStorage.updateSettings({ tapTranslatePlain: tapCbEl.checked });
        applySettings();
      });
    }
    const sfxCbEl = document.getElementById("optSoundEffects");
    if (sfxCbEl) {
      sfxCbEl.addEventListener("change", () => {
        window.LBStorage.updateSettings({ soundEffects: sfxCbEl.checked });
        if (sfxCbEl.checked && window.LBSfx) window.LBSfx.playCorrect();
      });
    }
    const goalSelEl = document.getElementById("optDailyGoalMin");
    if (goalSelEl) {
      goalSelEl.addEventListener("change", () => {
        window.LBStorage.updateSettings({ dailyGoalMin: Number(goalSelEl.value) || 15 });
        if (window.LBInsights) window.LBInsights.renderDashboard();
      });
    }


    document.querySelectorAll("[data-pick-theme]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.LBStorage.updateSettings({ theme: btn.dataset.pickTheme });
        applySettings();
      });
    });
    const lhSelEl = document.getElementById("optLineHeight");
    if (lhSelEl) {
      lhSelEl.addEventListener("change", () => {
        window.LBStorage.updateSettings({ lineHeight: parseFloat(lhSelEl.value) || 1.95 });
        applySettings();
      });
    }
    const rwSelEl = document.getElementById("optReaderWidth");
    if (rwSelEl) {
      rwSelEl.addEventListener("change", () => {
        window.LBStorage.updateSettings({ readerWidth: rwSelEl.value || "normal" });
        applySettings();
      });
    }
    const hapCbEl = document.getElementById("optHaptics");
    if (hapCbEl) {
      hapCbEl.addEventListener("change", () => {
        window.LBStorage.updateSettings({ haptics: hapCbEl.checked });
        if (hapCbEl.checked && window.LBSfx) window.LBSfx.vibrate(18);
      });
    }
    const hwCbEl = document.getElementById("optShowHomeWidgets");
    if (hwCbEl) {
      hwCbEl.addEventListener("change", () => {
        window.LBStorage.updateSettings({ showHomeWidgets: hwCbEl.checked });
        applySettings();
      });
    }
    const hwToggleBtn = document.getElementById("toggleHomeWidgetsBtn");
    if (hwToggleBtn) {
      hwToggleBtn.addEventListener("click", () => {
        const cur = !!(window.LBStorage.getState().settings || {}).showHomeWidgets;
        window.LBStorage.updateSettings({ showHomeWidgets: !cur });
        applySettings();
      });
    }

    document.getElementById("saveSettingsCloseBtn").addEventListener("click", () => {
      closeSettings(false);
      showToast("تم حفظ إعدادات القراءة ✓");
    });

    // Custom Cover Picker (with Quota Guard)
    const coverBtn = document.getElementById("customCoverBtn");
    const coverInput = document.getElementById("customCoverInput");
    coverBtn.addEventListener("click", () => coverInput.click());
    coverInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      const story = window.LBReader.getCurrentStory();
      if (!file || !story) return;
      try {
        const dataUrl = await compressImageToDataUrl(file);
        const saved = window.LBStorage.setCustomCover(story.id, dataUrl);
        if (saved) {
          window.LBReader.renderStory(story.id);
          showToast("تم تحديث صورة غلاف القصة محلياً 🖼️✓");
        }
      } catch (err) {
        showToast(err.message);
      }
      coverInput.value = "";
    });

    // Multi-Story Batch Importer Modal (with Duplicate ID Warning!)
    const modal = document.getElementById("importStoryModal");
    const ta = document.getElementById("importStoryTextarea");
    const counter = document.getElementById("importBatchCounter");
    const warnBox = document.getElementById("importOverwriteWarning");

    const updateBatchCounter = () => {
      if (!counter) return;
      const val = ta.value.trim();
      if (!val) {
        counter.textContent = "";
        if (warnBox) warnBox.style.display = "none";
        return;
      }
      try {
        const list = parseImportedStoriesBatch(val);
        counter.style.color = "var(--success)";
        counter.textContent = `✓ تم اكتشاف ${list.length} ${list.length === 1 ? "نص جاهز" : "نصوص جاهزة"} للاستيراد`;

        const existingIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
        const dupes = list.map((s) => s && s.id).filter((id) => id && existingIds.has(id));
        if (warnBox) {
          if (dupes.length) {
            warnBox.style.display = "block";
            warnBox.textContent = `⚠️ تنبيه: المعرّف (${dupes.join(", ")}) موجود مسبقاً وسيتم تحديث نسخته عند الحفظ.`;
          } else {
            warnBox.style.display = "none";
          }
        }
      } catch (e) {
        counter.style.color = "var(--text-muted)";
        counter.textContent = "";
        if (warnBox) warnBox.style.display = "none";
      }
    };

    const openModal = () => {
      if (window.LBOpenTools && window.LBOpenTools._switchImportTab) {
        window.LBOpenTools._switchImportTab("batch");
      }
      modal.classList.add("open");
      updateBatchCounter();
      if (window.LBHistory) window.LBHistory.pushOverlay("importStory");
    };
    const closeModal = (fromHistory = false) => {
      const wasOpen = modal.classList.contains("open");
      modal.classList.remove("open");
      if (wasOpen && fromHistory !== true && window.LBHistory) {
        window.LBHistory.popOverlay("importStory");
      }
    };

    ta.addEventListener("input", updateBatchCounter);
    document.getElementById("openImportStoryBtn").addEventListener("click", openModal);
    document.getElementById("closeImportStoryBtn").addEventListener("click", () => closeModal(false));
    document.getElementById("cancelImportStoryBtn").addEventListener("click", () => closeModal(false));
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(false); });

    const fileBtn = document.getElementById("uploadStoryFileBtn");
    const fileInput = document.getElementById("uploadStoryFileInput");
    fileBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const texts = await Promise.all(files.map((f) => new Promise((res) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result || "").trim());
        r.readAsText(f);
      })));
      const allJsonObjects = [];
      let allAreJson = true;
      let htmlExtractedCount = 0;
      for (const t of texts) {
        if (/<!doctype\s+html|<html[\s>]|data-lb-stories="embedded"/i.test(t)) {
          try {
            const fromHtml = extractStoriesFromStandaloneHtml(t);
            if (fromHtml.length > 0) {
              htmlExtractedCount += fromHtml.length;
              allJsonObjects.push(...fromHtml);
              continue;
            }
          } catch (e) {}
        }
        try {
          const p = JSON.parse(t);
          if (Array.isArray(p)) allJsonObjects.push(...p);
          else if (p && typeof p === "object" && Array.isArray(p.customStories)) allJsonObjects.push(...p.customStories);
          else allJsonObjects.push(p);
        } catch (err) {
          allAreJson = false;
          break;
        }
      }
      ta.value = allAreJson ? JSON.stringify(allJsonObjects) : texts.join("\n\n");
      updateBatchCounter();
      if (htmlExtractedCount > 0) {
        showToast(`🎉 تم استخراج ${htmlExtractedCount} قصص تلقائياً من صفحة الـ HTML القديمة — اضغط (إضافة وحفظ النصوص) الآن!`);
      }
      fileInput.value = "";
    });

    document.getElementById("confirmImportStoryBtn").addEventListener("click", () => {
      try {
        const storiesList = parseImportedStoriesBatch(ta.value);
        const added = window.LBStorage.addCustomStoriesBatch(storiesList);
        added.forEach((s) => expandedShelfCats.add(s.category || "daily"));
        ta.value = "";
        if (counter) counter.textContent = "";
        if (warnBox) warnBox.style.display = "none";
        closeModal(false);
        renderLibrary();
        if (added.length === 1) showToast(`تمت إضافة «${added[0].titleDe}» بنجاح 🎉`);
        else showToast(`تمت إضافة ${added.length} نصوص دفعة واحدة وتصنيفها تلقائياً 🎉`);
      } catch (err) {
        showToast("خطأ: " + err.message);
      }
    });

    if (window.LBHistory) {
      window.LBHistory.registerOverlayCloser("vocabPopup", () => window.LBReader.closeVocabPopup(true));
      window.LBHistory.registerOverlayCloser("shelf", () => closeShelf(true));
      window.LBHistory.registerOverlayCloser("settings", () => closeSettings(true));
      window.LBHistory.registerOverlayCloser("importStory", () => closeModal(true));
      window.LBHistory.registerOverlayCloser("sideDot", () => closeSideDot(true));
      window.LBHistory.registerOverlayCloser("focusMode", () => exitFocusMode(true));
      window.LBHistory.registerOverlayCloser("mp3Modal", () => { if (window.LBAudioReader) window.LBAudioReader.closeMp3Modal(true); });
      window.LBHistory.registerOverlayCloser("dictationModal", () => { if (window.LBLabs) window.LBLabs.closeDictationLab(true); });
      window.LBHistory.registerOverlayCloser("blitzModal", () => { if (window.LBLabs) window.LBLabs.closeWeaknessBlitz(true); });
      window.LBHistory.registerOverlayCloser("pomodoroModal", () => { if (window.LBOpenTools) window.LBOpenTools.closePomodoroModal(true); });
      window.LBHistory.registerOverlayCloser("quoteCardModal", () => { if (window.LBOpenTools) window.LBOpenTools.closeQuoteCardStudio(true); });
      window.LBHistory.registerOverlayCloser("backTransModal", () => { if (window.LBScience) window.LBScience.closeBackTransModal(true); });
      window.LBHistory.registerOverlayCloser("autopilotModal", () => { if (window.LBFlow) window.LBFlow.closeAutopilotModal(true); });
      window.LBHistory.registerOverlayCloser("sprintModal", () => { if (window.LBFlow) window.LBFlow.closeSprintModal(true); });
      window.LBHistory.registerOverlayCloser("ankiStudy", () => { if (window.LBAnkiStudio) window.LBAnkiStudio.exitStudySession(true); });
      window.LBHistory.registerOverlayCloser("cloudSyncModal", () => { if (window.LBCloudSync) window.LBCloudSync.closeCloudModal(true); });
      window.LBHistory.registerOverlayCloser("cloudCatalogModal", () => { if (window.LBCatalog) window.LBCatalog.closeCatalogModal(true); });
      window.LBHistory.registerOverlayCloser("aiTutorModal", () => { if (window.LBAiTutor) window.LBAiTutor.closeTutorConfigModal(true); });

      window.LBHistory.init({
        getCurrentView: () => {
          const st = activeView === "reader" ? window.LBReader.getCurrentStory() : null;
          return { view: activeView, storyId: st ? st.id : null, cat: activeCategoryFilter };
        },
        onCloseTransient: () => {
          if (window.LBReader && window.LBReader.isSecMiniPillOpen && window.LBReader.isSecMiniPillOpen()) {
            window.LBReader.closeSecMiniPill();
            return true;
          }
          return false;
        },
        onRestoreView: (entry) => {
          activeCategoryFilter = entry.cat || "all";
          if (entry.view === "reader" && entry.storyId) {
            openStory(entry.storyId, { fromHistory: true, scrollY: entry.scrollY || 0 });
          } else {
            switchView(entry.view || "library", { fromHistory: true, scrollY: entry.scrollY || 0 });
          }
        }
      });
    }

    renderLibrary();

    // Hydrate high-capacity IndexedDB state cleanly if newer/larger than sync bootstrap
    if (window.LBStorage && window.LBStorage.ready) {
      window.LBStorage.ready().then(() => {
        applySettings();
        if (activeView === "library") renderLibrary();
        else if (activeView === "vault") window.LBVault.render();
        else if (activeView === "anki") window.LBAnki.render();
        else if (activeView === "pdf") window.LBPdf.render();
        else if (activeView === "sync") window.LBAiSync.render();
        else if (activeView === "insights" && window.LBInsights) window.LBInsights.renderFullInsightsPage();
        else if (activeView === "grammar" && window.LBScience) window.LBScience.renderGrammarEncyclopedia();
        else refreshCounters();
      }).catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);

  return {
    showToast,
    switchView,
    openStoryById: (id) => openStory(id),
    renderLibrary,
    refreshCounters,
    applySettings,
    parseImportedStoriesBatch
  };
})();
