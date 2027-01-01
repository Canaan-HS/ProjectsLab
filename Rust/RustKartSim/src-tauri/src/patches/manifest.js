// Patch manifest (single source of truth).
// Each patch: id, category, enabled (default), target, description.
// Runtime config can override enabled via window.__RKS_PATCH_CONFIG__.patches.
(function () {
  'use strict';
  const g = globalThis;
  if (g.__RKS_PATCH_MANIFEST__ && g.__RKS_PATCH_MANIFEST__.version >= 1) return;

  /** @type {{version:number, patches:Array<{id:string,category:string,enabled:boolean,target:string,desc:string}>}} */
  const manifest = {
    version: 1,
    patches: [
      // ---- runtime patches (perf.js / page context) ----
      { id: 'rt.perf_loaded',       category: 'runtime', enabled: true,  target: 'perf.js bootstrap',                        desc: 'perf.js runtime loaded (bootstrap marker).' },
      { id: 'rt.yield_budget',      category: 'runtime', enabled: true,  target: 'window.__RKS_YIELD__',                    desc: 'Budgeted yield for cooperative async work (Toon decode await points use it).' },
      { id: 'rt.sw_register_route',  category: 'runtime', enabled: true,  target: 'navigator.serviceWorker.register',          desc: 'Route game /sw.js registration to /rks-sw.js wrapper.' },
      { id: 'rt.dpr_cap',            category: 'runtime', enabled: true,  target: 'window.devicePixelRatio',                   desc: 'Override DPR by config dpr_cap (live via F6/applyConfig).' },
      { id: 'rt.desync_2d',          category: 'runtime', enabled: true,  target: 'HTMLCanvasElement.prototype.getContext',    desc: 'Request desynchronized 2D canvas context when enabled.' },
      { id: 'rt.aux_throttle',       category: 'runtime', enabled: true,  target: 'Garage/Shop auxiliary draw methods',         desc: 'Throttle auxiliary part-model preview redraws by garage_throttle_ms.' },
      { id: 'rt.garage_hooks',       category: 'runtime', enabled: true,  target: 'ui-*.js Selection/Base/LivePanels classes',  desc: 'Garage hooks: render coalesce + model LRU (SW export or runtime scan of ready/* garage-family views).' },
      { id: 'rt.dom_list_coalesce',  category: 'runtime', enabled: true,  target: 'DOM .item-inventory-grid replaceChildren',  desc: 'Coalesce rapid DOM list rebuilds (small-house My Items grid) to one rAF; shop excluded.' },

      // ---- service worker patches (sw.js / sw-locale.js) ----
      { id: 'sw.formats.toon_yield', category: 'sw',      enabled: true,  target: '/assets/formats-*.js',                     desc: 'Insert await yield points into Toon PNG decode (Ef/Tf) to avoid long tasks.' },
      { id: 'sw.locale.rules',       category: 'sw',      enabled: true,  target: '/assets/*.js locale strings',               desc: 'zh-CN -> zh-TW locale text patch rules (all-or-nothing per rule).' },
      { id: 'sw.ui.class_export',    category: 'sw',      enabled: true,  target: '/assets/ui-*.js',                          desc: 'Export UI classes as __RKS_UI_CLASSES__ for runtime hooks (fast path).' },
    ],
  };

  function readConfig() {
    const cfg = g.__RKS_PATCH_CONFIG__;
    if (!cfg || typeof cfg !== 'object') return {};
    // accept {patches:{id:false}} or flat {id:false}
    const map = (cfg.patches && typeof cfg.patches === 'object') ? cfg.patches : cfg;
    return map;
  }

  manifest.isEnabled = function (id, fallback) {
    const map = readConfig();
    if (Object.prototype.hasOwnProperty.call(map, id)) return !!map[id];
    const def = manifest.patches.find(p => p.id === id);
    if (def) return !!def.enabled;
    return fallback !== false;
  };

  manifest.getDef = function (id) {
    return manifest.patches.find(p => p.id === id) || null;
  };

  g.__RKS_PATCH_MANIFEST__ = manifest;
})();
