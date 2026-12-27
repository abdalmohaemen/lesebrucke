/* LeseBrücke V13.3 Direct AI Tutor Engine (Google AI Studio — Supports BOTH new `AQ.` Interactions API & classic `AIza` keys)
   - Uses header `x-goog-api-key` cleanly (matching Google AI Studio's official cURL quickstart!)
   - Supports `POST /v1beta/interactions` (with `gemini-4-hydrogen`) AND `/v1beta/models/...:generateContent` seamlessly
   - Security Isolation: API key stored STRICTLY locally in `lesebruecke_ai_key_v1` (NEVER exported in JSON backups, Gist Sync, or Clean HTML) */
window.LBAiTutor = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const KEY_STORAGE = "lesebruecke_ai_key_v1" + _NS;
  const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
  const MODELS_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

  const explainCache = new Map();

  const defaultCfg = () => ({
    apiKey: "",
    model: "gemini-4-hydrogen"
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

    // 1. New Google AI Studio Interactions API format: { outputs: [{ type: "text", text: "..." }, ...] }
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

    // 2. Classic generateContent format: { candidates: [{ content: { parts: [...] } }] }
    const rawParts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    if (rawParts.length) {
      const joined = rawParts
        .filter((p) => p && !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (joined) return joined;
    }

    // 3. Direct text/output fallback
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
      // Extract first balanced JSON object {...} in case model added polite intro/outro text
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error("لم يتمكّن التطبيق من قراءة رد المعلم الذكي — حاول مرة أخرى.");
    }
  }

  async function fetchWithTimeout(url, options, timeoutMs = 26000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, Object.assign({}, options, { signal: controller.signal }));
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      if (err && err.name === "AbortError") throw new Error("انتهت مهلة انتظار الخادم — تأكّد من الإنترنت وحاول مجدداً.");
      throw err;
    }
  }

  // Method A: Official Google AI Studio Interactions API (matches cURL quickstart 100%!)
  async function tryInteractionsApi(key, modelName, systemPrompt, userPrompt) {
    const combinedInput = `${systemPrompt}\n\n---\n${userPrompt}\n\nIMPORTANT: Output ONLY valid JSON matching the exact schema above, with no extra text or markdown.`;
    const res = await fetchWithTimeout(INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key
      },
      body: JSON.stringify({
        model: modelName,
        input: combinedInput
      })
    });
    if (res.ok) return { ok: true, data: await res.json(), modelName };
    let detail = "";
    try { const j = await res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
    return { ok: false, status: res.status, detail };
  }

  // Method B: Classic generateContent API using x-goog-api-key header
  async function tryGenerateContentApi(key, modelName, systemPrompt, userPrompt, temperature) {
    const url = `${MODELS_BASE_URL}/${encodeURIComponent(modelName)}:generateContent`;
    const genCfg = Object.assign(
      { temperature, responseMimeType: "application/json" },
      modelName.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}
    );
    const res = await fetchWithTimeout(url, {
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
    });
    if (res.ok) return { ok: true, data: await res.json(), modelName };
    let detail = "";
    try { const j = await res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
    return { ok: false, status: res.status, detail };
  }

  async function discoverLiveModel(key) {
    try {
      const res = await fetchWithTimeout(MODELS_BASE_URL, {
        method: "GET",
        headers: { "x-goog-api-key": key }
      }, 12000);
      if (!res || !res.ok) return null;
      const data = await res.json();
      const models = Array.isArray(data && data.models) ? data.models : [];
      const usable = models
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""));
      const preferred = ["gemini-4-hydrogen", "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-flash-latest"];
      for (const p of preferred) {
        if (usable.includes(p)) return p;
      }
      return usable.find((n) => (n.includes("hydrogen") || n.includes("flash")) && !n.includes("tts") && !n.includes("image")) || usable[0] || null;
    } catch (e) {
      return null;
    }
  }

  async function callGeminiJson(systemPrompt, userPrompt, temperature = 0.25) {
    const key = (cfg.apiKey || "").replace(/\s+/g, "").trim();
    if (!key) {
      openTutorConfigModal();
      throw new Error("أضف مفتاح Gemini المجاني أولاً لتفعيل المعلم الذكي.");
    }
    if (!navigator.onLine) {
      throw new Error("📡 المعلم الذكي يحتاج إنترنت لحظة الاستخدام فقط.");
    }

    const chosen = cfg.model || "gemini-4-hydrogen";
    const isAqKey = /^AQ\./i.test(key);
    const modelOrder = Array.from(new Set(
      isAqKey
        ? ["gemini-4-hydrogen", chosen, "gemini-2.5-flash", "gemini-2.5-flash-lite"]
        : [chosen, "gemini-4-hydrogen", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
    ));

    let lastStatus = 0;
    let lastDetail = "";
    let winner = null;

    // 1. Try Official Interactions API first (works natively with `AQ.` keys & `gemini-4-hydrogen`!)
    for (const m of modelOrder) {
      const r = await tryInteractionsApi(key, m, systemPrompt, userPrompt);
      if (r.ok) { winner = r; break; }
      lastStatus = r.status;
      lastDetail = r.detail;
      if (r.status === 429) throw new Error("وصلت للحد المجاني المؤقت الآن — انتظر دقيقة وجرّب مرة أخرى.");
      if (r.status === 401 || r.status === 403) break;
    }

    // 2. Fallback to classic generateContent API (using x-goog-api-key header)
    if (!winner) {
      for (const m of modelOrder) {
        const r = await tryGenerateContentApi(key, m, systemPrompt, userPrompt, temperature);
        if (r.ok) { winner = r; break; }
        lastStatus = r.status;
        lastDetail = r.detail;
        if (r.status === 429) throw new Error("وصلت للحد المجاني المؤقت الآن — انتظر دقيقة وجرّب مرة أخرى.");
        if (r.status === 401 || r.status === 403) break;
      }
    }

    // 3. Last-resort dynamic model discovery so a model rename NEVER breaks the app!
    if (!winner && (lastStatus === 404 || lastStatus === 400)) {
      const liveModel = await discoverLiveModel(key);
      if (liveModel) {
        const r1 = await tryInteractionsApi(key, liveModel, systemPrompt, userPrompt);
        if (r1.ok) winner = r1;
        else {
          const r2 = await tryGenerateContentApi(key, liveModel, systemPrompt, userPrompt, temperature);
          if (r2.ok) winner = r2;
          else { lastStatus = r2.status; lastDetail = r2.detail; }
        }
      }
    }

    if (!winner) {
      if (lastStatus === 401 || lastStatus === 403) {
        throw new Error(`المفتاح غير مقبول أو مقيّد (${lastStatus})${lastDetail ? " — " + lastDetail.slice(0, 95) : ""}`);
      }
      throw new Error(`تعذّر الاتصال بـ Gemini (${lastStatus || "خطأ اتصال"})${lastDetail ? " — " + lastDetail.slice(0, 95) : ""}`);
    }

    // Auto-save working model if fallback succeeded with a different one!
    if (winner.modelName && winner.modelName !== cfg.model) {
      cfg.model = winner.modelName;
      saveCfg();
      const sel = document.getElementById("aiTutorModelSelect");
      if (sel && Array.from(sel.options).some((o) => o.value === winner.modelName)) {
        sel.value = winner.modelName;
      }
    }

    const rawText = extractTextFromGeminiPayload(winner.data);
    if (!rawText) throw new Error("لم يرجع المعلم الذكي نصاً مفهوماً — جرّب مرة أخرى.");
    return parseStrictJsonObject(rawText);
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
      '  "praiseAr": string (1 short warm Arabic sentence praising what they did well),\n' +
      '  "correctedDe": string (minimal grammatical fix keeping the learner\'s own voice),\n' +
      '  "naturalB1De": string (a smooth, idiomatic B1 German version of the same idea),\n' +
      '  "mistakes": [\n' +
      '    { "wrong": string, "right": string, "ruleAr": string (concise Arabic grammar rule) }\n' +
      "  ],\n" +
      '  "tipAr": string (1 practical next-step Arabic tip)\n' +
      "}\n" +
      "If there are zero mistakes, return an empty mistakes array [].";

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
     ========================================================= */
  async function explainGermanGrammar(opts) {
    const targetText = String((opts && opts.targetText) || "").trim();
    const contextSentence = String((opts && opts.contextSentence) || targetText).trim();
    const kind = (opts && opts.kind) || "sentence";
    if (!targetText) throw new Error("لا يوجد نص لشرحه.");

    const cacheKey = `${kind}::${targetText}::${contextSentence}`;
    if (explainCache.has(cacheKey)) return explainCache.get(cacheKey);

    const sysPrompt =
      "You are a master German DaF grammar coach explaining directly in simple, clear Arabic for an A2+/B1 learner. " +
      "Return STRICT valid JSON with this exact schema:\n" +
      "{\n" +
      '  "ruleNameAr": string (concise name of the grammar rule in Arabic + German term),\n' +
      '  "whyAr": string (2-3 simple Arabic sentences explaining WHY the case Dativ/Akkusativ/Nominativ, verb position, ending, or prefix takes this exact form here),\n' +
      '  "breakdown": [ { "part": string (German segment), "roleAr": string (short Arabic grammatical role) } ],\n' +
      '  "miniExampleDe": string (1 fresh simple A2+/B1 German example using the exact same rule),\n' +
      '  "miniExampleAr": string (Arabic translation of miniExampleDe)\n' +
      "}";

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
     3. SETTINGS MODAL (#aiTutorModal)
     ========================================================= */
  function updateAiTutorStatusUI() {
    const ok = isConfigured();
    const sub = document.getElementById("settingsAiTutorSubText");
    if (sub) {
      sub.textContent = ok
        ? `✅ مفعّل (${cfg.model}) • المفتاح محفوظ على جهازك فقط`
        : "غير مفعّل بعد — أضف مفتاح Gemini المجاني لتصحيح الكتابة وشرح القواعد لحظياً";
    }
    const statusBox = document.getElementById("aiTutorModalStatusBox");
    if (statusBox) {
      statusBox.textContent = ok
        ? `✅ المعلم الذكي جاهز (${cfg.model}) — المفتاح محمي على جهازك فقط`
        : "غير مربوط بعد — الصق مفتاح Gemini المجاني من Google AI Studio";
      statusBox.className = `cloud-status-banner ${ok ? "is-ok" : ""}`;
    }
    const delBtn = document.getElementById("aiTutorRemoveKeyBtn");
    if (delBtn) delBtn.style.display = ok ? "inline-flex" : "none";
  }

  function openTutorConfigModal(replaceFromOverlay = null) {
    const inp = document.getElementById("aiTutorKeyInput");
    if (inp) inp.value = cfg.apiKey || "";
    const sel = document.getElementById("aiTutorModelSelect");
    if (sel) {
      const targetVal = cfg.model || "gemini-4-hydrogen";
      sel.value = Array.from(sel.options).some((o) => o.value === targetVal) ? targetVal : "gemini-4-hydrogen";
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
        cfg.apiKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
        cfg.model = document.getElementById("aiTutorModelSelect")?.value || "gemini-4-hydrogen";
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
          cfg.apiKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
          cfg.model = document.getElementById("aiTutorModelSelect")?.value || "gemini-4-hydrogen";
          saveCfg();
          if (!isConfigured()) { window.LBApp.showToast("الصق المفتاح أولاً قبل الاختبار."); return; }

          testBtn.disabled = true;
          const oldTxt = testBtn.textContent;
          testBtn.textContent = "⏳ جارٍ الاختبار...";
          try {
            const res = await explainGermanGrammar({
              kind: "sentence",
              targetText: "Ich lerne Deutsch, weil es Spaß macht.",
              contextSentence: "Ich lerne Deutsch, weil es Spaß macht."
            });
            if (res && res.whyAr) {
              if (window.LBSfx) window.LBSfx.playCorrect();
              window.LBApp.showToast(`✅ المعلم الذكي شغّال بنجاح (${cfg.model})! 🎉`);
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
