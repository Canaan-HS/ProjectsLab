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
    globalThis.__RKS_YIELD__.__rksInstalled = true;
  }
  try { window.__RKS_PATCH_REGISTRY__?.report?.('rt.yield_budget', { applied: typeof globalThis.__RKS_YIELD__ === 'function', reason: 'installed' }); } catch (_) {}

  // Route the game's own /sw.js registration to /rks-sw.js (which imports
  // /sw.js internally). Otherwise /sw.js claims clients on every load,
  // displacing our worker and forcing a reload to recover the patched module.
  (function applySwRoutePatch(){
    const R = window.__RKS_PATCH_REGISTRY__;
    const id = 'rt.sw_register_route';
    if (R && !R.isEnabled(id, true)) { R.report(id, { applied:false, skipped:true, reason:'disabled-by-config' }); return; }
    if (!('serviceWorker' in navigator)) { R?.report?.(id, { applied:false, skipped:true, reason:'no-serviceWorker' }); return; }
    if (navigator.serviceWorker.__rksRegisterPatched) { R?.report?.(id, { applied:true, reason:'already-patched' }); return; }
    const origRegister = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = function (scriptURL, options) {
      let path = '';
      try {
        const url = typeof scriptURL === 'string' ? scriptURL : scriptURL && scriptURL.href;
        if (url) path = new URL(url, location.href).pathname;
      } catch (_) {}
      return origRegister(path === '/sw.js' ? '/rks-sw.js' : scriptURL, options);
    };
    navigator.serviceWorker.__rksRegisterPatched = true;
    R?.report?.(id, { applied:true, reason:'wrapped-register' });
  })();

  // Always (re)register /rks-sw.js so the latest SW+locale patches are picked up.
  // (SW owns locale/formats/ui export patches; runtime route patch above controls /sw.js interception.)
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

  // Shared mutable state across F4 hot reloads: existing prototype wrappers from
  // earlier evaluations read S.config / S.ui dynamically, so applyConfig and F4
  // never leave stale closures or double-wrap methods.
  const S = globalThis.__RKS_PERF_STATE__ || (globalThis.__RKS_PERF_STATE__ = {});
  const R = window.__RKS_PATCH_REGISTRY__ || null;
  const patchEnabled = (id, fallback = true) => (R && R.isEnabled ? R.isEnabled(id, fallback) : fallback);
  const patchReport = (id, result) => { try { return R && R.report ? R.report(id, result) : null; } catch (_) { return null; } };
  S.getContextOrig = S.getContextOrig || null;
  S.gateDepth = S.gateDepth || 0;
  S.garageStats = S.garageStats || { draws: 0, skips: 0 };
  S.lastDrawByGate = S.lastDrawByGate instanceof Map ? S.lastDrawByGate : new Map();
  S.throttleMethods = S.throttleMethods || new Set();

  function normalize(cfg) {
    const src = cfg || {};
    const dprRaw = src.dpr_cap ?? src.dprCap;
    let dpr = dprRaw === undefined ? 1.5 : Number(dprRaw);
    if (!Number.isFinite(dpr)) dpr = 1.5;
    else if (dpr <= 0) dpr = 0;
    else dpr = Math.min(3, Math.max(0.5, dpr));
    return {
      preset: typeof src.preset === 'string' ? src.preset : 'balanced',
      dpr_cap: dpr,
      gpu_rasterization: !!(src.gpu_rasterization ?? src.gpuRasterization),
      ignore_gpu_blocklist: !!(src.ignore_gpu_blocklist ?? src.ignoreGpuBlocklist),
      disable_background_throttling: !!(src.disable_background_throttling ?? src.disableBackgroundThrottling),
      disable_frame_rate_limit: !!(src.disable_frame_rate_limit ?? src.disableFrameRateLimit),
      desynchronized_2d: !!(src.desynchronized_2d ?? src.desynchronized2d),
      garage_throttle_ms: Math.max(
        0,
        Math.min(200, Math.round(Number(src.garage_throttle_ms ?? src.garageThrottleMs ?? 50) || 0)),
      ),
      garage_opt: src.garage_opt !== undefined
        ? !!src.garage_opt
        : (src.garageOpt !== undefined ? !!src.garageOpt : true),
    };
  }

  S.config = normalize(S.config || window.__RKS_PERF_CONFIG__ || {});
  if (window.__RKS_PERF_META__) S.meta = window.__RKS_PERF_META__;
  let gpuName = '';

  function applyDpr(cap) {
    // cap <= 0: restore native descriptor (no override).
    // cap > 0: exact target DPR (may be below native DPR on high-DPI screens).
    if (!patchEnabled('rt.dpr_cap', true)) {
      try { if (nativeDescriptor) Object.defineProperty(window, 'devicePixelRatio', nativeDescriptor); } catch (_) {}
      patchReport('rt.dpr_cap', { applied:false, skipped:true, reason:'disabled-by-config', details:{ cap } });
      return;
    }
    const target = Number.isFinite(cap) && cap > 0 ? cap : nativeDpr;
    try {
      if (Math.abs(target - nativeDpr) < 0.0001) {
        if (nativeDescriptor) Object.defineProperty(window, 'devicePixelRatio', nativeDescriptor);
        patchReport('rt.dpr_cap', { applied:true, reason:'native', details:{ target, nativeDpr } });
      } else {
        Object.defineProperty(window, 'devicePixelRatio', {
          configurable: true,
          get: () => target,
          set: () => {},
        });
        patchReport('rt.dpr_cap', { applied:true, reason:'overridden', details:{ target, nativeDpr } });
      }
    } catch (e) {
      patchReport('rt.dpr_cap', { applied:false, reason:'exception', details:{ error:String(e && (e.message||e)) } });
    }
  }

  function applyDesynchronized() {
    if (!patchEnabled('rt.desync_2d', true)) {
      patchReport('rt.desync_2d', { applied:false, skipped:true, reason:'disabled-by-config' });
      return;
    }
    if (S.getContextOrig || typeof HTMLCanvasElement === 'undefined') {
      if (S.getContextOrig) patchReport('rt.desync_2d', { applied:true, reason:'already-wrapped', details:{ enabled: !!(S.config && S.config.desynchronized_2d) } });
      return;
    }
    const original = HTMLCanvasElement.prototype.getContext;
    if (typeof original !== 'function') return;
    if (original.__RKS_DESYNC_ORIG__) {
      S.getContextOrig = original.__RKS_DESYNC_ORIG__;
      patchReport('rt.desync_2d', { applied:true, reason:'already-wrapped', details:{ enabled: !!(S.config && S.config.desynchronized_2d) } });
      return;
    }
    const wrapped = function (type, attrs) {
      if (type === '2d' && S.config && S.config.desynchronized_2d) {
        return original.call(this, type, Object.assign({}, attrs || {}, { desynchronized: true }));
      }
      return original.apply(this, arguments);
    };
    wrapped.__RKS_DESYNC_ORIG__ = original;
    try {
      HTMLCanvasElement.prototype.getContext = wrapped;
      S.getContextOrig = original;
      patchReport('rt.desync_2d', { applied:true, reason:'wrapped', details:{ enabled: !!(S.config && S.config.desynchronized_2d) } });
    } catch (e) {
      patchReport('rt.desync_2d', { applied:false, reason:'exception', details:{ error:String(e && (e.message||e)) } });
    }
  }

  // Auxiliary garage/shop part-model previews (drawAuxiliaryPanel / renderPartModels).

  // DOM list coalesce: small-house "My items" grid rebuilds all cards via
  // replaceChildren() on every type/search change. Coalesce rapid rebuilds to one
  // rAF (last wins) to avoid long main-thread jank on click. Narrow selector only.
  // Shop is intentionally excluded (already ok).
  function installDomListCoalesce() {
    if (S.domListCoalesceInstalled) return;
    if (!patchEnabled('rt.dom_list_coalesce', true)) {
      patchReport('rt.dom_list_coalesce', { applied:false, skipped:true, reason:'disabled-by-config' });
      return;
    }
    const proto = globalThis.Element && globalThis.Element.prototype;
    const orig = proto && proto.replaceChildren;
    if (typeof orig !== 'function') {
      patchReport('rt.dom_list_coalesce', { applied:false, reason:'replaceChildren-missing' });
      return;
    }
    const SEL = '.item-inventory-grid';
    const pending = new WeakMap(); // el -> {nodes, raf}
    const should = (el) => {
      try {
        if (!el || el.nodeType !== 1) return false;
        if (typeof el.matches === 'function' && el.matches(SEL)) return true;
        return false;
      } catch (_) { return false; }
    };
    proto.replaceChildren = function (...nodes) {
      const el = this;
      if (!should(el)) return orig.apply(el, nodes);
      const prev = pending.get(el);
      if (prev && prev.raf) {
        // burst: collapse to last update within same frame
        prev.nodes = nodes;
        return undefined;
      }
      // first call runs immediately (preserves sync semantics like scrollTop reads)
      const r = orig.apply(el, nodes);
      // open a short coalesce window for burst follow-ups
      const rec = { nodes: null, raf: 0 };
      rec.raf = requestAnimationFrame(() => {
        const cur = pending.get(el);
        if (!cur || cur !== rec) return;
        pending.delete(el);
        if (cur.nodes) {
          try { orig.call(el, ...cur.nodes); }
          catch (e) { try { orig.apply(el, cur.nodes); } catch (_) {} }
        }
      });
      pending.set(el, rec);
      return r;
    };
    S.domListCoalesceInstalled = true;
    patchReport('rt.dom_list_coalesce', { applied:true, reason:'wrapped', details:{ selector: SEL } });
  }
  const lastDrawByGate = S.lastDrawByGate;

  function gateAuxiliary(original) {
    const wrapper = function () {
      const interval = S.config ? S.config.garage_throttle_ms : 50;
      // `drawAuxiliaryPanel` is called from inside `renderPartModels`, so nested
      // calls must always pass through; each gate gets its own clock.
      if (!interval || S.gateDepth > 0) return original.apply(this, arguments);
      if (window.__RKS_FOCUSED__ === false) { S.garageStats.skips++; return; }
      const now = performance.now();
      if (now - (lastDrawByGate.get(wrapper) || 0) < interval) {
        S.garageStats.skips++;
        return;
      }
      lastDrawByGate.set(wrapper, now);
      S.garageStats.draws++;
      S.gateDepth++;
      try {
        return original.apply(this, arguments);
      } finally {
        S.gateDepth--;
      }
    };
    wrapper.__RKS_AUX_WRAPPED__ = true;
    return wrapper;
  }

  function wrapAuxTarget(target, key) {
    if (!target) return;
    let cur;
    try { cur = target[key]; } catch (_) { return; }
    if (typeof cur !== 'function' || cur.__RKS_AUX_WRAPPED__) return;
    try {
      const w = gateAuxiliary(cur);
      target[key] = w;
      if (target[key] === w) S.throttleMethods.add(w);
    } catch (_) {}
  }

  function installGarageThrottle() {
    if (!patchEnabled('rt.aux_throttle', true)) {
      patchReport('rt.aux_throttle', { applied:false, skipped:true, reason:'disabled-by-config' });
      return 0;
    }
    const app = window.__kartRenderQaApp;
    if (!app || typeof app !== 'object') return 0;
    const presenter = app.presenter || null;
    const stages = presenter && presenter.stages ? presenter.stages : null;
    const current = stages && stages.current ? stages.current : null;
    const stage = current && current.stage ? current.stage : null;
    const roots = [];
    if (stage && stage.host) roots.push(stage.host);
    if (stage) roots.push(stage);
    if (stages) roots.push(stages);
    if (presenter) roots.push(presenter);
    roots.push(app);

    const seen = new WeakSet();
    const queue = [];
    for (const r of roots) {
      if (r && typeof r === 'object' && !seen.has(r)) {
        seen.add(r);
        queue.push(r);
      }
    }
    const MAX_VISIT = 1800;
    for (let i = 0; i < queue.length && i < MAX_VISIT; i++) {
      const obj = queue[i];
      if (!obj || typeof obj !== 'object') continue;
      if (obj === window || obj.nodeType || Array.isArray(obj)
          || obj instanceof ArrayBuffer || ArrayBuffer.isView(obj)
          || obj instanceof Map || obj instanceof Set || obj instanceof Promise) continue;

      let proto = null;
      try { proto = Object.getPrototypeOf(obj); } catch (_) {}
      if (proto && proto !== Object.prototype) {
        wrapAuxTarget(proto, 'drawAuxiliaryPanel');
        wrapAuxTarget(proto, 'renderPartModels');
      }
      // Also support methods defined as own properties on a host instance.
      if (Object.prototype.hasOwnProperty.call(obj, 'drawAuxiliaryPanel')) {
        wrapAuxTarget(obj, 'drawAuxiliaryPanel');
      }
      if (Object.prototype.hasOwnProperty.call(obj, 'renderPartModels')) {
        wrapAuxTarget(obj, 'renderPartModels');
      }

      try {
        for (const key of Object.keys(obj)) {
          let desc;
          try { desc = Object.getOwnPropertyDescriptor(obj, key); } catch (_) { continue; }
          // Only follow plain data properties so traversal never invokes getters.
          if (desc && 'value' in desc) {
            const val = desc.value;
            if (val && typeof val === 'object' && !seen.has(val)) {
              seen.add(val);
              queue.push(val);
            }
          }
        }
      } catch (_) {}
    }
    const n = S.throttleMethods.size;
    patchReport('rt.aux_throttle', { applied: n > 0, reason: n > 0 ? 'wrapped' : 'no-targets-yet', details: { wrapped:n, draws:S.garageStats.draws, skips:S.garageStats.skips, intervalMs:S.config?.garage_throttle_ms } });
    return n;
  }

  // ---------------------------------------------------------------------------
  // Garage "My Items" runtime hooks (installed when the SW-injected ui-*.js chunk
  // assigns globalThis.__RKS_UI_CLASSES__). Every wrapper checks S.config.garage_opt
  // and passes straight through to the original method when disabled.
  // ---------------------------------------------------------------------------

  // Total items passed to sync* (visible + cross-page retained history).
  // Visible items are always all included; budget only fills leftover slots.
  const LRU_LIMITS = { karts: 64, characters: 64, equipment: 96 };

  function ensureUiState() {
    if (!S.ui) {
      S.ui = {
        orig: {},
        installed: {},
        lruByHost: new WeakMap(),
        viewRaf: new WeakMap(),
        patches: {},
        stats: {
          classesReceived: false,
          classesSource: null,
          hookErrors: [],
          runtimeFallback: 'idle',
          runtimeFallbackDetail: null,
          runtimeFallbackAt: null,
          renderCalls: 0,
          renderRuns: 0,
          renderImmediate: 0,
          renderCoalesced: 0,
          syncCalls: 0,
          lruRetainedAdded: 0,
          lruEvictions: 0,
          modelsDisposed: 0,
          modelLoadMisses: 0,
        },
      };
    }
    if (!S.ui.patches) S.ui.patches = {};
    return S.ui;
  }

  function pushHookError(msg) {
    const U = ensureUiState();
    if (U.stats.hookErrors.length < 20) U.stats.hookErrors.push(String(msg));
  }

  function wrapOnce(proto, name, tag, factory) {
    const U = ensureUiState();
    if (!proto || typeof proto[name] !== 'function') {
      pushHookError('missing method ' + tag + ':' + name);
      return false;
    }
    const cur = proto[name];
    if (cur.__RKS_HOOK_TAG__) {
      U.installed[tag] = true;
      return true;
    }
    try {
      U.orig[tag] = cur;
      const fn = factory(cur);
      fn.__RKS_HOOK_TAG__ = tag;
      proto[name] = fn;
      U.installed[tag] = true;
      return true;
    } catch (e) {
      pushHookError('wrap ' + tag + ': ' + (e && e.message || e));
      return false;
    }
  }

  // --- 1) Render coalescing on Base.prototype ---
  // Native Base already runs a continuous rAF loop (`onAnimationFrame` -> render)
  // for 3D animations, while every wheel/mousemove/scrollbar/model-onReady callback
  // ALSO calls render() synchronously. On a page turn dozens of async model loads
  // resolve and each fires an extra full render inside the same frame.
  // Policy (garage_opt=true):
  // - Inside native onAnimationFrame: draw immediately at native refresh rate
  //   (60/120/144Hz unaffected), EXCEPT if this exact rAF batch timestamp was already
  //   drawn (dedup via lastStamp === ts). Always lets onAnimationFrame reschedule.
  // - Outside native tick (events / async onReady): only mark dirty and schedule at
  //   most one coalesced rAF; on fire, draw once unless already drawn for that rAF ts.
  // - garage_opt=false / frozen / disposed: pure synchronous pass-through to original.
  function installViewHooks(C) {
    const proto = C.Base && C.Base.prototype;
    if (!proto || typeof proto.render !== 'function') {
      pushHookError('Base.prototype.render missing');
      return;
    }
    const U = ensureUiState();

    const getState = (self) => {
      let st = U.viewRaf.get(self);
      if (!st) {
        st = { id: 0, dirty: false, inTick: false, currentTs: -1, lastStamp: -1, wrappedOaf: null };
        U.viewRaf.set(self, st);
      }
      // Wrap instance own arrow-function onAnimationFrame once so render() can tell
      // native per-frame ticks apart from extra event/load callbacks.
      if (typeof self.onAnimationFrame === 'function'
          && self.onAnimationFrame !== st.wrappedOaf
          && !self.onAnimationFrame.__RKS_HOOK_TAG__) {
        const origOaf = self.onAnimationFrame;
        const wrapped = function (ts) {
          if (!S.config.garage_opt) return origOaf.apply(this, arguments);
          st.inTick = true;
          st.currentTs = typeof ts === 'number' ? ts : performance.now();
          try {
            return origOaf.apply(this, arguments);
          } finally {
            st.inTick = false;
          }
        };
        wrapped.__RKS_HOOK_TAG__ = 'viewOaf';
        try {
          self.onAnimationFrame = wrapped;
          st.wrappedOaf = wrapped;
        } catch (_) {}
      }
      return st;
    };

    const cancelCoalesce = (self) => {
      const st = U.viewRaf.get(self);
      if (st) {
        if (st.id) cancelAnimationFrame(st.id);
        st.id = 0;
        st.dirty = false;
      }
    };

    wrapOnce(proto, 'render', 'viewRender', (origRender) => {
      U.orig.render = origRender;
      return function () {
        if (!S.config.garage_opt || this.frozen || this.disposed) {
          cancelCoalesce(this);
          U.stats.renderCalls++;
          U.stats.renderRuns++;
          return origRender.apply(this, arguments);
        }
        U.stats.renderCalls++;
        const st = getState(this);
        if (st.inTick) {
          st.dirty = false;
          if (st.lastStamp === st.currentTs) return; // already drawn in this rAF batch
          st.lastStamp = st.currentTs;
          U.stats.renderRuns++;
          return origRender.apply(this, arguments);
        }
        // Event / async callback outside native rAF tick: coalesce into one rAF.
        st.dirty = true;
        if (!st.id) {
          const self = this;
          st.id = requestAnimationFrame((ts) => {
            st.id = 0;
            const wasDirty = st.dirty;
            st.dirty = false;
            if (!wasDirty || !S.config.garage_opt || self.disposed || self.frozen) return;
            const stamp = typeof ts === 'number' ? ts : performance.now();
            if (st.lastStamp === stamp) return; // native tick in this batch already drew
            st.lastStamp = stamp;
            U.stats.renderRuns++;
            origRender.call(self);
          });
        }
      };
    });

    const flushNow = (self) => {
      cancelCoalesce(self);
      if (self.shown && !self.disposed && S.config.garage_opt) {
        const st = getState(self);
        st.lastStamp = -1;
        U.stats.renderImmediate++;
        U.stats.renderRuns++;
        U.orig.render.call(self);
      }
    };

    wrapOnce(proto, 'show', 'viewShow', (origShow) => function () {
      if (S.config.garage_opt) getState(this);
      const r = origShow.apply(this, arguments);
      flushNow(this);
      return r;
    });
    wrapOnce(proto, 'unfreeze', 'viewUnfreeze', (origUnfreeze) => function () {
      if (S.config.garage_opt) getState(this);
      const r = origUnfreeze.apply(this, arguments);
      flushNow(this);
      return r;
    });
    wrapOnce(proto, 'freeze', 'viewFreeze', (origFreeze) => function () {
      cancelCoalesce(this);
      return origFreeze.apply(this, arguments);
    });
    wrapOnce(proto, 'dispose', 'viewDispose', (origDispose) => function () {
      cancelCoalesce(this);
      U.viewRaf.delete(this);
      return origDispose.apply(this, arguments);
    });
  }

  // --- 2) Card model LRU on LivePanels.prototype (syncKarts/syncCharacters/syncEquipment) ---
  function installLiveHooks(C) {
    const proto = C.LivePanels && C.LivePanels.prototype;
    if (!proto
        || typeof proto.syncKarts !== 'function'
        || typeof proto.syncCharacters !== 'function'
        || typeof proto.syncEquipment !== 'function') {
      pushHookError('LivePanels sync methods missing');
      return;
    }
    const U = ensureUiState();

    const makeSync = (kind) => (origSync) => function (items) {
      const U2 = ensureUiState();
      if (!S.config.garage_opt || !Array.isArray(items)) {
        const m0 = U2.lruByHost.get(this);
        if (m0) m0[kind].clear();
        U2.stats.syncCalls++;
        return origSync.apply(this, arguments);
      }
      U2.stats.syncCalls++;
      let out = null;
      const modelMap = kind === 'karts' ? this.karts
        : kind === 'characters' ? this.characters : this.equipment;
      let keysBefore = null;
      try {
        if (modelMap && typeof modelMap.keys === 'function') keysBefore = Array.from(modelMap.keys());
      } catch (_) {}
      try {
        const assets = this.dependencies && this.dependencies.assets;
        if (!assets) {
          out = null;
        } else {
          const keyFn = kind === 'characters'
            ? (it) => it.itemId
            : kind === 'karts'
              ? (it) => assets.kartKey(it)
              : (it) => assets.equipmentKey(it);
          let maps = U2.lruByHost.get(this);
          if (!maps) {
            maps = { karts: new Map(), characters: new Map(), equipment: new Map() };
            U2.lruByHost.set(this, maps);
          }
          const lru = maps[kind];
          const list = [];
          const seen = new Set();
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (!it) continue;
            const k = keyFn(it);
            if (seen.has(k)) continue;
            seen.add(k);
            list.push(it);
            lru.delete(k);
            lru.set(k, it);
          }
          const limit = Math.max(LRU_LIMITS[kind], list.length);
          // Walk LRU newest -> oldest and retain up to cap. Original sync derives
          // desired* from `list`, so retained models are neither disposed nor left
          // behind if still loading; load*Card skips ones already in modelMap.
          const entries = Array.from(lru.entries());
          for (let i = entries.length - 1; i >= 0 && list.length < limit; i--) {
            const k = entries[i][0];
            const it = entries[i][1];
            if (seen.has(k)) continue;
            seen.add(k);
            list.push(it);
            if (modelMap && typeof modelMap.has === 'function' && modelMap.has(k)) {
              U2.stats.lruRetainedAdded++;
            }
          }
          while (lru.size > limit) {
            const oldest = lru.keys().next();
            if (oldest.done) break;
            lru.delete(oldest.value);
            U2.stats.lruEvictions++;
          }
          out = list;
        }
      } catch (e) {
        out = null;
        pushHookError('lru ' + kind + ': ' + (e && e.message || e));
      }
      // Call original exactly once, outside try/catch. Count exact key removals
      // (net size change would hide disposals offset by newly added models).
      const r = out === null ? origSync.apply(this, arguments) : origSync.call(this, out);
      if (keysBefore && modelMap && typeof modelMap.has === 'function') {
        for (let i = 0; i < keysBefore.length; i++) {
          if (!modelMap.has(keysBefore[i])) U2.stats.modelsDisposed++;
        }
      }
      return r;
    };

    wrapOnce(proto, 'syncKarts', 'liveSyncKarts', makeSync('karts'));
    wrapOnce(proto, 'syncCharacters', 'liveSyncCharacters', makeSync('characters'));
    wrapOnce(proto, 'syncEquipment', 'liveSyncEquipment', makeSync('equipment'));

    const countLoadMiss = (method, mapProp, loadingProp, keyFnName) => {
      wrapOnce(proto, method, 'live_' + method, (origLoad) => function (item) {
        try {
          const assets = this.dependencies && this.dependencies.assets;
          const mm = this[mapProp];
          const loading = this[loadingProp];
          const k = keyFnName === 'itemId' ? item && item.itemId
            : (assets && typeof assets[keyFnName] === 'function' ? assets[keyFnName](item) : undefined);
          const hasLoaded = mm && typeof mm.has === 'function' && mm.has(k);
          const isLoading = loading && typeof loading.has === 'function' && loading.has(k);
          if (k !== undefined && !hasLoaded && !isLoading) {
            ensureUiState().stats.modelLoadMisses++;
          }
        } catch (_) {}
        return origLoad.apply(this, arguments);
      });
    };
    countLoadMiss('loadKartCard', 'karts', 'kartLoading', 'kartKey');
    countLoadMiss('loadEquipmentCard', 'equipment', 'equipmentLoading', 'equipmentKey');

    wrapOnce(proto, 'dispose', 'liveDispose', (origDispose) => function () {
      U.lruByHost.delete(this);
      return origDispose.apply(this, arguments);
    });
  }

  // Note: Co.prototype.flush (2D segment cache) and drawModel are intentionally
  // left 100% native. SelectionView re-renders 3D models every native rAF anyway and
  // page turns swap item strings/images, so original exact-key caching is already
  // optimal when idle and pixel-identical always.

  function markPatch(id, applied, reason, details) {
    const U = ensureUiState();
    if (!U.patches) U.patches = {};
    U.patches[id] = {
      id,
      applied: !!applied,
      reason: reason || '',
      details: details || null,
      at: new Date().toISOString(),
    };
    try { patchReport(id, { applied: !!applied, reason: reason || '', details: details || null }); } catch (_) {}
    const msg = `[RKS patch] ${id} applied=${!!applied}${reason ? ' reason=' + reason : ''}`;
    try { (applied ? console.log : console.warn)(msg, details || ''); } catch (_) {}
    return U.patches[id];
  }

  function listPatches() {
    const U = ensureUiState();
    // Unified source of truth when injector is present.
    try {
      if (R && typeof R.getStatus === 'function') {
        const st = R.getStatus();
        // enrich a few live details
        for (const p of (st.patches || [])) {
          if (p.id === 'rt.aux_throttle') p.details = Object.assign({}, p.details || {}, { wrapped: S.throttleMethods.size, draws: S.garageStats.draws, skips: S.garageStats.skips, intervalMs: S.config && S.config.garage_throttle_ms });
          if (p.id === 'rt.dpr_cap') p.details = Object.assign({}, p.details || {}, { dpr: window.devicePixelRatio, nativeDpr, cap: S.config && S.config.dpr_cap });
          if (p.id === 'rt.desync_2d') p.details = Object.assign({}, p.details || {}, { enabled: !!(S.config && S.config.desynchronized_2d), wrapped: !!S.getContextOrig });
          if (p.id === 'rt.garage_hooks') p.details = Object.assign({}, p.details || {}, {
            classesSource: U.stats.classesSource || null,
            runtimeFallback: U.stats.runtimeFallback || null,
            runtimeFallbackDetail: U.stats.runtimeFallbackDetail || null,
            installed: Object.assign({}, U.installed || {}),
            errors: (U.stats.hookErrors || []).slice(-10),
          });
          if (p.id === 'rt.sw_register_route') p.details = Object.assign({}, p.details || {}, { controller: navigator.serviceWorker?.controller?.scriptURL || null });
        }
        return st.patches;
      }
    } catch (_) {}
    // Fallback (no injector)
    const out = [];
    const p = U.patches || {};
    for (const k of Object.keys(p)) out.push(p[k]);
    out.push({ id: 'rt.sw_register_route', applied: !!navigator.serviceWorker?.__rksRegisterPatched, reason: 'sw register route', details: { controller: navigator.serviceWorker?.controller?.scriptURL || null }, at: new Date().toISOString() });
    out.push({ id: 'rt.dpr_cap', applied: true, reason: 'devicePixelRatio override active', details: { dpr: window.devicePixelRatio, nativeDpr, cap: S.config && S.config.dpr_cap }, at: new Date().toISOString() });
    out.push({ id: 'rt.desync_2d', applied: !!S.getContextOrig, reason: S.getContextOrig ? 'Canvas getContext wrapped' : 'not wrapped', details: { enabled: !!(S.config && S.config.desynchronized_2d) }, at: new Date().toISOString() });
    out.push({ id: 'rt.aux_throttle', applied: S.throttleMethods.size > 0, reason: 'auxiliary draw throttle wrappers', details: { wrapped: S.throttleMethods.size, draws: S.garageStats.draws, skips: S.garageStats.skips, intervalMs: S.config && S.config.garage_throttle_ms }, at: new Date().toISOString() });
    return out;
  }

  function installUiHooks(classes, source) {
    if (!classes || typeof classes !== 'object') return false;
    const U = ensureUiState();
    S.uiClasses = classes;
    U.stats.classesReceived = true;
    U.stats.classesSource = source || U.stats.classesSource || 'unknown';
    installViewHooks(classes);
    installLiveHooks(classes);
    const count = Object.keys(U.installed).length;
    const ok = count > 0;
    markPatch('rt.garage_hooks', ok, ok ? 'installed (' + source + ')' : 'no hooks installed', {
      source: source || 'unknown',
      installed: Object.assign({}, U.installed),
      errors: (U.stats.hookErrors || []).slice(-10),
    });
    return ok;
  }

  function installUiHooksFromRuntime(force) {
    const U = ensureUiState();
    if (!patchEnabled('rt.garage_hooks', true)) {
      U.stats.runtimeFallback = 'disabled-by-config';
      patchReport('rt.garage_hooks', { applied:false, skipped:true, reason:'disabled-by-config' });
      return false;
    }
    const installed = U.installed || {};
    const needView = !installed.viewRender;
    const needLive = !installed.liveSyncKarts;
    if (!force && !needView && !needLive) return true;
    try {
      const app = window.__kartRenderQaApp;
      const ready = app && app.ready;
      if (!ready || typeof ready !== 'object') {
        U.stats.runtimeFallback = 'waiting:no-ready';
        return false;
      }

      const isViewLike = (v) => {
        if (!v || typeof v !== 'object') return false;
        const proto = Object.getPrototypeOf(v);
        return !!(
          proto && typeof proto.render === 'function' &&
          typeof v.onAnimationFrame === 'function' &&
          ('frozen' in v) && ('shown' in v) &&
          (v.livePanels || v.drawing)
        );
      };
      const isLiveLike = (v) => {
        if (!v || typeof v !== 'object') return false;
        const p = v.constructor && v.constructor.prototype;
        return !!(p && typeof p.syncKarts === 'function' && typeof p.syncCharacters === 'function' && typeof p.syncEquipment === 'function');
      };

      // Source-root-ish fallback: scan ready for any garage-family view (activeGarage,
      // activeHouseGarage, etc.) instead of hardcoding a single key.
      const seen = new Set();
      const candidates = [];
      const pushObj = (v, path) => {
        if (!v || typeof v !== 'object' || seen.has(v)) return;
        seen.add(v);
        candidates.push({ v, path });
      };
      for (const k of Object.keys(ready)) {
        let v; try { v = ready[k]; } catch (_) { continue; }
        pushObj(v, 'ready.' + k);
        // shallow one-level scan for nested holders (e.g. coordinator-like objects)
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          for (const k2 of Object.keys(v)) {
            if (k2.length > 60) continue;
            let v2; try { v2 = v[k2]; } catch (_) { continue; }
            if (v2 && typeof v2 === 'object') pushObj(v2, 'ready.' + k + '.' + k2);
          }
        }
      }

      let ag = null;
      let agPath = null;
      for (const c of candidates) {
        if (isViewLike(c.v)) { ag = c.v; agPath = c.path; break; }
      }
      // If no full view found, still try to discover LivePanels/Compositor from any object.
      let livePanels = ag && ag.livePanels;
      let drawing = ag && ag.drawing;
      if (!livePanels || !drawing) {
        for (const c of candidates) {
          const v = c.v;
          if (!livePanels && isLiveLike(v)) livePanels = v;
          if (!livePanels && v && isLiveLike(v.livePanels)) livePanels = v.livePanels;
          if (!drawing && v && v.drawing && v.drawing.constructor && typeof v.drawing.constructor.prototype?.flush === 'function') drawing = v.drawing;
          if (livePanels && drawing) break;
        }
      }

      if (!ag && !livePanels) {
        U.stats.runtimeFallback = 'waiting:no-garage-like-view';
        U.stats.runtimeFallbackDetail = { scanned: candidates.length };
        return false;
      }

      const Selection = ag && ag.constructor;
      const Base = Selection && Object.getPrototypeOf(Selection);
      const LivePanels = livePanels && livePanels.constructor;
      const Compositor = drawing && drawing.constructor;

      const okBase = !!(ag && Base && Base.prototype && typeof Base.prototype.render === 'function'
        && typeof ag.onAnimationFrame === 'function');
      const okComp = !!(Compositor && Compositor.prototype
        && typeof Compositor.prototype.flush === 'function'
        && typeof Compositor.prototype.rasterize === 'function');
      const okLp = !!(LivePanels && LivePanels.prototype
        && typeof LivePanels.prototype.syncKarts === 'function'
        && typeof LivePanels.prototype.syncCharacters === 'function'
        && typeof LivePanels.prototype.syncEquipment === 'function');

      const classes = {};
      if (okBase) { classes.Selection = Selection; classes.Base = Base; }
      if (okComp) classes.Compositor = Compositor;
      if (okLp) classes.LivePanels = LivePanels;
      if (!classes.Base && !classes.LivePanels && !classes.Compositor) {
        U.stats.runtimeFallback = 'waiting:shape-mismatch';
        U.stats.runtimeFallbackDetail = { okBase, okComp, okLp, agPath, scanned: candidates.length };
        return false;
      }

      const src = (agPath ? ('runtime:' + agPath) : 'runtime:scan') + (!okBase ? '(no-view)' : '') + (!okLp ? '(no-livepanels)' : '') + (!okComp ? '(no-compositor)' : '');
      const ok = installUiHooks(classes, src);
      U.stats.runtimeFallback = ok ? (okLp && okBase && okComp ? 'ok' : 'partial') : 'no-hooks-installed';
      U.stats.runtimeFallbackDetail = {
        okBase, okComp, okLp, agPath,
        selection: Selection && Selection.name,
        base: Base && Base.name,
        livePanels: LivePanels && LivePanels.name,
        compositor: Compositor && Compositor.name,
        scanned: candidates.length,
      };
      U.stats.runtimeFallbackAt = new Date().toISOString();
      if (ok) console.log('[RKS patch] perf.ui_hooks runtime fallback installed', U.stats.runtimeFallbackDetail);
      return ok && (!needLive || okLp) && (!needView || okBase);
    } catch (e) {
      pushHookError('runtime fallback: ' + (e && (e.message || e)));
      markPatch('rt.garage_hooks', false, 'runtime-exception', { error: String(e && (e.message || e)) });
      return false;
    }
  }

  if (!S.classesPropInstalled) {
    let currentClasses = S.uiClasses || null;
    try {
      Object.defineProperty(globalThis, '__RKS_UI_CLASSES__', {
        configurable: true,
        enumerable: false,
        get() { return currentClasses; },
        set(v) {
          currentClasses = v;
          try { installUiHooks(v); } catch (e) { pushHookError('installUiHooks: ' + e); }
        },
      });
      S.classesPropInstalled = true;
    } catch (e) {
      pushHookError('define __RKS_UI_CLASSES__: ' + e);
    }
  }
  if (S.uiClasses) installUiHooks(S.uiClasses, 'sw-or-prev');

  // Fallback: SW patchUiPerf may miss when upstream chunk shape changes.
  // Detect active garage from runtime instance prototypes and install hooks.
  installUiHooksFromRuntime(false);
  if (!S.runtimeHookTimer) {
    S.runtimeHookTimer = setInterval(() => {
      try { installUiHooksFromRuntime(false); } catch (_) {}
    }, 1500);
  }
  window.addEventListener('rks:perf-config', () => {
    try { installUiHooksFromRuntime(false); } catch (_) {}
  }, true);

  function applyConfig(next, meta) {
    if (meta) {
      S.meta = meta;
      window.__RKS_PERF_META__ = meta;
    }
    S.config = normalize(next);
    applyDpr(S.config.dpr_cap);
    applyDesynchronized();
    installGarageThrottle();
    if (window.__RKS_PERF__) window.__RKS_PERF__.config = S.config;
    // Let the game recompute canvas backing stores after a DPR change.
    try { window.dispatchEvent(new Event('resize')); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('rks:perf-config', { detail: S.config })); } catch (_) {}
    return S.config;
  }

  applyDpr(S.config.dpr_cap);
  applyDesynchronized();
  installGarageThrottle();
  installDomListCoalesce();
  window.addEventListener('load', installGarageThrottle, { once: true });
  window.addEventListener('load', installDomListCoalesce, { once: true });
  if (!S.throttleTimer) {
    S.throttleTimer = setInterval(installGarageThrottle, 2000);
  }

  // Rust reports real window focus via `rks:focused` (more reliable than hasFocus).
  if (!S.focusListenerAdded) {
    S.focusListenerAdded = true;
    window.addEventListener('rks:focused', (e) => {
      window.__RKS_FOCUSED__ = !!e.detail;
      if (e.detail) S.lastDrawByGate.clear();
      window.dispatchEvent(new CustomEvent('rks:focus-sync'));
    }, true);
  }

  function resetStats() {
    S.garageStats.draws = 0;
    S.garageStats.skips = 0;
    const s = S.ui && S.ui.stats;
    if (s) {
      s.renderCalls = 0;
      s.renderRuns = 0;
      s.renderImmediate = 0;
      s.syncCalls = 0;
      s.lruRetainedAdded = 0;
      s.lruEvictions = 0;
      s.modelsDisposed = 0;
      s.modelLoadMisses = 0;
    }
    return true;
  }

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

    const u = S.ui ? S.ui.stats : null;
    const uiStats = u ? {
      classesReceived: u.classesReceived,
      classesSource: u.classesSource || null,
      installed: Object.assign({}, S.ui.installed),
      errors: u.hookErrors.slice(),
      runtimeFallback: u.runtimeFallback || null,
      runtimeFallbackDetail: u.runtimeFallbackDetail || null,
      runtimeFallbackAt: u.runtimeFallbackAt || null,
      patches: (S.ui && S.ui.patches) ? Object.assign({}, S.ui.patches) : {},
      renderCalls: u.renderCalls,
      renderRuns: u.renderRuns,
      renderCoalesced: Math.max(0, u.renderCalls - u.renderRuns),
      renderImmediate: u.renderImmediate,
      syncCalls: u.syncCalls,
      lruRetainedAdded: u.lruRetainedAdded,
      lruEvictions: u.lruEvictions,
      modelsDisposed: u.modelsDisposed,
      modelLoadMisses: u.modelLoadMisses,
    } : null;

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
      garageThrottleMs: S.config.garage_throttle_ms,
      garageWrapped: S.throttleMethods.size,
      garageDraws: S.garageStats.draws,
      garageSkips: S.garageStats.skips,
      desynchronized2d: !!S.config.desynchronized_2d,
      garageOpt: !!S.config.garage_opt,
      meta: window.__RKS_PERF_META__ || S.meta || null,
      ui: uiStats,
      pipelineYields: yieldCount,
      options: options ? {
        verticalSync: options.verticalSync,
        boostBlur: options.boostBlur,
        toonLine: options.toonLine,
        shadow: options.shadow,
      } : null,
    };
  }

  // Sampling is cheap on demand; only the auxiliary throttle mount polls slowly.
  function evalConsole(code) {
    const src = String(code ?? '');
    const started = performance.now();
    try {
      // eslint-disable-next-line no-eval
      const value = (0, eval)(src);
      if (value && typeof value.then === 'function') {
        return Promise.resolve(value).then((v) => {
          const out = { ok: true, async: true, ms: +(performance.now() - started).toFixed(2), value: safeInspect(v) };
          console.log('[RKS console]', src, '=>', v);
          return out;
        }).catch((e) => {
          const out = { ok: false, async: true, ms: +(performance.now() - started).toFixed(2), error: String(e && (e.stack || e)) };
          console.error('[RKS console]', src, '=>', e);
          return out;
        });
      }
      const out = { ok: true, async: false, ms: +(performance.now() - started).toFixed(2), value: safeInspect(value) };
      console.log('[RKS console]', src, '=>', value);
      return out;
    } catch (e) {
      const out = { ok: false, async: false, ms: +(performance.now() - started).toFixed(2), error: String(e && (e.stack || e)) };
      console.error('[RKS console]', src, '=>', e);
      return out;
    }
  }

  function safeInspect(v, depth = 0, seen = new WeakSet()) {
    if (v === null || v === undefined) return v;
    const t = typeof v;
    if (t === 'string' || t === 'number' || t === 'boolean') return v;
    if (t === 'bigint') return String(v) + 'n';
    if (t === 'function') return `[Function ${v.name || 'anonymous'}]`;
    if (t !== 'object') return String(v);
    if (seen.has(v)) return '[Circular]';
    seen.add(v);
    if (v instanceof Error) return { name: v.name, message: v.message, stack: String(v.stack || '') };
    if (Array.isArray(v)) return depth > 1 ? `[Array(${v.length})]` : v.slice(0, 50).map(x => safeInspect(x, depth + 1, seen));
    try {
      const keys = Object.keys(v).slice(0, 50);
      const out = {};
      for (const k of keys) out[k] = depth > 1 ? safeInspect(v[k], 2, seen) : safeInspect(v[k], depth + 1, seen);
      return out;
    } catch (_) {
      return String(v);
    }
  }

  // Expose patch status API early.
  try { markPatch('rt.perf_loaded', true, 'perf.js loaded', { href: location.href }); } catch (_) {}

  window.__RKS_PERF__ = {
    config: S.config,
    nativeDpr,
    sample,
    applyConfig,
    installGarageThrottle,
    applyUiClasses: installUiHooks,
    installUiHooksFromRuntime,
    resetStats,
    listPatches,
    evalConsole,
  };
})();
