/* LeseBrücke V13.0 Direct AI Tutor Engine (BYOK — Bring Your Own Free Gemini API Key)
   - Security Isolation: API key stored STRICTLY locally in `lesebruecke_ai_key_v1` (NEVER included in JSON backups,
     GitHub Gist Cloud Sync, AI Footprint, or Clean-Share HTML exports!)
   - Feature 1: Instant Micro-Writing Corrector (Structured JSON: Score/10, Corrected DE, Natural B1 Rewrite,
     Color-coded Grammar Mistakes with clear Arabic explanations + German TTS!)
   - Feature 2: Instant "Why is it structured like this?" Grammar Explainer inside Sentence & Word Popups
     (with session-level cache so re-opening the same sentence costs ZERO extra API calls!) */
window.LBAiTutor = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const KEY_STORAGE = "lesebruecke_ai_key_v1" + _NS;
  const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

  const explainCache = new Map(); // cacheKey -> structured result object

  const defaultCfg = () => ({
    apiKey: "",
    model: "gemini-2.5-flash"
  });

  function loadCfg() {
    try {
      const raw = localStorage.getItem(KEY_STORAGE);
      if (!raw) return defaultCfg();
      return Object.assign(defaultCfg(), JSON.parse(raw) || {});
    } catch (e) {
      return defaultCfg();
    }
  }

  let cfg = loadCfg();

  function saveCfg() {
    try { localStorage.setItem(KEY_STORAGE, JSON.stringify(cfg)); } catch (e) {}
    updateAiTutorStatusUI();
  }

  function isConfigured() {
    return !!(cfg.apiKey && cfg.apiKey.trim().length >= 16);
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const VERTEX_EXPRESS_BASE = "https://aiplatform.googleapis.com/v1/publishers/google/models";

  function isVertexExpressKey(key) {
    return /^AQ\./i.test(String(key || "").trim());
  }

  async function discoverAvailableAiStudioModel(key) {
    try {
      const res = await fetch(`${GEMINI_API_BASE}?key=${encodeURIComponent(key)}`);
      if (!res || !res.ok) return null;
      const data = await res.json();
      const models = Array.isArray(data && data.models) ? data.models : [];
      const usable = models
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""));
      const preferred = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-flash-latest"];
      for (const p of preferred) {
        if (usable.includes(p)) return p;
      }
      const anyFlash = usable.find((n) => n.includes("flash") && !n.includes("tts") && !n.includes("image"));
      return anyFlash || usable[0] || null;
    } catch (e) {
      return null;
    }
  }

  async function postGenerateRequest(endpoint, model, systemPrompt, userPrompt, temperature) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 24000);
    try {
      const genCfg = Object.assign(
        { temperature, responseMimeType: "application/json" },
        model.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}
      );
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: genCfg
        })
      });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      if (err && err.name === "AbortError") throw new Error("انتهت مهلة انتظار الخادم — تحقّق من الإنترنت وحاول مجدداً.");
      throw err;
    }
  }

  async function callGeminiJson(systemPrompt, userPrompt, temperature = 0.25) {
    const key = (cfg.apiKey || "").replace(/\s+/g, "").trim();
    if (!key) {
      openTutorConfigModal();
      throw new Error("أضف مفتاح Gemini المجاني أولاً لتفعيل المعلم الذكي.");
    }
    if (!navigator.onLine) {
      throw new Error("📡 المعلم الذكي يتطلب اتصالاً بالإنترنت لحظة الاستخدام.");
    }

    const vertexKey = isVertexExpressKey(key);
    const chosen = cfg.model || "gemini-2.5-flash";
    const candidates = Array.from(new Set(
      vertexKey
        ? [chosen, "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash-001", "gemini-2.0-flash"]
        : [chosen, "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-flash-latest"]
    ));

    let lastStatus = 0;
    let lastDetail = "";

    const tryEndpoint = async (baseUrl, modelName) => {
      const url = `${baseUrl}/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(key)}`;
      const res = await postGenerateRequest(url, modelName, systemPrompt, userPrompt, temperature);
      if (res.ok) return { ok: true, res, modelName };
      let detail = "";
      try { const j = await res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
      lastStatus = res.status;
      lastDetail = detail;
      return { ok: false, status: res.status, detail };
    };

    let success = null;

    if (vertexKey) {
      // Try Vertex AI Express endpoint first (since AQ. keys belong to Vertex AI!)
      for (const m of candidates) {
        try {
          const r = await tryEndpoint(VERTEX_EXPRESS_BASE, m);
          if (r.ok) { success = r; break; }
          if (r.status === 429) throw new Error("تم تجاوز الحد المجاني المؤقت — انتظر دقيقة وحاول مجدداً.");
          if (r.status === 401 || r.status === 403) break;
        } catch (netErr) {
          if (netErr && /الحد المجاني|مهلة/.test(netErr.message)) throw netErr;
          throw new Error("المفتاح الذي يبدأ بـ AQ. هو مفتاح Vertex AI ويمنعه المتصفح أحياناً — أنشئ مفتاحاً مجانياً يبدأ بـ AIza من aistudio.google.com/apikey.");
        }
      }
      if (!success) {
        throw new Error(
          `المفتاح يبدأ بـ AQ. (مفتاح Vertex AI) ولم يقبله الخادم (${lastStatus || "رفض"}). ` +
          `الحل الأسهل والأضمن: أنشئ مفتاحاً مجانياً يبدأ بـ AIza من aistudio.google.com/apikey.`
        );
      }
    } else {
      // Standard Google AI Studio key (starts with AIza...)
      for (const m of candidates) {
        const r = await tryEndpoint(GEMINI_API_BASE, m);
        if (r.ok) { success = r; break; }
        if (r.status === 429) throw new Error("تم تجاوز الحد المجاني المؤقت لـ Gemini — انتظر دقيقة أو اختر نموذج Flash-Lite.");
        if (r.status === 401 || r.status === 403) {
          throw new Error(`المفتاح مرفوض أو مقيّد (${r.status})${r.detail ? ": " + r.detail.slice(0, 90) : ""}`);
        }
        if (r.status === 400 && /API key not valid/i.test(r.detail || "")) {
          throw new Error("مفتاح Gemini غير صحيح — تأكد من نسخه كاملاً (يبدأ بـ AIza...).");
        }
        // On 404 (model not found), seamlessly try the next candidate!
        if (r.status !== 404) break;
      }

      // Dynamic model discovery fallback if all static names returned 404!
      if (!success && lastStatus === 404) {
        const liveModel = await discoverAvailableAiStudioModel(key);
        if (liveModel && !candidates.includes(liveModel)) {
          const r = await tryEndpoint(GEMINI_API_BASE, liveModel);
          if (r.ok) {
            success = r;
            cfg.model = liveModel;
            saveCfg();
          }
        }
      }

      if (!success) {
        throw new Error(`تعذّر الاتصال بـ Gemini (HTTP ${lastStatus || "?"})${lastDetail ? " — " + lastDetail.slice(0, 110) : ""}`);
      }
    }

    const data = await success.res.json();
    const rawParts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const text = rawParts
      .filter((p) => p && !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();
    if (!text) throw new Error("لم يرجع Gemini إجابة نصية صالحة.");

    const cleanJson = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    return JSON.parse(cleanJson);
  }

  /* =========================================================
     1. INSTANT MICRO-WRITING CORRECTOR (Structured JSON + Arabic Coaching)
     ========================================================= */
  async function correctMicroWriting(opts) {
    const userText = String((opts && opts.userText) || "").trim();
    if (!userText) throw new Error("اكتب جملة واحدة بالألمانية على الأقل قبل التصحيح.");

    const story = opts.story || {};
    const targetWords = Array.isArray(opts.targetWords) ? opts.targetWords : [];

    const sysPrompt =
      "You are an expert, encouraging German DaF teacher helping an Arabic-speaking A2+/B1 learner reach B2. " +
      "Analyze the learner's short German writing and return STRICT valid JSON with this exact schema:\n" +
      "{\n" +
      '  "score": number (1 to 10),\n' +
      '  "praiseAr": string (1 short warm Arabic sentence praising what they did well),\n' +
      '  "correctedDe": string (minimal grammatical fix keeping the learner\'s own voice),\n' +
      '  "naturalB1De": string (a smooth, idiomatic B1 German version of the same idea),\n' +
      '  "mistakes": [\n' +
      '    { "wrong": string, "right": string, "ruleAr": string (concise Arabic grammar rule, e.g. Kasus/Verb position/Gender) }\n' +
      "  ],\n" +
      '  "tipAr": string (1 practical next-step Arabic tip)\n' +
      "}\n" +
      "If there are zero mistakes, return an empty mistakes array []. Never output anything outside JSON.";

    const userPrompt =
      `Story context: "${story.titleDe || ""}" (Level: ${story.level || "A2+/B1"}).\n` +
      `Target vocabulary offered: ${targetWords.join(", ") || "none"}.\n` +
      `Learner's German writing:\n"""\n${userText}\n"""`;

    return await callGeminiJson(sysPrompt, userPrompt, 0.25);
  }

  function renderWritingCorrectionHtml(res) {
    const score = Math.max(1, Math.min(10, Number(res.score) || 8));
    const scoreTone = score >= 8 ? "high" : (score >= 6 ? "mid" : "low");
    const mistakes = Array.isArray(res.mistakes) ? res.mistakes : [];

    const mistakesHtml = mistakes.length
      ? `<div class="ai-mistakes-list">
          ${mistakes.map((m) => `
            <div class="ai-mistake-row">
              <div class="ai-mistake-pair ltr-isolate">
                <span class="diff-err">${esc(m.wrong)}</span>
                <span style="color:var(--text-muted); margin:0 5px;">→</span>
                <span class="diff-ok">${esc(m.right)}</span>
              </div>
              <div class="ai-mistake-rule">${esc(m.ruleAr)}</div>
            </div>
          `).join("")}
        </div>`
      : `<div style="padding:9px 12px; border-radius:10px; background:var(--success-soft); border:1px solid var(--success-border); color:var(--success); font-size:12.6px; font-weight:700;">🎉 ممتاز! لم تُرصد أي أخطاء نحوية أو إملائية في كتابتك!</div>`;

    return `
      <div class="ai-tutor-card">
        <div class="ai-tutor-head">
          <div style="font-size:13.8px; font-weight:800; color:var(--info);">🤖 تصحيح المعلم الذكي الفوري</div>
          <span class="stability-pill ${scoreTone} ltr-isolate num-tab">${score} / 10</span>
        </div>

        ${res.praiseAr ? `<p class="ai-tutor-praise">✨ ${esc(res.praiseAr)}</p>` : ""}

        <div class="ai-version-box">
          <div class="ai-version-head">
            <span>✅ التصحيح المباشر لنصّك:</span>
            <button type="button" class="icon-btn" data-ai-speak="${esc(res.correctedDe)}" title="استماع بالألمانية" style="width:28px;height:28px;font-size:13px;">🔊</button>
          </div>
          <div class="ai-version-de ltr-isolate">${esc(res.correctedDe)}</div>
        </div>

        ${res.naturalB1De ? `
          <div class="ai-version-box is-b1">
            <div class="ai-version-head">
              <span>🌟 صياغة ألمانية طبيعية (B1):</span>
              <button type="button" class="icon-btn" data-ai-speak="${esc(res.naturalB1De)}" title="استماع بالألمانية" style="width:28px;height:28px;font-size:13px;">🔊</button>
            </div>
            <div class="ai-version-de ltr-isolate">${esc(res.naturalB1De)}</div>
          </div>
        ` : ""}

        <div style="margin-top:10px;">
          <div style="font-size:12px; font-weight:800; color:var(--text-secondary); margin-bottom:6px;">🔎 تحليل النقاط النحوية (${mistakes.length}):</div>
          ${mistakesHtml}
        </div>

        ${res.tipAr ? `<div class="ai-tutor-tip">💡 <strong>نصيحة للتطوير:</strong> ${esc(res.tipAr)}</div>` : ""}
      </div>
    `;
  }

  /* =========================================================
     2. INSTANT GRAMMAR EXPLAINER ("🤖 لماذا جاءت هكذا؟")
     Works for BOTH Sentences and Individual Words inside their Context!
     ========================================================= */
  async function explainGermanGrammar(opts) {
    const targetText = String((opts && opts.targetText) || "").trim();
    const contextSentence = String((opts && opts.contextSentence) || targetText).trim();
    const kind = (opts && opts.kind) || "sentence"; // "sentence" | "word"
    if (!targetText) throw new Error("لا يوجد نص لشرحه.");

    const cacheKey = `${kind}::${targetText}::${contextSentence}`;
    if (explainCache.has(cacheKey)) return explainCache.get(cacheKey);

    const sysPrompt =
      "You are a master German DaF grammar coach explaining directly in crystal-clear Arabic for an A2+/B1 learner. " +
      "Return STRICT valid JSON with this exact schema:\n" +
      "{\n" +
      '  "ruleNameAr": string (concise name of the grammar phenomenon in Arabic + German term),\n' +
      '  "whyAr": string (2-3 crystal-clear Arabic sentences explaining WHY the case Dativ/Akkusativ/Nominativ, verb position, ending, or prefix takes this exact form here),\n' +
      '  "breakdown": [ { "part": string (German segment), "roleAr": string (short Arabic grammatical role) } ],\n' +
      '  "miniExampleDe": string (1 fresh simple A2+/B1 German example using the exact same rule),\n' +
      '  "miniExampleAr": string (Arabic translation of miniExampleDe)\n' +
      "}\n" +
      "Never output anything outside JSON.";

    const userPrompt = kind === "word"
      ? `Explain why the German word/expression "${targetText}" has this exact grammatical form/case/usage inside this sentence:\n"${contextSentence}"`
      : `Explain the exact German sentence structure, verb position(s), and case(s) (Nominativ/Akkusativ/Dativ) of this sentence:\n"${contextSentence}"`;

    const result = await callGeminiJson(sysPrompt, userPrompt, 0.2);
    explainCache.set(cacheKey, result);
    return result;
  }

  function renderGrammarExplainHtml(res) {
    const parts = Array.isArray(res.breakdown) ? res.breakdown : [];
    const chunksHtml = parts.length
      ? `<div class="syntax-chunks" style="margin:8px 0;">
          ${parts.map((c) => `
            <div class="syntax-chunk">
              <span class="part">${esc(c.part)}</span>
              <span class="role">${esc(c.roleAr)}</span>
            </div>
          `).join("")}
        </div>`
      : "";

    return `
      <div class="ai-explain-result">
        <div class="ai-explain-title">🤖 ${esc(res.ruleNameAr || "تحليل القاعدة النحوية")}</div>
        <p class="ai-explain-why">${esc(res.whyAr)}</p>
        ${chunksHtml}
        ${res.miniExampleDe ? `
          <div class="ai-mini-example">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <span class="ltr-isolate" style="font-family:var(--font-de); font-weight:700; font-size:13.5px;">${esc(res.miniExampleDe)}</span>
              <button type="button" class="icon-btn" data-ai-speak="${esc(res.miniExampleDe)}" title="نطق المثال" style="width:26px;height:26px;font-size:12px;">🔊</button>
            </div>
            ${res.miniExampleAr ? `<div style="font-size:12px; color:var(--text-secondary); margin-top:3px;">${esc(res.miniExampleAr)}</div>` : ""}
          </div>
        ` : ""}
      </div>
    `;
  }

  function wireSpeakButtons(container) {
    if (!container) return;
    container.querySelectorAll("[data-ai-speak]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const txt = btn.dataset.aiSpeak;
        if (!txt) return;
        if (window.LBAudioReader && window.LBAudioReader.speakInlineGerman) {
          window.LBAudioReader.speakInlineGerman(txt, {});
        } else if (window.LBReader && window.LBReader.speakGerman) {
          window.LBReader.speakGerman(txt);
        }
      });
    });
  }

  // Helper called by reader-engine.js to attach the "🤖 لماذا جاءت هكذا؟" interactive trigger inside any popup
  function wireInlineExplainTrigger(popupEl, opts) {
    if (!popupEl) return;
    const btn = popupEl.querySelector("#popupAiExplainBtn");
    const box = popupEl.querySelector("#popupAiExplainBox");
    if (!btn || !box) return;

    btn.addEventListener("click", async () => {
      if (!isConfigured()) {
        openTutorConfigModal();
        window.LBApp.showToast("أضف مفتاح Gemini API المجاني أولاً لتفعيل المعلم النحوي الفوري 🤖");
        return;
      }
      if (box.dataset.loaded === "1") {
        box.style.display = box.style.display === "none" ? "block" : "none";
        return;
      }

      btn.disabled = true;
      const orig = btn.textContent;
      btn.textContent = "⏳ جارٍ التحليل النحوي...";
      box.style.display = "block";
      box.innerHTML = `<div style="font-size:12.4px; color:var(--text-secondary); padding:8px;">🤖 المعلم الذكي يحلّل الإعراب وترتيب الجملة...</div>`;

      try {
        const res = await explainGermanGrammar(opts);
        box.dataset.loaded = "1";
        box.innerHTML = renderGrammarExplainHtml(res);
        wireSpeakButtons(box);
        btn.textContent = "🤖 إخفاء / إظهار شرح المعلم الذكي";
      } catch (err) {
        box.innerHTML = `<div style="font-size:12.4px; color:var(--warning); padding:8px;">⚠️ ${esc(err && err.message ? err.message : "تعذّر التحليل")}</div>`;
        btn.textContent = orig;
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* =========================================================
     3. BYOK GEMINI API CONFIGURATION MODAL (#aiTutorModal)
     ========================================================= */
  function updateAiTutorStatusUI() {
    const ok = isConfigured();
    const sub = document.getElementById("settingsAiTutorSubText");
    if (sub) {
      sub.textContent = ok
        ? `✅ مفعّل (${cfg.model}) • مفتاح محفوظ محلياً بأمان`
        : "غير مفعّل بعد — أضف مفتاح Gemini المجاني لتصحيح الكتابة وشرح القواعد لحظياً";
    }
    const statusBox = document.getElementById("aiTutorModalStatusBox");
    if (statusBox) {
      const isAq = ok && isVertexExpressKey(cfg.apiKey);
      statusBox.textContent = !ok
        ? "غير مربوط بعد — أضف مفتاح Gemini المجاني (يبدأ بـ AIza) من Google AI Studio"
        : (isAq
          ? `⚠️ المفتاح يبدأ بـ AQ. (Vertex AI) — سيحاول التطبيق تشغيله تلقائياً، وإن تعذّر استخدم مفتاحاً يبدأ بـ AIza`
          : `✅ المعلم الذكي جاهز (${cfg.model}) — المفتاح محمي محلياً على جهازك فقط`);
      statusBox.className = `cloud-status-banner ${!ok ? "" : (isAq ? "is-err" : "is-ok")}`;
    }
    const delBtn = document.getElementById("aiTutorRemoveKeyBtn");
    if (delBtn) delBtn.style.display = ok ? "inline-flex" : "none";
  }

  function openTutorConfigModal(replaceFromOverlay = null) {
    const inp = document.getElementById("aiTutorKeyInput");
    if (inp) inp.value = cfg.apiKey || "";
    const sel = document.getElementById("aiTutorModelSelect");
    if (sel) sel.value = cfg.model || "gemini-2.5-flash";
    updateAiTutorStatusUI();

    const modal = document.getElementById("aiTutorModal");
    if (modal) {
      modal.classList.add("open");
      if (window.LBHistory) {
        if (replaceFromOverlay) window.LBHistory.replaceOverlay(replaceFromOverlay, "aiTutorModal");
        else window.LBHistory.pushOverlay("aiTutorModal");
      }
    }
  }

  function closeTutorConfigModal(fromHistory = false) {
    const modal = document.getElementById("aiTutorModal");
    const wasOpen = modal && modal.classList.contains("open");
    if (modal) modal.classList.remove("open");
    if (wasOpen && fromHistory !== true && window.LBHistory) {
      window.LBHistory.popOverlay("aiTutorModal");
    }
  }

  function init() {
    const settingsBtn = document.getElementById("settingsOpenAiTutorBtn");
    if (settingsBtn) {
      settingsBtn.addEventListener("click", () => {
        const sModal = document.getElementById("settingsModal");
        if (sModal) sModal.classList.remove("open");
        openTutorConfigModal("settings");
      });
    }

    const modal = document.getElementById("aiTutorModal");
    if (modal) {
      document.getElementById("closeAiTutorModalBtn").addEventListener("click", () => closeTutorConfigModal(false));
      modal.addEventListener("click", (e) => { if (e.target === modal) closeTutorConfigModal(false); });

      const visBtn = document.getElementById("aiTutorToggleVisBtn");
      const keyInp = document.getElementById("aiTutorKeyInput");
      if (visBtn && keyInp) {
        visBtn.addEventListener("click", () => {
          const isPwd = keyInp.type === "password";
          keyInp.type = isPwd ? "text" : "password";
          visBtn.textContent = isPwd ? "🙈" : "👁️";
        });
      }

      document.getElementById("aiTutorSaveBtn").addEventListener("click", () => {
        cfg.apiKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
        cfg.model = document.getElementById("aiTutorModelSelect")?.value || "gemini-2.5-flash";
        saveCfg();
        if (isConfigured()) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast("✅ تم حفظ مفتاح Gemini محلياً — المعلم الذكي جاهز الآن 🤖");
          closeTutorConfigModal(false);
        } else {
          window.LBApp.showToast("يرجى إدخال مفتاح Gemini API صالح (يبدأ عادةً بـ AIza...).");
        }
      });

      const testBtn = document.getElementById("aiTutorTestBtn");
      if (testBtn) {
        testBtn.addEventListener("click", async () => {
          cfg.apiKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
          cfg.model = document.getElementById("aiTutorModelSelect")?.value || "gemini-2.5-flash";
          saveCfg();
          if (!isConfigured()) { window.LBApp.showToast("أدخل المفتاح أولاً قبل الاختبار."); return; }

          testBtn.disabled = true;
          const oldTxt = testBtn.textContent;
          testBtn.textContent = "⏳ جارٍ اختبار الاتصال...";
          try {
            const res = await explainGermanGrammar({
              kind: "sentence",
              targetText: "Ich lerne Deutsch, weil es Spaß macht.",
              contextSentence: "Ich lerne Deutsch, weil es Spaß macht."
            });
            if (res && res.whyAr) {
              if (window.LBSfx) window.LBSfx.playCorrect();
              window.LBApp.showToast(`✅ الاتصال بـ ${cfg.model} ناجح وسريع!`);
            }
          } catch (err) {
            window.LBApp.showToast("⚠️ " + (err && err.message ? err.message : "فشل الاختبار"));
          } finally {
            testBtn.disabled = false;
            testBtn.textContent = oldTxt;
          }
        });
      }

      const rmBtn = document.getElementById("aiTutorRemoveKeyBtn");
      if (rmBtn) {
        rmBtn.addEventListener("click", () => {
          cfg = defaultCfg();
          try { localStorage.removeItem(KEY_STORAGE); } catch (e) {}
          const inp = document.getElementById("aiTutorKeyInput");
          if (inp) inp.value = "";
          updateAiTutorStatusUI();
          window.LBApp.showToast("تم حذف مفتاح Gemini من هذا الجهاز.");
        });
      }
    }

    updateAiTutorStatusUI();
  }

  return {
    init,
    isConfigured,
    openTutorConfigModal,
    closeTutorConfigModal,
    correctMicroWriting,
    renderWritingCorrectionHtml,
    explainGermanGrammar,
    renderGrammarExplainHtml,
    wireInlineExplainTrigger,
    wireSpeakButtons,
    updateAiTutorStatusUI
  };
})();
