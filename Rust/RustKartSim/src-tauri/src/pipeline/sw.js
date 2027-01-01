// Same-origin Service Worker installed by the wrapper at /rks-sw.js.
// It keeps the game's own /sw.js behavior (archive CDN routing + WASM cache)
// and additionally makes the synchronous Toon PNG decode pipeline cooperative.

importScripts('/sw.js');

// `Ef` and `Tf` in formats-*.js decode Toon PNGs synchronously inside async
// functions (zero `await`), so all callers `await` them but the UI thread
// never yields. Inserting budgeted yields at phase boundaries splits one
// 350-1000 ms window-switch longtask into <=~60 ms tasks without changing
// a single decoded pixel.
const PATCHES = [
  ['async function Ef(e){', 'async function Ef(e){await globalThis.__RKS_YIELD__?.();'],
  ['let u=Cf(c);', 'await globalThis.__RKS_YIELD__?.();let u=Cf(c);'],
  ['let d=af(u),f=1,p=0;', 'await globalThis.__RKS_YIELD__?.();let d=af(u),f=1,p=0;'],
  ['let h=i===6?4:3,g=new Uint8Array(n*r*h);', 'await globalThis.__RKS_YIELD__?.();let h=i===6?4:3,g=new Uint8Array(n*r*h);'],
  ['function Tf(e,t,n,r,i){', 'async function Tf(e,t,n,r,i){'],
  ['for(let n=0;n<r;n++){let r=t+n*(a+1),o=e[r];', 'for(let n=0;n<r;n++){if((n&63)===0)await globalThis.__RKS_YIELD__?.();let r=t+n*(a+1),o=e[r];'],
  ['let e=Tf(d,0,n,r,h);', 'let e=await Tf(d,0,n,r,h);'],
  ['let l=Tf(d,e,s,c,h);', 'let l=await Tf(d,e,s,c,h);'],
];

function patchFormats(text) {
  const status = (self.__RKS_SW_PATCH_STATUS__ = self.__RKS_SW_PATCH_STATUS__ || {
    startedAt: new Date().toISOString(),
    localeRules: {},
    uiClassRules: {},
    uiClass: null,
    formats: null,
    events: [],
  });
  let applied = 0;
  for (const [from, to] of PATCHES) {
    if (!text.includes(from)) {
      // Upstream bundle changed; serve the original untouched rather than
      // risking a corrupted module.
      status.formats = { id: 'sw.formats.toon_yield', applied: false, reason: 'needle-miss', matched: applied, total: PATCHES.length, missing: from.slice(0, 80), at: new Date().toISOString() };
      try { console.warn('[RKS patch][sw] sw.formats.toon_yield applied=false reason=needle-miss matched=' + applied + '/' + PATCHES.length); } catch (_) {}
      return text;
    }
    text = text.replace(from, to);
    applied++;
  }
  status.formats = { id: 'sw.formats.toon_yield', applied: true, reason: 'matched', matched: applied, total: PATCHES.length, at: new Date().toISOString() };
  try { console.log('[RKS patch][sw] sw.formats.toon_yield applied=true matched=' + applied + '/' + PATCHES.length); } catch (_) {}
  return text;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin ||
      !/^\/assets\/formats-[^/]+\.js$/.test(url.pathname)) return;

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
    return new Response(patchFormats(await response.text()), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  })());
});
