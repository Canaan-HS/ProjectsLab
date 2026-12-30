(() => {
  'use strict';

  // --- preserve: disable context menu ---
  document.addEventListener('contextmenu', (e) => e.preventDefault(), { capture: true });

  // =============================
  // Feature 1: auto-mute on background, restore on focus
  // =============================
  const MUTE = (() => {
    let backgroundMuted = false;
    const mutedMedia = new Set();       // media elements we muted
    const contexts = new Set();          // tracked AudioContexts
    const suspendedCtx = new Set();      // contexts we suspended

    const isBackground = () =>
      !!(document.hidden ||
        (typeof window.__RKS_FOCUSED__ === 'boolean' && !window.__RKS_FOCUSED__) ||
        (typeof document.hasFocus === 'function' && !document.hasFocus()));

    function trackAudioContext(Ctor) {
      if (typeof Ctor !== 'function') return Ctor;
      function Wrapped(...args) {
        const ctx = new Ctor(...args);
        try {
          contexts.add(ctx);
          ctx.addEventListener('statechange', () => {
            if (ctx.state === 'closed') {
              contexts.delete(ctx);
              suspendedCtx.delete(ctx);
            }
          });
        } catch (_) {}
        // if already backgrounded, suspend newly created contexts
        if (backgroundMuted) {
          try {
            if (ctx.state === 'running') {
              const p = ctx.suspend();
              suspendedCtx.add(ctx);
              if (p && typeof p.catch === 'function') p.catch(() => {});
            }
          } catch (_) {}
        }
        return ctx;
      }
      Wrapped.prototype = Ctor.prototype;
      try {
        Object.defineProperties(Wrapped, Object.getOwnPropertyDescriptors(Ctor));
      } catch (_) {}
      return Wrapped;
    }

    try {
      if (window.AudioContext) window.AudioContext = trackAudioContext(window.AudioContext);
      if (window.webkitAudioContext) window.webkitAudioContext = trackAudioContext(window.webkitAudioContext);
    } catch (_) {}

    function muteMediaElements() {
      let els;
      try { els = document.querySelectorAll('audio,video'); } catch (_) { return; }
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        try {
          if (!el.muted) {
            el.muted = true;
            mutedMedia.add(el);
          }
        } catch (_) {}
      }
    }

    function muteContexts() {
      contexts.forEach((ctx) => {
        try {
          if (ctx.state === 'running') {
            const p = ctx.suspend();
            suspendedCtx.add(ctx);
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } catch (_) {}
      });
    }

    function restoreMediaElements() {
      mutedMedia.forEach((el) => {
        try {
          // only restore elements we muted; if element is gone, skip
          if (el.muted) el.muted = false;
        } catch (_) {}
      });
      mutedMedia.clear();
    }

    function restoreContexts() {
      suspendedCtx.forEach((ctx) => {
        try {
          if (ctx.state === 'suspended') {
            const p = ctx.resume();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } catch (_) {}
      });
      suspendedCtx.clear();
    }

    function applyMute() {
      if (backgroundMuted) return;
      backgroundMuted = true;
      muteMediaElements();
      muteContexts();
    }

    function applyRestore() {
      if (!backgroundMuted) return;
      backgroundMuted = false;
      restoreMediaElements();
      restoreContexts();
    }

    function sync() {
      if (isBackground()) applyMute();
      else applyRestore();
    }

    // Mute any media that starts playing while backgrounded (event-driven, no polling)
    document.addEventListener('play', (e) => {
      if (!backgroundMuted) return;
      const el = e.target;
      try {
        if (el && typeof el.muted === 'boolean' && !el.muted) {
          el.muted = true;
          mutedMedia.add(el);
        }
      } catch (_) {}
    }, true);

    window.addEventListener('blur', sync, true);
    window.addEventListener('focus', sync, true);
    window.addEventListener('rks:focus-sync', sync, true);
    document.addEventListener('visibilitychange', sync, true);

    // apply initial state once DOM is ready enough
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', sync, { once: true, capture: true });
    } else {
      sync();
    }
  })();

  // =============================
  // Feature 2: hide cursor after 2.2s of no mouse movement, restore on move
  // =============================
  const CURSOR = (() => {
    const IDLE_MS = 2200;
    let lastMove = performance.now();
    let hidden = false;
    let timer = 0;

    function ensureStyle() {
      try {
        if (document.getElementById('rks-cursor-hide-style')) return;
        const style = document.createElement('style');
        style.id = 'rks-cursor-hide-style';
        style.textContent = 'html.rks-cursor-hidden, html.rks-cursor-hidden * { cursor: none !important; }';
        const root = document.head || document.documentElement;
        if (root) root.appendChild(style);
      } catch (_) {}
    }

    function clearTimer() {
      if (timer) { clearTimeout(timer); timer = 0; }
    }

    function showCursor() {
      if (!hidden) return;
      hidden = false;
      try { document.documentElement.classList.remove('rks-cursor-hidden'); } catch (_) {}
    }

    function hideCursor() {
      if (hidden) return;
      hidden = true;
      ensureStyle();
      try { document.documentElement.classList.add('rks-cursor-hidden'); } catch (_) {}
    }

    function schedule() {
      clearTimer();
      const remaining = IDLE_MS - (performance.now() - lastMove);
      if (remaining <= 0) {
        hideCursor();
        return;
      }
      timer = setTimeout(() => {
        timer = 0;
        const r = IDLE_MS - (performance.now() - lastMove);
        if (r <= 0) hideCursor();
        else schedule();
      }, remaining);
    }

    function onMove() {
      lastMove = performance.now();
      if (hidden) {
        // state transition only: restore cursor and arm a single timer
        showCursor();
        schedule();
      }
      // while visible we do NOT re-arm timer per mousemove (perf); the armed timer rechecks.
    }

    ensureStyle();
    schedule();

    // passive listeners: minimal work per event
    window.addEventListener('mousemove', onMove, { passive: true, capture: true });
    window.addEventListener('mousedown', onMove, { passive: true, capture: true });
    window.addEventListener('wheel', onMove, { passive: true, capture: true });
    // if window loses focus, show cursor so it's not stuck hidden on return
    window.addEventListener('blur', () => { showCursor(); lastMove = performance.now(); schedule(); }, { passive: true });
  })();
})();
