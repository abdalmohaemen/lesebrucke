/* LeseBrücke V13.5 Universal Direct AI Tutor Engine
   - Auto-detects provider from your pasted free API key (zero complex setup!):
       1) `gsk_...`   -> Groq Cloud (100% Free, ~0.5s replies, native CORS, Llama 3.3 70B — Recommended!)
       2) `sk-or-...` -> OpenRouter (Free tier, native CORS)
       3) `AQ....` / `AIza...` -> Google Gemini (Live /v1beta/models discovery + exact Interactions API + generateContent)
   - Ultra-fast ping test + transparent per-step diagnostic log (with masked key) so nothing ever fails silently.
   - Security Isolation: API key stored STRICTLY locally in `lesebruecke_ai_key_v1` (never synced or exported). */
window.LBAiTutor = (function () {
  const _NS = window.LB_STORAGE_NAMESPACE ? ("_" + String(window.LB_STORAGE_NAMESPACE).replace(/[^A-Za-z0-9_-]/g, "")) : "";
  const KEY_STORAGE = "lesebruecke_ai_key_v1" + _NS;

  const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
  const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
  const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
  const GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

  const explainCache = new Map();
  let lastDiagLines = [];

  const defaultCfg = () => ({
    apiKey: "",
    model: "auto",
    workingProvider: "",
    workingApi: "",
    workingModel: ""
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

  function detectProvider(rawKey) {
    const k = String(rawKey || "").replace(/\s+/g, "").trim();
    if (/^gsk_/i.test(k)) return "groq";
    if (/^sk-or-/i.test(k)) return "openrouter";
    return "gemini";
  }

  function providerLabelAr(p) {
    if (p === "groq") return "Groq (فائق السرعة)";
    if (p === "openrouter") return "OpenRouter";
    return "Google Gemini";
  }

  const esc = (str) => window.LBUtils.esc(str);

  function renderDiagBox(lines, showAlways = false) {
    const wrap = document.getElementById("aiTutorDiagWrap");
    const pre = document.getElementById("aiTutorDiagText");
    if (!wrap || !pre) return;
    if (!lines || !lines.length) {
      wrap.style.display = "none";
      return;
    }
    pre.textContent = lines.join("\n");
    wrap.style.display = showAlways ? "block" : "none";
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

  async function safeFetch(url, options, timeoutMs) {
    const t0 = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, Object.assign({}, options, { signal: controller.signal }));
      clearTimeout(timer);
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      return { ok: true, res, sec };
    } catch (err) {
      clearTimeout(timer);
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      if (err && err.name === "AbortError") {
        return { ok: false, isTimeout: true, sec, detail: `Timeout after ${sec}s` };
      }
      return { ok: false, isNetwork: true, sec, detail: (err && err.message) || "Network/CORS error" };
    }
  }

  /* =========================================================
     PROVIDER 1: GROQ & OPENROUTER (Live /v1/models Discovery -> ZERO 404 EVER!)
     ========================================================= */
  const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";
  const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
  let discoveredModelsCache = { provider: "", list: [] };

  function isUsableChatModelId(id) {
    const low = String(id || "").toLowerCase();
    if (!low) return false;
    const blocked = [
      "whisper", "tts", "orpheus", "playai", "guard", "safeguard", "prompt-guard",
      "embed", "rerank", "moderation", "transcribe", "speech", "audio", "image", "flux", "dall-e"
    ];
    return !blocked.some((b) => low.includes(b));
  }

  function rankDiscoveredChatModel(id, isGroq) {
    const low = String(id || "").toLowerCase();
    let score = 50;
    if (!isGroq && !low.endsWith(":free") && low !== "openrouter/free") score -= 60;
    if (low.includes("llama-3.3-70b") || low.includes("llama-4-maverick") || low.includes("gpt-oss-120b") || low.includes("kimi-k2")) score += 45;
    else if (low.includes("qwen") && (low.includes("32b") || low.includes("72b") || low.includes("235b"))) score += 42;
    else if (low.includes("llama-4-scout") || low.includes("70b") || low.includes("deepseek")) score += 38;
    else if (low.includes("gpt-oss-20b") || low.includes("qwen") || low.includes("gemma")) score += 28;
    else if (low.includes("llama-3.1-8b") || low.includes("instant")) score += 24;
    else if (low.includes("compound")) score += 10;
    if (low.includes("preview") || low.includes("exp")) score -= 3;
    return score;
  }

  function populateDiscoveredModelsDropdown(modelsList) {
    const sel = document.getElementById("aiTutorModelSelect");
    if (!sel || !Array.isArray(modelsList) || !modelsList.length) return;
    const prevVal = cfg.model || sel.value || "auto";
    const topModels = modelsList.slice(0, 8);
    sel.innerHTML = `<option value="auto">⚡ تلقائي — يختار الأسرع والأفضل لمفتاحك تلقائياً (موصى به)</option>` +
      topModels.map((m) => `<option value="${esc(m)}">🤖 ${esc(m)}</option>`).join("");
    sel.value = Array.from(sel.options).some((o) => o.value === prevVal) ? prevVal : "auto";
  }

  async function discoverOpenAiCompatibleModels(provider, key, diag) {
    const isGroq = provider === "groq";
    const modelsUrl = isGroq ? GROQ_MODELS_URL : OPENROUTER_MODELS_URL;
    const headers = { "Authorization": `Bearer ${key}` };
    const r = await safeFetch(modelsUrl, { method: "GET", headers }, 10000);
    if (!r.ok) {
      diag.push(`${provider}/models: ${r.detail}`);
      return [];
    }
    if (!r.res.ok) {
      let detail = "";
      try { const j = await r.res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
      diag.push(`${provider}/models: HTTP ${r.res.status} (${r.sec}s) ${detail.slice(0, 80)}`);
      if (r.res.status === 401 || r.res.status === 403) {
        throw new Error(`المفتاح غير مقبول (${r.res.status}) — تأكّد من نسخه كاملاً.`);
      }
      return [];
    }
    try {
      const data = await r.res.json();
      const rawArr = Array.isArray(data && data.data) ? data.data : [];
      const usable = rawArr
        .filter((m) => m && m.id && (m.active !== false) && isUsableChatModelId(m.id))
        .map((m) => String(m.id));
      usable.sort((a, b) => rankDiscoveredChatModel(b, isGroq) - rankDiscoveredChatModel(a, isGroq));
      diag.push(`${provider}/models: HTTP 200 (${r.sec}s, ${usable.length} active: ${usable.slice(0, 5).join(", ")})`);
      discoveredModelsCache = { provider, list: usable };
      populateDiscoveredModelsDropdown(usable);
      return usable;
    } catch (e) {
      diag.push(`${provider}/models: parse error`);
      return [];
    }
  }

  async function callOpenAiCompatible(provider, key, systemPrompt, userPrompt, temperature, onProgress, diag, isPing) {
    const isGroq = provider === "groq";
    const endpoint = isGroq ? GROQ_CHAT_URL : OPENROUTER_CHAT_URL;
    const headers = {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${key}`
    };
    if (!isGroq) {
      headers["HTTP-Referer"] = location.origin || "https://lesebruecke.app";
      headers["X-Title"] = "LeseBruecke";
    }

    const chosen = (cfg.model && cfg.model !== "auto" && !cfg.model.startsWith("gemini-")) ? cfg.model : "";
    let liveList = (discoveredModelsCache.provider === provider && discoveredModelsCache.list.length && !isPing)
      ? discoveredModelsCache.list
      : [];

    // ALWAYS discover active permitted models from Groq/OpenRouter when testing OR when no working model is cached!
    if (isPing || !cfg.workingModel || cfg.workingProvider !== provider || !liveList.length) {
      if (onProgress) onProgress(`🔎 يقرأ قائمة النماذج الفعّالة على حسابك في ${providerLabelAr(provider)}...`);
      liveList = await discoverOpenAiCompatibleModels(provider, key, diag);
    }

    const fallbackStatic = isGroq
      ? ["llama-3.1-8b-instant", "qwen/qwen3-32b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile"]
      : ["openrouter/free", "meta-llama/llama-3.3-70b-instruct:free"];

    const candidates = Array.from(new Set([
      (cfg.workingProvider === provider && cfg.workingModel && (!liveList.length || liveList.includes(cfg.workingModel))) ? cfg.workingModel : "",
      chosen,
      ...liveList.slice(0, 6),
      ...fallbackStatic
    ].filter(Boolean))).slice(0, 7);

    const postOnce = async (modelId, useJsonMode) => {
      const bodyObj = {
        model: modelId,
        temperature,
        messages: [
          { role: "system", content: systemPrompt + "\nIMPORTANT: Return ONLY valid JSON with no markdown or extra text." },
          { role: "user", content: userPrompt }
        ]
      };
      if (useJsonMode) bodyObj.response_format = { type: "json_object" };
      return await safeFetch(endpoint, { method: "POST", headers, body: JSON.stringify(bodyObj) }, 22000);
    };

    let lastErrMsg = "";
    for (let i = 0; i < candidates.length; i++) {
      const m = candidates[i];
      if (onProgress) onProgress(`⏳ يتصل بنموذج ${m} (${i + 1}/${candidates.length})...`);

      let r = await postOnce(m, isGroq);
      // If a model rejects response_format: json_object with 400, seamlessly retry without response_format!
      if (r.ok && r.res.status === 400 && isGroq) {
        let d400 = "";
        try { const j = await r.res.json(); d400 = (j.error && j.error.message) || ""; } catch (e) {}
        diag.push(`${provider}/${m}: HTTP 400 (${d400.slice(0, 65)}) -> retrying plain JSON`);
        r = await postOnce(m, false);
      }

      if (!r.ok) {
        diag.push(`${provider}/${m}: ${r.detail}`);
        lastErrMsg = r.isTimeout ? "تأخّر الخادم في الرد — جرّب مرة أخرى." : "تعذّر الوصول للخادم من المتصفح — تحقّق من الإنترنت.";
        continue;
      }
      if (r.res.ok) {
        const data = await r.res.json();
        const text = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
        // Strip <think>...</think> blocks if Qwen/DeepSeek reasoning model emits them!
        const cleanText = String(text).replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
        diag.push(`${provider}/${m}: OK (${r.sec}s)`);
        return { ok: true, provider, api: "chat", modelName: m, rawText: cleanText, sec: r.sec };
      }

      let detail = "";
      try { const j = await r.res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
      diag.push(`${provider}/${m}: HTTP ${r.res.status} (${r.sec}s) ${detail.slice(0, 80)}`);

      if (r.res.status === 401 || r.res.status === 403) {
        throw new Error(`المفتاح غير مقبول (${r.res.status}) — تأكّد من نسخه كاملاً من ${isGroq ? "console.groq.com/keys" : "openrouter.ai/keys"}.`);
      }
      if (r.res.status === 429) {
        lastErrMsg = "وصلت للحد المجاني المؤقت لهذا النموذج — يجرّب النموذج التالي...";
        continue;
      }
      lastErrMsg = `خطأ من ${provider} (HTTP ${r.res.status})`;
    }
    throw new Error(lastErrMsg || `تعذّر الاتصال بـ ${provider} (راجع تفاصيل الفحص الفني بالأسفل).`);
  }

  /* =========================================================
     PROVIDER 2: GOOGLE GEMINI (Live Model Discovery + Exact Interactions API + generateContent)
     ========================================================= */
  async function discoverGeminiModels(key, diag) {
    // Try header first, then ?key= query param
    const attempts = [
      { label: "models(header)", url: GEMINI_MODELS_URL, headers: { "x-goog-api-key": key } },
      { label: "models(query)", url: `${GEMINI_MODELS_URL}?key=${encodeURIComponent(key)}`, headers: {} }
    ];
    for (const a of attempts) {
      const r = await safeFetch(a.url, { method: "GET", headers: a.headers }, 8000);
      if (!r.ok) {
        diag.push(`${a.label}: ${r.detail}`);
        continue;
      }
      if (r.res.ok) {
        try {
          const data = await r.res.json();
          const list = (Array.isArray(data && data.models) ? data.models : [])
            .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
            .map((m) => String(m.name || "").replace(/^models\//, ""))
            .filter((n) => !n.includes("tts") && !n.includes("image") && !n.includes("embedding") && !n.includes("aqa"));
          diag.push(`${a.label}: HTTP 200 (${r.sec}s, ${list.length} models: ${list.slice(0, 6).join(", ")})`);
          return { list, authMode: a.label.includes("header") ? "header" : "query" };
        } catch (e) {}
      } else {
        let detail = "";
        try { const j = await r.res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
        diag.push(`${a.label}: HTTP ${r.res.status} (${r.sec}s) ${detail.slice(0, 70)}`);
        if (r.res.status === 401 || r.res.status === 403) break;
      }
    }
    return { list: [], authMode: "header" };
  }

  async function tryGeminiGenerateContent(key, modelName, systemPrompt, userPrompt, temperature, timeoutMs, authMode, diag) {
    const useQuery = authMode === "query";
    const url = useQuery
      ? `${GEMINI_MODELS_URL}/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(key)}`
      : `${GEMINI_MODELS_URL}/${encodeURIComponent(modelName)}:generateContent`;
    const headers = useQuery
      ? { "Content-Type": "application/json" }
      : { "Content-Type": "application/json", "x-goog-api-key": key };

    const genCfg = Object.assign(
      { temperature, responseMimeType: "application/json" },
      modelName.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}
    );

    const r = await safeFetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: genCfg
      })
    }, timeoutMs);

    if (!r.ok) {
      diag.push(`genContent/${modelName}: ${r.detail}`);
      return { ok: false, status: 0, isTimeout: r.isTimeout, isNetwork: r.isNetwork, detail: r.detail };
    }
    if (r.res.ok) {
      const data = await r.res.json();
      diag.push(`genContent/${modelName}: OK (${r.sec}s)`);
      return { ok: true, provider: "gemini", api: "generateContent", modelName, rawText: extractTextFromGeminiPayload(data), sec: r.sec };
    }
    let detail = "";
    try { const j = await r.res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
    diag.push(`genContent/${modelName}: HTTP ${r.res.status} (${r.sec}s) ${detail.slice(0, 75)}`);
    return { ok: false, status: r.res.status, detail };
  }

  async function tryGeminiInteractions(key, modelName, systemPrompt, userPrompt, timeoutMs, diag) {
    const combinedInput = `${systemPrompt}\n\n---\n${userPrompt}\n\nOutput ONLY valid JSON with no extra text.`;
    const r = await safeFetch(GEMINI_INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key
      },
      body: JSON.stringify({
        model: modelName,
        input: combinedInput
      })
    }, timeoutMs);

    if (!r.ok) {
      diag.push(`interactions/${modelName}: ${r.detail}`);
      return { ok: false, status: 0, isTimeout: r.isTimeout, isNetwork: r.isNetwork, detail: r.detail };
    }
    if (r.res.ok) {
      const data = await r.res.json();
      diag.push(`interactions/${modelName}: OK (${r.sec}s)`);
      return { ok: true, provider: "gemini", api: "interactions", modelName, rawText: extractTextFromGeminiPayload(data), sec: r.sec };
    }
    let detail = "";
    try { const j = await r.res.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
    diag.push(`interactions/${modelName}: HTTP ${r.res.status} (${r.sec}s) ${detail.slice(0, 75)}`);
    return { ok: false, status: r.res.status, detail };
  }

  async function callGeminiProvider(key, systemPrompt, userPrompt, temperature, onProgress, diag, isPing) {
    const userChoice = cfg.model || "auto";
    const plan = [];
    const seen = new Set();
    const addStep = (api, model, timeoutMs, authMode = "header") => {
      if (!api || !model) return;
      const k = `${api}::${model}`;
      if (seen.has(k)) return;
      seen.add(k);
      plan.push({ api, model, timeoutMs, authMode });
    };

    // 1. If we already know a fast proven route, try it FIRST!
    if (cfg.workingProvider === "gemini" && cfg.workingApi && cfg.workingModel && (userChoice === "auto" || userChoice === cfg.workingModel)) {
      addStep(cfg.workingApi, cfg.workingModel, cfg.workingModel.includes("hydrogen") ? 65000 : 20000);
    }

    // 2. Discover live models directly from Google (takes ~1-2s when reachable!)
    if (!plan.length || isPing) {
      if (onProgress) onProgress("🔎 يفحص النماذج المتاحة لمفتاحك في Google...");
      const disc = await discoverGeminiModels(key, diag);
      const preferredOrder = [
        "gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-2.0-flash",
        "gemini-flash-latest",
        "gemini-4-hydrogen"
      ];
      for (const p of preferredOrder) {
        if (disc.list.includes(p)) {
          addStep("generateContent", p, p.includes("hydrogen") ? 65000 : 18000, disc.authMode);
        }
      }
      // Also pick any other flash/lite model Google listed
      const extraFast = disc.list.find((n) => (n.includes("flash") || n.includes("lite")) && !seen.has(`generateContent::${n}`));
      if (extraFast) addStep("generateContent", extraFast, 18000, disc.authMode);
    }

    // 3. Official Interactions API fallback (exact cURL quickstart format!)
    if (userChoice === "gemini-4-hydrogen") {
      plan.unshift({ api: "interactions", model: "gemini-4-hydrogen", timeoutMs: 65000, authMode: "header" });
    } else {
      addStep("interactions", "gemini-4-hydrogen", 65000, "header");
      addStep("generateContent", "gemini-2.5-flash", 15000, "header");
      addStep("interactions", "gemini-2.5-flash", 15000, "header");
    }

    let lastStatus = 0;
    let lastDetail = "";
    let anyTimeout = false;
    let anyNetwork = false;

    for (let i = 0; i < plan.length; i++) {
      const s = plan[i];
      if (onProgress) onProgress(`⏳ يجرب ${s.model} (${i + 1}/${plan.length})...`);
      const res = s.api === "interactions"
        ? await tryGeminiInteractions(key, s.model, systemPrompt, userPrompt, s.timeoutMs, diag)
        : await tryGeminiGenerateContent(key, s.model, systemPrompt, userPrompt, temperature, s.timeoutMs, s.authMode, diag);

      if (res.ok) return res;
      if (res.status === 429) throw new Error("وصلت للحد المجاني المؤقت الآن — انتظر دقيقة وجرّب مرة أخرى.");
      if (res.isTimeout) anyTimeout = true;
      if (res.isNetwork) anyNetwork = true;
      if (res.status) lastStatus = res.status;
      if (res.detail) lastDetail = res.detail;
    }

    if (lastStatus === 401 || lastStatus === 403) {
      throw new Error("مفتاح Google مرفوض — تأكّد من نسخه كاملاً أو استخدم مفتاح Groq المجاني (يبدأ بـ gsk_).");
    }
    if (anyTimeout) {
      throw new Error("خادم Google لم يرد في الوقت المحدد من شبكتك — جرّب مفتاح Groq المجاني (يرد في نصف ثانية، التفاصيل بالأسفل).");
    }
    if (anyNetwork) {
      throw new Error("المتصفح لم يستطع الوصول لخادم Google — جرّب مفتاح Groq المجاني (التفاصيل بالأسفل).");
    }
    throw new Error(`فشل الاتصال بـ Google (${lastStatus || "خطأ"})${lastDetail ? " — " + lastDetail.slice(0, 80) : ""}`);
  }

  /* =========================================================
     UNIFIED CALL ROUTER
     ========================================================= */
  async function callAiJson(systemPrompt, userPrompt, temperature = 0.25, onProgress = null, isPing = false) {
    const key = (cfg.apiKey || "").replace(/\s+/g, "").trim();
    if (!key) {
      openTutorConfigModal();
      throw new Error("أضف مفتاح الذكاء الاصطناعي المجاني أولاً (Groq أو Gemini).");
    }
    if (key.length < 24) {
      throw new Error("المفتاح يبدو ناقصاً — انسخه كاملاً من زر النسخ.");
    }
    if (!navigator.onLine) {
      throw new Error("📡 المعلم الذكي يحتاج إنترنت لحظة الاستخدام فقط.");
    }

    const provider = detectProvider(key);
    const diag = [`Provider: ${provider} | Key: ${key.slice(0, 6)}...(${key.length} chars)`];
    lastDiagLines = diag;

    const startedAt = performance.now();
    try {
      const winner = (provider === "groq" || provider === "openrouter")
        ? await callOpenAiCompatible(provider, key, systemPrompt, userPrompt, temperature, onProgress, diag, isPing)
        : await callGeminiProvider(key, systemPrompt, userPrompt, temperature, onProgress, diag, isPing);

      cfg.workingProvider = winner.provider;
      cfg.workingApi = winner.api;
      cfg.workingModel = winner.modelName;
      saveCfg();

      if (!winner.rawText) throw new Error("لم يرجع المعلم الذكي نصاً مفهوماً — جرّب مرة أخرى.");
      const parsed = parseStrictJsonObject(winner.rawText);
      parsed._elapsedSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));
      parsed._usedModel = winner.modelName;
      parsed._provider = winner.provider;
      renderDiagBox(diag, isPing);
      return parsed;
    } catch (err) {
      renderDiagBox(diag, true);
      throw err;
    }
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

    return await callAiJson(sysPrompt, userPrompt, 0.25);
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
     2. DEEP PEDAGOGICAL GRAMMAR EXPLAINER ("🤖 لماذا جاءت هكذا؟" — V14.0)
     Explains sentence architecture in depth, cases, hard words, 2-3 practical examples + common mistake!
     ========================================================= */
  async function explainGermanGrammar(opts, onProgress = null) {
    const targetText = String((opts && opts.targetText) || "").trim();
    const contextSentence = String((opts && opts.contextSentence) || targetText).trim();
    const kind = (opts && opts.kind) || "sentence";
    if (!targetText) throw new Error("لا يوجد نص لشرحه.");

    const cacheKey = `v14::${kind}::${targetText}::${contextSentence}`;
    if (!opts.bypassCache && explainCache.has(cacheKey)) return explainCache.get(cacheKey);

    const sysPrompt =
      "You are a master German DaF teacher explaining in rich, crystal-clear Arabic for an Arabic-speaking A2+/B1 learner aiming for B2. " +
      "Give a genuinely illuminating, thorough yet structured grammatical breakdown — NOT a superficial one-liner! " +
      "Return STRICT valid JSON with this exact schema:\n" +
      "{\n" +
      '  "ruleNameAr": string (clear Arabic title + German grammar term, e.g. "جملة السبب وترتيب الفعل — Nebensatz + Verbklammer"),\n' +
      '  "whyAr": string (3 to 5 clear Arabic sentences explaining: 1) exact sentence architecture & verb position 1/2/end, 2) WHY each case Nominativ/Akkusativ/Dativ/Genitiv or adjective ending appeared, 3) subtle nuance or connector logic),\n' +
      '  "breakdown": [\n' +
      '    { "part": string (German phrase/segment), "roleAr": string (exact grammatical function & Kasus/Tense in Arabic) }\n' +
      "  ],\n" +
      '  "hardWords": [\n' +
      '    { "wordDe": string (difficult word, adverb, prefix verb, or idiom from the sentence), "meaningAr": string, "noteAr": string (gender/case/separable prefix or usage nuance) }\n' +
      "  ],\n" +
      '  "examples": [\n' +
      '    { "de": string (fresh, natural A2+/B1 daily German sentence using the EXACT same grammar rule), "ar": string (natural Arabic translation), "focusAr": string (short 3-6 word pointer to the rule in this example) }\n' +
      "  ],\n" +
      '  "commonMistakeAr": string (1 classic mistake Arabic learners make with this exact rule + how to remember the right pattern)\n' +
      "}\n" +
      "Always provide 2 to 3 distinct items in `examples` and 2 to 4 key items in `hardWords`. Output ONLY valid JSON.";

    const userPrompt = kind === "word"
      ? `Deeply explain why the German word/expression "${targetText}" takes this exact form, case, ending, or position inside this sentence, plus its hard nuances and 3 parallel examples:\n"${contextSentence}"`
      : `Deeply dissect the full grammar structure, verb positions, cases (Nominativ/Akkusativ/Dativ), difficult words/adverbs, and give 3 fresh parallel German examples for this sentence:\n"${contextSentence}"`;

    const result = await callAiJson(sysPrompt, userPrompt, 0.25, onProgress, false);
    explainCache.set(cacheKey, result);
    return result;
  }

  function renderGrammarExplainHtml(res) {
    const parts = Array.isArray(res.breakdown) ? res.breakdown : [];
    const hardWords = Array.isArray(res.hardWords) ? res.hardWords : [];
    const examples = Array.isArray(res.examples) && res.examples.length
      ? res.examples
      : (res.miniExampleDe ? [{ de: res.miniExampleDe, ar: res.miniExampleAr || "", focusAr: "" }] : []);

    const chunksHtml = parts.length
      ? `<div style="font-size:11.6px; font-weight:800; color:var(--text-secondary); margin:9px 0 5px;">🧩 تفكيك التركيب خطوة بخطوة:</div>
         <div class="syntax-chunks" style="margin:0 0 8px;">
          ${parts.map((c) => `
            <div class="syntax-chunk">
              <span class="part">${esc(c.part)}</span>
              <span class="role">${esc(c.roleAr)}</span>
            </div>
          `).join("")}
        </div>`
      : "";

    const hardWordsHtml = hardWords.length
      ? `<div class="ai-hardwords-box">
          <div style="font-size:11.6px; font-weight:800; color:var(--accent); margin-bottom:5px;">💎 الكلمات والتعبيرات الصعبة والمهمة:</div>
          <div class="ai-hardwords-list">
            ${hardWords.map((hw) => `
              <div class="ai-hardword-item">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                  <strong class="ltr-isolate" style="font-family:var(--font-de); font-size:13.6px;">${esc(hw.wordDe)}</strong>
                  <span style="font-size:12px; font-weight:800; color:var(--accent);">${esc(hw.meaningAr)}</span>
                </div>
                ${hw.noteAr ? `<div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">${esc(hw.noteAr)}</div>` : ""}
              </div>
            `).join("")}
          </div>
        </div>`
      : "";

    const examplesHtml = examples.length
      ? `<div style="margin-top:9px;">
          <div style="font-size:11.6px; font-weight:800; color:var(--success); margin-bottom:5px;">🌟 أمثلة تطبيقية على نفس القاعدة (${examples.length}):</div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${examples.map((ex) => `
              <div class="ai-mini-example" style="margin-top:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                  <span class="ltr-isolate" style="font-family:var(--font-de); font-weight:700; font-size:13.4px;">${esc(ex.de)}</span>
                  <button type="button" class="icon-btn" data-ai-speak="${esc(ex.de)}" title="نطق المثال" style="width:26px;height:26px;font-size:12px;flex-shrink:0;">🔊</button>
                </div>
                ${ex.ar ? `<div style="font-size:12px; color:var(--text-secondary); margin-top:2px;">${esc(ex.ar)}</div>` : ""}
                ${ex.focusAr ? `<div style="font-size:11px; color:var(--info); font-weight:700; margin-top:2px;">↳ ${esc(ex.focusAr)}</div>` : ""}
              </div>
            `).join("")}
          </div>
        </div>`
      : "";

    const mistakeHtml = res.commonMistakeAr
      ? `<div class="ai-tutor-tip" style="margin-top:9px;">⚠️ <strong>انتبه من خطأ شائع:</strong> ${esc(res.commonMistakeAr)}</div>`
      : "";

    return `
      <div class="ai-explain-result">
        <div class="ai-explain-title">🤖 ${esc(res.ruleNameAr || "التحليل النحوي المفصّل")}</div>
        <p class="ai-explain-why">${esc(res.whyAr)}</p>
        ${chunksHtml}
        ${hardWordsHtml}
        ${examplesHtml}
        ${mistakeHtml}
      </div>
    `;
  }

  /* =========================================================
     2B. GENIUS AI MNEMONIC GENERATOR (Cognitive Memory Encoding — V14.0)
     ========================================================= */
  async function generateGeniusMnemonic(opts) {
    const wordDe = String((opts && opts.wordDe) || "").trim();
    const meaningAr = String((opts && opts.meaningAr) || "").trim();
    const lemma = String((opts && opts.lemma) || "").trim();
    const grammarNote = String((opts && opts.grammarNote) || "").trim();
    const sentenceDe = String((opts && opts.sentenceDe) || "").trim();
    if (!wordDe) throw new Error("لا توجد كلمة لتوليد جسر تذكّر لها.");

    const sysPrompt =
      "You are a world-champion cognitive memory coach & German linguist specializing in Arabic/Egyptian-Arabic learners. " +
      "Create ONE GENIUS, unforgettable mnemonic hook that permanently glues the German word's SOUND, MEANING, and (if it's a noun) GENDER into long-term memory!\n" +
      "Techniques to combine smartly (pick the strongest angle, never be generic or boring):\n" +
      "1) Clever phonetic sound-alike bridge to Arabic or Egyptian Arabic (تشابه صوتي ذكي ومضحك/غريب).\n" +
      "2) Vivid, exaggerated, concrete 1-sentence visual movie scene (مشهد بصري حي وغريب يلتصق بالذهن).\n" +
      "3) Etymological/Wortbildung German root breakdown if compound/prefixed (e.g. ver-zichten, auf-fallen, vor-stellen).\n" +
      "4) If it's a noun (der/die/das), weave a gender visual cue (der=أسد/عملاق أزرق، die=ملكة/وردة حمراء، das=روبوت/صندوق أخضر).\n" +
      "Return STRICT valid JSON:\n" +
      "{\n" +
      '  "compactMnemonicAr": string (the complete genius mnemonic in 1-2 punchy, memorable Arabic sentences, max 190 chars, ready to save directly in Anki!),\n' +
      '  "techniqueAr": string (short label: e.g. "جسر صوتي + مشهد بصري" or "تفكيك جذري + صورة"),\n' +
      '  "genderCueAr": string (optional short gender memory hook if noun, else "")\n' +
      "}\n" +
      "Output ONLY valid JSON.";

    const userPrompt =
      `German word: "${wordDe}"\nLemma/Info: "${lemma || wordDe}"\nArabic meaning: "${meaningAr}"\nGrammar note: "${grammarNote}"\nContext sentence: "${sentenceDe}"`;

    return await callAiJson(sysPrompt, userPrompt, 0.72);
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
        window.LBApp.showToast("أضف مفتاح المعلم الذكي المجاني أولاً (Groq أو Gemini) 🤖");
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
     3. SETTINGS MODAL (#aiTutorModal) + ULTRA-FAST PING TEST
     ========================================================= */
  function setModalBanner(text, cls) {
    const box = document.getElementById("aiTutorModalStatusBox");
    if (!box) return;
    box.textContent = text;
    box.className = `cloud-status-banner ${cls || ""}`;
  }

  function updateAiTutorStatusUI() {
    const ok = isConfigured();
    const prov = ok ? detectProvider(cfg.apiKey) : "";
    const provText = ok ? providerLabelAr(prov) : "";
    const shownModel = cfg.workingModel || (cfg.model === "auto" ? "تلقائي" : cfg.model);

    const sub = document.getElementById("settingsAiTutorSubText");
    if (sub) {
      sub.textContent = ok
        ? `✅ مفعّل (${provText} • ${shownModel})`
        : "غير مفعّل بعد — يدعم مفتاح Groq المجاني السريع (gsk_) أو Gemini";
    }
    setModalBanner(
      ok
        ? `✅ المفتاح محفوظ (${provText} • ${shownModel}) — اضغط «⚡ اختبار» للتأكّد`
        : "غير مربوط بعد — الصق مفتاح Groq المجاني (الأسرع) أو مفتاح Gemini",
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
    renderDiagBox(lastDiagLines, false);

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
      window.LBUtils.wireModal("aiTutorModal", { closeBtnId: "closeAiTutorModalBtn", onClose: closeTutorConfigModal });

      const visBtn = document.getElementById("aiTutorToggleVisBtn");
      const keyInp = document.getElementById("aiTutorKeyInput");
      if (visBtn && keyInp) {
        visBtn.addEventListener("click", () => {
          const isPwd = keyInp.type === "password";
          keyInp.type = isPwd ? "text" : "password";
          visBtn.textContent = isPwd ? "🙈" : "👁️";
        });
      }

      const copyDiagBtn = document.getElementById("aiTutorCopyDiagBtn");
      if (copyDiagBtn) {
        copyDiagBtn.addEventListener("click", async () => {
          const txt = lastDiagLines.join("\n");
          if (!txt) return;
          try {
            await navigator.clipboard.writeText(txt);
            window.LBApp.showToast("تم نسخ تقرير الفحص الفني 📋✓");
          } catch (e) {
            window.LBApp.showToast("حدّد النص وانسخه يدوياً.");
          }
        });
      }

      document.getElementById("aiTutorSaveBtn").addEventListener("click", () => {
        const newKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
        const newModel = document.getElementById("aiTutorModelSelect")?.value || "auto";
        if (newKey !== cfg.apiKey || newModel !== cfg.model) {
          cfg.workingProvider = "";
          cfg.workingApi = "";
          cfg.workingModel = "";
        }
        cfg.apiKey = newKey;
        cfg.model = newModel;
        saveCfg();
        if (isConfigured()) {
          if (window.LBSfx) window.LBSfx.playCorrect();
          window.LBApp.showToast(`✅ تم حفظ المفتاح (${providerLabelAr(detectProvider(newKey))}) 🤖`);
          closeTutorConfigModal(false);
        } else {
          window.LBApp.showToast("يرجى لصق المفتاح الصحيح أولاً.");
        }
      });

      const testBtn = document.getElementById("aiTutorTestBtn");
      if (testBtn) {
        testBtn.addEventListener("click", async () => {
          const newKey = (document.getElementById("aiTutorKeyInput")?.value || "").replace(/\s+/g, "").trim();
          const newModel = document.getElementById("aiTutorModelSelect")?.value || "auto";
          cfg.apiKey = newKey;
          cfg.model = newModel;
          cfg.workingProvider = "";
          cfg.workingApi = "";
          cfg.workingModel = "";
          saveCfg();

          if (!isConfigured()) { window.LBApp.showToast("الصق المفتاح أولاً قبل الاختبار."); return; }

          testBtn.disabled = true;
          const oldTxt = testBtn.textContent;
          testBtn.textContent = "⏳ يختبر...";
          setModalBanner(`⏳ يختبر الاتصال بـ ${providerLabelAr(detectProvider(newKey))}...`, "is-syncing");

          try {
            // Ultra-fast 1-line JSON ping so test finishes in ~0.5 - 3 seconds!
            const res = await callAiJson(
              'You are a connectivity test. Reply ONLY with strict JSON: {"ok":true,"status":"ready"}',
              'Ping. Return {"ok":true,"status":"ready"}',
              0.0,
              (msg) => setModalBanner(msg, "is-syncing"),
              true
            );
            if (res && res.ok) {
              if (window.LBSfx) window.LBSfx.playCorrect();
              const okMsg = `✅ شغّال بنجاح في ${res._elapsedSec} ثانية! (${providerLabelAr(res._provider)} • ${res._usedModel})`;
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
          lastDiagLines = [];
          try { localStorage.removeItem(KEY_STORAGE); } catch (e) {}
          const inp = document.getElementById("aiTutorKeyInput");
          if (inp) inp.value = "";
          renderDiagBox([], false);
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
    generateGeniusMnemonic,
    wireInlineExplainTrigger,
    wireSpeakButtons,
    updateAiTutorStatusUI
  };
})();
