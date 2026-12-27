/* LeseBrücke V13.4 Direct AI Tutor Engine (Fast-Path Interactions API + generateContent Auto-Fallback)
   - Solves timeout issues on reasoning models (`gemini-4-hydrogen`) by requesting `thinking_level: "minimal"`
     (with automatic clean retry if rejected) and NEVER aborting the fallback chain on a single timeout!
   - Remembers the fastest working route (`workingApi` + `workingModel`) so subsequent clicks reply in ~2 seconds!
   - API key stays 100% local in `lesebruecke_ai_key_v1` (never exported to JSON backup, Gist Sync, or Clean HTML). */
window.LBAiTutor = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const KEY_STORAGE = "lesebruecke_ai_key_v1" + _NS;
  const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
  const MODELS_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

  const explainCache = new Map();

  const defaultCfg = () => ({
    apiKey: "",
    model: "auto",
    workingApi: "",    // "interactions" | "generateContent"
    workingModel: ""   // cached fastest model that succeeded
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

  function extractTextFromGeminiPayload(data) {
    if (!data || typeof data !== "object") return "";

    if (Array.isArray(data.outputs) && data.outputs.length) {
      const textParts = data.outputs
        .filter((o) => o && !o.thought && o.type !== "thought")
        .map((o) => {
          if (typeof o === "string") return o;
          if (typeof o.text === "string") return o.text;
          if (Array.isArray(o.parts)) return o.parts.filter((p) => p && !p.thought && typeof p.text === "string").map((p) => p.text).join("");
          if (o.content && typeof o.content === "string") return o.content;
          if (o.content && Array.isArray(o.content.parts)) return o.content.parts.filter((p) => p && !p.thought && typeof p.text === "string").map((p) => p.text).join("");
          return "";
        })
        .filter(Boolean);
      if (textParts.length) return textParts.join("\n").trim();
    }

    const rawParts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    if (rawParts.length) {
      const joined = rawParts
        .filter((p) => p && !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (joined) return joined;
    }

    if (typeof data.output === "string") return data.output.trim();
    if (typeof data.text === "string") return data.text.trim();
    if (typeof data.response === "string") return data.response.trim();
    return "";
  }

  function parseStrictJsonObject(rawText) {
    const cleaned = String(rawText || "")
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error("لم يتمكّن التطبيق من قراءة رد المعلم الذكي — حاول مرة أخرى.");
    }
  }

  async function safeFetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, Object.assign({}, options, { signal: controller.signal }));
      clearTimeout(timer);
      return { ok: true, res };
    } catch (err) {
      clearTimeout(timer);
      if (err && err.name === "AbortError") {
        return { ok: false, isTimeout: true, detail: `انتهت المهلة (${Math.round(timeoutMs / 1000)} ث)` };
      }
      return { ok: false, isNetwork: true, detail: (err && err.message) || "تعذّر الوصول للخادم" };
    }
  }

  // Method A: Official Google AI Studio Interactions API (with minimal thinking for 2-5s speed!)
  async function tryInteractionsApi(key, modelName, systemPrompt, userPrompt, timeoutMs) {
    const combinedInput = `${systemPrompt}\n\n---\n${userPrompt}\n\nIMPORTANT: Output ONLY valid JSON matching the exact schema above, with no extra text or markdown.`;

    const sendBody = async (payloadObj) => {
      const r = await safeFetchWithTimeout(INTERACTIONS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key
        },
        body: JSON.stringify(payloadObj)
      }, timeoutMs);
      if (!r.ok) return { ok: false, status: 0, isTimeout: r.isTimeout, isNetwork: r.isNetwork, detail: r.detail };
      if (r.res.ok) return { ok: true, api: "interactions", data: await r.res.json(), modelName };
      let detail = "";
      try { const j = await r.res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
      return { ok: false, status: r.res.status, detail };
    };

    // Attempt 1: Fast minimal thinking config (cuts 35s wait down to ~3s!)
    const fastTry = await sendBody({
      model: modelName,
      input: combinedInput,
      generation_config: { thinking_level: "minimal" }
    });
    if (fastTry.ok || fastTry.isTimeout || fastTry.isNetwork || fastTry.status === 401 || fastTry.status === 403 || fastTry.status === 429 || fastTry.status === 404) {
      return fastTry;
    }
    // Attempt 2: If server rejected generation_config field with 400, retry bare official payload!
    return await sendBody({
      model: modelName,
      input: combinedInput
    });
  }

  // Method B: Classic generateContent API (super fast ~2s with thinkingBudget: 0)
  async function tryGenerateContentApi(key, modelName, systemPrompt, userPrompt, temperature, timeoutMs) {
    const url = `${MODELS_BASE_URL}/${encodeURIComponent(modelName)}:generateContent`;
    const genCfg = Object.assign(
      { temperature, responseMimeType: "application/json" },
      modelName.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}
    );
    const r = await safeFetchWithTimeout(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: genCfg
      })
    }, timeoutMs);
    if (!r.ok) return { ok: false, status: 0, isTimeout: r.isTimeout, isNetwork: r.isNetwork, detail: r.detail };
    if (r.res.ok) return { ok: true, api: "generateContent", data: await r.res.json(), modelName };
    let detail = "";
    try { const j = await r.res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
    return { ok: false, status: r.res.status, detail };
  }

  async function discoverLiveModel(key) {
    const r = await safeFetchWithTimeout(MODELS_BASE_URL, {
      method: "GET",
      headers: { "x-goog-api-key": key }
    }, 10000);
    if (!r.ok || !r.res.ok) return null;
    try {
      const data = await r.res.json();
      const models = Array.isArray(data && data.models) ? data.models : [];
      const usable = models
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""));
      const preferred = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-4-hydrogen", "gemini-2.0-flash", "gemini-flash-latest"];
      for (const p of preferred) {
        if (usable.includes(p)) return p;
      }
      return usable.find((n) => (n.includes("flash") || n.includes("hydrogen")) && !n.includes("tts") && !n.includes("image")) || usable[0] || null;
    } catch (e) {
      return null;
    }
  }

  async function callGeminiJson(systemPrompt, userPrompt, temperature = 0.25, onProgress = null) {
    const key = (cfg.apiKey || "").replace(/\s+/g, "").trim();
    if (!key) {
      openTutorConfigModal();
      throw new Error("أضف مفتاح Gemini المجاني أولاً لتفعيل المعلم الذكي.");
    }
    if (key.length < 30) {
      throw new Error("المفتاح يبدو ناقصاً — انسخه كاملاً من زر النسخ في Google AI Studio.");
    }
    if (!navigator.onLine) {
      throw new Error("📡 المعلم الذكي يحتاج إنترنت لحظة الاستخدام فقط.");
    }

    const report = (msg) => { if (typeof onProgress === "function") try { onProgress(msg); } catch (e) {} };
    const startedAt = performance.now();

    // Build smart ordered plan: fastest proven route first, then fast flash models, then hydrogen with generous timeout!
    const plan = [];
    const seen = new Set();
    const addStep = (api, model, timeoutMs) => {
      if (!api || !model) return;
      const k = `${api}::${model}`;
      if (seen.has(k)) return;
      seen.add(k);
      plan.push({ api, model, timeoutMs });
    };

    const userChoice = cfg.model || "auto";
    if (cfg.workingApi && cfg.workingModel && (userChoice === "auto" || userChoice === cfg.workingModel)) {
      addStep(cfg.workingApi, cfg.workingModel, cfg.workingModel.includes("hydrogen") ? 45000 : 18000);
    }

    if (userChoice === "auto") {
      // Try fast Flash models first (usually 1.5 - 3 seconds!), then Hydrogen (with minimal thinking + 45s window)
      addStep("generateContent", "gemini-2.5-flash", 15000);
      addStep("interactions", "gemini-2.5-flash", 15000);
      addStep("interactions", "gemini-4-hydrogen", 45000);
      addStep("generateContent", "gemini-2.5-flash-lite", 15000);
      addStep("interactions", "gemini-2.5-flash-lite", 15000);
    } else if (userChoice === "gemini-4-hydrogen") {
      addStep("interactions", "gemini-4-hydrogen", 45000);
      addStep("generateContent", "gemini-4-hydrogen", 35000);
      addStep("generateContent", "gemini-2.5-flash", 15000);
      addStep("interactions", "gemini-2.5-flash", 15000);
    } else {
      addStep("generateContent", userChoice, 16000);
      addStep("interactions", userChoice, 18000);
      addStep("interactions", "gemini-4-hydrogen", 45000);
    }

    let lastStatus = 0;
    let lastDetail = "";
    let anyTimeout = false;
    let anyNetwork = false;
    let winner = null;

    for (let i = 0; i < plan.length; i++) {
      const step = plan[i];
      report(`⏳ جارٍ الاتصال بنموذج ${step.model} (${i + 1}/${plan.length})...`);
      const res = step.api === "interactions"
        ? await tryInteractionsApi(key, step.model, systemPrompt, userPrompt, step.timeoutMs)
        : await tryGenerateContentApi(key, step.model, systemPrompt, userPrompt, temperature, step.timeoutMs);

      if (res.ok) {
        winner = res;
        break;
      }
      if (res.status === 429) {
        throw new Error("وصلت للحد المجاني المؤقت الآن — انتظر دقيقة وجرّب مرة أخرى.");
      }
      if (res.isTimeout) anyTimeout = true;
      if (res.isNetwork) anyNetwork = true;
      if (res.status) lastStatus = res.status;
      if (res.detail) lastDetail = res.detail;
      // On 401/403 (bad key), no need to retry other models on the same API unless switching API!
      if ((res.status === 401 || res.status === 403) && i >= 1) break;
    }

    // Dynamic model discovery fallback if all static models returned 404
    if (!winner && lastStatus === 404) {
      report("🔎 جارٍ اكتشاف النماذج المتاحة لحسابك...");
      const liveModel = await discoverLiveModel(key);
      if (liveModel) {
        const r1 = await tryGenerateContentApi(key, liveModel, systemPrompt, userPrompt, temperature, 20000);
        if (r1.ok) winner = r1;
        else {
          const r2 = await tryInteractionsApi(key, liveModel, systemPrompt, userPrompt, 45000);
          if (r2.ok) winner = r2;
          else { lastStatus = r2.status || lastStatus; lastDetail = r2.detail || lastDetail; }
        }
      }
    }

    if (!winner) {
      if (lastStatus === 401 || lastStatus === 403) {
        throw new Error("المفتاح مرفوض من جوجل — تأكد إنك نسخت المفتاح الجديد الكامل من Google AI Studio.");
      }
      if (anyTimeout) {
        throw new Error("الخادم تأخّر في الرد عن المتوقع — تأكّد من سرعة الإنترنت أو افتح Google AI Studio وأنشئ مفتاحاً جديداً وجرّب «تلقائي».");
      }
      if (anyNetwork) {
        throw new Error("تعذّر الوصول لخادم جوجل من المتصفح — تحقّق من الإنترنت أو أوقف أي VPN/مانع إعلانات مؤقتاً.");
      }
      throw new Error(`تعذّر الاتصال (${lastStatus || "خطأ"})${lastDetail ? " — " + lastDetail.slice(0, 90) : ""}`);
    }

    // Remember fastest proven route for instant 2-second replies next time!
    cfg.workingApi = winner.api;
    cfg.workingModel = winner.modelName;
    saveCfg();

    const rawText = extractTextFromGeminiPayload(winner.data);
    if (!rawText) throw new Error("لم يرجع المعلم الذكي نصاً مفهوماً — جرّب مرة أخرى.");
    const parsed = parseStrictJsonObject(rawText);
    parsed._elapsedSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));
    parsed._usedModel = winner.modelName;
    return parsed;
  }

  /* =========================================================
     1. INSTANT MICRO-WRITING CORRECTOR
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
      '  "praiseAr": string (1 short warm Arabic sentence),\n' +
      '  "correctedDe": string (minimal grammatical fix keeping the learner\'s voice),\n' +
      '  "naturalB1De": string (smooth, idiomatic B1 German version),\n' +
      '  "mistakes": [ { "wrong": string, "right": string, "ruleAr": string } ],\n' +
      '  "tipAr": string (1 practical Arabic tip)\n' +
      "}\n" +
      "If zero mistakes, return mistakes: [].";

    const userPrompt =
      `Story: "${story.titleDe || ""}" (${story.level || "A2+/B1"}).\n` +
      `Target words: ${targetWords.join(", ") || "none"}.\n` +
      `Learner text:\n"""\n${userText}\n"""`;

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
     ========================================================= */
  async function explainGermanGrammar(opts, onProgress = null) {
    const targetText = String((opts && opts.targetText) || "").trim();
    const contextSentence = String((opts && opts.contextSentence) || targetText).trim();
    const kind = (opts && opts.kind) || "sentence";
    if (!targetText) throw new Error("لا يوجد نص لشرحه.");

    const cacheKey = `${kind}::${targetText}::${contextSentence}`;
    if (!opts.bypassCache && explainCache.has(cacheKey)) return explainCache.get(cacheKey);

    const sysPrompt =
      "You are a German DaF teacher explaining in simple, clear Arabic for an A2+/B1 learner. " +
      "Return STRICT valid JSON:\n" +
      "{\n" +
      '  "ruleNameAr": string (short Arabic + German rule name),\n' +
      '  "whyAr": string (2 concise Arabic sentences explaining WHY the case/verb position/ending is like this),\n' +
      '  "breakdown": [ { "part": string, "roleAr": string } ],\n' +
      '  "miniExampleDe": string (1 simple German example),\n' +
      '  "miniExampleAr": string (Arabic translation)\n' +
      "}";

    const userPrompt = kind === "word"
      ? `Explain why "${targetText}" has this exact form/case in: "${contextSentence}"`
      : `Explain the verb position and cases of this German sentence: "${contextSentence}"`;

    const result = await callGeminiJson(sysPrompt, userPrompt, 0.2, onProgress);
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

  function wireInlineExplainTrigger(popupEl, opts) {
    if (!popupEl) return;
    const btn = popupEl.querySelector("#popupAiExplainBtn");
    const box = popupEl.querySelector("#popupAiExplainBox");
    if (!btn || !box) return;

    btn.addEventListener("click", async () => {
      if (!isConfigured()) {
        openTutorConfigModal();
        window.LBApp.showToast("أضف مفتاح Gemini المجاني أولاً لتفعيل المعلم الذكي 🤖");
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
      box.innerHTML = `<div style="font-size:12.4px; color:var(--text-secondary); padding:8px;">🤖 المعلم الذكي يحلّل الجملة الآن...</div>`;

      try {
        const res = await explainGermanGrammar(opts, (statusMsg) => {
          box.innerHTML = `<div style="font-size:12.2px; color:var(--text-secondary); padding:8px;">${esc(statusMsg)}</div>`;
        });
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
     3. SETTINGS MODAL (#aiTutorModal)
     ========================================================= */
  function setModalBanner(text, cls) {
    const box = document.getElementById("aiTutorModalStatusBox");
    if (!box) return;
    box.textContent = text;
    box.className = `cloud-status-banner ${cls || ""}`;
  }

  function updateAiTutorStatusUI() {
    const ok = isConfigured();
    const shownModel = cfg.workingModel || (cfg.model === "auto" ? "تلقائي (الأسرع)" : cfg.model);
    const sub = document.getElementById("settingsAiTutorSubText");
    if (sub) {
      sub.textContent = ok
        ? `✅ مفعّل (${shownModel}) • محفوظ على جهازك فقط`
        : "غير مفعّل بعد — أضف مفتاح Gemini المجاني لتصحيح الكتابة وشرح القواعد";
    }
    setModalBanner(
      ok
        ? `✅ المفتاح محفوظ (${shownModel}) — اضغط «⚡ اختبار» للتأكّد من سرعة الاتصال`
        : "غير مربوط بعد — الصق مفتاح Gemini المجاني من Google AI Studio",
      ok ? "is-ok" : ""
    );
    const delBtn = document.getElementById("aiTutorRemoveKeyBtn");
    if (delBtn) delBtn.style.display = ok ? "inline-flex" : "none";
  }

  function openTutorConfigModal(replaceFromOverlay = null) {
    const inp = document.getElementById("aiTutorKeyInput");
    if (inp) inp.value = cfg.apiKey || "";
    const sel = document.getElementById("aiTutorModelSelect");
    if (sel) {
      const targetVal = cfg.model || "auto";
      sel.value = Array.from(sel.options).some((o) => o.value === targetVal) ? targetVal : "auto";
    }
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
        const newKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
        const newModel = document.getElementById("aiTutorModelSelect")?.value || "auto";
        if (newKey !== cfg.apiKey || newModel !== cfg.model) {
          cfg.workingApi = "";
          cfg.workingModel = "";
        }
        cfg.apiKey = newKey;
        cfg.model = newModel;
        saveCfg();
        if (isConfigured()) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast("✅ تم حفظ المفتاح — المعلم الذكي جاهز الآن 🤖");
          closeTutorConfigModal(false);
        } else {
          window.LBApp.showToast("يرجى لصق مفتاح Gemini API الصحيح أولاً.");
        }
      });

      const testBtn = document.getElementById("aiTutorTestBtn");
      if (testBtn) {
        testBtn.addEventListener("click", async () => {
          const newKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
          const newModel = document.getElementById("aiTutorModelSelect")?.value || "auto";
          cfg.apiKey = newKey;
          cfg.model = newModel;
          cfg.workingApi = "";
          cfg.workingModel = "";
          saveCfg();

          if (!isConfigured()) { window.LBApp.showToast("الصق المفتاح أولاً قبل الاختبار."); return; }

          testBtn.disabled = true;
          const oldTxt = testBtn.textContent;
          testBtn.textContent = "⏳ يختبر...";
          setModalBanner("⏳ جارٍ فحص أسرع مسار لمفتاحك الآن...", "is-syncing");

          try {
            const res = await explainGermanGrammar({
              kind: "sentence",
              targetText: "Ich lerne Deutsch, weil es Spaß macht.",
              contextSentence: "Ich lerne Deutsch, weil es Spaß macht.",
              bypassCache: true
            }, (msg) => setModalBanner(msg, "is-syncing"));

            if (res && res.whyAr) {
              if (window.LBSfx) window.LBSfx.playCorrect();
              const okMsg = `✅ نجح الاتصال خلال ${res._elapsedSec || 2} ث بنموذج ${res._usedModel || cfg.workingModel}!`;
              setModalBanner(okMsg, "is-ok");
              window.LBApp.showToast(okMsg);
            }
          } catch (err) {
            const errMsg = "⚠️ " + (err && err.message ? err.message : "فشل الاختبار");
            setModalBanner(errMsg, "is-err");
            window.LBApp.showToast(errMsg);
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
          window.LBApp.showToast("تم حذف المفتاح من هذا الجهاز.");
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
