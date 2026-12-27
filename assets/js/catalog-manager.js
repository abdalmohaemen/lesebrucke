/* LeseBrücke V13.0 Cloud Story Catalog & Offline Neural MP3 Downloader
   - Fetches ./content/catalog.json (Network-First no-store with offline cache fallback)
   - Lets user download any new story + its Microsoft Neural MP3 + Millisecond Karaoke timings
     with 1 tap into local IndexedDB (works 100% offline afterwards!)
   - Also allows downloading Neural MP3 + Karaoke timings for already-installed stories! */
window.LBCatalog = (function () {
  let catalogData = null; // { generatedAt, defaultVoice, count, stories: [...] }
  let loadingCatalog = false;
  let activeCatFilter = "all";
  let downloadingIds = new Set();
  let localAudioSet = new Set(); // storyIds that currently have MP3 saved in LeseBrueckeAudioDB

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isStandaloneSingleFile() {
    return location.protocol === "file:" || !!document.getElementById("lbCleanBodyTpl");
  }

  function formatDurationMinSec(ms) {
    const sec = Math.max(0, Math.round((ms || 0) / 1000));
    if (!sec) return "";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  async function refreshLocalAudioPresence() {
    localAudioSet = new Set();
    if (!window.LBAudioReader || !window.LBAudioReader.listStoredAudioIds) return;
    try {
      const ids = await window.LBAudioReader.listStoredAudioIds();
      ids.forEach((id) => localAudioSet.add(id));
    } catch (e) {}
  }

  async function fetchCatalog(forceRefresh = false) {
    if (isStandaloneSingleFile()) {
      return { ok: false, reason: "standalone", message: "المكتبة السحابية تعمل تلقائياً على رابط GitHub Pages أو الخادم المحلي." };
    }
    if (catalogData && !forceRefresh) return { ok: true, data: catalogData };
    if (loadingCatalog) return { ok: false, reason: "busy" };

    loadingCatalog = true;
    try {
      const url = `./content/catalog.json?_cb=${Date.now()}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : "ERR"}`);
      const parsed = await res.json();
      if (!parsed || !Array.isArray(parsed.stories)) {
        throw new Error("ملف catalog.json غير صالح.");
      }
      catalogData = parsed;
      await refreshLocalAudioPresence();
      updateCatalogBadges();
      if (window.LBAudioReader && window.LBAudioReader.refreshBarUI) {
        window.LBAudioReader.refreshBarUI();
      }
      return { ok: true, data: catalogData };
    } catch (err) {
      return { ok: false, reason: "network", message: "تعذّر جلب فهرس المكتبة السحابية حالياً (تأكّد من الاتصال بالإنترنت)." };
    } finally {
      loadingCatalog = false;
    }
  }

  function getCatalogEntry(storyId) {
    if (!catalogData || !Array.isArray(catalogData.stories)) return null;
    return catalogData.stories.find((s) => s.id === storyId) || null;
  }

  function countPendingDownloads() {
    if (!catalogData || !Array.isArray(catalogData.stories)) return { newStories: 0, newAudio: 0 };
    const installedIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
    let newStories = 0;
    let newAudio = 0;
    catalogData.stories.forEach((entry) => {
      if (!entry.isBuiltIn && !installedIds.has(entry.id)) newStories++;
      if (entry.hasAudio && !localAudioSet.has(entry.id)) newAudio++;
    });
    return { newStories, newAudio };
  }

  function updateCatalogBadges() {
    const { newStories, newAudio } = countPendingDownloads();
    const total = newStories + newAudio;
    const shelfBadge = document.getElementById("shelfCatalogBadge");
    if (shelfBadge) {
      shelfBadge.textContent = total > 0 ? `+${total}` : (catalogData ? String(catalogData.count || 0) : "🌐");
      shelfBadge.classList.toggle("has-items", total > 0);
    }
  }

  async function downloadStoryAndAudio(entry, opts = {}) {
    if (!entry || !entry.id) return false;
    const silent = !!opts.silent;
    if (downloadingIds.has(entry.id)) return false;
    downloadingIds.add(entry.id);
    renderModalBody();

    try {
      const installedIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
      let downloadedStory = false;
      let downloadedAudio = false;

      // 1. Download Story JSON if not built-in and not already installed (or forceStory)
      if (!entry.isBuiltIn && entry.storyUrl && (!installedIds.has(entry.id) || opts.forceStory)) {
        const sRes = await fetch(`${entry.storyUrl}?_cb=${Date.now()}`, { cache: "no-store" });
        if (!sRes || !sRes.ok) throw new Error("تعذّر تحميل ملف القصة.");
        const storyObj = await sRes.json();
        window.LBStorage.addCustomStoriesBatch([storyObj]);
        downloadedStory = true;
      }

      // 2. Download Neural MP3 + Millisecond Karaoke Timings if available
      if (entry.hasAudio && entry.audioUrl) {
        const [mp3Res, timRes] = await Promise.all([
          fetch(`${entry.audioUrl}?_cb=${Date.now()}`, { cache: "no-store" }),
          entry.timingsUrl ? fetch(`${entry.timingsUrl}?_cb=${Date.now()}`, { cache: "no-store" }).catch(() => null) : Promise.resolve(null)
        ]);
        if (!mp3Res || !mp3Res.ok) throw new Error("تعذّر تحميل ملف الصوت Neural MP3.");
        const mp3Blob = await mp3Res.blob();
        let timingsObj = null;
        if (timRes && timRes.ok) {
          try { timingsObj = await timRes.json(); } catch (e) {}
        }

        if (window.LBAudioReader && window.LBAudioReader.saveStoryAudioBundle) {
          await window.LBAudioReader.saveStoryAudioBundle(
            entry.id,
            mp3Blob,
            `${entry.id}-Neural.mp3`,
            timingsObj,
            { voice: entry.voice || "de-DE-KatjaNeural", source: "github-neural" }
          );
          localAudioSet.add(entry.id);
          downloadedAudio = true;
        }
      }

      // Refresh library & active reader audio if viewing this story!
      if (downloadedStory) {
        window.LBApp.renderLibrary();
        window.LBApp.refreshCounters();
      }
      const cur = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
      if (cur && cur.id === entry.id && window.LBAudioReader && window.LBAudioReader.onStoryChanged) {
        window.LBAudioReader.onStoryChanged();
      }

      if (!silent) {
        if (window.LBSfx) window.LBSfx.playCorrect();
        const parts = [];
        if (downloadedStory) parts.push("القصة");
        if (downloadedAudio) parts.push("صوت Neural MP3 + الكاريوكي");
        window.LBApp.showToast(`✅ تم تحميل ${parts.join(" + ")} لـ «${entry.titleDe}» أوفلاين!`);
      }
      return true;
    } catch (err) {
      if (!silent) window.LBApp.showToast("⚠️ " + (err && err.message ? err.message : "تعذّر التحميل"));
      return false;
    } finally {
      downloadingIds.delete(entry.id);
      updateCatalogBadges();
      renderModalBody();
    }
  }

  // Called directly from Reader Audio Dock when a story has a Neural MP3 ready on GitHub Pages!
  async function downloadNeuralAudioForStoryId(storyId) {
    if (!catalogData) {
      const r = await fetchCatalog(true);
      if (!r.ok) {
        window.LBApp.showToast(r.message || "تعذّر الوصول للفهرس السحابي.");
        return false;
      }
    }
    const entry = getCatalogEntry(storyId);
    if (!entry || !entry.hasAudio) {
      window.LBApp.showToast("لا يوجد ملف Neural MP3 مولّد لهذه القصة في المستودع بعد — ارفعها في content/library/ وشغّل GitHub Action.");
      return false;
    }
    return await downloadStoryAndAudio(entry, { silent: false });
  }

  async function downloadAllNew() {
    if (!catalogData || !Array.isArray(catalogData.stories)) return;
    const installedIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
    const targets = catalogData.stories.filter(
      (e) => (!e.isBuiltIn && !installedIds.has(e.id)) || (e.hasAudio && !localAudioSet.has(e.id))
    );
    if (!targets.length) {
      window.LBApp.showToast("✅ جميع القصص والصوتيات المتاحة محمّلة على جهازك بالفعل!");
      return;
    }

    const btn = document.getElementById("catalogDownloadAllBtn");
    if (btn) { btn.disabled = true; btn.textContent = `⏳ جارٍ تحميل ${targets.length}...`; }

    let okCnt = 0;
    for (let i = 0; i < targets.length; i++) {
      const ok = await downloadStoryAndAudio(targets[i], { silent: true });
      if (ok) okCnt++;
    }

    if (btn) btn.disabled = false;
    renderModalBody();
    if (okCnt > 0 && window.LBSfx) window.LBSfx.playCelebrate();
    window.LBApp.showToast(`🎉 تم تحميل وتجهيز ${okCnt} من أصل ${targets.length} عناصر للعمل أوفلاين 100%!`);
  }

  function renderModalBody() {
    const mount = document.getElementById("cloudCatalogBody");
    if (!mount) return;

    if (isStandaloneSingleFile()) {
      mount.innerHTML = `<div class="empty-state">المكتبة السحابية متاحة عند تشغيل المنصة من رابط <strong>GitHub Pages</strong> أو خادم محلي (<code>127.0.0.1</code>).</div>`;
      return;
    }

    if (loadingCatalog && !catalogData) {
      mount.innerHTML = `<div class="empty-state">⏳ جارٍ جلب فهرس المكتبة السحابية من GitHub Pages...</div>`;
      return;
    }

    if (!catalogData || !Array.isArray(catalogData.stories)) {
      mount.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 10px;">تعذّر تحميل فهرس <code>content/catalog.json</code>.</p>
          <button type="button" class="btn btn-primary btn-sm" id="catalogRetryBtn">🔄 إعادة المحاولة</button>
        </div>
      `;
      const retry = mount.querySelector("#catalogRetryBtn");
      if (retry) retry.addEventListener("click", () => openCatalogModal(true));
      return;
    }

    const installedIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
    const search = (document.getElementById("catalogSearchInput")?.value || "").trim().toLowerCase();
    const { newStories, newAudio } = countPendingDownloads();

    const filtered = catalogData.stories.filter((e) => {
      if (activeCatFilter !== "all" && (e.category || "daily") !== activeCatFilter) return false;
      if (search) {
        const hay = `${e.titleDe} ${e.titleAr} ${e.level} ${e.summaryAr || ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const catLabels = {
      all: "الكل",
      daily: "حياتية",
      reflective: "تأملية",
      philosophical: "فلسفية",
      scientific: "علمية",
      literary: "أدبية",
      professional: "مهنية"
    };

    const cardsHtml = filtered.length
      ? filtered.map((e) => {
          const isInstalled = e.isBuiltIn || installedIds.has(e.id);
          const hasLocalMp3 = localAudioSet.has(e.id);
          const isBusy = downloadingIds.has(e.id);
          const kb = e.audioBytes ? Math.round(e.audioBytes / 1024) : 0;
          const durStr = formatDurationMinSec(e.durationMs);

          let actionHtml = "";
          if (isBusy) {
            actionHtml = `<button type="button" class="btn btn-secondary btn-sm" disabled>⏳ جارٍ التحميل...</button>`;
          } else if (!isInstalled) {
            actionHtml = `<button type="button" class="btn btn-primary btn-sm" data-cat-dl="${esc(e.id)}">⬇️ تحميل${e.hasAudio ? " القصة + Neural MP3" : " القصة"}</button>`;
          } else if (e.hasAudio && !hasLocalMp3) {
            actionHtml = `
              <button type="button" class="btn btn-info btn-sm" data-cat-dl="${esc(e.id)}">🎧 تحميل Neural MP3 (${kb} KB)</button>
              <button type="button" class="btn btn-secondary btn-sm" data-cat-open="${esc(e.id)}">فتح ←</button>
            `;
          } else {
            actionHtml = `
              <span class="catalog-ready-pill">✅ جاهزة أوفلاين${hasLocalMp3 ? " + 🎧 Neural" : ""}</span>
              <button type="button" class="btn btn-secondary btn-sm" data-cat-open="${esc(e.id)}">فتح ←</button>
            `;
          }

          return `
            <div class="catalog-item-card ${isInstalled ? "is-installed" : ""}">
              <div class="catalog-item-top">
                <div style="min-width:0; flex:1;">
                  <div class="catalog-title-de ltr-isolate">${esc(e.titleDe)}</div>
                  <div class="catalog-title-ar">${esc(e.titleAr)}</div>
                </div>
                <span class="badge-level ltr-isolate">${esc(e.level)}</span>
              </div>
              ${e.summaryAr ? `<p class="catalog-summary">${esc(e.summaryAr)}</p>` : ""}
              <div class="catalog-meta-chips">
                <span class="catalog-chip">${esc(catLabels[e.category] || e.category)}</span>
                <span class="catalog-chip ltr-isolate num-tab">~${e.wordCount || 0} كلمة</span>
                ${e.hasAudio
                  ? `<span class="catalog-chip neural">🎧 Neural MP3${durStr ? " • " + durStr : ""}${kb ? " • " + kb + " KB" : ""}</span>`
                  : `<span class="catalog-chip">🎙️ صوت المتصفح (شغّل Action لتوليد MP3)</span>`}
              </div>
              <div class="catalog-item-actions">${actionHtml}</div>
            </div>
          `;
        }).join("")
      : `<div class="empty-state">لا توجد قصص مطابقة في الفهرس السحابي.</div>`;

    mount.innerHTML = `
      <div class="catalog-summary-strip">
        <div>
          <strong>🌐 قصص المستودع: <span class="ltr-isolate num-tab">${catalogData.count}</span></strong>
          <div style="font-size:11.6px; color:var(--text-secondary);">
            ${newStories > 0 || newAudio > 0
              ? `متاح للتحميل: ${newStories} قصص جديدة • ${newAudio} ملفات Neural MP3`
              : "كل القصص والصوتيات المتاحة محفوظة أوفلاين على جهازك ✓"}
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${(newStories > 0 || newAudio > 0) ? `<button type="button" class="btn btn-primary btn-sm" id="catalogDownloadAllBtn">⬇️ تحميل الكل (${newStories + newAudio})</button>` : ""}
          <button type="button" class="btn btn-secondary btn-sm" id="catalogRefreshBtn" title="تحديث الفهرس من GitHub">🔄</button>
        </div>
      </div>

      <div class="cloze-mode-pills" style="margin-bottom:10px;">
        ${Object.entries(catLabels).map(([k, lbl]) => `
          <button type="button" class="cloze-pill-btn ${activeCatFilter === k ? "active" : ""}" data-cat-filter="${k}">${lbl}</button>
        `).join("")}
      </div>

      <div class="catalog-list">${cardsHtml}</div>

      <div class="cloud-guide-box" style="margin-top:12px;">
        <strong>💡 كيف تضيف قصصاً بصوت Neural MP3 أوتوماتيكياً؟</strong><br/>
        ارفع أي ملف قصة JSON (مثل <code>stories-batch-06-08-A2-pro.json</code>) داخل مجلد <code>content/library/</code> في مستودعك على GitHub — سيعمل الـ <strong>GitHub Action</strong> تلقائياً خلال دقيقة لتوليد الصوت البشري <code>KatjaNeural</code> وتوقيتات الكاريوكي وتحديث هذا الفهرس!
      </div>
    `;

    const dlAllBtn = mount.querySelector("#catalogDownloadAllBtn");
    if (dlAllBtn) dlAllBtn.addEventListener("click", downloadAllNew);

    const refBtn = mount.querySelector("#catalogRefreshBtn");
    if (refBtn) refBtn.addEventListener("click", async () => {
      await fetchCatalog(true);
      renderModalBody();
      window.LBApp.showToast("تم تحديث فهرس المكتبة السحابية ✓");
    });

    mount.querySelectorAll("[data-cat-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCatFilter = btn.dataset.catFilter;
        renderModalBody();
      });
    });

    mount.querySelectorAll("[data-cat-dl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const entry = getCatalogEntry(btn.dataset.catDl);
        if (entry) downloadStoryAndAudio(entry);
      });
    });

    mount.querySelectorAll("[data-cat-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.catOpen;
        closeCatalogModal(false);
        window.LBApp.openStoryById(sid);
      });
    });
  }

  async function openCatalogModal(forceRefresh = true) {
    const modal = document.getElementById("cloudCatalogModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("cloudCatalogModal");
    }
    renderModalBody();
    await fetchCatalog(forceRefresh);
    renderModalBody();
  }

  function closeCatalogModal(fromHistory = false) {
    const modal = document.getElementById("cloudCatalogModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) {
      window.LBHistory.popOverlay("cloudCatalogModal");
    }
  }

  function init() {
    const modal = document.getElementById("cloudCatalogModal");
    const closeBtn = document.getElementById("closeCatalogModalBtn");
    if (closeBtn) closeBtn.addEventListener("click", () => closeCatalogModal(false));
    if (modal) modal.addEventListener("click", (e) => { if (e.target === modal) closeCatalogModal(false); });

    const searchInp = document.getElementById("catalogSearchInput");
    if (searchInp) searchInp.addEventListener("input", renderModalBody);

    const openLibBtn = document.getElementById("openCloudCatalogBtn");
    if (openLibBtn) openLibBtn.addEventListener("click", () => openCatalogModal(true));

    // Silent startup check (if online on GitHub Pages) to populate badge & audio availability!
    if (!isStandaloneSingleFile() && navigator.onLine) {
      setTimeout(() => { fetchCatalog(false).catch(() => {}); }, 2200);
    }
  }

  return {
    init,
    fetchCatalog,
    getCatalogEntry,
    openCatalogModal,
    closeCatalogModal,
    downloadNeuralAudioForStoryId,
    updateCatalogBadges,
    hasLocalAudio: (sid) => localAudioSet.has(sid)
  };
})();
