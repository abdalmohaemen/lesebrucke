/* LeseBrücke V10.0 Unified Memory Hub: Built-in Anki Studio + Organized Accordion Index + Phrasebook */
window.LBVault = (function () {
  let blindMode = false;
  let activeVaultTab = "studio"; // "studio" (DEFAULT!) | "index" | "phrases"
  const openStoryGroups = new Set();

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function populateStoryFilter() {
    const sel = document.getElementById("vaultStoryFilter");
    if (!sel) return;
    const prev = sel.value || "all";
    const stories = window.LBStorage.getAllStories();
    sel.innerHTML = `<option value="all">كل القصص</option>` +
      stories.map((s) => `<option value="${esc(s.id)}">${esc(s.titleDe)} (${esc(s.level)})</option>`).join("");
    sel.value = prev;
  }

  function syncTabUI() {
    const phrases = window.LBStorage.getPhrases();
    const pBadge = document.getElementById("vaultPhraseBadge");
    if (pBadge) pBadge.textContent = phrases.length;

    const dueInfo = window.LBStorage.getDueMemoryWords();
    const dBadge = document.getElementById("vaultDueBadge");
    if (dBadge) {
      dBadge.textContent = dueInfo.due.length;
      dBadge.style.display = dueInfo.due.length > 0 ? "inline-block" : "none";
    }

    document.querySelectorAll("[data-vault-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.vaultTab === activeVaultTab);
    });

    const studioPane = document.getElementById("vaultStudioPane");
    const indexPane = document.getElementById("vaultVocabPane");
    const phrasePane = document.getElementById("vaultPhrasesPane");
    if (studioPane) studioPane.style.display = activeVaultTab === "studio" ? "block" : "none";
    if (indexPane) indexPane.style.display = activeVaultTab === "index" ? "block" : "none";
    if (phrasePane) phrasePane.style.display = activeVaultTab === "phrases" ? "block" : "none";
    const blindBtn = document.getElementById("toggleBlindReviewBtn");
    if (blindBtn) blindBtn.style.display = activeVaultTab === "studio" ? "none" : "";
  }

  function switchTab(tabName) {
    if (tabName !== "studio" && window.LBAnkiStudio && window.LBAnkiStudio.isStudyActive()) {
      window.LBAnkiStudio.exitStudySession(false);
    }
    activeVaultTab = tabName;
    render();
  }

  function renderPhrases() {
    const grid = document.getElementById("phrasesGrid");
    if (!grid) return;
    const phrases = window.LBStorage.getPhrases();

    if (!phrases.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <p style="font-size:16px; font-weight:700; margin-bottom:6px;">بنك القوالب والتعبيرات فارغ بعد ⭐</p>
          <p style="font-size:13.2px; margin:0;">اضغط أيقونة <strong>☆</strong> داخل نافذة أي جملة أثناء القراءة لحفظها كقالب جاهز (Redemittel)، ثم راجعها في Anki المدمج.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = phrases.map((p) => `
      <div class="vocab-card" style="border-right:3.5px solid var(--warning);">
        <div class="vocab-card-top">
          <div class="vocab-de" style="font-size:15.5px; line-height:1.5;">${esc(p.de)}</div>
          <div style="display:flex; gap:5px; flex-shrink:0;">
            <button class="icon-btn quote-phr-btn" data-phr-id="${esc(p.id)}" title="بطاقة اقتباس PNG" style="width:32px;height:32px;font-size:13px;">🖼️</button>
            <button class="icon-btn speak-phr-btn" data-phr-de="${esc(p.de)}" title="نطق" style="width:32px;height:32px;font-size:14px;">🔊</button>
            <button class="icon-btn del-phr-btn" data-phr-id="${esc(p.id)}" title="حذف القالب" style="width:32px;height:32px;font-size:13px;">🗑️</button>
          </div>
        </div>
        ${p.ar ? `<div class="vocab-ar ${blindMode ? "masked" : ""}" style="font-size:14.2px;">${esc(p.ar)}</div>` : ""}
        ${p.note ? `<div style="font-size:12px; color:var(--text-secondary);">💡 ${esc(p.note)}</div>` : ""}
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:11.2px; color:var(--text-muted); margin-top:4px;">
          <span class="ltr-isolate">${esc(p.storyTitleDe || "قالب مخصص")}</span>
          <button type="button" class="btn btn-secondary btn-sm" data-review-single="phrase::${esc(p.id)}" style="padding:3px 9px; font-size:11px;">🃏 راجعها</button>
        </div>
      </div>
    `).join("");

    grid.querySelectorAll(".speak-phr-btn").forEach((b) => b.addEventListener("click", () => window.LBReader.speakGerman(b.dataset.phrDe)));
    grid.querySelectorAll(".quote-phr-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const hit = phrases.find((x) => x.id === b.dataset.phrId);
        if (hit && window.LBOpenTools) {
          window.LBOpenTools.openQuoteCardStudio({ de: hit.de, ar: hit.ar || "", storyTitle: hit.storyTitleDe || "Phrasebook", level: "Redemittel" });
        }
      });
    });
    grid.querySelectorAll(".del-phr-btn").forEach((b) => {
      b.addEventListener("click", () => {
        window.LBStorage.deletePhrase(b.dataset.phrId);
        render();
        window.LBApp.showToast("تم حذف القالب من البنك.");
      });
    });
    grid.querySelectorAll("[data-review-single]").forEach((b) => {
      b.addEventListener("click", () => {
        activeVaultTab = "studio";
        syncTabUI();
        if (window.LBAnkiStudio) window.LBAnkiStudio.startDeckBySpec("phrases", b.dataset.reviewSingle);
      });
    });
    grid.querySelectorAll(".masked").forEach((el) => el.addEventListener("click", () => el.classList.toggle("masked")));
  }

  // Clean Organized Accordion Index grouped by Story (Replaces chaotic wall of cards!)
  function renderOrganizedIndex() {
    populateStoryFilter();
    const mount = document.getElementById("vocabGrid");
    if (!mount) return;

    const search = (document.getElementById("vaultSearchInput").value || "").trim().toLowerCase();
    const storyFilter = document.getElementById("vaultStoryFilter").value;
    const statusFilter = document.getElementById("vaultStatusFilter").value;
    const scopeFilter = document.getElementById("vaultScopeFilter").value;

    const allVocab = window.LBStorage.getAllVocabWithStory();
    const filtered = allVocab.filter((v) => {
      const prog = window.LBStorage.getVocabProgress(v.uid);
      if (scopeFilter === "custom" && !v.isCustom) return false;
      if (scopeFilter === "unlocked" && (!prog || !prog.solved)) return false;
      if (storyFilter !== "all" && v.storyId !== storyFilter) return false;
      const st = prog ? prog.status : "new";
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (search) {
        const hay = `${v.wordDe} ${v.lemma || ""} ${v.meaningAr} ${v.sentenceDe || ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      mount.innerHTML = `
        <div class="empty-state">
          <p style="font-size:15.5px; font-weight:700; margin-bottom:6px;">لا توجد كلمات مطابقة للفلتر الحالي</p>
          <p style="font-size:13px; margin:0;">اقرأ قصة واكتشف كلماتها لتنتظم تلقائياً هنا حسب القصة.</p>
        </div>
      `;
      return;
    }

    // Group cleanly by Story ID
    const groups = new Map();
    filtered.forEach((v) => {
      const gid = v.storyId || "custom";
      if (!groups.has(gid)) {
        groups.set(gid, { id: gid, titleDe: v.storyTitleDe || "مفردات مخصصة", titleAr: v.storyTitleAr || "", items: [] });
      }
      groups.get(gid).items.push(v);
    });

    const groupArr = Array.from(groups.values());
    if (openStoryGroups.size === 0 && groupArr.length > 0) {
      openStoryGroups.add(groupArr[0].id);
    }

    mount.innerHTML = groupArr.map((grp) => {
      const isOpen = search.length > 0 || storyFilter !== "all" || openStoryGroups.has(grp.id);
      const rowsHtml = grp.items.map((v) => {
        const prog = window.LBStorage.getVocabProgress(v.uid);
        const st = prog ? prog.status : "new";
        const mem = window.LBStorage.getWordMemoryMetrics(v.uid);
        const mn = window.LBStorage.getMnemonic(v.uid);
        const g = window.LBLabs && window.LBLabs.getGenderFromLemma ? window.LBLabs.getGenderFromLemma(v.wordDe, v.lemma) : null;
        const gCls = g ? `gen-${g}` : "";
        const stabPill = mem
          ? `<span class="stability-pill ${mem.retrievabilityPct >= 75 ? "high" : (mem.retrievabilityPct >= 55 ? "mid" : "low")}">${mem.retrievabilityPct}%</span>`
          : "";

        return `
          <div class="index-compact-row" data-uid="${esc(v.uid)}" data-sid="${esc(v.storyId)}">
            <div class="index-row-main">
              <div>
                <span class="index-row-de ${gCls}">${esc(v.wordDe)}</span>
                <span class="index-row-ar ${blindMode ? "masked" : ""}">${esc(v.meaningAr)}</span>
                ${v.isCustom ? `<span class="custom-tag-badge">يدوية</span>` : ""}
                ${stabPill}
              </div>
              ${mn ? `<div style="font-size:11.4px; color:var(--warning); margin-top:2px;">💡 ${esc(mn)}</div>` : ""}
            </div>
            <div class="index-row-actions">
              <button type="button" class="icon-btn speak-vault-btn" data-word="${esc(v.wordDe)}" title="نطق" style="width:30px;height:30px;font-size:13px;">🔊</button>
              <button type="button" class="btn btn-secondary btn-sm" data-review-one="${esc(v.uid)}" style="padding:4px 8px; font-size:11px;" title="اختبر هذه الكلمة في Anki المدمج">🃏</button>
              <button type="button" class="status-btn ${st === "review" ? "active-review" : ""}" data-vst="review">مراجعة</button>
              <button type="button" class="status-btn ${st === "mastered" ? "active-mastered" : ""}" data-vst="mastered">✓</button>
              ${v.isCustom ? `<button type="button" class="icon-btn del-custom-btn" data-del-uid="${esc(v.uid)}" title="حذف" style="width:28px;height:28px;font-size:12px;">🗑️</button>` : ""}
            </div>
          </div>
        `;
      }).join("");

      return `
        <div class="index-story-group ${isOpen ? "open" : ""}" data-idx-group="${esc(grp.id)}">
          <button type="button" class="index-story-head" data-toggle-idx-group="${esc(grp.id)}">
            <div>
              <span class="ltr-isolate">${esc(grp.titleDe)}</span>
              <span style="font-size:12px; color:var(--text-secondary); font-weight:600; margin-right:6px;">(${grp.items.length} كلمة)</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="btn btn-secondary btn-sm" data-review-story-deck="${esc(grp.id)}" style="padding:3px 9px; font-size:11.2px;">▶ راجع الرزمة</span>
              <span style="font-size:11px; color:var(--text-muted);">▾</span>
            </div>
          </button>
          <div class="index-story-rows">${rowsHtml}</div>
        </div>
      `;
    }).join("");

    mount.querySelectorAll("[data-toggle-idx-group]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const revDeck = e.target.closest("[data-review-story-deck]");
        if (revDeck) {
          e.stopPropagation();
          activeVaultTab = "studio";
          syncTabUI();
          if (window.LBAnkiStudio) window.LBAnkiStudio.startDeckBySpec(`story::${revDeck.dataset.reviewStoryDeck}`);
          return;
        }
        const gid = btn.dataset.toggleIdxGroup;
        if (openStoryGroups.has(gid)) openStoryGroups.delete(gid);
        else openStoryGroups.add(gid);
        btn.closest(".index-story-group").classList.toggle("open");
      });
    });

    mount.querySelectorAll(".speak-vault-btn").forEach((b) => b.addEventListener("click", () => window.LBReader.speakGerman(b.dataset.word)));
    mount.querySelectorAll("[data-review-one]").forEach((b) => {
      b.addEventListener("click", () => {
        activeVaultTab = "studio";
        syncTabUI();
        if (window.LBAnkiStudio) window.LBAnkiStudio.startDeckBySpec("smart_due", b.dataset.reviewOne);
      });
    });
    mount.querySelectorAll(".del-custom-btn").forEach((b) => {
      b.addEventListener("click", () => {
        window.LBStorage.deleteCustomVocab(b.dataset.delUid);
        render();
        window.LBApp.refreshCounters();
        window.LBApp.showToast("تم حذف الكلمة المخصصة.");
      });
    });
    mount.querySelectorAll(".masked").forEach((el) => el.addEventListener("click", () => el.classList.toggle("masked")));
    mount.querySelectorAll(".index-compact-row").forEach((row) => {
      const uid = row.dataset.uid;
      const sid = row.dataset.sid;
      row.querySelectorAll("[data-vst]").forEach((btn) => {
        btn.addEventListener("click", () => {
          window.LBStorage.setVocabStatus(uid, sid, btn.dataset.vst);
          render();
          window.LBApp.refreshCounters();
        });
      });
    });
  }

  function render() {
    syncTabUI();
    if (activeVaultTab === "studio") {
      if (window.LBAnkiStudio) window.LBAnkiStudio.renderDashboard();
    } else if (activeVaultTab === "phrases") {
      renderPhrases();
    } else {
      renderOrganizedIndex();
    }
  }

  function openBuiltInAnkiDeck(spec) {
    activeVaultTab = "studio";
    window.LBApp.switchView("vault");
    if (window.LBAnkiStudio) window.LBAnkiStudio.startDeckBySpec(spec);
  }

  function init() {
    document.querySelectorAll("[data-vault-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.vaultTab));
    });

    const addPhraseBtn = document.getElementById("addManualPhraseBtn");
    if (addPhraseBtn) {
      addPhraseBtn.addEventListener("click", () => {
        const deEl = document.getElementById("manualPhraseDeInput");
        const arEl = document.getElementById("manualPhraseArInput");
        const de = (deEl.value || "").trim();
        const ar = (arEl.value || "").trim();
        if (!de || !ar) {
          window.LBApp.showToast("أدخل القالب الألماني وترجمته العربية أولاً.");
          return;
        }
        window.LBStorage.savePhrase({ de, ar, storyTitleDe: "قالب مخصص" });
        deEl.value = "";
        arEl.value = "";
        if (window.LBSfx) window.LBSfx.playCorrect();
        render();
        window.LBApp.showToast("⭐ تمت إضافة القالب إلى بنك التعبيرات!");
      });
    }

    const reviewPhrasesBtn = document.getElementById("reviewPhrasesInAnkiBtn");
    if (reviewPhrasesBtn) {
      reviewPhrasesBtn.addEventListener("click", () => {
        activeVaultTab = "studio";
        syncTabUI();
        if (window.LBAnkiStudio) window.LBAnkiStudio.startDeckBySpec("phrases");
      });
    }

    ["vaultSearchInput", "vaultStoryFilter", "vaultStatusFilter", "vaultScopeFilter"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(id === "vaultSearchInput" ? "input" : "change", render);
    });

    const blindBtn = document.getElementById("toggleBlindReviewBtn");
    if (blindBtn) {
      blindBtn.addEventListener("click", () => {
        blindMode = !blindMode;
        blindBtn.textContent = blindMode ? "👁️ إظهار الترجمات" : "👁️ إخفاء الترجمات";
        blindBtn.classList.toggle("btn-primary", blindMode);
        blindBtn.classList.toggle("btn-secondary", !blindMode);
        render();
      });
    }

    const goAnkiBtn = document.getElementById("goToAnkiFromVaultBtn");
    if (goAnkiBtn) {
      goAnkiBtn.addEventListener("click", () => window.LBApp.switchView("anki"));
    }
  }

  return { init, render, switchTab, openBuiltInAnkiDeck };
})();
