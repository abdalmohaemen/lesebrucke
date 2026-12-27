/* LeseBrücke V13.4 Multi-Voice HD Cloud Story Catalog & Offline Downloader
   - Supports multiple studio-pure Microsoft HD voices per story (Florian HD, Seraphina HD, Conrad, Katja)
   - Lets user choose their favorite voice (or "Both HD Voices" / "All 4") before downloading!
   - Tracks per-voice offline presence (`storyId::voiceKey`) seamlessly */
window.LBCatalog = (function () {
  let catalogData = null;
  let loadingCatalog = false;
  let activeCatFilter = "all";
  let downloadingIds = new Set();
  let localAudioKeys = new Set(); // raw IDB keys: "story-01::florian", "story-01::seraphina", or legacy "story-01"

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

  function getPreferredVoiceMode() {
    return (window.LBStorage.getState().settings || {}).preferredNeuralVoice || "florian";
  }

  function getLocalVoiceKeys(storyId) {
    const out = new Set();
    const prefix = `${storyId}::`;
    localAudioKeys.forEach((k) => {
      if (k.startsWith(prefix)) out.add(k.slice(prefix.length));
      else if (k === storyId) out.add("legacy");
    });
    return out;
  }

  function hasAnyLocalAudio(storyId) {
    return getLocalVoiceKeys(storyId).size > 0;
  }

  function getEntryVoices(entry) {
    if (!entry) return [];
    if (Array.isArray(entry.voices) && entry.voices.length) return entry.voices;
    if (entry.hasAudio && entry.audioUrl) {
      return [{
        key: "katja",
        voiceId: entry.voice || "de-DE-KatjaNeural",
        labelAr: "صوت ألماني طبيعي",
        shortAr: "صوت طبيعي",
        audioUrl: entry.audioUrl,
        timingsUrl: entry.timingsUrl || null,
        bytes: entry.audioBytes || 0,
        durationMs: entry.durationMs || 0
      }];
    }
    return [];
  }

  function pickVoicesToDownload(entry, explicitVoiceKey = "") {
    const available = getEntryVoices(entry);
    if (!available.length) return [];
    const target = explicitVoiceKey || getPreferredVoiceMode();
    if (target === "all") return available;
    if (target === "both_hd") {
      const hds = available.filter((v) => v.key === "florian" || v.key === "seraphina");
      return hds.length ? hds : [available[0]];
    }
    const exact = available.find((v) => v.key === target);
    return exact ? [exact] : [available[0]];
  }

  async function refreshLocalAudioPresence() {
    localAudioKeys = new Set();
    if (!window.LBAudioReader || !window.LBAudioReader.listStoredAudioIds) return;
    try {
      const keys = await window.LBAudioReader.listStoredAudioIds();
      keys.forEach((k) => localAudioKeys.add(String(k)));
    } catch (e) {}
  }

  async function fetchCatalog(forceRefresh = false) {
    if (isStandaloneSingleFile()) {
      return { ok: false, reason: "standalone", message: "المكتبة السحابية تعمل على رابط GitHub Pages." };
    }
    if (catalogData && !forceRefresh) return { ok: true, data: catalogData };
    if (loadingCatalog) return { ok: false, reason: "busy" };

    loadingCatalog = true;
    try {
      const url = `./content/catalog.json?_cb=${Date.now()}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : "ERR"}`);
      const parsed = await res.json();
      if (!parsed || !Array.isArray(parsed.stories)) throw new Error("ملف catalog.json غير صالح.");
      catalogData = parsed;
      await refreshLocalAudioPresence();
      updateCatalogBadges();
      if (window.LBAudioReader && window.LBAudioReader.refreshBarUI) {
        window.LBAudioReader.refreshBarUI();
      }
      return { ok: true, data: catalogData };
    } catch (err) {
      return { ok: false, reason: "network", message: "تعذّر جلب فهرس المكتبة حالياً — تأكّد من الاتصال بالإنترنت." };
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
      const savedV = getLocalVoiceKeys(entry.id);
      const wanted = pickVoicesToDownload(entry);
      if (wanted.some((v) => !savedV.has(v.key))) newAudio++;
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
    const explicitVoiceKey = opts.voiceKey || "";
    if (downloadingIds.has(entry.id)) return false;
    downloadingIds.add(entry.id);
    renderModalBody();

    try {
      const installedIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
      let downloadedStory = false;
      let downloadedVoices = [];

      // 1. Download Story JSON if not installed
      if (!entry.isBuiltIn && entry.storyUrl && (!installedIds.has(entry.id) || opts.forceStory)) {
        const sRes = await fetch(`${entry.storyUrl}?_cb=${Date.now()}`, { cache: "no-store" });
        if (!sRes || !sRes.ok) throw new Error("تعذّر تحميل ملف القصة.");
        const storyObj = await sRes.json();
        window.LBStorage.addCustomStoriesBatch([storyObj]);
        downloadedStory = true;
      }

      // 2. Download chosen HD Neural voice(s) + Millisecond Karaoke timings
      const voicesToFetch = pickVoicesToDownload(entry, explicitVoiceKey);
      const savedV = getLocalVoiceKeys(entry.id);

      for (const v of voicesToFetch) {
        if (!opts.forceAudio && savedV.has(v.key)) continue;
        const [mp3Res, timRes] = await Promise.all([
          fetch(`${v.audioUrl}?_cb=${Date.now()}`, { cache: "no-store" }),
          v.timingsUrl ? fetch(`${v.timingsUrl}?_cb=${Date.now()}`, { cache: "no-store" }).catch(() => null) : Promise.resolve(null)
        ]);
        if (!mp3Res || !mp3Res.ok) throw new Error(`تعذّر تحميل صوت ${v.shortAr || v.key}`);
        const mp3Blob = await mp3Res.blob();
        let timingsObj = null;
        if (timRes && timRes.ok) {
          try { timingsObj = await timRes.json(); } catch (e) {}
        }

        if (window.LBAudioReader && window.LBAudioReader.saveStoryAudioBundle) {
          await window.LBAudioReader.saveStoryAudioBundle(
            entry.id,
            mp3Blob,
            `${entry.id}__${v.key}.mp3`,
            timingsObj,
            { voice: v.voiceId, voiceKey: v.key, labelAr: v.labelAr || v.shortAr, source: "github-neural" }
          );
          localAudioKeys.add(`${entry.id}::${v.key}`);
          downloadedVoices.push(v.shortAr || v.key);
        }
      }

      if (downloadedStory) {
        window.LBApp.renderLibrary();
        window.LBApp.refreshCounters();
      }
      const cur = window.LBReader && window.LBReader.getCurrentStory ? window.LBReader.getCurrentStory() : null;
      if (cur && cur.id === entry.id && window.LBAudioReader && window.LBAudioReader.refreshForStory) {
        await window.LBAudioReader.refreshForStory(explicitVoiceKey || (voicesToFetch[0] && voicesToFetch[0].key) || "");
      }

      if (!silent) {
        if (window.LBSfx) window.LBSfx.playCorrect();
        const parts = [];
        if (downloadedStory) parts.push("القصة");
        if (downloadedVoices.length) parts.push(`صوت (${downloadedVoices.join(" + ")})`);
        window.LBApp.showToast(`✅ تم تحميل ${parts.join(" و") || "المحتوى"} لـ «${entry.titleDe}» أوفلاين!`);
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

  async function downloadNeuralAudioForStoryId(storyId, voiceKey = "") {
    if (!catalogData) {
      const r = await fetchCatalog(true);
      if (!r.ok) {
        window.LBApp.showToast(r.message || "تعذّر الوصول للفهرس السحابي.");
        return false;
      }
    }
    const entry = getCatalogEntry(storyId);
    if (!entry || !getEntryVoices(entry).length) {
      window.LBApp.showToast("لا يوجد صوت HD جاهز لهذه القصة بعد — شغّل GitHub Action أولاً.");
      return false;
    }
    return await downloadStoryAndAudio(entry, { silent: false, voiceKey });
  }

  async function downloadAllNew() {
    if (!catalogData || !Array.isArray(catalogData.stories)) return;
    const installedIds = new Set(window.LBStorage.getAllStories().map((s) => s.id));
    const targets = catalogData.stories.filter((e) => {
      const needStory = !e.isBuiltIn && !installedIds.has(e.id);
      const savedV = getLocalVoiceKeys(e.id);
      const needVoice = pickVoicesToDownload(e).some((v) => !savedV.has(v.key));
      return needStory || needVoice;
    });
    if (!targets.length) {
      window.LBApp.showToast("✅ جميع القصص والأصوات المختارة محفوظة على جهازك بالفعل!");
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
    window.LBApp.showToast(`🎉 تم تحميل وتجهيز ${okCnt} قصص بالصوت الطبيعي HD للعمل أوفلاين!`);
  }

  function renderModalBody() {
    const mount = document.getElementById("cloudCatalogBody");
    if (!mount) return;

    if (isStandaloneSingleFile()) {
      mount.innerHTML = `<div class="empty-state">المكتبة السحابية تعمل عند فتح المنصة من رابط <strong>GitHub Pages</strong>.</div>`;
      return;
    }
    if (loadingCatalog && !catalogData) {
      mount.innerHTML = `<div class="empty-state">⏳ جارٍ جلب القصص والأصوات المتاحة من GitHub...</div>`;
      return;
    }
    if (!catalogData || !Array.isArray(catalogData.stories)) {
      mount.innerHTML = `
        <div class="empty-state">
          <p style="margin:0 0 10px;">تعذّر تحميل فهرس المكتبة حالياً.</p>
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
    const prefVoice = getPreferredVoiceMode();

    const filtered = catalogData.stories.filter((e) => {
      if (activeCatFilter !== "all" && (e.category || "daily") !== activeCatFilter) return false;
      if (search) {
        const hay = `${e.titleDe} ${e.titleAr} ${e.level} ${e.summaryAr || ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const catLabels = {
      all: "الكل", daily: "حياتية", reflective: "تأملية",
      philosophical: "فلسفية", scientific: "علمية", literary: "أدبية", professional: "مهنية"
    };

    const cardsHtml = filtered.length
      ? filtered.map((e) => {
          const isInstalled = e.isBuiltIn || installedIds.has(e.id);
          const availVoices = getEntryVoices(e);
          const savedV = getLocalVoiceKeys(e.id);
          const wanted = pickVoicesToDownload(e);
          const missingWanted = wanted.filter((v) => !savedV.has(v.key));
          const isBusy = downloadingIds.has(e.id);

          const voicePillsHtml = availVoices.length
            ? availVoices.map((v) => {
                const ok = savedV.has(v.key);
                return `<button type="button" class="catalog-chip ${ok ? "neural" : ""}" data-cat-dl-voice="${esc(e.id)}::${esc(v.key)}" title="${ok ? "محفوظ أوفلاين" : "اضغط لتحميل هذا الصوت"}">🎙️ ${esc(v.shortAr || v.key)} ${ok ? "✓" : "⬇️"}</button>`;
              }).join("")
            : `<span class="catalog-chip">🎙️ شغّل GitHub Action لتوليد الأصوات الطبيعية</span>`;

          let actionHtml = "";
          if (isBusy) {
            actionHtml = `<button type="button" class="btn btn-secondary btn-sm" disabled>⏳ جارٍ التحميل...</button>`;
          } else if (!isInstalled) {
            actionHtml = `<button type="button" class="btn btn-primary btn-sm" data-cat-dl="${esc(e.id)}">⬇️ تحميل القصة${availVoices.length ? " + الصوت HD" : ""}</button>`;
          } else if (missingWanted.length > 0) {
            actionHtml = `
              <button type="button" class="btn btn-info btn-sm" data-cat-dl="${esc(e.id)}">🎧 تحميل الصوت المختار</button>
              <button type="button" class="btn btn-secondary btn-sm" data-cat-open="${esc(e.id)}">فتح ←</button>
            `;
          } else {
            actionHtml = `
              <span class="catalog-ready-pill">✅ جاهزة أوفلاين${savedV.size ? ` (${savedV.size} صوت HD)` : ""}</span>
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
                ${voicePillsHtml}
              </div>
              <div class="catalog-item-actions">${actionHtml}</div>
            </div>
          `;
        }).join("")
      : `<div class="empty-state">لا توجد قصص مطابقة في المكتبة السحابية.</div>`;

    mount.innerHTML = `
      <div class="catalog-summary-strip">
        <div>
          <strong>🌐 قصص المستودع: <span class="ltr-isolate num-tab">${catalogData.count}</span></strong>
          <div style="font-size:11.6px; color:var(--text-secondary);">
            ${newStories > 0 || newAudio > 0
              ? `متاح للتحميل: ${newStories} قصص • ${newAudio} ملفات صوت HD`
              : "كل القصص والأصوات المختارة محفوظة أوفلاين على جهازك ✓"}
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${(newStories > 0 || newAudio > 0) ? `<button type="button" class="btn btn-primary btn-sm" id="catalogDownloadAllBtn">⬇️ تحميل الكل</button>` : ""}
          <button type="button" class="btn btn-secondary btn-sm" id="catalogRefreshBtn" title="تحديث">🔄</button>
        </div>
      </div>

      <div style="margin-bottom:10px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; background:var(--bg-elevated); padding:8px 11px; border-radius:12px; border:1px solid var(--border-subtle);">
        <label for="catalogVoicePrefSelect" style="font-size:12px; font-weight:800; color:var(--text-secondary);">🎙️ الصوت المفضّل:</label>
        <select class="select-control" id="catalogVoicePrefSelect" style="flex:1; min-width:170px; padding:6px 10px; font-size:12.4px;">
          <option value="florian" ${prefVoice === "florian" ? "selected" : ""}>فلوريان HD — رجالي طبيعي جداً (الأصفى)</option>
          <option value="seraphina" ${prefVoice === "seraphina" ? "selected" : ""}>سيرافينا HD — نسائي طبيعي جداً (الأصفى)</option>
          <option value="both_hd" ${prefVoice === "both_hd" ? "selected" : ""}>الاثنين معاً (فلوريان HD + سيرافينا HD)</option>
          <option value="conrad" ${prefVoice === "conrad" ? "selected" : ""}>كونراد — رجالي هادئ وعميق</option>
          <option value="katja" ${prefVoice === "katja" ? "selected" : ""}>كاتيا — نسائي واضح للمتعلمين</option>
          <option value="all" ${prefVoice === "all" ? "selected" : ""}>كل الأصوات المتاحة للقصة</option>
        </select>
      </div>

      <div class="cloze-mode-pills" style="margin-bottom:10px;">
        ${Object.entries(catLabels).map(([k, lbl]) => `
          <button type="button" class="cloze-pill-btn ${activeCatFilter === k ? "active" : ""}" data-cat-filter="${k}">${lbl}</button>
        `).join("")}
      </div>

      <div class="catalog-list">${cardsHtml}</div>
    `;

    const voicePrefSel = mount.querySelector("#catalogVoicePrefSelect");
    if (voicePrefSel) {
      voicePrefSel.addEventListener("change", () => {
        window.LBStorage.updateSettings({ preferredNeuralVoice: voicePrefSel.value });
        renderModalBody();
      });
    }

    const dlAllBtn = mount.querySelector("#catalogDownloadAllBtn");
    if (dlAllBtn) dlAllBtn.addEventListener("click", downloadAllNew);

    const refBtn = mount.querySelector("#catalogRefreshBtn");
    if (refBtn) refBtn.addEventListener("click", async () => {
      await fetchCatalog(true);
      renderModalBody();
      window.LBApp.showToast("تم تحديث المكتبة السحابية ✓");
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

    mount.querySelectorAll("[data-cat-dl-voice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [sid, vk] = btn.dataset.catDlVoice.split("::");
        const entry = getCatalogEntry(sid);
        if (entry) downloadStoryAndAudio(entry, { voiceKey: vk });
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

    if (!isStandaloneSingleFile() && navigator.onLine) {
      setTimeout(() => { fetchCatalog(false).catch(() => {}); }, 2000);
    }
  }

  return {
    init,
    fetchCatalog,
    getCatalogEntry,
    getLocalVoiceKeys,
    refreshLocalAudioPresence,
    openCatalogModal,
    closeCatalogModal,
    downloadNeuralAudioForStoryId,
    updateCatalogBadges,
    hasLocalAudio: hasAnyLocalAudio
  };
})();
