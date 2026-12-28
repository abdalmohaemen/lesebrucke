/* LeseBrücke V12.1 PWA Lifecycle Manager (Install App, Silent Background Updates, Theme-Color Sync)
   - Works seamlessly on GitHub Pages (HTTPS) & localhost (127.0.0.1)
   - Gracefully degrades with ZERO errors on file:// or exported Standalone single-file HTML! */
window.LBPwa = (function () {
  const APP_VERSION = "14.5.4";
  let swReg = null;
  let waitingWorker = null;
  let deferredInstallPrompt = null;
  let reloadingForUpdate = false;

  const THEME_COLORS = {
    dark: "#000000",
    slate: "#0b1120",
    sepia: "#f4ecd8",
    light: "#f7f4ee"
  };

  function isStandaloneSingleFile() {
    return location.protocol === "file:" || !!document.getElementById("lbCleanBodyTpl");
  }

  function isInstalledPwa() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
  }

  function syncThemeColorMeta(themeName) {
    const color = THEME_COLORS[themeName] || "#000000";
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", color);
  }

  function showUpdateBanner(worker, remoteVer) {
    waitingWorker = worker || waitingWorker;
    const banner = document.getElementById("pwaUpdateBanner");
    const txt = document.getElementById("pwaUpdateBannerText");
    if (!banner) return;
    if (txt) {
      txt.innerHTML = remoteVer
        ? `✨ يتوفر إصدار أحدث (<strong>V${remoteVer}</strong>) جاهز أوفلاين!`
        : "✨ تم تحميل إصدار أحدث من المنصة — جاهز للتفعيل الفوري!";
    }
    banner.classList.add("open");
    if (window.LBSfx) window.LBSfx.vibrate(18);
  }

  async function forceCleanReload(showMsg = true) {
    if (isStandaloneSingleFile()) {
      window.location.reload();
      return;
    }
    if (showMsg && window.LBApp && window.LBApp.showToast) {
      window.LBApp.showToast("🧹 جارٍ مسح كاش التطبيق القديم وسحب أحدث نسخة (تقدّمك وقصصك محفوظة 100%)...");
    }
    try {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
      }
    } catch (e) {}
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith("lesebruecke-pwa-")).map((k) => caches.delete(k)));
      }
    } catch (e) {}
    const cleanBase = window.location.origin + window.location.pathname;
    window.location.replace(`${cleanBase}?_lb_refresh=${Date.now()}`);
  }

  async function applyPendingUpdate() {
    const targetWorker = waitingWorker || (swReg && swReg.waiting);
    if (targetWorker) {
      targetWorker.postMessage({ type: "SKIP_WAITING" });
      return;
    }
    await forceCleanReload(true);
  }

  function updatePwaStatusUI() {
    const statusEl = document.getElementById("settingsPwaStatusText");
    const installBtn = document.getElementById("settingsInstallPwaBtn");
    const shelfInstallBtn = document.getElementById("shelfInstallPwaBtn");

    const installed = isInstalledPwa();
    const swActive = !!(swReg && swReg.active);

    if (statusEl) {
      if (isStandaloneSingleFile()) {
        statusEl.textContent = `الإصدار V${APP_VERSION} • وضع الملف المستقل أوفلاين`;
      } else if (installed) {
        statusEl.textContent = `الإصدار V${APP_VERSION} • ✅ مثبّت كتطبيق أوفلاين (تحديث تلقائي مفعّل)`;
      } else if (swActive) {
        statusEl.textContent = `الإصدار V${APP_VERSION} • ✅ جاهز للعمل أوفلاين 100% والتثبيت كتطبيق`;
      } else {
        statusEl.textContent = `الإصدار V${APP_VERSION} • وضع المتصفح`;
      }
    }

    const showInstall = !!deferredInstallPrompt && !installed;
    if (installBtn) installBtn.style.display = showInstall ? "inline-flex" : "none";
    if (shelfInstallBtn) shelfInstallBtn.style.display = showInstall ? "flex" : "none";
  }

  async function triggerInstallPrompt() {
    if (!deferredInstallPrompt) {
      window.LBApp.showToast("لتثبيت التطبيق يدوياً: افتح قائمة المتصفح (⋮) واختر «إضافة إلى الشاشة الرئيسية / Install App».");
      return;
    }
    try {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === "accepted") {
        window.LBApp.showToast("🎉 جارٍ تثبيت LeseBrücke كتطبيق على جهازك!");
        if (window.LBSfx) window.LBSfx.playCelebrate();
      }
      deferredInstallPrompt = null;
      updatePwaStatusUI();
    } catch (e) {}
  }

  async function checkForUpdatesNow(silent = false) {
    if (isStandaloneSingleFile()) {
      if (!silent) window.LBApp.showToast("أنت تستخدم نسخة HTML مستقلة محلية — التحديث التلقائي يعمل على رابط GitHub Pages.");
      return;
    }
    if (!navigator.onLine) {
      if (!silent) window.LBApp.showToast("📡 لا يوجد اتصال بالإنترنت للتحقق من التحديثات حالياً.");
      return;
    }

    try {
      let remoteVer = null;
      let hashChanged = false;
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
        if (res && res.ok) {
          const data = await res.json();
          if (data && data.version && data.version !== APP_VERSION) {
            remoteVer = data.version;
          }
          const prevHash = localStorage.getItem("lb_active_assets_hash_v1") || "";
          if (data && data.assetsHash) {
            if (prevHash && prevHash !== data.assetsHash) hashChanged = true;
            localStorage.setItem("lb_active_assets_hash_v1", data.assetsHash);
          }
        }
      } catch (e) {}

      if (swReg) {
        await swReg.update();
        if (swReg.waiting) {
          showUpdateBanner(swReg.waiting, remoteVer);
          return;
        }
        if (swReg.installing) {
          const installingWorker = swReg.installing;
          if (!silent) {
            window.LBApp.showToast(
              remoteVer
                ? `⏳ جارٍ تحميل التحديث (V${remoteVer}) في الخلفية... سيظهر زر التفعيل فور اكتماله.`
                : "⏳ جارٍ تحميل تحديث جديد في الخلفية... سيظهر زر التفعيل فور اكتماله."
            );
          }
          installingWorker.addEventListener("statechange", () => {
            if (installingWorker.state === "installed" && navigator.serviceWorker.controller) {
              showUpdateBanner(installingWorker, remoteVer);
            }
          });
          return;
        }
      }

      if (remoteVer || hashChanged) {
        showUpdateBanner(null, remoteVer || APP_VERSION);
      } else if (!silent) {
        window.LBApp.showToast(`✅ منصتك على أحدث إصدار بالفعل (V${APP_VERSION})`);
      }
    } catch (e) {
      if (!silent) window.LBApp.showToast("تعذّر التحقق من التحديثات حالياً.");
    }
  }

  async function registerServiceWorker() {
    if (isStandaloneSingleFile()) return;
    if (!("serviceWorker" in navigator)) return;

    try {
      const reg = await navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" });
      swReg = reg;

      if (reg.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(reg.waiting);
      }

      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            showUpdateBanner(newWorker);
          }
        });
      });

      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloadingForUpdate) return;
        reloadingForUpdate = true;
        window.location.reload();
      });

      // Periodic silent check when user returns to the app after >30 min
      let lastCheckTs = Date.now();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && navigator.onLine && Date.now() - lastCheckTs > 30 * 60 * 1000) {
          lastCheckTs = Date.now();
          reg.update().catch(() => {});
        }
      });

      updatePwaStatusUI();
    } catch (err) {
      // Quietly continue if running in restricted context
      updatePwaStatusUI();
    }
  }

  function init() {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      updatePwaStatusUI();
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      updatePwaStatusUI();
      window.LBApp.showToast("✅ تم تثبيت LeseBrücke كتطبيق بنجاح!");
    });

    const applyBtn = document.getElementById("pwaApplyUpdateBtn");
    if (applyBtn) applyBtn.addEventListener("click", applyPendingUpdate);

    const dismissBtn = document.getElementById("pwaDismissUpdateBtn");
    if (dismissBtn) {
      dismissBtn.addEventListener("click", () => {
        const b = document.getElementById("pwaUpdateBanner");
        if (b) b.classList.remove("open");
      });
    }

    const checkBtn = document.getElementById("settingsCheckUpdateBtn");
    if (checkBtn) checkBtn.addEventListener("click", () => checkForUpdatesNow(false));

    const forceBtn = document.getElementById("settingsForceRefreshBtn");
    if (forceBtn) forceBtn.addEventListener("click", () => forceCleanReload(true));

    // Clean temporary refresh query param from URL bar cleanly after reload
    try {
      if (window.location.search.includes("_lb_refresh=")) {
        window.history.replaceState(null, "", window.location.pathname + window.location.hash);
      }
    } catch (e) {}

    const setInstallBtn = document.getElementById("settingsInstallPwaBtn");
    if (setInstallBtn) setInstallBtn.addEventListener("click", triggerInstallPrompt);

    const theme = (window.LBStorage && window.LBStorage.getState().settings.theme) || "dark";
    syncThemeColorMeta(theme);

    registerServiceWorker();
    updatePwaStatusUI();
  }

  return {
    APP_VERSION,
    init,
    syncThemeColorMeta,
    triggerInstallPrompt,
    checkForUpdatesNow,
    forceCleanReload,
    updatePwaStatusUI,
    canInstall: () => !!deferredInstallPrompt && !isInstalledPwa()
  };
})();
