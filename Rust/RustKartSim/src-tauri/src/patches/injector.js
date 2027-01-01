// Unified runtime patch injector / registry.
// - Reads manifest (__RKS_PATCH_MANIFEST__)
// - Applies enabled patches in order
// - Collects status for menu/CDP: __RKS_PATCH_REGISTRY__.getStatus()
(function () {
  'use strict';
  const g = globalThis;
  if (g.__RKS_PATCH_REGISTRY__ && g.__RKS_PATCH_REGISTRY__.version >= 1) return;

  const manifest = g.__RKS_PATCH_MANIFEST__ || { patches: [], isEnabled: () => true, getDef: () => null };
  const state = {
    version: 1,
    startedAt: new Date().toISOString(),
    patches: {}, // id -> status
    order: [],
  };

  function nowIso() { return new Date().toISOString(); }

  function normalizeStatus(id, patch) {
    return {
      id,
      category: (patch && patch.category) || (manifest.getDef(id)?.category) || 'runtime',
      enabled: manifest.isEnabled ? manifest.isEnabled(id, true) : true,
      applied: false,
      skipped: false,
      reason: 'not-run',
      details: null,
      at: null,
    };
  }

  function ensure(id, patch) {
    if (!state.patches[id]) {
      state.patches[id] = normalizeStatus(id, patch);
      state.order.push(id);
    }
    return state.patches[id];
  }

  function record(id, result, patch) {
    const s = ensure(id, patch);
    const r = result || {};
    s.enabled = manifest.isEnabled ? manifest.isEnabled(id, true) : s.enabled;
    s.applied = !!r.applied;
    s.skipped = !!r.skipped;
    s.reason = r.reason || (s.applied ? 'applied' : (s.skipped ? 'skipped' : 'failed'));
    s.details = r.details || null;
    s.at = nowIso();
    s.category = (patch && patch.category) || s.category;
    const msg = `[RKS patch] ${id} applied=${s.applied} skipped=${s.skipped}${s.reason ? ' reason=' + s.reason : ''}`;
    try { (s.applied ? console.log : console.warn)(msg, s.details || ''); } catch (_) {}
    return s;
  }

  const registry = {
    version: 1,
    manifest,
    state,
    registerPatch(patch) {
      // Register metadata only (for modules loaded later / visibility).
      if (!patch || !patch.id) return null;
      const s = ensure(patch.id, patch);
      if (patch.category) s.category = patch.category;
      if (patch.target) s.target = patch.target;
      if (patch.desc) s.desc = patch.desc;
      return s;
    },
    isEnabled(id, fallback) {
      return manifest.isEnabled ? manifest.isEnabled(id, fallback) : (fallback !== false);
    },
    applyPatch(patch) {
      if (!patch || !patch.id) return null;
      this.registerPatch(patch);
      const id = patch.id;
      if (!this.isEnabled(id, true)) {
        return record(id, { applied: false, skipped: true, reason: 'disabled-by-config', details: { target: patch.target || null } }, patch);
      }
      try {
        const out = patch.apply ? patch.apply() : { applied: false, skipped: true, reason: 'no-apply' };
        // allow boolean return
        if (out === true) return record(id, { applied: true, reason: 'applied' }, patch);
        if (out === false) return record(id, { applied: false, reason: 'apply-returned-false' }, patch);
        return record(id, out || { applied: true, reason: 'applied' }, patch);
      } catch (e) {
        return record(id, { applied: false, skipped: false, reason: 'exception', details: { error: String(e && (e.stack || e.message || e)) } }, patch);
      }
    },
    report(id, result) {
      const def = manifest.getDef ? manifest.getDef(id) : null;
      return record(id, result, def || { id, category: 'runtime' });
    },
    getStatus() {
      // include manifest entries that haven't run yet
      const patches = (manifest.patches || []).map(def => {
        const s = state.patches[def.id] || normalizeStatus(def.id, def);
        return {
          id: def.id,
          category: def.category,
          enabled: this.isEnabled(def.id, def.enabled !== false),
          target: def.target,
          desc: def.desc,
          applied: !!s.applied,
          skipped: !!s.skipped,
          reason: s.reason || 'not-run',
          details: s.details || null,
          at: s.at || null,
        };
      });
      // include any ad-hoc registered patches
      for (const id of state.order) {
        if (!patches.find(p => p.id === id)) {
          const s = state.patches[id];
          patches.push({ ...s });
        }
      }
      return {
        version: state.version,
        startedAt: state.startedAt,
        patches,
      };
    },
  };

  // Seed manifest entries so status always shows full list.
  for (const def of (manifest.patches || [])) registry.registerPatch(def);

  g.__RKS_PATCH_REGISTRY__ = registry;
})();
