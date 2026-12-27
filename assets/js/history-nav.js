/* LeseBrücke V4.3 Native History & Android Swipe-Back Navigation Engine
   - Intercepts system Swipe Back to close open popups/modals/drawers/focus-mode first,
     then navigate back through previous in-app views/stories/filters.
   - Double-back guard on Home screen prevents accidental browser exit.
   - 100% compatible with http://, file://, and Standalone Single-File HTML. */
window.LBHistory = (function () {
  let armed = false;
  let seq = 0;
  const stack = []; // Mirrors browser history above Slot 0 (exit_guard)
  const overlayClosers = {};
  let viewRestorer = null;
  let currentViewGetter = null;
  let transientCloser = null; // Lightweight tooltips (like secMiniPill) that don't push history
  let pendingUnwindReplace = null;

  function safeReplace(stateObj) {
    try {
      window.history.replaceState(stateObj, "");
    } catch (e) {}
  }

  function safePush(stateObj) {
    try {
      window.history.pushState(stateObj, "");
    } catch (e) {}
  }

  function armIfNeeded() {
    if (armed) return;
    armed = true;
    const base = currentViewGetter
      ? currentViewGetter()
      : { view: "library", storyId: null, cat: "all" };

    // Slot 0: Exit Guard
    safeReplace({ lb: true, kind: "exit_guard", id: 0 });

    // Slot 1: Current root view (pushed inside user gesture so Chrome honors it!)
    const rootEntry = {
      id: ++seq,
      kind: "view",
      view: base.view || "library",
      storyId: base.storyId || null,
      cat: base.cat || "all",
      scrollY: window.scrollY || 0
    };
    stack.length = 0;
    stack.push(rootEntry);
    safePush({ lb: true, kind: "view", id: rootEntry.id });
  }

  function findTopViewEntry() {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].kind === "view") return stack[i];
    }
    return null;
  }

  function saveCurrentScroll() {
    const topView = findTopViewEntry();
    if (topView) topView.scrollY = window.scrollY || 0;
  }

  function sameView(a, b) {
    if (!a || !b) return false;
    return (
      a.view === b.view &&
      (a.storyId || null) === (b.storyId || null) &&
      (a.cat || "all") === (b.cat || "all")
    );
  }

  function pushView(viewInfo) {
    armIfNeeded();
    saveCurrentScroll();

    const normalized = {
      view: viewInfo.view || "library",
      storyId: viewInfo.storyId || null,
      cat: viewInfo.cat || "all"
    };

    const top = stack[stack.length - 1];

    // If an overlay (e.g. Shelf Drawer or Side Dot) is currently on top,
    // replace that overlay slot cleanly with the new view (prevents returning to an open drawer!)
    if (top && top.kind === "overlay") {
      // Collapse any stacked overlays first except the topmost one we are replacing
      let extraOverlays = 0;
      while (stack.length > 1 && stack[stack.length - 1].kind === "overlay") {
        stack.pop();
        extraOverlays++;
      }
      const prevView = findTopViewEntry();
      if (sameView(prevView, normalized)) {
        // Navigating to the exact same view that was already under the overlay -> just unwind overlays
        if (extraOverlays > 0) window.history.go(-extraOverlays);
        return;
      }
      const entry = Object.assign({ id: ++seq, kind: "view", scrollY: 0 }, normalized);
      if (extraOverlays <= 1) {
        stack.push(entry);
        safeReplace({ lb: true, kind: "view", id: entry.id });
      } else {
        // Multiple nested overlays: unwind (extraOverlays - 1) browser entries, then replace remaining slot cleanly!
        stack.push(entry);
        pendingUnwindReplace = entry;
        try {
          window.history.go(-(extraOverlays - 1));
        } catch (e) {
          pendingUnwindReplace = null;
          safeReplace({ lb: true, kind: "view", id: entry.id });
        }
      }
      return;
    }

    if (top && top.kind === "view" && sameView(top, normalized)) {
      return; // Already on this exact view; no duplicate history entry
    }

    const entry = Object.assign({ id: ++seq, kind: "view", scrollY: 0 }, normalized);
    stack.push(entry);
    safePush({ lb: true, kind: "view", id: entry.id });
  }

  function pushOverlay(name) {
    armIfNeeded();
    const top = stack[stack.length - 1];
    if (top && top.kind === "overlay" && top.overlay === name) {
      return; // Idempotent: already open at top of stack
    }
    const entry = { id: ++seq, kind: "overlay", overlay: name };
    stack.push(entry);
    safePush({ lb: true, kind: "overlay", id: entry.id, overlay: name });
  }

  function replaceOverlay(oldName, newName) {
    armIfNeeded();
    const top = stack[stack.length - 1];
    if (top && top.kind === "overlay" && top.overlay === oldName) {
      const entry = { id: ++seq, kind: "overlay", overlay: newName };
      stack[stack.length - 1] = entry;
      safeReplace({ lb: true, kind: "overlay", id: entry.id, overlay: newName });
    } else {
      pushOverlay(newName);
    }
  }

  // Called when the user closes an overlay via its own UI button (✕ / backdrop) instead of Swipe Back
  function popOverlay(name) {
    if (!armed || stack.length === 0) return;
    let idx = -1;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].kind === "overlay" && stack[i].overlay === name) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return;

    const delta = stack.length - idx;
    // Close any overlays sitting above `name` as well
    for (let i = stack.length - 1; i > idx; i--) {
      const item = stack[i];
      if (item.kind === "overlay" && overlayClosers[item.overlay]) {
        try { overlayClosers[item.overlay](); } catch (e) {}
      }
    }
    stack.splice(idx);
    try {
      window.history.go(-delta);
    } catch (e) {}
  }

  function popOverlays(names) {
    if (!armed || !Array.isArray(names) || names.length === 0) return;
    let minIdx = stack.length;
    names.forEach((name) => {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].kind === "overlay" && stack[i].overlay === name) {
          if (i < minIdx) minIdx = i;
          break;
        }
      }
    });
    if (minIdx >= stack.length) return;
    const delta = stack.length - minIdx;
    stack.splice(minIdx);
    try {
      window.history.go(-delta);
    } catch (e) {}
  }

  function goBackOrHome(fallbackHomeFn) {
    if (armed && stack.length > 1) {
      const prev = stack[stack.length - 2];
      if (prev && prev.kind === "view" && prev.view === "library") {
        window.history.back();
        return;
      }
    }
    if (typeof fallbackHomeFn === "function") fallbackHomeFn();
  }

  function onPopState(e) {
    if (pendingUnwindReplace) {
      const target = pendingUnwindReplace;
      pendingUnwindReplace = null;
      safeReplace({ lb: true, kind: "view", id: target.id });
      return;
    }
    const st = e.state;

    // 1. If a lightweight non-history tooltip (e.g. secondary word pill) is open, close it first
    if (transientCloser && transientCloser()) {
      const topNow = stack[stack.length - 1];
      if (topNow) safePush({ lb: true, kind: topNow.kind, id: topNow.id });
      return;
    }

    // 2. Already synchronized with our internal stack (triggered by UI close button calling history.go)
    const currentTop = stack[stack.length - 1];
    if (st && currentTop && st.id === currentTop.id) {
      return;
    }

    // 3. Reached Slot 0 (Exit Guard on Home screen)
    if (!st || st.kind === "exit_guard" || st.id === 0) {
      // Close any remaining overlays cleanly
      while (stack.length > 0 && stack[stack.length - 1].kind === "overlay") {
        const ov = stack.pop();
        if (overlayClosers[ov.overlay]) {
          try { overlayClosers[ov.overlay](); } catch (err) {}
        }
      }
      // If user somehow landed at exit_guard while not on home library, go to home library instead of exiting!
      const cur = currentViewGetter ? currentViewGetter() : { view: "library", cat: "all" };
      if (cur.view !== "library" || (cur.cat && cur.cat !== "all")) {
        const homeEntry = { id: ++seq, kind: "view", view: "library", storyId: null, cat: "all", scrollY: 0 };
        stack.length = 0;
        stack.push(homeEntry);
        safePush({ lb: true, kind: "view", id: homeEntry.id });
        if (viewRestorer) viewRestorer(homeEntry);
        return;
      }

      // Already on Home root -> Double-Back Exit Guard!
      // Leave browser at Slot 0 so a second swipe back exits naturally; any tap re-arms Slot 1.
      armed = false;
      stack.length = 0;
      if (window.LBApp && window.LBApp.showToast) {
        window.LBApp.showToast("اسحب للرجوع مرة أخرى للخروج من المنصة");
      }
      return;
    }

    // 4. Find target entry in our stack by state.id
    const targetIdx = stack.findIndex((item) => item.id === st.id);
    if (targetIdx === -1) {
      // Unknown/forward state -> gently re-sync
      if (currentTop) safeReplace({ lb: true, kind: currentTop.kind, id: currentTop.id });
      return;
    }

    // Close every overlay popped between current top and targetIdx
    let poppedView = false;
    while (stack.length - 1 > targetIdx) {
      const removed = stack.pop();
      if (removed.kind === "overlay") {
        if (overlayClosers[removed.overlay]) {
          try { overlayClosers[removed.overlay](); } catch (err) {}
        }
      } else if (removed.kind === "view") {
        poppedView = true;
      }
    }

    // Restore target view ONLY if we actually moved across views (zero flicker when only closing an overlay!)
    const landed = stack[stack.length - 1];
    if (poppedView && landed && landed.kind === "view" && viewRestorer) {
      viewRestorer(landed);
    }
  }

  function registerOverlayCloser(name, fn) {
    overlayClosers[name] = fn;
  }

  function init(config) {
    viewRestorer = config.onRestoreView || null;
    currentViewGetter = config.getCurrentView || null;
    transientCloser = config.onCloseTransient || null;

    // Seed Slot 0 immediately without creating an unactivated forward entry
    safeReplace({ lb: true, kind: "exit_guard", id: 0 });

    // Arm Slot 1 on the very first genuine user interaction (passes Chrome History Intervention!)
    const armOnGesture = () => armIfNeeded();
    window.addEventListener("pointerdown", armOnGesture, { passive: true, capture: true });
    window.addEventListener("keydown", armOnGesture, { passive: true, capture: true });
    window.addEventListener("popstate", onPopState);
  }

  return {
    init,
    armIfNeeded,
    registerOverlayCloser,
    pushView,
    pushOverlay,
    replaceOverlay,
    popOverlay,
    popOverlays,
    goBackOrHome,
    _getStack: () => stack.slice()
  };
})();
