(() => {
  'use strict';

  if (window !== window.top) return;

  // Preserve the original descriptor/DPR across dev hot reloads (F4).
  const nativeDescriptor = window.__RKS_NATIVE_DESCRIPTOR__
    || Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  if (!window.__RKS_NATIVE_DESCRIPTOR__) window.__RKS_NATIVE_DESCRIPTOR__ = nativeDescriptor;
  const nativeDpr = Number(window.__RKS_NATIVE_DPR__) || Number(window.devicePixelRatio) || 1;
  window.__RKS_NATIVE_DPR__ = nativeDpr;

  // Budgeted yield used by the patched Toon PNG decoder (`Ef`/`Tf`) installed
  // by the same-origin Service Worker. Fast decodes do not switch tasks; once
  // ~6ms of decode work accumulates in one task, control returns to the event
  // loop so painting and input never stall behind the whole switch pipeline.
  let yieldClock = performance.now();
  let yieldCount = 0;
  if (typeof globalThis.__RKS_YIELD__ !== 'function') {
    globalThis.__RKS_YIELD__ = async function () {
      const now = performance.now();
      if (now - yieldClock < 6) return;
      await new Promise((r) => setTimeout(r, 0));
      yieldClock = performance.now();
      yieldCount++;
    };
  }

  // Route the game's own /sw.js registration to /rks-sw.js (which imports
  // /sw.js internally). Otherwise /sw.js claims clients on every load,
  // displacing our worker and forcing a reload to recover the patched module.
  if ('serviceWorker' in navigator) {
    const origRegister = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = function (scriptURL, options) {
      let path = '';
      try {
        const url = typeof scriptURL === 'string' ? scriptURL : scriptURL && scriptURL.href;
        if (url) path = new URL(url, location.href).pathname;
      } catch (_) {}
      return origRegister(path === '/sw.js' ? '/rks-sw.js' : scriptURL, options);
    };
  }

  // Always (re)register /rks-sw.js so the latest SW+locale patches are picked up.
  // /rks-sw.js is served no-store by the wrapper; register/update triggers a
  // byte-check. When a new controller takes over, reload once to load patched chunks.
  const reloadKey = 'rks-pipeline-reload';
  const isOurs = () => !!(navigator.serviceWorker.controller
    && navigator.serviceWorker.controller.scriptURL.endsWith('/rks-sw.js'));
  function installPipeline() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    const onController = () => {
      if (!isOurs()) return;
      if (sessionStorage.getItem(reloadKey) === '1') return;
      sessionStorage.setItem(reloadKey, '1');
      location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onController, { once: true });
    navigator.serviceWorker.register('/rks-sw.js', { scope: '/', updateViaCache: 'none' }).then((reg) => {
      // Force an update check against the no-store wrapper response.
      reg.update().catch(() => {});
      if (isOurs()) {
        // Already controlled by our SW; clear reload guard so a future SW update can reload once.
        sessionStorage.removeItem(reloadKey);
      }
    }).catch(() => {});
  }
  if (document.readyState === 'complete') {
    installPipeline();
  } else {
    window.addEventListener('load', installPipeline, { once: true });
  }

  function normalize(cfg) {
    const src = cfg || {};
    return {
      preset: src.preset ?? 'balanced',
      dpr_cap: Number(src.dpr_cap ?? src.dprCap ?? 3.0),
      gpu_rasterization: !!(src.gpu_rasterization ?? src.gpuRasterization),
      ignore_gpu_blocklist: !!(src.ignore_gpu_blocklist ?? src.ignoreGpuBlocklist),
      disable_background_throttling: !!(src.disable_background_throttling ?? src.disableBackgroundThrottling),
      disable_frame_rate_limit: !!(src.disable_frame_rate_limit ?? src.disableFrameRateLimit),
      desynchronized_2d: !!(src.desynchronized_2d ?? src.desynchronized2d),
      garage_throttle_ms: Math.max(
        0,
        Math.min(200, Math.round(Number(src.garage_throttle_ms ?? src.garageThrottleMs ?? 50) || 0)),
      ),
      show_perf_hud: !!(src.show_perf_hud ?? src.showPerfHud),
    };
  }

  let config = normalize(window.__RKS_PERF_CONFIG__ || (window.__RKS_PERF__ && window.__RKS_PERF__.config));
  let gpuName = '';

  function applyDpr(cap) {
    // `dpr_cap` is a target render scale, floored at native DPR so high-DPI
    // displays never lose sharpness. 1.5 gives ~2K UI canvases on a 1x screen.
    const target = Number.isFinite(cap) && cap > 0 ? Math.max(nativeDpr, cap) : nativeDpr;
    if (Math.abs((Number(window.devicePixelRatio) || nativeDpr) - target) < 0.001) {
      return;
    }
    try {
      if (Math.abs(target - nativeDpr) < 0.001 && nativeDescriptor) {
        // `delete window.devicePixelRatio` would erase Chromium's own property;
        // restore the saved descriptor instead.
        Object.defineProperty(window, 'devicePixelRatio', nativeDescriptor);
      } else {
        Object.defineProperty(window, 'devicePixelRatio', {
          configurable: true,
          get: () => target,
          set: () => {},
        });
      }
    } catch (_) {}
  }

  let patchedGetContext = false;
  function applyDesynchronized(enabled) {
    if (!enabled || typeof HTMLCanvasElement === 'undefined' || patchedGetContext) return;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, attrs) {
      if (type === '2d') {
        return original.call(this, type, Object.assign({}, attrs, { desynchronized: true }));
      }
      return original.apply(this, arguments);
    };
    patchedGetContext = true;
  }

  // Every main window (Garage / Shop / Single / Multiplayer / House) renders
  // static 3D previews through the shared `drawAuxiliaryPanel` and
  // `renderPartModels` entry points, every frame, even when idle. Throttling
  // those auxiliary previews to ~20 Hz is visually imperceptible and removes
  // the main CPU/GPU hotspot across all windows.
  const garageStats = { draws: 0, skips: 0 };
  const lastDrawByGate = new WeakMap();
  let gateDepth = 0;

  function gateAuxiliary(original) {
    const wrapper = function () {
      const interval = config.garage_throttle_ms;
      // `drawAuxiliaryPanel` is called from inside `renderPartModels`, so nested
      // calls must always pass through; each gate gets its own clock.
      if (!interval || gateDepth > 0) return original.apply(this, arguments);
      if (window.__RKS_FOCUSED__ === false) { garageStats.skips++; return; }
      const now = performance.now();
      if (now - (lastDrawByGate.get(wrapper) || 0) < interval) {
        garageStats.skips++;
        return;
      }
      lastDrawByGate.set(wrapper, now);
      garageStats.draws++;
      gateDepth++;
      try {
        return original.apply(this, arguments);
      } finally {
        gateDepth--;
      }
    };
    return wrapper;
  }

  function installGarageThrottle() {
    const app = window.__kartRenderQaApp;
    const host = app && app.presenter && app.presenter.stages
      && app.presenter.stages.current && app.presenter.stages.current.stage
      && app.presenter.stages.current.stage.host;
    if (!host) return;
    const seen = new WeakSet();
    const queue = [host];
    for (let i = 0; i < queue.length && i < 600; i++) {
      const obj = queue[i];
      if (!obj || typeof obj !== 'object' || seen.has(obj)
          || Array.isArray(obj) || obj.nodeType
          || obj instanceof Uint8Array || obj instanceof ArrayBuffer
          || obj instanceof Map || obj instanceof Set) continue;
      seen.add(obj);
      const proto = Object.getPrototypeOf(obj);
      if (proto && typeof proto.drawAuxiliaryPanel === 'function' && !proto.__RKS_AUX_THROTTLED__) {
        proto.drawAuxiliaryPanel = gateAuxiliary(proto.drawAuxiliaryPanel);
        proto.__RKS_AUX_THROTTLED__ = true;
      }
      if (proto && typeof proto.renderPartModels === 'function' && !proto.__RKS_RPM_THROTTLED__) {
        proto.renderPartModels = gateAuxiliary(proto.renderPartModels);
        proto.__RKS_RPM_THROTTLED__ = true;
      }
      try {
        for (const key of Object.keys(obj)) {
          const val = obj[key];
          if (val && typeof val === 'object') queue.push(val);
        }
      } catch (_) {}
    }
  }

  function applyConfig(next) {
    config = normalize(next);
    applyDpr(config.dpr_cap);
    applyDesynchronized(config.desynchronized_2d);
    installGarageThrottle();
    window.__RKS_PERF__.config = config;
    // Let the game recompute canvas backing stores after a DPR change.
    try { window.dispatchEvent(new Event('resize')); } catch (_) {}
    window.dispatchEvent(new CustomEvent('rks:perf-config', { detail: config }));
    return config;
  }

  applyDpr(config.dpr_cap);
  applyDesynchronized(config.desynchronized_2d);
  installGarageThrottle();
  window.addEventListener('load', installGarageThrottle, { once: true });

  // Rust reports real window focus via `rks:focused` (more reliable than hasFocus).
  window.addEventListener('rks:focused', (e) => {
    window.__RKS_FOCUSED__ = !!e.detail;
    if (e.detail) lastDrawByGate.clear();
    window.dispatchEvent(new CustomEvent('rks:focus-sync'));
  }, true);

  function sample() {
    installGarageThrottle();
    const dpr = window.devicePixelRatio;
    const app = window.__kartRenderQaApp || null;
    const renderer = app && app.renderer ? app.renderer : null;
    const info = renderer && renderer.info ? renderer.info.render : null;
    const options = app && app.gameOptions ? app.gameOptions : null;
    const db = app && app.drawingBufferSize ? app.drawingBufferSize : null;

    if (!gpuName && renderer && typeof renderer.getContext === 'function') {
      try {
        const gl = renderer.getContext();
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        if (ext) gpuName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      } catch (_) {}
    }

    let canvases = 0;
    let maxCanvas = '';
    let maxPixels = 0;
    try {
      const list = document.querySelectorAll('canvas');
      canvases = list.length;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const px = (c.width || 0) * (c.height || 0);
        if (px > maxPixels) {
          maxPixels = px;
          maxCanvas = `${c.dataset.uiLayer || 'world'} ${c.width}x${c.height}`;
        }
      }
    } catch (_) {}

    return {
      dpr,
      nativeDpr,
      canvases,
      maxCanvas,
      maxPixels,
      drawCalls: info ? info.calls : null,
      triangles: info ? info.triangles : null,
      rafDelayMs: app && typeof app.maxRafDelayMs === 'number' ? app.maxRafDelayMs : null,
      stage: app && app.presenter ? app.presenter.stageName : null,
      drawingBuffer: db ? `${db.width ?? db.x}x${db.height ?? db.y}` : null,
      gpu: gpuName,
      garageThrottleMs: config.garage_throttle_ms,
      garageSkips: garageStats.skips,
      pipelineYields: yieldCount,
      options: options ? {
        verticalSync: options.verticalSync,
        boostBlur: options.boostBlur,
        toonLine: options.toonLine,
        shadow: options.shadow,
      } : null,
    };
  }

  // No timers, no rAF, no HUD DOM: sampling only happens while the menu is open.
  window.__RKS_PERF__ = {
    config,
    nativeDpr,
    sample,
    applyConfig,
    installGarageThrottle,
  };
})();
