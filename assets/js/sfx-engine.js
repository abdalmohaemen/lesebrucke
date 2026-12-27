/* LeseBrücke V7.0 Encouraging Sound Effects + Subtle Haptic Feedback Engine (100% Offline) */
window.LBSfx = (function () {
  let ctx = null;

  function isEnabled() {
    try { return window.LBStorage.getState().settings.soundEffects !== false; }
    catch (e) { return true; }
  }

  function vibrate(pattern) {
    try {
      const s = window.LBStorage.getState().settings;
      if (s && s.haptics === false) return;
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (e) {}
  }

  function getContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      try { ctx.resume(); } catch (e) {}
    }
    return ctx;
  }

  function playTone(ac, freq, startOffset, duration, peakGain, type) {
    const now = ac.currentTime + startOffset;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || "triangle";
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playCorrect() {
    vibrate(14);
    if (!isEnabled()) return;
    const ac = getContext();
    if (!ac) return;
    try {
      playTone(ac, 523.25, 0.00, 0.16, 0.14, "sine");
      playTone(ac, 659.25, 0.075, 0.22, 0.16, "triangle");
      playTone(ac, 783.99, 0.15, 0.32, 0.14, "sine");
    } catch (e) {}
  }

  function playCelebrate() {
    vibrate([18, 45, 28]);
    if (!isEnabled()) return;
    const ac = getContext();
    if (!ac) return;
    try {
      playTone(ac, 523.25, 0.00, 0.22, 0.14, "sine");
      playTone(ac, 659.25, 0.08, 0.24, 0.14, "triangle");
      playTone(ac, 783.99, 0.16, 0.28, 0.15, "sine");
      playTone(ac, 1046.5, 0.24, 0.48, 0.16, "sine");
    } catch (e) {}
  }

  function playWrong() {
    vibrate(32);
    if (!isEnabled()) return;
    const ac = getContext();
    if (!ac) return;
    try {
      playTone(ac, 235, 0.00, 0.13, 0.07, "sine");
      playTone(ac, 195, 0.08, 0.16, 0.06, "sine");
    } catch (e) {}
  }

  return { playCorrect, playCelebrate, playWrong, vibrate, isEnabled };
})();
