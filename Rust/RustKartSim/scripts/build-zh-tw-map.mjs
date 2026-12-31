#!/usr/bin/env node
/**
 * Offline generator for src-tauri/src/zh_tw.js.
 *
 * Produces a pre-converted simplified -> Traditional Chinese lookup table
 * (OpenCC 1.4.2 `s2tw` + small phrase overrides + 賬號/賬戶 terminology fix).
 * At runtime the game only does `Map.get(s) ?? s`: no OpenCC trie and no
 * translation regex runs in the page.
 *
 * Guarantees enforced before writing:
 *  1. Every key contains a CJK ideograph and `out !== in`; keys containing
 *     Hangul are excluded so Korean text can never be rewritten.
 *  2. Strict idempotency: no output value is itself a key in the table, so
 *     wrapping a string twice never corrupts it (verified on the emitted table).
 *  3. No English/Korean catalog value (index 0/1 of translation tuples) is a key.
 *  4. Resource paths / URLs / JS regex fragments are excluded.
 *
 * Usage:
 *   node scripts/build-zh-tw-map.mjs [--src <client/src dir>] [--out <zh_tw.js>]
 *                                    [--stringbag <stringbag-extract.json>]
 *                                    [--opencc <local cn2t esm path>] [--offline]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.resolve(__dirname, '../src-tauri/src/zh_tw.js');
const DEFAULT_SRC = 'M:/Temp/KartSim-main/client/src';
const DEFAULT_STRINGBAG = 'C:/rks-test/tmp/stringbag-extract.json';
const OPENCC_CDN = 'https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/esm/cn2t.js';
const LOCAL_OPENCC_FALLBACK = 'C:/rks-test/tmp/opencc-cdn-cn2t.mjs';

// Phrase-level fixes for verified OpenCC 1.4.2 cross-word segmentation or
// proper-noun mistakes found in the real corpus. Applied in a SINGLE regex pass
// using PUA placeholders so phrases never interfere with each other, and the
// replacement values bypass OpenCC entirely (never converted twice).
const PHRASE_OVERRIDES = {
  // Proper nouns & character names
  '塞里吾斯': '塞里吾斯',
  '里昂': '里昂',
  '熏': '熏',
  // Contract signing (OpenCC single 签 defaults to 籤; 标签 stays 標籤 via OpenCC)
  '签这份合同': '簽這份合同',
  '签合同': '簽合同',
  '待签的合同': '待簽的合同',
  // 只 adverb vs 隻 measure word (是只 / 那只 dictionary merge)
  '只有': '只有',
  '只好': '只好',
  '只能': '只能',
  '只邀请': '只邀請',
  // 后 vs 後 (天后/皇后 dictionary merge & 封后 merge)
  '天后回归': '天後回歸',
  '7天后': '7天後',
  '国王后将': '國王後將',
  '信封后': '信封後',
  '成仙后': '成仙後',
  '解封后': '解封後',
  '救出美美后': '救出美美後',
  // 里 interior (深海里/组织里/etc. missed by dictionary segmentation)
  '深海里': '深海裡',
  '组织里': '組織裡',
  '可乐里': '可樂裡',
  '海里喂': '海裡餵',
  '卡里': '卡裡',
  // 干 (verb "do" -> 幹; 乳臭未干 stays 乾; 干等 unified to 乾等)
  '乳臭未干': '乳臭未乾',
  '干的': '幹的',
  '干吗': '幹嗎',
  '干等': '乾等',
  // Other cross-boundary / missed word merges
  '系数': '係數',
  '冲撞': '衝撞',
  '回复': '回覆',
  '桌游': '桌遊',
  '几率': '機率',
  '几几年': '幾幾年',
  '有点松': '有點鬆',
  '莱恩准备': '萊恩準備',
};

function parseArgs(argv) {
  const opts = {
    src: DEFAULT_SRC,
    out: DEFAULT_OUT,
    opencc: null,
    stringbag: DEFAULT_STRINGBAG,
    offline: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--offline') opts.offline = true;
    else if (a === '--src') opts.src = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--opencc') opts.opencc = argv[++i];
    else if (a === '--stringbag') opts.stringbag = argv[++i];
  }
  return opts;
}

async function loadOpenCC(opts) {
  let code = null;
  if (opts.opencc) {
    code = fs.readFileSync(opts.opencc, 'utf8');
  } else {
    if (!opts.offline) {
      try {
        const res = await fetch(OPENCC_CDN);
        if (res.ok) code = await res.text();
      } catch {
        // fall through to local fallback
      }
    }
    if (!code && fs.existsSync(LOCAL_OPENCC_FALLBACK)) {
      code = fs.readFileSync(LOCAL_OPENCC_FALLBACK, 'utf8');
    }
  }
  if (!code) throw new Error('Cannot load opencc-js 1.4.2 (pass --opencc or check network).');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64'));
  const conv = mod.Converter({ from: 'cn', to: 'tw' });

  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sortedKeys = Object.keys(PHRASE_OVERRIDES).sort(
    (a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0),
  );
  const overrideRe = new RegExp(sortedKeys.map(escapeRegExp).join('|'), 'g');
  const overrideIdx = new Map(sortedKeys.map((k, i) => [k, i]));
  const overrideVals = sortedKeys.map((k) => PHRASE_OVERRIDES[k]);

  return (s) => {
    const tokens = [];
    const masked = s.replace(overrideRe, (m) => {
      tokens.push(overrideIdx.get(m));
      return `\uE000${tokens.length - 1}\uE001`;
    });
    let out = conv(masked);
    if (tokens.length) {
      out = out.replace(/\uE000(\d+)\uE001/g, (_, i) => {
        const v = overrideVals[tokens[Number(i)]];
        if (v === undefined) throw new Error('Bad override token index: ' + i);
        return v;
      });
    }
    return out.replace(/賬號/g, '帳號').replace(/賬戶/g, '帳戶');
  };
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(ts|json)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

const STR_RE_SRC = '"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"|\'(?:\\\\[\\s\\S]|[^\'\\\\\\n])*\'|`(?:\\\\[\\s\\S]|[^`\\\\$]|\\$(?!\\{))*`';
const STR_RE = new RegExp(STR_RE_SRC, 'g');
const PAIR_ARRAY_RE = new RegExp('\\[\\s*(' + STR_RE_SRC + ')\\s*,\\s*(' + STR_RE_SRC + ')(?:\\s*,\\s*(' + STR_RE_SRC + '))?\\s*\\]', 'g');
const CJK_KEY_RE = /([一-鿿][一-鿿\w$·]{0,39})\s*:(?=\s*[[{'"`])/g;

function unescapeString(body) {
  if (!body.includes('\\')) return body;
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = body[++i];
    if (next === 'n') out += '\n';
    else if (next === 't') out += '\t';
    else if (next === 'r') out += '\r';
    else if (next === '\\' || next === '"' || next === "'" || next === '`' || next === '$') out += next;
    else if (next === 'u') {
      if (body[i + 1] === '{') {
        const end = body.indexOf('}', i + 2);
        if (end === -1) return null;
        const hex = body.slice(i + 2, end);
        if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) return null;
        const cp = parseInt(hex, 16);
        if (cp > 0x10ffff) return null;
        out += String.fromCodePoint(cp);
        i = end;
      } else {
        const hex = body.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4;
      }
    } else if (next === 'x') {
      const hex = body.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) return null;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 2;
    } else return null; // regex/source escapes (\s, \., etc.) -> not plain display text
  }
  return out;
}

function isBadCandidate(k) {
  if (k.length < 1 || k.length > 1000) return true;
  if (!/[㐀-鿿]/.test(k)) return true;
  if (/[가-힯]/.test(k)) return true; // never rewrite strings containing Korean syllables
  if (/[\x01\x02]/.test(k)) return true;
  if (/[\uE000-\uF8FF]/.test(k)) return true; // PUA reserved for offline override tokens
  if (/\.(rho|png|jpg|jpeg|webp|xml|bml|kml|oth|ogg|mp3|wav|js|css|ttf|otf|woff2?)(\?|$|\/)/i.test(k)) return true;
  if (/https?:\/\/|www\./i.test(k)) return true;
  if (/^(etc_|stage_|item\/|kart\/|dialog\/|gui_\/)/i.test(k) && k.includes('/')) return true;
  return false;
}

function addCandidate(val, candidates) {
  if (typeof val !== 'string') return;
  if (!isBadCandidate(val)) candidates.add(val);
  const trimmed = val.trim();
  if (trimmed !== val && !isBadCandidate(trimmed)) candidates.add(trimmed);
}

function collectFromText(text, candidates, protectedValues) {
  for (const m of text.matchAll(STR_RE)) {
    const val = unescapeString(m[0].slice(1, -1));
    if (val === null) continue;
    addCandidate(val, candidates);
  }
  for (const m of text.matchAll(CJK_KEY_RE)) {
    if (!isBadCandidate(m[1])) candidates.add(m[1]);
  }
  for (const m of text.matchAll(PAIR_ARRAY_RE)) {
    const s0 = unescapeString(m[1].slice(1, -1));
    const s1 = unescapeString(m[2].slice(1, -1));
    if (s0 !== null && !/[㐀-鿿]/.test(s0)) protectedValues.add(s0);
    if (s1 !== null && (/[가-힯]/.test(s1) || !/[㐀-鿿]/.test(s1))) protectedValues.add(s1);
  }
}

function collectFromJson(value, candidates) {
  if (typeof value === 'string') {
    addCandidate(value, candidates);
  } else if (Array.isArray(value)) {
    for (const v of value) collectFromJson(v, candidates);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (!isBadCandidate(k)) candidates.add(k);
      collectFromJson(v, candidates);
    }
  }
}

async function fetchLiveChunks() {
  const texts = [];
  try {
    const htmlRes = await fetch('https://kartweb.app/play');
    const html = await htmlRes.text();
    const seed = [...html.matchAll(/\/assets\/[A-Za-z0-9_.-]+\.js/g)].map((m) => m[0]);
    const queue = [...new Set(seed)];
    const seen = new Set(queue);
    while (queue.length && texts.length < 200) {
      const batch = queue.splice(0, 12);
      await Promise.all(batch.map(async (p) => {
        try {
          const r = await fetch('https://kartweb.app' + p);
          if (!r.ok) return;
          const t = await r.text();
          texts.push([p, t]);
          for (const m of t.matchAll(/["'`]\.\/([A-Za-z0-9_.-]+\.js)["'`]/g)) {
            const rel = '/assets/' + m[1];
            if (!seen.has(rel) && seen.size < 200) {
              seen.add(rel);
              queue.push(rel);
            }
          }
        } catch {
          // best effort: local sources still cover the map
        }
      }));
    }
  } catch (e) {
    console.warn('Live chunk crawl skipped:', e.message);
  }
  return texts;
}

async function main() {
  const opts = parseArgs(process.argv);
  console.time('total');
  const toTw = await loadOpenCC(opts);

  const candidates = new Set();
  const protectedValues = new Set();

  if (fs.existsSync(opts.src)) {
    const files = walkFiles(opts.src);
    for (const f of files) {
      if (f.endsWith('.json')) {
        try {
          collectFromJson(JSON.parse(fs.readFileSync(f, 'utf8')), candidates);
        } catch {
          // ignore non-standard json files
        }
      }
      collectFromText(fs.readFileSync(f, 'utf8'), candidates, protectedValues);
    }
    console.log(`Local files scanned: ${files.length}, candidates so far: ${candidates.size}`);
  } else {
    console.warn(`Local src dir not found (${opts.src}); using live chunks only.`);
  }

  const liveChunks = opts.offline ? [] : await fetchLiveChunks();
  console.log(`Live chunks fetched: ${liveChunks.length}`);
  for (const [, t] of liveChunks) collectFromText(t, candidates, protectedValues);

  // StringBag c="cn" values extracted offline from game .rho/.rho5 packs (in-memory).
  if (opts.stringbag && fs.existsSync(opts.stringbag)) {
    const sb = JSON.parse(fs.readFileSync(opts.stringbag, 'utf8'));
    const cnValues = Array.isArray(sb.cnValues) ? sb.cnValues : [];
    let added = 0;
    for (const v of cnValues) {
      if (typeof v !== 'string') continue;
      const before = candidates.size;
      addCandidate(v, candidates);
      if (candidates.size > before) added += candidates.size - before;
    }
    console.log(`StringBag cnValues loaded: ${cnValues.length}, new candidates added: ${added}`);
  } else {
    console.warn(`StringBag extract not found (${opts.stringbag}); skipping StringBag candidates.`);
  }

  // Explicit fixed tokens used by patched zh-CN branches / fallbacks.
  for (const extra of ['经验', '金币', '个', '随机导弹', '毒性水苍蝇', '狐尾导弹', '符咒', '炫金导弹']) {
    candidates.add(extra);
  }

  console.log(`Total unique clean candidates: ${candidates.size}`);
  console.log(`Protected en/ko strings collected: ${protectedValues.size}`);

  let pairs = [];
  let hangulKeysDropped = 0;
  for (const k of candidates) {
    if (/[가-힯]/.test(k)) { hangulKeysDropped++; continue; }
    const v = toTw(k);
    if (v !== k) pairs.push([k, v]);
  }

  // Pass 1: remove any key that appears as a value of ANY pair -> guarantees
  // no remaining key equals any value (strict one-way lookup, idempotent).
  const valueSet = new Set(pairs.map(([, v]) => v));
  pairs = pairs.filter(([k]) => !valueSet.has(k));

  // Pass 2: drop keys that collide with protected en/ko catalog strings.
  // (Do NOT re-run toTw on values: single-pass conversion is authoritative and
  // re-converting values like 城鎮 萬里長城賽道 would falsely reject them.)
  const beforeProtected = pairs.length;
  pairs = pairs.filter(([k]) => !protectedValues.has(k));
  console.log(`Pairs dropped: hangul=${hangulKeysDropped}, protected=${beforeProtected - pairs.length}`);

  // Deterministic order (by key) so output is reproducible.
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  // Final assertions on exact serialized map semantics.
  const finalMap = new Map(pairs);
  for (const [k, v] of finalMap) {
    if (finalMap.has(v)) throw new Error('Idempotency collision: value is also a key: ' + k);
    if (protectedValues.has(k)) throw new Error('Protected en/ko value present as key: ' + k);
    if (k === v) throw new Error('Identity pair should not be stored: ' + k);
    if (v.includes('\uE000') || v.includes('\uE001')) throw new Error('PUA token leaked into value: ' + k);
    if (v.includes('賬號') || v.includes('賬戶')) throw new Error('Unfixed 賬號/賬戶 in value: ' + k);
  }

  const payload = pairs.map(([k, v]) => k + '\x01' + v).join('\x02');
  const js =
`// Generated by scripts/build-zh-tw-map.mjs. Do not edit by hand.
// Offline OpenCC 1.4.2 (s2tw) pre-converted lookup table for zh-CN display strings.
// Lookup only: unknown keys (and non-zh-CN strings, which are never keys)
// are returned unchanged. Idempotent: no value is also a key.
(() => {
  'use strict';
  const RAW = ${JSON.stringify(payload)};
  let map = null;
  function table() {
    if (map) return map;
    const m = new Map();
    let pos = 0;
    for (;;) {
      const end = RAW.indexOf('\\x02', pos);
      const stop = end === -1 ? RAW.length : end;
      const sep = RAW.indexOf('\\x01', pos);
      if (sep > pos && sep < stop) m.set(RAW.slice(pos, sep), RAW.slice(sep + 1, stop));
      if (end === -1) break;
      pos = end + 1;
    }
    map = m;
    return m;
  }
  globalThis.__RKS_TO_TW__ = (s) => {
    if (typeof s !== 'string') return s;
    const m = map || table();
    return m.get(s) ?? s;
  };

  // Minimal runtime hooks for this project's real output layers (zh-CN only).
  // tr()/resourceText() are handled by SW chunk patching (module scope).
  // These hooks catch direct DOM/canvas string outputs that bypass tr().
  const LANG_KEY = 'kartsim.language';
  function zhOn() {
    try {
      const v = localStorage.getItem(LANG_KEY);
      return v == null ? true : v === 'zh-CN';
    } catch { return true; }
  }
  const tw = globalThis.__RKS_TO_TW__;
  function editable(node) {
    try {
      const el = node && node.nodeType === 1 ? node : node && node.parentElement;
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA';
    } catch { return true; }
  }
  function skipTag(node) {
    try {
      const el = node && node.nodeType === 1 ? node : node && node.parentElement;
      const tag = el && el.tagName;
      return tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT';
    } catch { return true; }
  }

  // Canvas text (paint + measure share the same transform so width/truncation match).
  try {
    const Ctx = globalThis.CanvasRenderingContext2D && globalThis.CanvasRenderingContext2D.prototype;
    if (Ctx) {
      for (const name of ['fillText', 'strokeText']) {
        const orig = Ctx[name];
        if (typeof orig === 'function') {
          Ctx[name] = function(text, x, y, maxWidth) {
            const t = (typeof text === 'string' && zhOn()) ? tw(text) : String(text);
            return orig.call(this, t, x, y, maxWidth);
          };
        }
      }
      const mt = Ctx.measureText;
      if (typeof mt === 'function') {
        Ctx.measureText = function(text) {
          const t = (typeof text === 'string' && zhOn()) ? tw(text) : String(text);
          return mt.call(this, t);
        };
      }
    }
  } catch {}

  // DOM text outputs used by this project.
  function wrapSetter(proto, prop, allowTagCheck) {
    try {
      if (!proto) return;
      const d = Object.getOwnPropertyDescriptor(proto, prop);
      if (!d || !d.set || !d.get) return;
      Object.defineProperty(proto, prop, {
        configurable: true, enumerable: d.enumerable,
        get() { return d.get.call(this); },
        set(v) {
          if (typeof v === 'string' && zhOn() &&
              (!allowTagCheck || (!editable(this) && !skipTag(this)))) v = tw(v);
          return d.set.call(this, v);
        },
      });
    } catch {}
  }
  try {
    wrapSetter(Node.prototype, 'textContent', true);
    wrapSetter(CharacterData.prototype, 'data', true);
    wrapSetter(CharacterData.prototype, 'nodeValue', true);
    // Reflected IDL property setters bypass Element.prototype.setAttribute in Blink.
    // Used by the project: element.title = label (taskbar.ts), input.placeholder = ... ,
    // document.title = tr(...).
    wrapSetter(typeof HTMLElement !== 'undefined' ? HTMLElement.prototype : null, 'title', false);
    wrapSetter(typeof HTMLInputElement !== 'undefined' ? HTMLInputElement.prototype : null, 'placeholder', false);
    const ctn = Document.prototype.createTextNode;
    if (typeof ctn === 'function') {
      Document.prototype.createTextNode = function(data) {
        if (typeof data === 'string' && zhOn()) data = tw(data);
        return ctn.call(this, data);
      };
    }
    if (typeof Document !== 'undefined' && Document.prototype) {
      wrapSetter(Document.prototype, 'title', false);
    }
    const ATTRS = { title: 1, 'aria-label': 1, placeholder: 1, alt: 1 };
    const sa = Element.prototype.setAttribute;
    if (typeof sa === 'function') {
      Element.prototype.setAttribute = function(name, value) {
        if (typeof name === 'string' && ATTRS[name] && typeof value === 'string' && zhOn()) {
          const tag = this.tagName;
          if (!((tag === 'INPUT' || tag === 'TEXTAREA') && name !== 'placeholder')) {
            value = tw(value);
          }
        }
        return sa.call(this, name, value);
      };
    }
  } catch {}
})();
`;

  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, js, 'utf8');
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['--check', opts.out], { stdio: 'pipe' });

  // Sanity check runtime build time and lookup behavior in-process on emitted JS.
  new Function(js)();
  const t0 = performance.now();
  globalThis.__RKS_TO_TW__('语言'); // trigger lazy build
  const buildMs = performance.now() - t0;

  for (const [k, v] of finalMap) {
    if (globalThis.__RKS_TO_TW__(k) !== v) throw new Error('Lookup mismatch for key: ' + k);
    if (globalThis.__RKS_TO_TW__(v) !== v) throw new Error('Runtime non-idempotent value: ' + v);
  }

  console.log(`Wrote ${opts.out}`);
  console.log(`Entries: ${pairs.length}, file size: ${(Buffer.byteLength(js, 'utf8') / 1024).toFixed(1)} KB, map build: ${buildMs.toFixed(1)} ms`);
  const samples = ['语言', '经验', '金币', '个', '随机导弹', '正在加载游戏资源', '乌云', '查看道具说明', '城镇 万里长城赛道'];
  for (const s of samples) console.log(`  sample ${JSON.stringify(s)} -> ${JSON.stringify(globalThis.__RKS_TO_TW__(s))}`);
  const accountSamples = [...finalMap].filter(([, v]) => v.includes('帳號')).slice(0, 5);
  console.log('  帳號 samples:', JSON.stringify(accountSamples));
  if (globalThis.__RKS_TO_TW__('语言') !== '語言' ||
      globalThis.__RKS_TO_TW__('经验') !== '經驗' ||
      globalThis.__RKS_TO_TW__('正在加载游戏资源') !== '正在加載遊戲資源' ||
      globalThis.__RKS_TO_TW__('Hello') !== 'Hello' ||
      globalThis.__RKS_TO_TW__('설정') !== '설정') {
    throw new Error('Sample lookup verification failed');
  }
  console.timeEnd('total');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
