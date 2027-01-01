// zh-CN -> Traditional Chinese display patch layer for game JS chunks.
// Served by pipeline.rs concatenated AFTER sw.js in the same classic worker
// scope. sw.js itself is unmodified:
//   - formats-*.js keeps sw.js's own fetch listener; we wrap self.patchFormats
//     so Toon PNG patches run first and locale patches chain after them.
//   - all other /assets/*.js chunks are handled by our own fetch listener here
//     (never calling respondWith for formats-*.js, so listeners never collide).
//   - each rule is independent, prefiltered by cheap substring checks, and
//     applied all-or-nothing only when its exact regex matches the expected
//     number of times with consistent captured variables. Otherwise that rule
//     is skipped and the original chunk text is kept.
// Runtime conversion inside patched modules calls globalThis.__RKS_TO_TW__,
// which is a pure prebuilt Map lookup (Map.get(s) ?? s) installed by zh_tw.js.
(() => {
  'use strict';

  // IIFE wrapper evaluates expr once, converts via __RKS_TO_TW__ when present,
  // and falls back to the original value. No backticks / ${} in wrapper output.
  function T(expr) {
    return '((__v)=>globalThis.__RKS_TO_TW__?globalThis.__RKS_TO_TW__(__v):__v)(' + expr + ')';
  }

  function replaceOnce(haystack, needle, replacement) {
    const i = haystack.indexOf(needle);
    if (i === -1 || haystack.indexOf(needle, i + needle.length) !== -1) return null;
    return haystack.slice(0, i) + replacement + haystack.slice(i + needle.length);
  }

  function replaceRegexOnce(text, re, fn) {
    const g = new RegExp(re.source, 'g');
    const ms = [...text.matchAll(g)];
    if (ms.length !== 1) return null;
    const r = fn(ms[0][0]);
    return typeof r === 'string' ? text.replace(g, () => r) : null;
  }

  const RULES = [
    {
      name: 'tr (locale fallback = zh-CN)',
      needles: ['===`en`?', '===`ko`?', '?.[0]??'],
      expect: 1,
      re: /([\w$]+)===`en`\?([\w$]+)\?\.\[0\]\?\?([\w$]+):([\w$]+)===`ko`\?([\w$]+)\?\.\[1\]\?\?([\w$]+):([\w$]+)/g,
      edit(m) {
        if (m[1] !== m[4] || m[2] !== m[5] || m[3] !== m[6] || m[6] !== m[7]) return null;
        return m[1] + '===`en`?' + m[2] + '?.[0]??' + m[3] + ':' +
          m[4] + '===`ko`?' + m[5] + '?.[1]??' + m[6] + ':' + T(m[7]);
      },
    },
    {
      name: 'stringBagTexts (item StringBag values)',
      needles: ['道具说明必须是 StringBag。'],
      expect: 1,
      re: /function [\w$]+\((?<a>[\w$]+),(?<b>[\w$]+)\)\{if\(\k<a>\.name!==`StringBag`\)throw Error\(`道具说明必须是 StringBag。`\);let (?<map>[\w$]+)=new Map;[\s\S]{0,700}?&&\k<map>\.set\((?<key>[\w$]+),(?<val>[\w$]+)\)\}return \k<map>\}/g,
      edit(m) {
        const { key, val, b } = m.groups;
        const from = '.set(' + key + ',' + val + ')';
        // language === 'cn' is only passed by zh-CN callers; en/ko pass undefined
        // and go through resourceText -> tr (already handled by rule 1).
        const guarded = b + "==='cn'?" + T(val) + ':' + val;
        return replaceOnce(m[0], from, '.set(' + key + ',' + guarded + ')');
      },
    },
    {
      name: 'translateItemName (zh-CN branch)',
      needles: ['===`zh-CN`?Object.hasOwn(', '`en`?0:1]'],
      expect: 1,
      re: /return (?<loc>[\w$]+)===`zh-CN`\?Object\.hasOwn\((?<S>[\w$]+),(?<c>[\w$]+)\)\?\k<S>\[\k<c>\]:\k<c>:\(Object\.hasOwn\([\w$]+,\k<c>\)\?[\w$]+\[\k<c>\]:void 0\)\?\.\[\k<loc>===`en`\?0:1\]\?\?[\w$]+/g,
      edit(m) {
        const { S, c } = m.groups;
        const from = '?Object.hasOwn(' + S + ',' + c + ')?' + S + '[' + c + ']:' + c + ':';
        const inner = 'Object.hasOwn(' + S + ',' + c + ')?' + S + '[' + c + ']:' + c;
        return replaceOnce(m[0], from, '?' + T(inner) + ':');
      },
    },
    {
      name: 'raceItemDisplayName (zh-CN label)',
      needles: ['`en`?1:2]??'],
      expect: 1,
      re: /function [\w$]+\((?<k>[\w$]+),(?<n>[\w$]+)\)\{let (?<loc>[\w$]+)=[\w$]+\(\);return \k<loc>===`zh-CN`\?\k<n>:(?<tab>[\w$]+)\[\k<k>\]\?\.\[\k<loc>===`en`\?1:2\]\?\?[\w$]+\(\k<n>\)\}/g,
      edit(m) {
        return replaceOnce(m[0], '`zh-CN`?' + m.groups.n + ':', '`zh-CN`?' + T(m.groups.n) + ':');
      },
    },
    {
      name: 'taskbarButtonLabel (ui label)',
      needles: ['`zh-CN`?'],
      expect: 1,
      re: /function [\w$]+\((?<k>[\w$]+),(?<t>[\w$]+)\)\{return (?<loc>[\w$]+)\(\)===`zh-CN`\?\k<t>:[\w$]+\([\w$]+\[\k<k>\]\?\?\k<t>\)\}/g,
      edit(m) {
        return replaceOnce(m[0], '`zh-CN`?' + m.groups.t + ':', '`zh-CN`?' + T(m.groups.t) + ':');
      },
    },
    {
      name: 'storyMenuText (zh-CN menu text)',
      needles: ['?0:1]??', '`zh-CN`?'],
      expect: 1,
      re: /function [\w$]+\((?<e>[\w$]+)\)\{let (?<loc>[\w$]+)=[\w$]+\(\);return \k<loc>===`zh-CN`\?\k<e>:(?<tab>[\w$]+)\[\k<e>\]\?\.\[\k<loc>===`en`\?0:1\]\?\?\k<e>\}/g,
      edit(m) {
        return replaceOnce(m[0], '`zh-CN`?' + m.groups.e + ':', '`zh-CN`?' + T(m.groups.e) + ':');
      },
    },
    {
      name: 'storyDialogueText (zh-CN dialogue + speakers)',
      needles: ['Object.hasOwn(', '1:2]??'],
      expect: 1,
      re: /function [\w$]+\((?<e>[\w$]+),(?<t>[\w$]+),(?<loc>[\w$]+)=[\w$]+\(\)\)\{return\(Object\.hasOwn\(\k<t>,\k<e>\)\?\k<t>\[\k<e>\]:void 0\)\?\.\[\k<loc>===`en`\?0:\k<loc>===`ko`\?1:2\]\?\?\k<e>\}/g,
      edit(m) {
        const { e, t, loc } = m.groups;
        const inner = '(Object.hasOwn(' + t + ',' + e + ')?' + t + '[' + e + ']:void 0)?.[' +
          loc + '===`en`?0:' + loc + '===`ko`?1:2]??' + e;
        // Only convert for zh-CN so en/ko catalog misses falling back to Chinese
        // source text are never rewritten. Ternary evaluates inner once.
        const guarded = loc + "==='zh-CN'?" + T(inner) + ':' + inner;
        // Keep an explicit space after `return` so `return` + identifier never
        // concatenates into a single identifier like `returnn`.
        return replaceOnce(m[0], 'return' + inner, 'return ' + guarded);
      },
    },
    {
      name: 'storyPrizeText (zh-CN prize names/units)',
      needles: ['\\p{Script=Hangul}', '`经验`:`金币`'],
      expect: 1,
      re: /function [\w$]+\((?<src>[\w$]+),(?<ti>[\w$]+),(?<loc>[\w$]+)=[\w$]+\(\)\)\{if\(\k<loc>===`zh-CN`&&![\s\S]{0,1200}?\}\)`\}/g,
      edit(m) {
        const { src, loc } = m.groups;
        let s = m[0];
        // Original zh-CN early return bypassed all parsing because source was already
        // Simplified; runtime combinations like "经验 100" or "name (3天)" are not Map keys.
        // Drop that zh-CN-only early return so the currency/duration/prize branches below
        // run and convert their Chinese leaves via the zh-CN-guarded T(...) calls.
        // en/ko never entered this branch, so en/ko behavior is completely unchanged.
        s = replaceOnce(
          s,
          'if(' + loc + '===`zh-CN`&&!/\\p{Script=Hangul}/u.test(' + src + '))return ' + src + ';',
          ''
        );
        if (s === null) return null;
        s = replaceOnce(s, '?`经验`:`金币`', '?' + T("'经验'") + ':' + T("'金币'"));
        if (s === null) return null;
        s = replaceRegexOnce(s, /if\(![\w$]+\)return [^;]+;let /, (whole) => {
          const mm = whole.match(/^if\(!(?<mv>[\w$]+)\)return (?<expr>[^;]+);let (?<tail>[\w$]*)$/);
          return mm ? 'if(!' + mm.groups.mv + ')return ' + loc + "==='zh-CN'?" + T(mm.groups.expr) + ':' + mm.groups.expr + ';let ' + mm.groups.tail : null;
        });
        if (s === null) return null;
        s = replaceRegexOnce(s, /[\w$]+\?`天`:`个`/, (whole) => {
          const mm = whole.match(/^(?<d>[\w$]+)\?`天`:`个`$/);
          return mm ? T(mm.groups.d + "?'天':'个'") : null;
        });
        if (s === null) return null;
        s = replaceRegexOnce(s, /return`\$\{[\w$]+\} \(\$\{/, (whole) => {
          const mm = whole.match(/^return`\$\{(?<u>[\w$]+)\} \(\$\{$/);
          return mm ? 'return`${' + loc + "==='zh-CN'?" + T(mm.groups.u) + ':' + mm.groups.u + '} (${' : null;
        });
        return s;
      },
    },
    {
      name: 'trackDisplayTitle (official track name)',
      needles: ['_rvs', '`zh-CN`?'],
      expect: 1,
      re: /function [\w$]+\((?<id>[\w$]+),(?<fb>[\w$]+)=\k<id>,(?<loc>[\w$]+)=[\w$]+\(\)\)\{[\s\S]{0,500}?\$\{(?<ref>[\w$]+\[[\w$]+\[\k<loc>\]\])\}`:\k<fb>\}/g,
      edit(m) {
        const { ref, loc } = m.groups;
        return replaceOnce(m[0], '${' + ref + '}', '${' + loc + "==='zh-CN'?" + T(ref) + ':' + ref + '}');
      },
    },
    {
      name: 'cityDialogueText (zh-CN city dialogue)',
      needles: ['`zh-CN`?', '?0:1]??'],
      expect: 1,
      re: /function [\w$]+\((?<e>[\w$]+),(?<loc>[\w$]+)=[\w$]+\(\)\)\{return \k<loc>===`zh-CN`\?\k<e>:\([\w$]+\[\k<e>\]\?\?[\w$]+\[\k<e>\]\)\?\.\[\k<loc>===`en`\?0:1\]\?\?\k<e>\}/g,
      edit(m) {
        return replaceOnce(m[0], '`zh-CN`?' + m.groups.e + ':', '`zh-CN`?' + T(m.groups.e) + ':');
      },
    },
    {
      name: 'cityContentName (zh-CN city content label)',
      needles: ['`zh-CN`?', '[+('],
      expect: 1,
      re: /function [\w$]+\((?<e>[\w$]+)\)\{let (?<loc>[\w$]+)=[\w$]+\(\);return \k<loc>===`zh-CN`\?\k<e>:(?<tab>[\w$]+)\[\k<e>\]\?\.\[\+\(\k<loc>===`ko`\)\]\?\?\k<e>\}/g,
      edit(m) {
        return replaceOnce(m[0], '`zh-CN`?' + m.groups.e + ':', '`zh-CN`?' + T(m.groups.e) + ':');
      },
    },
    {
      name: 'noticer zh-CN early return',
      // Original noticer.ts: if (gameLocale() === 'zh-CN' || notice.kind === 'notice') return notice;
      // Drop only the zh-CN guard so rewardBox/giftBox/quest run their tr() templates (SW-patched with T()).
      // kind === 'notice' (server announcements) still returns early and is caught by canvas/DOM text hooks.
      needles: ['===`zh-CN`||', '.kind===`notice`)return '],
      re: /function (?<fn>[\w$]+)\((?<n>[\w$]+)\)\{if\((?<loc>[\w$]+\(\))===`zh-CN`\|\|\k<n>\.kind===`notice`\)return \k<n>;/g,
      expect: 1,
      edit(m) {
        return 'function ' + m.groups.fn + '(' + m.groups.n + '){if(' + m.groups.n + '.kind===`notice`)return ' + m.groups.n + ';';
      },
    },
  ];

  function applyRule(text, rule) {
    try {
      for (const needle of rule.needles) {
        if (!text.includes(needle)) return text;
      }
      const re = new RegExp(rule.re.source, 'g');
      const matches = [...text.matchAll(re)];
      if (matches.length !== rule.expect) return text;
      const replacements = [];
      for (const m of matches) {
        const out = rule.edit(m);
        if (typeof out !== 'string' || out === m[0]) return text;
        replacements.push(out);
      }
      let i = 0;
      return text.replace(re, () => replacements[i++]);
    } catch (_) {
      return text;
    }
  }

  const PATCH_STATUS = (self.__RKS_SW_PATCH_STATUS__ = self.__RKS_SW_PATCH_STATUS__ || {
    startedAt: new Date().toISOString(),
    localeRules: {},
    uiClassRules: {},
    uiClass: null,
    formats: null,
    events: [],
  });
  function recordPatch(scope, name, info) {
    try {
      const bucket = scope === 'locale' ? PATCH_STATUS.localeRules
        : scope === 'ui' ? PATCH_STATUS.uiClassRules
        : PATCH_STATUS;
      if (scope === 'locale' || scope === 'ui') bucket[name] = info;
      else bucket[name] = info;
      PATCH_STATUS.events.push({ at: new Date().toISOString(), scope, name, ...info });
      if (PATCH_STATUS.events.length > 200) PATCH_STATUS.events.splice(0, PATCH_STATUS.events.length - 200);
      const msg = `[RKS patch][sw] ${scope}:${name} applied=${!!info.applied}${info.reason ? ' reason=' + info.reason : ''}`;
      (info.applied ? console.log : console.warn)(msg, info.detail || '');
    } catch (_) {}
  }

  function patchLocale(text) {
    if (typeof text !== 'string') return text;
    let out = text;
    let matched = 0;
    for (const rule of RULES) {
      const before = out;
      out = applyRule(out, rule);
      const applied = out !== before;
      if (applied) matched++;
      recordPatch('locale', rule.name || 'unnamed', { applied, reason: applied ? 'matched' : 'no-op/skip' });
    }
    PATCH_STATUS.locale = { id: 'sw.locale.rules', applied: matched > 0, reason: `matched ${matched}/${RULES.length}`, matched, total: RULES.length, at: new Date().toISOString() };
    try { console.log('[RKS patch][sw] sw.locale.rules applied=' + (matched>0) + ' matched=' + matched + '/' + RULES.length); } catch (_) {}
    return out;
  }

  // Garage runtime optimization support: export internal class references from
  // /assets/ui-*.js as globalThis.__RKS_UI_CLASSES__ so perf.js can wrap their
  // prototypes (render coalescing, model LRU, compositor layer normalization).
  // All-or-nothing fail-open: if any anchor count or export anchor differs from
  // expectations, return the input text unchanged.
  const UI_CLASS_RULES = [
    {
      needles: ['subTabs(){', '}filteredItems('],
      re: /(?<view>[\w$]+)=class extends (?<base>[\w$]+)\{subTabs\(\)\{return [\w$]+\(this\)\}filteredItems\(\)/g,
      keys: ['view', 'base'],
    },
    {
      needles: ['createCanvas:', 'super('],
      re: /(?<drawing>[\w$]+)=class extends (?<comp>[\w$]+)\{constructor\((?<arg>[\w$]+)\)\{super\(\k<arg>,\{createCanvas:/g,
      keys: ['comp'],
    },
    {
      needles: ['desiredEquipment=new Set'],
      re: /(?<live>[\w$]+)=class\{[^{}]*desiredEquipment=new Set/g,
      keys: ['live'],
    },
  ];

  function patchUiPerf(text, pathname) {
    try {
      if (typeof text !== 'string') return text;
      if (pathname !== undefined && !/^\/assets\/ui-[^/]+\.js$/.test(pathname)) return text;
      if (text.includes('__RKS_UI_CLASSES__')) {
        recordPatch('ui', 'ui_class_export', { applied: true, reason: 'already-present', detail: { pathname } });
        PATCH_STATUS.uiClass = { applied: true, reason: 'already-present', pathname };
        return text;
      }
      for (const rule of UI_CLASS_RULES) {
        for (const needle of rule.needles) {
          if (!text.includes(needle)) {
            recordPatch('ui', 'ui_class_export', { applied: false, reason: 'needle-miss', detail: { pathname, needle } });
            PATCH_STATUS.uiClass = { applied: false, reason: 'needle-miss', pathname, needle };
            return text;
          }
        }
      }
      if (!text.includes('this.imageIds') || !text.includes('rasterize(')) {
        recordPatch('ui', 'ui_class_export', { applied: false, reason: 'anchor-miss-imageIds/rasterize', detail: { pathname } });
        PATCH_STATUS.uiClass = { applied: false, reason: 'anchor-miss-imageIds/rasterize', pathname };
        return text;
      }
      if (!text.includes('export{')) {
        recordPatch('ui', 'ui_class_export', { applied: false, reason: 'no-export-anchor', detail: { pathname } });
        PATCH_STATUS.uiClass = { applied: false, reason: 'no-export-anchor', pathname };
        return text;
      }

      const found = {};
      let maxIdx = 0;
      for (let i = 0; i < UI_CLASS_RULES.length; i++) {
        const rule = UI_CLASS_RULES[i];
        const ms = [...text.matchAll(new RegExp(rule.re.source, 'g'))];
        if (ms.length !== 1) {
          recordPatch('ui', 'ui_class_export', { applied: false, reason: 'regex-match-count', detail: { pathname, ruleIndex: i, count: ms.length, keys: rule.keys } });
          PATCH_STATUS.uiClass = { applied: false, reason: 'regex-match-count', pathname, ruleIndex: i, count: ms.length };
          return text;
        }
        const m = ms[0];
        for (const key of rule.keys) {
          const name = m.groups[key];
          if (!name || !/^[\w$]+$/.test(name)) {
            recordPatch('ui', 'ui_class_export', { applied: false, reason: 'bad-capture', detail: { pathname, key, name } });
            PATCH_STATUS.uiClass = { applied: false, reason: 'bad-capture', pathname, key };
            return text;
          }
          found[key] = name;
        }
        if (m.index > maxIdx) maxIdx = m.index;
      }

      const exportIdx = text.indexOf('export{');
      if (exportIdx === -1 || text.indexOf('export{', exportIdx + 1) !== -1 || exportIdx < maxIdx) {
        recordPatch('ui', 'ui_class_export', { applied: false, reason: 'export-anchor-unsafe', detail: { pathname, exportIdx, maxIdx } });
        PATCH_STATUS.uiClass = { applied: false, reason: 'export-anchor-unsafe', pathname };
        return text;
      }
      const inject = 'globalThis.__RKS_UI_CLASSES__={Selection:' + found.view +
        ',Base:' + found.base +
        ',Compositor:' + found.comp +
        ',LivePanels:' + found.live + '};' +
        'try{console.log("[RKS patch][sw] ui_class_export applied=true",{Selection:"' + found.view + '",Base:"' + found.base + '",Compositor:"' + found.comp + '",LivePanels:"' + found.live + '",pathname:"' + pathname + '"});}catch(_){}';
      const out = text.slice(0, exportIdx) + ';' + inject + text.slice(exportIdx);
      recordPatch('ui', 'ui_class_export', { applied: true, reason: 'matched', detail: { pathname, ...found } });
      PATCH_STATUS.uiClass = { applied: true, reason: 'matched', pathname, ...found };
      return out;
    } catch (e) {
      recordPatch('ui', 'ui_class_export', { applied: false, reason: 'exception', detail: { pathname, error: String(e && (e.message || e)) } });
      PATCH_STATUS.uiClass = { applied: false, reason: 'exception', pathname, error: String(e && (e.message || e)) };
      return text;
    }
  }

  // Chain onto sw.js's formats patcher: Toon PNG patches always win, locale
  // patches apply on top and never roll back patchFormats' result.
  const basePatchFormats = self.patchFormats;
  if (typeof basePatchFormats === 'function') {
    self.patchFormats = (text) => {
      const base = basePatchFormats(text);
      try {
        return patchLocale(base);
      } catch (e) {
        recordPatch('locale', 'patchLocale', { applied: false, reason: 'exception', detail: { error: String(e && (e.message || e)) } });
        return base;
      }
    };
  }

  // Expose SW patch status for CDP/debug (service worker global).
  try {
    self.__RKS_SW_PATCH_STATUS_API__ = {
      getStatus() { return JSON.parse(JSON.stringify(PATCH_STATUS)); },
    };
  } catch (_) {}

  // Answer status requests from pages (CDP/client debug).
  self.addEventListener('message', (event) => {
    try {
      const data = event.data || {};
      if (data && data.__rks === 'get-sw-patch-status') {
        const payload = { __rks: 'sw-patch-status', status: PATCH_STATUS };
        if (event.source && typeof event.source.postMessage === 'function') {
          event.source.postMessage(payload);
        } else if (self.clients && self.clients.matchAll) {
          event.waitUntil(self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then((clients) => {
            for (const c of clients) c.postMessage(payload);
          }));
        }
      }
    } catch (_) {}
  });

  self.addEventListener('fetch', (event) => {
    try {
      const request = event.request;
      if (!request || request.method !== 'GET') return;
      const url = new URL(request.url);
      if (url.origin !== self.location.origin ||
          !/^\/assets\/[^/]+\.js$/.test(url.pathname) ||
          /^\/assets\/formats-[^/]+\.js$/.test(url.pathname)) return;

      event.respondWith((async () => {
        const response = await fetch(request);
        if (!response.ok) return response;
        const headers = new Headers();
        for (const key of [
          'content-type', 'cache-control',
          'access-control-allow-origin', 'cross-origin-resource-policy',
        ]) {
          const value = response.headers.get(key);
          if (value) headers.set(key, value);
        }
        if (!headers.has('content-type')) {
          headers.set('content-type', 'text/javascript; charset=utf-8');
        }
        const body = patchUiPerf(patchLocale(await response.text()), url.pathname);
        return new Response(body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      })());
    } catch (_) {
      // Fail open: leave the request to default handling.
    }
  });
})();
