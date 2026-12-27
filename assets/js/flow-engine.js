/* LeseBrücke V9.5 Network & Autopilot Flow Engine (100% Offline)
   1) Wortbildung & Word-Family Engine (Prefixes, Suffixes, Compound Komposita & Sibling Family Graph)
   2) Guided Autopilot Session (15 / 20 / 30 min — 4-Phase Automated Flow with Wall-Clock Timer)
   3) 2-Minute Micro-Drills (der/die/das Gender Sprint + Präpositionen Sprint w/ Reaction Time & Best Records)
   4) Structured Learning Tracks (A2 Foundation -> A2+/B1 Bridge -> B1+/B2 Mastery -> Free Reading) */
window.LBFlow = (function () {
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* =========================================================
     1. WORTBILDUNG & WORD-FAMILY MORPHOLOGICAL ENGINE
     ========================================================= */
  const PREFIX_RULES = [
    // Longer prefixes first!
    { p: "zurück", sep: true,  ar: "للخلف / عودة (منفصل)" },
    { p: "zusammen", sep: true, ar: "معاً / تجميع (منفصل)" },
    { p: "weiter", sep: true,  ar: "استمرار للأمام (منفصل)" },
    { p: "wieder", sep: false, ar: "تكرار / من جديد" },
    { p: "heraus", sep: true,  ar: "للخارج نحوك (منفصل)" },
    { p: "herein", sep: true,  ar: "للداخل نحوك (منفصل)" },
    { p: "hinaus", sep: true,  ar: "للخارج بعيداً (منفصل)" },
    { p: "hinein", sep: true,  ar: "للداخل بعيداً (منفصل)" },
    { p: "vorbei", sep: true,  ar: "مرور بجانب (منفصل)" },
    { p: "unter",  sep: false, ar: "تحت / تقليل" },
    { p: "über",   sep: false, ar: "فوق / تجاوز" },
    { p: "durch",  sep: false, ar: "عبر / خلال" },
    { p: "nach",   sep: true,  ar: "بعد / تأمل / لاحقاً (منفصل)" },
    { p: "miss",   sep: false, ar: "سوء / فشل (لا ينفصل)" },
    { p: "auf",    sep: true,  ar: "للأعلى / فتح / فجأة (منفصل)" },
    { p: "aus",    sep: true,  ar: "للخارج / إتمام (منفصل)" },
    { p: "ein",    sep: true,  ar: "للداخل / بدء (منفصل)" },
    { p: "vor",    sep: true,  ar: "أمام / مسبقاً (منفصل)" },
    { p: "mit",    sep: true,  ar: "مع / مشاركة (منفصل)" },
    { p: "bei",    sep: true,  ar: "بجانب / إضافة (منفصل)" },
    { p: "weg",    sep: true,  ar: "بعيداً / إزالة (منفصل)" },
    { p: "los",    sep: true,  ar: "انطلاق / فكّ (منفصل)" },
    { p: "ent",    sep: false, ar: "كشف / إزالة / بدء (لا ينفصل ولا ge-)" },
    { p: "emp",    sep: false, ar: "استقبال / شعور (لا ينفصل ولا ge-)" },
    { p: "ver",    sep: false, ar: "تحوّل / خطأ / إتمام (لا ينفصل ولا ge-)" },
    { p: "zer",    sep: false, ar: "تفتيت / تدمير (لا ينفصل ولا ge-)" },
    { p: "be",     sep: false, ar: "توجيه الفعل لمفعول مباشر (لا ينفصل)" },
    { p: "er",     sep: false, ar: "تحقيق نتيجة / بداية (لا ينفصل ولا ge-)" },
    { p: "ge",     sep: false, ar: "تجميع / نتيجة (لا ينفصل)" },
    { p: "un",     sep: false, ar: "نفي / عكس المعنى تماماً" },
    { p: "ab",     sep: true,  ar: "فصل / نزول / إيقاف (منفصل)" },
    { p: "an",     sep: true,  ar: "بداية / اقتراب / توجيه (منفصل)" },
    { p: "zu",     sep: true,  ar: "إغلاق / تركيز نحو (منفصل)" }
  ];

  const SUFFIX_RULES = [
    { s: "schaft", ar: "لاحقة اسم ← مؤنث دائماً (die)" },
    { s: "keit",   ar: "لاحقة اسم مجرد ← مؤنث دائماً (die)" },
    { s: "heit",   ar: "لاحقة اسم مجرد ← مؤنث دائماً (die)" },
    { s: "ung",    ar: "تحويل الفعل لاسم ← مؤنث دائماً (die)" },
    { s: "tion",   ar: "لاحقة اسم ← مؤنث دائماً (die)" },
    { s: "tät",    ar: "لاحقة اسم ← مؤنث دائماً (die)" },
    { s: "chen",   ar: "تصغير ← محايد دائماً (das)" },
    { s: "lein",   ar: "تصغير ← محايد دائماً (das)" },
    { s: "ment",   ar: "لاحقة اسم ← محايد غالباً (das)" },
    { s: "ieren",  ar: "فعل منتهٍ بـ -ieren (بلا ge- في الماضي!)" },
    { s: "voll",   ar: "مليء بـ / ذو قيمة (صفة)" },
    { s: "los",    ar: "بدون / خالٍ من (صفة)" },
    { s: "lich",   ar: "لاحقة صفة / ظرف" },
    { s: "isch",   ar: "لاحقة صفة (نسبة)" },
    { s: "bar",    ar: "قابل لـ ... (صفة)" },
    { s: "sam",    ar: "صفة تميل إلى / متّسمة بـ" },
    { s: "ig",     ar: "لاحقة صفة (يتّصف بـ)" },
    { s: "ei",     ar: "مكان / حرفة ← مؤنث دائماً (die)" }
  ];

  // Compound word constituent dictionary (Komposita)
  const COMPOUND_PARTS = {
    armband: "سوار/معصم", uhr: "ساعة", fenster: "نافذة", bank: "حافة/مقعد",
    morgen: "صباح", kaffee: "قهوة", seiten: "جانبي", straße: "شارع", seite: "جانب",
    holz: "خشب", wand: "حائط", regen: "مطر", schirm: "مظلة", hand: "يد", tuch: "قماش/منشفة",
    notiz: "ملاحظة", buch: "كتاب", wohnung: "شقة", wohn: "سكن", tür: "باب", zimmer: "غرفة",
    kranken: "مرضى", haus: "بيت", bogen: "قوس", visiten: "زيارة/تعريف", karte: "بطاقة",
    schreib: "كتابة", tisch: "طاولة", bild: "صورة", schirm: "شاشة/حاجب",
    telefon: "هاتف", nummer: "رقم", wochen: "أسبوع", ende: "نهاية",
    wert: "قيمة", voll: "مليء", leicht: "خفيف/سهل", ruhe: "هدوء",
    dank: "شكر", fall: "سقوط/حالة", merk: "ملاحظة/حفظ", prüf: "فحص",
    gewohn: "اعتياد", vergleich: "مقارنة", gleich: "متساوٍ", schließ: "إغلاق/حسم",
    deck: "غطاء/كشف", kenn: "معرفة", hör: "سمع", bring: "إحضار", wach: "يقظة",
    steh: "وقوف", stell: "وضع/تقديم", bind: "ربط", speicher: "تخزين", hol: "جلب",
    dunkel: "ظلام", spät: "تأخر", früh: "مبكر", zeit: "وقت", arbeits: "عمل", arbeit: "عمل"
  };

  function stripToBareWord(rawWordDe) {
    return String(rawWordDe || "")
      .replace(/^(der|die|das|ein|eine|sich)\s+/i, "")
      .replace(/[.,!?;:„“"«»()]/g, "")
      .trim()
      .split(/\s+/)[0] || "";
  }

  function trySplitCompound(bare) {
    const low = bare.toLowerCase();
    if (low.length < 7) return null;
    const keys = Object.keys(COMPOUND_PARTS).sort((a, b) => b.length - a.length);

    for (let i = 0; i < keys.length; i++) {
      const left = keys[i];
      if (!low.startsWith(left)) continue;
      let rem = low.slice(left.length);
      // Handle German linking Fugenlaut (-s-, -n-, -en-, -es-)
      let fugen = "";
      if (rem.length >= 4) {
        if (rem.startsWith("s") && COMPOUND_PARTS[rem.slice(1)]) { fugen = "s"; rem = rem.slice(1); }
        else if (rem.startsWith("n") && COMPOUND_PARTS[rem.slice(1)]) { fugen = "n"; rem = rem.slice(1); }
        else if (rem.startsWith("en") && COMPOUND_PARTS[rem.slice(2)]) { fugen = "en"; rem = rem.slice(2); }
      }
      // Match right part (exact or plural -n / -e / -en)
      let rightKey = COMPOUND_PARTS[rem] ? rem : null;
      if (!rightKey && rem.endsWith("n") && COMPOUND_PARTS[rem.slice(0, -1)]) rightKey = rem.slice(0, -1);
      if (!rightKey && rem.endsWith("en") && COMPOUND_PARTS[rem.slice(0, -2)]) rightKey = rem.slice(0, -2);
      if (!rightKey && rem.endsWith("e") && COMPOUND_PARTS[rem.slice(0, -1)]) rightKey = rem.slice(0, -1);

      if (rightKey && rightKey !== left) {
        const leftOrig = bare.slice(0, left.length);
        const rightOrig = bare.slice(left.length + fugen.length);
        const parts = [
          { type: "prefix", de: leftOrig, ar: COMPOUND_PARTS[left] }
        ];
        if (fugen) parts.push({ type: "root", de: `-${fugen}-`, ar: "حرف وصل (Fugenlaut)" });
        parts.push({ type: "suffix", de: rightOrig, ar: `${COMPOUND_PARTS[rightKey]} (يحدّد الأداة!)` });
        return { kind: "compound", parts, coreRoot: rightKey };
      }
    }
    return null;
  }

  function analyzeWortbildung(rawWordDe) {
    const bare = stripToBareWord(rawWordDe);
    if (!bare || bare.length < 4) return null;

    // 1. Try Compound Split first (e.g., Fensterbank, Morgenkaffee, Armbanduhr)
    const comp = trySplitCompound(bare);
    if (comp) {
      return {
        bare,
        kindLabel: "كلمة مركّبة (Kompositum — الجزء الأخير يحدّد الأداة!)",
        parts: comp.parts,
        coreRoot: comp.coreRoot
      };
    }

    // 2. Prefix + Root + Suffix Decomposition
    const low = bare.toLowerCase();
    let startIdx = 0;
    let endIdx = bare.length;
    let foundPrefix = null;
    let foundSuffix = null;

    for (let i = 0; i < PREFIX_RULES.length; i++) {
      const pr = PREFIX_RULES[i];
      if (low.startsWith(pr.p) && low.length - pr.p.length >= 4) {
        // Avoid false positive prefix on words like "arbeiten" or "ersten"
        if (pr.p === "er" && (low.startsWith("erst") || low.startsWith("erde"))) continue;
        if (pr.p === "be" && low.startsWith("bett")) continue;
        if (pr.p === "an" && low.startsWith("ander")) continue;
        if (pr.p === "in" && low.startsWith("inner")) continue;
        foundPrefix = pr;
        startIdx = pr.p.length;
        break;
      }
    }

    const afterPrefLow = low.slice(startIdx);
    for (let i = 0; i < SUFFIX_RULES.length; i++) {
      const sr = SUFFIX_RULES[i];
      if (afterPrefLow.endsWith(sr.s) && afterPrefLow.length - sr.s.length >= 3) {
        foundSuffix = sr;
        endIdx = bare.length - sr.s.length;
        break;
      }
    }

    // Strip verb/participle ending (-en / -t / -et) cleanly for root extraction
    const rootRaw = bare.slice(startIdx, endIdx);
    const rootClean = rootRaw.toLowerCase().replace(/(en|et|t|n)$/, "");
    const rootHint = COMPOUND_PARTS[rootRaw.toLowerCase()] || COMPOUND_PARTS[rootClean] || "الجذر الأساسي للكلمة";

    if (!foundPrefix && !foundSuffix) {
      return {
        bare,
        kindLabel: "جذر أصيل (Stammwort)",
        parts: [{ type: "root", de: bare, ar: rootHint }],
        coreRoot: rootClean.length >= 4 ? rootClean : bare.toLowerCase()
      };
    }

    const parts = [];
    if (foundPrefix) parts.push({ type: "prefix", de: bare.slice(0, startIdx) + "-", ar: foundPrefix.ar });
    if (rootRaw) parts.push({ type: "root", de: rootRaw, ar: rootHint });
    if (foundSuffix) parts.push({ type: "suffix", de: "-" + bare.slice(endIdx), ar: foundSuffix.ar });

    return {
      bare,
      kindLabel: foundPrefix && foundSuffix ? "بادئة + جذر + لاحقة" : (foundPrefix ? "بادئة + جذر" : "جذر + لاحقة"),
      parts,
      coreRoot: rootClean.length >= 4 ? rootClean : rootRaw.toLowerCase()
    };
  }

  // O(1) Cached Word-Family Flat Dictionary (Built once per library change!)
  let _wfCacheSig = "";
  let _wfEntries = null;

  function ensureWordFamilyEntries() {
    const stories = window.LBStorage.getAllStories();
    const sig = stories.map((s) => s.id).join("|");
    if (_wfEntries && _wfCacheSig === sig) return _wfEntries;
    const map = new Map();
    stories.forEach((story) => {
      (story.vocab || []).forEach((v) => {
        const wBare = stripToBareWord(v.wordDe);
        const wLow = wBare.toLowerCase();
        if (wLow.length >= 4 && !map.has(wLow)) {
          map.set(wLow, { low: wLow, word: v.wordDe, storyId: story.id, storyTitleDe: story.titleDe, meaningAr: v.meaningAr });
        }
      });
      Object.entries(story.secondaryVocab || {}).forEach(([k, ar]) => {
        const kLow = k.toLowerCase();
        if (kLow.length >= 4 && !map.has(kLow)) {
          map.set(kLow, { low: kLow, word: k, storyId: story.id, storyTitleDe: story.titleDe, meaningAr: ar });
        }
      });
    });
    _wfCacheSig = sig;
    _wfEntries = Array.from(map.values());
    return _wfEntries;
  }

  function findWordFamilySiblings(bareWord, coreRoot) {
    if (!coreRoot || coreRoot.length < 4) return [];
    const bareLow = bareWord.toLowerCase();
    const stem = coreRoot.toLowerCase();
    const entries = ensureWordFamilyEntries();
    const out = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.low !== bareLow && e.low.includes(stem)) {
        out.push(e);
        if (out.length >= 6) break;
      }
    }
    return out;
  }

  function renderWortbildungCardHtml(rawWordDe) {
    const info = analyzeWortbildung(rawWordDe);
    if (!info) return "";
    const siblings = findWordFamilySiblings(info.bare, info.coreRoot);
    // Show card whenever word has >= 2 morphological parts OR has word-family siblings in user's library!
    if (info.parts.length < 2 && siblings.length === 0) return "";

    const tilesHtml = info.parts.map((p) => `
      <div class="morph-tile ${p.type}">
        <span class="m-de">${esc(p.de)}</span>
        <span class="m-ar">${esc(p.ar)}</span>
      </div>
    `).join("");

    const famHtml = siblings.length ? `
      <div style="margin-top:8px; padding-top:7px; border-top:1px dashed var(--border-subtle);">
        <div style="font-size:11px; font-weight:800; color:var(--syntax-accent);">🌿 عائلة الجذر (<span class="ltr-isolate">${esc(info.coreRoot)}</span>) في قصصك:</div>
        <div class="word-family-chips">
          ${siblings.map((s) => `<button type="button" class="word-family-chip" data-wf-story="${esc(s.storyId)}" title="${esc(s.meaningAr)} — ${esc(s.storyTitleDe)}">${esc(s.word)} <span style="opacity:.65; font-family:var(--font-ar);">(${esc(s.meaningAr)})</span></button>`).join("")}
        </div>
      </div>
    ` : "";

    return `
      <div class="wortbildung-box" id="wortbildungBox">
        <button type="button" class="wortbildung-toggle" id="wortbildungToggleBtn">
          <span>🧩 تفكيك الكلمة وعائلة الجذر (${esc(info.kindLabel)})</span>
          <span style="font-size:11px;">▾</span>
        </button>
        <div class="wortbildung-body">
          <div class="morph-parts-row">${tilesHtml}</div>
          ${famHtml}
        </div>
      </div>
    `;
  }

  function wireWortbildungCard(popupEl) {
    if (!popupEl) return;
    const box = popupEl.querySelector("#wortbildungBox");
    const btn = popupEl.querySelector("#wortbildungToggleBtn");
    if (box && btn) {
      btn.addEventListener("click", () => box.classList.toggle("open"));
    }
    popupEl.querySelectorAll("[data-wf-story]").forEach((ch) => {
      ch.addEventListener("click", () => {
        if (window.LBReader) window.LBReader.closeVocabPopup(true);
        window.LBApp.openStoryById(ch.dataset.wfStory);
      });
    });
  }

  /* =========================================================
     2. GUIDED 20-MIN AUTOPILOT SESSION (4-Phase Automated Flow)
     ========================================================= */
  let apActive = false;
  let apTotalMin = 20;
  let apPhaseIdx = 0; // 0..3
  let apPhases = [];
  let apPhaseEndTs = 0;
  let apTimer = null;
  let apStoryId = null;

  function buildAutopilotPhases(totalMin) {
    // Proportional 4-phase breakdown: ~10% Warmup, ~30% Immersion, ~35% Interactive, ~25% Output
    const p1 = Math.max(2, Math.round(totalMin * 0.1));
    const p2 = Math.max(4, Math.round(totalMin * 0.3));
    const p3 = Math.max(5, Math.round(totalMin * 0.35));
    const p4 = Math.max(3, totalMin - p1 - p2 - p3);
    return [
      { idx: 0, min: p1, icon: "🛡️", title: "1/4 الإحماء وإنقاذ الذاكرة",    hint: "أنقذ الكلمات القريبة من النسيان أو العب جولة تنشيط" },
      { idx: 1, min: p2, icon: "🎧", title: "2/4 الغمر السمعي البصري",      hint: "استمع للقصة في الوضع البسيط لفهم الصورة العامة" },
      { idx: 2, min: p3, icon: "🧠", title: "3/4 القراءة التفاعلية والتمارين", hint: "خمّن الكلمات الأساسية وحلّ التمارين المتسلسلة" },
      { idx: 3, min: p4, icon: "🔄", title: "4/4 الإنتاج النشط والتثبيت",    hint: "جرّب الاسترجاع العكسي أو الإملاء ثم احفظ الجلسة" }
    ];
  }

  function fmtMMSS(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  }

  function renderAutopilotBar() {
    const bar = document.getElementById("autopilotBar");
    if (!bar) return;
    bar.classList.toggle("open", apActive);
    if (!apActive) return;

    const ph = apPhases[apPhaseIdx];
    const leftSec = Math.max(0, Math.ceil((apPhaseEndTs - Date.now()) / 1000));
    const dotsHtml = apPhases.map((_, i) =>
      `<div class="ap-step-seg ${i < apPhaseIdx ? "done" : (i === apPhaseIdx ? "active" : "")}"></div>`
    ).join("");

    bar.innerHTML = `
      <div class="autopilot-row">
        <div class="autopilot-phase-title">
          <span>${ph.icon}</span>
          <span>${esc(ph.title)}</span>
          <span class="autopilot-clock ltr-isolate" id="apPhaseClock">${fmtMMSS(leftSec)}</span>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <button type="button" class="btn btn-primary btn-sm" id="apNextPhaseBtn" style="padding:4px 10px; font-size:11.8px;">
            ${apPhaseIdx < 3 ? "المرحلة التالية ←" : "✓ إنهاء وحفظ الجلسة"}
          </button>
          <button type="button" class="icon-btn" id="apStopBtn" title="إيقاف الجلسة الموجّهة" style="width:28px;height:28px;font-size:12px;">✕</button>
        </div>
      </div>
      <div style="font-size:11.3px; color:var(--text-secondary);">${esc(ph.hint)}</div>
      <div class="autopilot-steps-dots">${dotsHtml}</div>
    `;

    bar.querySelector("#apNextPhaseBtn").addEventListener("click", advanceAutopilotPhase);
    bar.querySelector("#apStopBtn").addEventListener("click", () => stopAutopilot(false));
  }

  function launchCurrentAutopilotPhase() {
    const ph = apPhases[apPhaseIdx];
    apPhaseEndTs = Date.now() + ph.min * 60 * 1000;
    renderAutopilotBar();
    if (window.LBSfx) window.LBSfx.vibrate(16);

    if (apPhaseIdx === 0) {
      // Phase 1: Warmup (Launch Built-in Anki Studio if due words exist, else Weakness Blitz!)
      const due = window.LBStorage.getDueMemoryWords();
      if (due.due.length > 0 && window.LBVault && window.LBVault.openBuiltInAnkiDeck) {
        window.LBVault.openBuiltInAnkiDeck("smart_due");
      } else if (window.LBLabs) {
        window.LBLabs.startWeaknessBlitz();
      }
      window.LBApp.showToast(`🚀 بدأت الجلسة الموجّهة (${apTotalMin} د) — المرحلة 1: الإحماء`);
    } else if (apPhaseIdx === 1) {
      // Phase 2: Close warmup modals / Anki Studio -> Open target story in Simple Mode + Start German Audio!
      if (window.LBAnkiStudio && window.LBAnkiStudio.isStudyActive()) window.LBAnkiStudio.exitStudySession(true);
      if (window.LBLabs) window.LBLabs.closeWeaknessBlitz(true);

      const rec = window.LBStorage.getSmartNextLesson(null);
      apStoryId = rec && rec.story ? rec.story.id : (window.LBStorage.getAllStories()[0]?.id || null);
      if (apStoryId) {
        window.LBApp.openStoryById(apStoryId);
        setTimeout(() => {
          if (window.LBReader && window.LBReader.toggleSimpleMode) window.LBReader.toggleSimpleMode(true);
          if (window.LBAudioReader) window.LBAudioReader.openDock(true);
        }, 160);
      }
      window.LBApp.showToast("🎧 المرحلة 2: استمع للقصة في الوضع البسيط لفهم الجو العام");
    } else if (apPhaseIdx === 2) {
      // Phase 3: Turn OFF Simple Mode -> Full Interactive Reading + Exercises!
      if (window.LBAudioReader) window.LBAudioReader.stopPlayback(false);
      if (apStoryId && (!window.LBReader.getCurrentStory() || window.LBReader.getCurrentStory().id !== apStoryId)) {
        window.LBApp.openStoryById(apStoryId);
      }
      if (window.LBReader && window.LBReader.toggleSimpleMode) window.LBReader.toggleSimpleMode(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
      window.LBApp.showToast("🧠 المرحلة 3: خمّن الكلمات الأساسية وأنهِ التمارين المتسلسلة");
    } else if (apPhaseIdx === 3) {
      // Phase 4: Active Production -> Open Back-Translation (or Dictation if free text)!
      const st = window.LBReader.getCurrentStory();
      const hasAr = st && ((Array.isArray(st.sentences) && st.sentences.some((p) => (p || []).some((s) => s.ar))) || (st.paragraphTranslationsAr && st.paragraphTranslationsAr.length));
      if (hasAr && window.LBScience) {
        window.LBScience.openBackTransModal();
      } else if (window.LBLabs) {
        window.LBLabs.openDictationLab();
      }
      window.LBApp.showToast("🔄 المرحلة 4: الإنتاج النشط لتثبيت القواعد والمفردات");
    }
  }

  function advanceAutopilotPhase() {
    if (!apActive) return;
    if (apPhaseIdx < 3) {
      apPhaseIdx++;
      launchCurrentAutopilotPhase();
    } else {
      // Finished all 4 phases!
      stopAutopilot(true);
    }
  }

  function startAutopilotSession(minutes = 20) {
    apTotalMin = Number(minutes) || 20;
    apPhases = buildAutopilotPhases(apTotalMin);
    apPhaseIdx = 0;
    apActive = true;

    if (apTimer) clearInterval(apTimer);
    apTimer = setInterval(() => {
      if (!apActive) return;
      const left = Math.max(0, Math.ceil((apPhaseEndTs - Date.now()) / 1000));
      const clk = document.getElementById("apPhaseClock");
      if (clk) clk.textContent = fmtMMSS(left);
      if (left === 0 && !apPhases[apPhaseIdx]._notified) {
        apPhases[apPhaseIdx]._notified = true;
        if (window.LBSfx) window.LBSfx.playCorrect();
        window.LBApp.showToast(`⏰ انتهى وقت ${apPhases[apPhaseIdx].title} — اضغط «المرحلة التالية ←» متى شئت!`);
      }
    }, 500);

    closeAutopilotModal(false);
    launchCurrentAutopilotPhase();
  }

  function stopAutopilot(completed = false) {
    if (apTimer) { clearInterval(apTimer); apTimer = null; }
    const wasMin = apTotalMin;
    apActive = false;
    renderAutopilotBar();
    if (window.LBReader && window.LBReader.toggleSimpleMode && window.LBStorage.getState().settings.simpleMode) {
      window.LBReader.toggleSimpleMode(false);
    }
    if (completed) {
      window.LBStorage.recordAutopilotCompleted(wasMin);
      if (window.LBInsights && window.LBInsights.saveCurrentSession) {
        window.LBInsights.saveCurrentSession(`جلسة موجّهة مكتملة (Autopilot ${wasMin} د)`);
      }
      if (window.LBSfx) window.LBSfx.playCelebrate();
      window.LBApp.showToast(`🏆 أبدعت! أنهيت الجلسة الموجّهة (${wasMin} د) وحُفظت في سجل الجلسات!`);
    } else {
      window.LBApp.showToast("تم إيقاف الجلسة الموجّهة.");
    }
  }

  function openAutopilotModal() {
    if (apActive) {
      window.LBApp.showToast("الجلسة الموجّهة تعمل بالفعل في الشريط العلوي!");
      return;
    }
    const modal = document.getElementById("autopilotModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("autopilotModal");
    }
  }

  function closeAutopilotModal(fromHistory = false) {
    const modal = document.getElementById("autopilotModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) window.LBHistory.popOverlay("autopilotModal");
  }

  /* =========================================================
     3. 2-MINUTE MICRO-DRILLS (GENDER SPRINT + PREPOSITION SPRINT)
     ========================================================= */
  const CORE_GENDER_BANK = [
    { noun: "Hinweis", g: "m", ar: "الدليل / التلميح" },
    { noun: "Zufall", g: "m", ar: "الصدفة" },
    { noun: "Schlüssel", g: "m", ar: "المفتاح" },
    { noun: "Bildschirm", g: "m", ar: "الشاشة" },
    { noun: "Schreibtisch", g: "m", ar: "المكتب" },
    { noun: "Regenschirm", g: "m", ar: "مظلة المطر" },
    { noun: "Moment", g: "m", ar: "اللحظة" },
    { noun: "Beruf", g: "m", ar: "المهنة" },
    { noun: "Grund", g: "m", ar: "السبب" },
    { noun: "Besitzer", g: "m", ar: "المالك" },
    { noun: "Gewohnheit", g: "f", ar: "العادة (-heit)" },
    { noun: "Prüfung", g: "f", ar: "الامتحان (-ung)" },
    { noun: "Nachricht", g: "f", ar: "الرسالة" },
    { noun: "Verspätung", g: "f", ar: "التأخير (-ung)" },
    { noun: "Dunkelheit", g: "f", ar: "الظلام (-heit)" },
    { noun: "Fensterbank", g: "f", ar: "حافة النافذة" },
    { noun: "Bäckerei", g: "f", ar: "المخبز (-ei)" },
    { noun: "Unruhe", g: "f", ar: "القلق / الاضطراب" },
    { noun: "Armbanduhr", g: "f", ar: "ساعة اليد" },
    { noun: "Wohnung", g: "f", ar: "الشقة (-ung)" },
    { noun: "Gehirn", g: "n", ar: "الدماغ" },
    { noun: "Geräusch", g: "n", ar: "الصوت / الضوضاء" },
    { noun: "Handtuch", g: "n", ar: "المنشفة" },
    { noun: "Notizbuch", g: "n", ar: "دفتر الملاحظات" },
    { noun: "Wochenende", g: "n", ar: "عطلة نهاية الأسبوع" },
    { noun: "Krankenhaus", g: "n", ar: "المستشفى" },
    { noun: "Schloss", g: "n", ar: "القفل / القصر" },
    { noun: "Wohnzimmer", g: "n", ar: "غرفة المعيشة" },
    { noun: "Büro", g: "n", ar: "المكتب" },
    { noun: "Café", g: "n", ar: "المقهى" }
  ];

  const CORE_PREP_BANK = [
    { prompt: "Anna bedankt sich herzlich ____ Lukas.", opts: ["bei", "mit", "an"], ans: "bei", ar: "يشكر شخصاً (bei + Dat.)" },
    { prompt: "Sie bedankt sich ____ seine Hilfe.", opts: ["für", "über", "auf"], ans: "für", ar: "يشكر على شيء (für + Akk.)" },
    { prompt: "Mira kann sich nicht ____ ihren Kaffee konzentrieren.", opts: ["auf", "in", "mit"], ans: "auf", ar: "يركّز على (auf + Akk.)" },
    { prompt: "Manchmal muss man kurz ____ die Zeit verzichten.", opts: ["auf", "von", "über"], ans: "auf", ar: "يستغني عن (auf + Akk.)" },
    { prompt: "Sie vergleicht sich immer ____ anderen.", opts: ["mit", "zu", "bei"], ans: "mit", ar: "يقارن بـ (mit + Dat.)" },
    { prompt: "Sie denkt ____ ihre eigene Gewohnheit nach.", opts: ["über", "auf", "an"], ans: "über", ar: "يتأمل / يفكر بعمق في (über + Akk.)" },
    { prompt: "Verbinde den Namen ____ einem kleinen Bild!", opts: ["mit", "an", "für"], ans: "mit", ar: "يربط شيئاً بـ (mit + Dat.)" },
    { prompt: "Lukas lernt jeden Abend ____ eine Prüfung.", opts: ["für", "bei", "aus"], ans: "für", ar: "يذاكر من أجل (für + Akk.)" },
    { prompt: "Wir denken oft ____ uns selbst.", opts: ["an", "auf", "mit"], ans: "an", ar: "يفكر في (denken an + Akk.)" },
    { prompt: "Ich warte schon zehn Minuten ____ den Zug.", opts: ["auf", "für", "über"], ans: "auf", ar: "ينتظر (warten auf + Akk.)" },
    { prompt: "Er interessiert sich sehr ____ Psychologie.", opts: ["für", "an", "über"], ans: "für", ar: "يهتم بـ (für + Akk.)" },
    { prompt: "Ich freue mich ____ das Wochenende!", opts: ["auf", "mit", "bei"], ans: "auf", ar: "يتطلع بشوق لمستقبل (auf + Akk.)" },
    { prompt: "Alle nehmen heute ____ dem Kurs teil.", opts: ["an", "in", "auf"], ans: "an", ar: "يشارك في (teilnehmen an + Dat.)" },
    { prompt: "Wir sprechen gerade ____ das neue Buch.", opts: ["über", "auf", "bei"], ans: "über", ar: "يتحدث عن (über + Akk.)" },
    { prompt: "Ich träume ____ einer Reise nach München.", opts: ["von", "über", "mit"], ans: "von", ar: "يحلم بـ (träumen von + Dat.)" }
  ];

  let sprintMode = "gender"; // "gender" | "preps"
  let sprintActive = false;
  let sprintDeck = [];
  let sprintIdx = 0;
  let sprintScore = 0;
  let sprintCombo = 0;
  let sprintMaxCombo = 0;
  let sprintWrong = 0;
  let sprintEndTs = 0;
  let sprintTimer = null;
  let sprintItemShownAt = 0;
  let sprintReactionSum = 0;
  let sprintReactionCnt = 0;

  function buildGenderDeck() {
    const map = new Map();
    CORE_GENDER_BANK.forEach((x) => map.set(x.noun.toLowerCase(), x));

    // Also pull all gendered nouns from user's own stories!
    window.LBStorage.getAllStories().forEach((story) => {
      (story.vocab || []).forEach((v) => {
        const m = String(v.wordDe || "").match(/^(der|die|das)\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]+)/);
        if (m) {
          const g = m[1].toLowerCase() === "der" ? "m" : (m[1].toLowerCase() === "die" ? "f" : "n");
          const noun = m[2];
          if (!map.has(noun.toLowerCase())) {
            map.set(noun.toLowerCase(), { noun, g, ar: v.meaningAr });
          }
        }
      });
    });
    return shuffle(Array.from(map.values()));
  }

  function stopSprintTimer() {
    if (sprintTimer) { clearInterval(sprintTimer); sprintTimer = null; }
  }

  function renderSprintStartScreen() {
    const body = document.getElementById("sprintModalBody");
    if (!body) return;
    const recs = (window.LBStorage.getState().drillRecords) || { genderBest: 0, prepBest: 0 };

    body.innerHTML = `
      <p style="margin:0 0 12px; font-size:13.2px; color:var(--text-secondary);">
        جولات سريعة مدتها <strong>دقيقتان فقط (120 ثانية)</strong> لتدريب رد الفعل اللغوي التلقائي وتحطيم أرقامك القياسية!
      </p>

      <div class="pdf-mode-grid" style="margin-bottom:14px;">
        <button type="button" class="pdf-mode-card ${sprintMode === "gender" ? "active" : ""}" data-sp-mode="gender">
          <strong>🎨 سباق الأجناس (der / die / das)</strong>
          <span>تحدّي سرعة تحديد جنس الأسماء الألمانية بالألوان.<br/>🏆 رقمك القياسي: <b class="ltr-isolate num-tab">${recs.genderBest || 0}</b> نقطة</span>
        </button>
        <button type="button" class="pdf-mode-card ${sprintMode === "preps" ? "active" : ""}" data-sp-mode="preps">
          <strong>🔗 سباق حروف الجر (Präpositionen)</strong>
          <span>إكمال الأفعال وحروف الجر الثابتة في ثوانٍ.<br/>🏆 رقمك القياسي: <b class="ltr-isolate num-tab">${recs.prepBest || 0}</b> نقطة</span>
        </button>
      </div>

      <button type="button" class="btn btn-primary" id="sprintLaunchBtn" style="width:100%; padding:12px;">⚡ ابدأ سباق الدقيقتين الآن!</button>
    `;

    body.querySelectorAll("[data-sp-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        sprintMode = btn.dataset.spMode;
        renderSprintStartScreen();
      });
    });
    body.querySelector("#sprintLaunchBtn").addEventListener("click", startSprintRun);
  }

  function startSprintRun() {
    sprintActive = true;
    sprintScore = 0;
    sprintCombo = 0;
    sprintMaxCombo = 0;
    sprintWrong = 0;
    sprintReactionSum = 0;
    sprintReactionCnt = 0;
    sprintIdx = 0;
    sprintDeck = sprintMode === "gender" ? buildGenderDeck() : shuffle(CORE_PREP_BANK);
    sprintEndTs = Date.now() + 120 * 1000;

    stopSprintTimer();
    sprintTimer = setInterval(() => {
      if (!sprintActive) return;
      const left = Math.max(0, Math.ceil((sprintEndTs - Date.now()) / 1000));
      const clk = document.getElementById("sprintClockVal");
      if (clk) clk.textContent = fmtMMSS(left);
      if (left <= 0) finishSprintRun();
    }, 300);

    renderSprintItem();
  }

  function renderSprintItem() {
    const body = document.getElementById("sprintModalBody");
    if (!body || !sprintActive) return;

    if (sprintIdx >= sprintDeck.length) {
      sprintDeck = sprintMode === "gender" ? buildGenderDeck() : shuffle(CORE_PREP_BANK);
      sprintIdx = 0;
    }

    const item = sprintDeck[sprintIdx];
    const leftSec = Math.max(0, Math.ceil((sprintEndTs - Date.now()) / 1000));
    sprintItemShownAt = performance.now();

    const statsBar = `
      <div class="sprint-stats-strip">
        <div class="sprint-stat-box"><small>الوقت المتبقي</small><strong class="ltr-isolate" id="sprintClockVal" style="color:var(--warning);">${fmtMMSS(leftSec)}</strong></div>
        <div class="sprint-stat-box"><small>النقاط</small><strong class="ltr-isolate" style="color:var(--success);">${sprintScore}</strong></div>
        <div class="sprint-stat-box"><small>السلسلة</small><strong class="ltr-isolate" style="color:var(--accent);">🔥 ${sprintCombo}</strong></div>
      </div>
    `;

    if (sprintMode === "gender") {
      body.innerHTML = `
        ${statsBar}
        <div class="sprint-arena-word">
          <div>${esc(item.noun)}</div>
          <div class="sprint-arena-sub">${esc(item.ar)}</div>
        </div>
        <div class="sprint-gender-grid">
          <button type="button" class="sprint-g-btn g-m" data-g-pick="m"><span>der</span><small>مذكر</small></button>
          <button type="button" class="sprint-g-btn g-f" data-g-pick="f"><span>die</span><small>مؤنث</small></button>
          <button type="button" class="sprint-g-btn g-n" data-g-pick="n"><span>das</span><small>محايد</small></button>
        </div>
      `;

      body.querySelectorAll("[data-g-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = btn.dataset.gPick;
          const ok = picked === item.g;
          const rt = Math.round(performance.now() - sprintItemShownAt);
          body.querySelectorAll("[data-g-pick]").forEach((b) => (b.disabled = true));

          if (ok) {
            btn.classList.add("flash-ok");
            sprintScore++;
            sprintCombo++;
            if (sprintCombo > sprintMaxCombo) sprintMaxCombo = sprintCombo;
            sprintReactionSum += rt;
            sprintReactionCnt++;
            if (window.LBSfx) window.LBSfx.playCorrect();
          } else {
            btn.classList.add("flash-err");
            const rightBtn = body.querySelector(`[data-g-pick="${item.g}"]`);
            if (rightBtn) rightBtn.classList.add("flash-ok");
            sprintCombo = 0;
            sprintWrong++;
            if (window.LBSfx) window.LBSfx.playWrong();
          }
          setTimeout(() => { sprintIdx++; renderSprintItem(); }, ok ? 240 : 620);
        });
      });
    } else {
      const opts = shuffle(item.opts);
      body.innerHTML = `
        ${statsBar}
        <div class="sprint-arena-word" style="font-size:clamp(18px, 4.5vw, 22px); line-height:1.6;">
          <div>${esc(item.prompt)}</div>
          <div class="sprint-arena-sub">${esc(item.ar)}</div>
        </div>
        <div class="sprint-gender-grid">
          ${opts.map((o) => `<button type="button" class="sprint-g-btn" style="background:var(--bg-elevated); color:var(--text-primary); font-size:18px;" data-p-pick="${esc(o)}">${esc(o)}</button>`).join("")}
        </div>
      `;

      body.querySelectorAll("[data-p-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ok = btn.dataset.pPick === item.ans;
          const rt = Math.round(performance.now() - sprintItemShownAt);
          body.querySelectorAll("[data-p-pick]").forEach((b) => (b.disabled = true));

          if (ok) {
            btn.classList.add("flash-ok");
            sprintScore++;
            sprintCombo++;
            if (sprintCombo > sprintMaxCombo) sprintMaxCombo = sprintCombo;
            sprintReactionSum += rt;
            sprintReactionCnt++;
            if (window.LBSfx) window.LBSfx.playCorrect();
          } else {
            btn.classList.add("flash-err");
            const rightBtn = Array.from(body.querySelectorAll("[data-p-pick]")).find((b) => b.dataset.pPick === item.ans);
            if (rightBtn) rightBtn.classList.add("flash-ok");
            sprintCombo = 0;
            sprintWrong++;
            if (window.LBSfx) window.LBSfx.playWrong();
          }
          setTimeout(() => { sprintIdx++; renderSprintItem(); }, ok ? 260 : 680);
        });
      });
    }
  }

  function finishSprintRun() {
    sprintActive = false;
    stopSprintTimer();
    const avgMs = sprintReactionCnt ? Math.round(sprintReactionSum / sprintReactionCnt) : 0;
    const avgSec = avgMs ? (avgMs / 1000).toFixed(2) : "—";
    const { isNewRecord, records } = window.LBStorage.recordDrillResult(sprintMode, sprintScore, avgMs);
    if (window.LBSfx) window.LBSfx.playCelebrate();

    const body = document.getElementById("sprintModalBody");
    if (!body) return;
    const best = sprintMode === "gender" ? records.genderBest : records.prepBest;

    body.innerHTML = `
      <div class="quiz-complete-card">
        <h4>${isNewRecord ? "🏆 رقم قياسي جديد!" : "⚡ انتهى سباق الدقيقتين!"}</h4>
        <p>
          الإجابات الصحيحة: <strong class="ltr-isolate num-tab">${sprintScore}</strong> • الأخطاء: <strong class="ltr-isolate num-tab">${sprintWrong}</strong><br/>
          أطول سلسلة: <strong>🔥 ${sprintMaxCombo}</strong> • متوسط سرعة الاستجابة: <strong class="ltr-isolate num-tab">${avgSec} ث</strong><br/>
          أفضل رقم قياسي: <strong class="ltr-isolate num-tab">${best}</strong> نقطة
        </p>
        <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="sprintReplayBtn">🔁 جولة جديدة</button>
          <button type="button" class="btn btn-secondary btn-sm" id="sprintBackMenuBtn">تغيير نوع السباق</button>
        </div>
      </div>
    `;
    body.querySelector("#sprintReplayBtn").addEventListener("click", startSprintRun);
    body.querySelector("#sprintBackMenuBtn").addEventListener("click", renderSprintStartScreen);
  }

  function openSprintModal(initialMode) {
    if (initialMode) sprintMode = initialMode;
    sprintActive = false;
    stopSprintTimer();
    renderSprintStartScreen();
    const modal = document.getElementById("sprintModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) window.LBHistory.pushOverlay("sprintModal");
    }
  }

  function closeSprintModal(fromHistory = false) {
    sprintActive = false;
    stopSprintTimer();
    const modal = document.getElementById("sprintModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) window.LBHistory.popOverlay("sprintModal");
    if (window.LBScience) window.LBScience.renderHomeScienceBlocks();
  }

  /* =========================================================
     4. STRUCTURED LEARNING TRACKS (A2 -> B1 -> B2 Curriculum)
     ========================================================= */
  const TRACK_DEFS = [
    {
      id: "track_a2",
      icon: "🌱",
      titleAr: "المسار 1: تأسيس وسلاسة A2",
      descAr: "كسر رهبة القراءة والجمل اليومية الواضحة",
      match: (s) => /^(A1|A1\+|A2$)/i.test(String(s.level || "").trim()) && !/A2\+/i.test(String(s.level || ""))
    },
    {
      id: "track_b1",
      icon: "🌉",
      titleAr: "المسار 2: جسر العبور A2+ → B1",
      descAr: "الروابط المركّبة والأفعال بحروف الجر",
      match: (s) => /(A2\+|B1$)/i.test(String(s.level || "").trim()) && !/B1\+/i.test(String(s.level || ""))
    },
    {
      id: "track_b2",
      icon: "🏔️",
      titleAr: "المسار 3: الانطلاق إلى B1+ → B2",
      descAr: "النصوص التحليلية والمقالات الفكرية المتقدمة",
      match: (s) => /(B1\+|B2)/i.test(String(s.level || "").trim())
    },
    {
      id: "track_free",
      icon: "📝",
      titleAr: "المسار الحر: مقالاتك الخارجية",
      descAr: "النصوص الألمانية الحرة التي استوردتها بنفسك",
      match: (s) => s.isFreeText || /Free/i.test(String(s.level || ""))
    },
    {
      id: "track_other",
      icon: "✨",
      titleAr: "مسار متقدم / نصوص إضافية",
      descAr: "نصوص بمستويات متقدمة (C1+) أو تصنيفات خاصة",
      match: () => true,
      hideWhenEmpty: true
    }
  ];

  function buildTracksHtml(allStories, currentId) {
    const assigned = new Set();
    return TRACK_DEFS.map((tr) => {
      const list = allStories.filter((s) => {
        if (assigned.has(s.id)) return false;
        if (tr.match(s)) { assigned.add(s.id); return true; }
        return false;
      });

      if (tr.hideWhenEmpty && list.length === 0) return "";
      const doneCnt = list.filter((s) => window.LBStorage.isStoryCompleted(s.id)).length;
      const pct = list.length ? Math.round((doneCnt / list.length) * 100) : 0;
      const nextUnfinished = list.find((s) => !window.LBStorage.isStoryCompleted(s.id));

      const chHtml = list.length
        ? list.map((st, idx) => {
            const perf = window.LBStorage.getStoryPerformance(st);
            return `
              <button type="button" class="track-chapter-btn ${perf.status} ${st.id === currentId ? "current" : ""}" data-shelf-story="${esc(st.id)}">
                <span class="track-ch-num">${perf.isDone ? "✓" : `فصل ${idx + 1}`}</span>
                <span style="flex:1; min-width:0;">
                  <span class="shelf-story-de" style="display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(st.titleDe)}</span>
                  <span style="display:block; font-size:11px; color:var(--text-secondary);">${esc(st.titleAr)}</span>
                </span>
                <span class="ltr-isolate num-tab" style="font-size:11px; font-weight:700; color:${perf.isDone ? "var(--success)" : "var(--text-muted)"};">${perf.overallPct}%</span>
              </button>
            `;
          }).join("")
        : `<div class="shelf-empty-note" style="padding:6px 0 0;">مسار جاهز — أضف نصوصاً بهذا المستوى لتظهر كفصول مرتّبة</div>`;

      return `
        <div class="track-card ${list.length && doneCnt === list.length ? "track-done" : ""}">
          <div class="track-head">
            <div>
              <div class="track-title">${tr.icon} ${esc(tr.titleAr)}</div>
              <div class="track-sub">${esc(tr.descAr)}</div>
            </div>
            <span class="shelf-count-pill ${list.length ? "has-items" : ""} ltr-isolate">${doneCnt}/${list.length}</span>
          </div>
          <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${pct}%; ${pct === 100 ? "background:var(--success);" : ""}"></div></div>
          ${nextUnfinished ? `<button type="button" class="shelf-filter-link" data-shelf-story="${esc(nextUnfinished.id)}" style="margin-top:8px;">▶ أكمل المسار (${esc(nextUnfinished.titleDe)}) ←</button>` : ""}
          <div class="track-chapters">${chHtml}</div>
        </div>
      `;
    }).join("");
  }

  /* =========================================================
     HOME FLOW STRIP (Autopilot 20m + 2-Min Sprints)
     ========================================================= */
  function renderHomeFlowStrip() {
    const slot = document.getElementById("homeFlowSlot");
    if (!slot) return;
    const recs = (window.LBStorage.getState().drillRecords) || { genderBest: 0, prepBest: 0 };

    slot.innerHTML = `
      <div class="home-flow-row">
        <button type="button" class="autopilot-cta-card" id="homeAutopilotBtn">
          <div style="min-width:0;">
            <div style="font-size:11px; font-weight:800; opacity:.88; margin-bottom:2px;">🚀 التدفق التلقائي (Autopilot)</div>
            <div style="font-size:14.5px; font-weight:800; line-height:1.3;">ابدأ جلسة اليوم الموجّهة (20 د)</div>
            <div style="font-size:11.6px; opacity:.86; margin-top:2px;">إحماء ← غمر سمعي ← قراءة ← إنتاج وحفظ تلقائي</div>
          </div>
          <span style="font-size:20px; font-weight:800;">▶</span>
        </button>

        <button type="button" class="sprint-cta-card" id="homeSprintBtn">
          <div style="min-width:0;">
            <div style="font-size:11px; font-weight:800; color:var(--info); margin-bottom:2px;">⚡ سباق الدقيقتين</div>
            <div style="font-size:14px; font-weight:800; color:var(--text-primary); line-height:1.3;">سباق الأجناس وحروف الجر</div>
            <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">🏆 قياسيك: أجناس <b class="ltr-isolate">${recs.genderBest || 0}</b> • حروف جر <b class="ltr-isolate">${recs.prepBest || 0}</b></div>
          </div>
          <span style="font-size:19px; color:var(--info); font-weight:800;">⚡</span>
        </button>
      </div>
    `;

    slot.querySelector("#homeAutopilotBtn").addEventListener("click", openAutopilotModal);
    slot.querySelector("#homeSprintBtn").addEventListener("click", () => openSprintModal("gender"));
  }

  function init() {
    // Autopilot modal wires
    const apModal = document.getElementById("autopilotModal");
    const closeApBtn = document.getElementById("closeAutopilotModalBtn");
    if (closeApBtn) closeApBtn.addEventListener("click", () => closeAutopilotModal(false));
    if (apModal) apModal.addEventListener("click", (e) => { if (e.target === apModal) closeAutopilotModal(false); });
    document.querySelectorAll("[data-start-ap-min]").forEach((btn) => {
      btn.addEventListener("click", () => startAutopilotSession(Number(btn.dataset.startApMin)));
    });

    // Sprint modal wires
    const spModal = document.getElementById("sprintModal");
    const closeSpBtn = document.getElementById("closeSprintModalBtn");
    if (closeSpBtn) closeSpBtn.addEventListener("click", () => closeSprintModal(false));
    if (spModal) spModal.addEventListener("click", (e) => { if (e.target === spModal) closeSprintModal(false); });
  }

  return {
    init,
    renderHomeFlowStrip,
    analyzeWortbildung,
    renderWortbildungCardHtml,
    wireWortbildungCard,
    openAutopilotModal,
    closeAutopilotModal,
    startAutopilotSession,
    stopAutopilot,
    openSprintModal,
    closeSprintModal,
    buildTracksHtml
  };
})();
