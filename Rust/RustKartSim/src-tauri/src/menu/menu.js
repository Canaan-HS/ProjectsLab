(() => {
  'use strict';

  if (window !== window.top) return;

  // Hot-reload friendly: preserve open/tab/position state, then drop old instance.
  const prev = window.__RKS_MENU__;
  const savedOpen = window.__RKS_MENU_OPEN__ && prev ? !prev.root.hidden : false;
  if (prev && typeof prev.destroy === 'function') prev.destroy();

  const DEV = !!window.__RKS_MENU_DEV__;
    const TABS = [
    { id: 'coupon', label: '兑换' },
    { id: 'shop', label: '商店' },
    { id: 'garage', label: '車庫' },
    { id: 'perf', label: '效能' },
    { id: 'debug', label: '除錯' },
  ];

  // Mirror of performance.rs `for_preset` used for live in-session preset trials.
  const PRESET_CONFIGS = {
    balanced: {
      preset: 'balanced', dpr_cap: 1.5, gpu_rasterization: true,
      ignore_gpu_blocklist: false, disable_background_throttling: true,
      disable_frame_rate_limit: false, desynchronized_2d: false,
      garage_throttle_ms: 50, garage_opt: true,
    },
    performance: {
      preset: 'performance', dpr_cap: 1.0, gpu_rasterization: true,
      ignore_gpu_blocklist: false, disable_background_throttling: true,
      disable_frame_rate_limit: false, desynchronized_2d: false,
      garage_throttle_ms: 50, garage_opt: true,
    },
    quality: {
      preset: 'quality', dpr_cap: 2.0, gpu_rasterization: false,
      ignore_gpu_blocklist: false, disable_background_throttling: true,
      disable_frame_rate_limit: false, desynchronized_2d: false,
      garage_throttle_ms: 50, garage_opt: true,
    },
    debug: {
      preset: 'debug', dpr_cap: 1.5, gpu_rasterization: true,
      ignore_gpu_blocklist: false, disable_background_throttling: true,
      disable_frame_rate_limit: true, desynchronized_2d: false,
      garage_throttle_ms: 50, garage_opt: true,
    },
  };

  const MENU_HTML = `
    <div class="rks-menu" role="dialog" aria-label="KartSim 工具菜單">
      <div class="rks-menu-head">
        <span class="rks-menu-title">KartSim 工具箱</span>
        <span class="rks-menu-badge">UI 預覽</span>
        <button class="rks-menu-close" type="button" title="關閉 (~)" aria-label="關閉">×</button>
      </div>
      <div class="rks-menu-tabs" role="tablist"></div>
      <div class="rks-menu-body">
        <section class="rks-menu-pane" data-pane="coupon">
          <p class="rks-section-title">快速「點擊獲取點券」</p>
          <div class="rks-card">
            <div class="rks-row">
              <label>模式</label>
              <select class="rks-select" data-coupon="mode">
                <option value="count" selected>領取次數</option>
                <option value="until-closed">領到上限/關閉</option>
              </select>
            </div>
            <div class="rks-row">
              <label>次數</label>
              <input class="rks-input" data-coupon="count" type="number" min="1" value="10" />
            </div>
            <div class="rks-row">
              <label>間隔(ms)</label>
              <input class="rks-input" data-coupon="interval" type="number" min="300" step="100" value="800" />
            </div>
            <div class="rks-row">
              <button class="rks-btn rks-btn-primary" type="button" data-action="coupon-claim-once">領取一次</button>
              <button class="rks-btn" type="button" data-action="coupon-auto-start">批量領取</button>
              <button class="rks-btn" type="button" data-action="coupon-auto-stop">停止操作</button>
            </div>
            <p class="rks-hint">每次領取使用獨立 requestId。領取後遊戲內點券顯示可能不會立刻更新（可重開商店/重整確認）。</p>
          </div>
          <div class="rks-card">
            <div class="rks-kv"><span>本次已領取次數</span><strong data-coupon="claimed">0</strong></div>
            <div class="rks-kv"><span>本次累計點券</span><strong data-coupon="total">0</strong></div>
            <div class="rks-kv"><span>最後結果</span><strong data-coupon="last">-</strong></div>
          </div>
          <pre class="rks-debug-pre" data-coupon="log" style="max-height:160px;overflow:auto;white-space:pre-wrap;margin:0;"></pre>
        </section>

        <section class="rks-menu-pane" data-pane="shop" hidden>
          <p class="rks-section-title">商城篩選與點券永久批次</p>
          <div class="rks-card">
            <div class="rks-row">
              <label>搜尋</label>
              <input class="rks-input" type="search" placeholder="名稱 / internalId" disabled />
            </div>
            <div class="rks-row">
              <label>分類</label>
              <select class="rks-select" disabled><option>全部</option></select>
            </div>
            <div class="rks-row">
              <label>引擎世代</label>
              <select class="rks-select" disabled><option>全部</option></select>
            </div>
            <div class="rks-row">
              <label>報價條件</label>
              <select class="rks-select" disabled><option>點券 × 永久 (days=0)</option></select>
            </div>
            <div class="rks-row">
              <label>價格區間</label>
              <input class="rks-input" type="number" placeholder="最低" disabled />
              <input class="rks-input" type="number" placeholder="最高" disabled />
            </div>
            <div class="rks-row">
              <button class="rks-btn rks-btn-primary" type="button" disabled>載入目錄</button>
              <button class="rks-btn" type="button" disabled>一鍵全買</button>
            </div>
            <p class="rks-hint">預設排除已擁有、等級不足與數量包。</p>
          </div>
          <div class="rks-placeholder">目錄 / 結果列表（分頁顯示）尚未啟用</div>
        </section>

        <section class="rks-menu-pane" data-pane="garage" hidden>
          <p class="rks-section-title">強化與配件拉滿</p>
          <div class="rks-card">
            <div class="rks-row">
              <button class="rks-btn" type="button" disabled>唯讀分析</button>
              <button class="rks-btn" type="button" disabled>預覽</button>
            </div>
            <div class="rks-row">
              <button class="rks-btn rks-btn-primary" type="button" disabled>寫入</button>
              <button class="rks-btn" type="button" disabled>還原備份</button>
            </div>
            <p class="rks-hint">寫入前須確認，保留 profile 其他欄位。</p>
          </div>
          <div class="rks-placeholder">車種 / 強化 / Factory / 四槽配件清單尚未啟用</div>
        </section>

        <section class="rks-menu-pane" data-pane="perf" hidden>
          <p class="rks-section-title">效能狀態（僅開啟菜單時採樣）</p>
          <div class="rks-card">
            <div class="rks-kv"><span>FPS</span><strong data-perf="fps">-</strong></div>
            <div class="rks-kv"><span>1% Low</span><strong data-perf="worst">-</strong></div>
            <div class="rks-kv"><span>DPR / 原生</span><strong data-perf="dpr">-</strong></div>
            <div class="rks-kv"><span>Canvas 數</span><strong data-perf="canvases">-</strong></div>
            <div class="rks-kv"><span>最大 Canvas</span><strong data-perf="maxCanvas">-</strong></div>
            <div class="rks-kv"><span>Draw calls</span><strong data-perf="drawCalls">-</strong></div>
            <div class="rks-kv"><span>rafDelay</span><strong data-perf="rafDelay">-</strong></div>
            <div class="rks-kv"><span>階段</span><strong data-perf="stage">-</strong></div>
            <div class="rks-kv"><span>Preset</span><strong data-perf="preset">-</strong></div>
            <div class="rks-kv"><span>GPU</span><strong data-perf="gpu">-</strong></div>
          </div>

          <p class="rks-section-title">設定來源與錯誤（F6 重讀 performance.json）</p>
          <div class="rks-card">
            <div class="rks-kv"><span>Preset</span><strong data-perf="cfgPreset">-</strong></div>
            <div class="rks-path" data-perf="cfgPath">-</div>
            <div class="rks-perf-error" data-perf="cfgError" hidden></div>
            <div class="rks-perf-error" data-perf="hookErrorBox" hidden></div>
            <p class="rks-hint">
              F6 立即生效：dpr_cap、desynchronized_2d、garage_throttle_ms、garage_opt。<br />
              需重開遊戲：gpu_rasterization、ignore_gpu_blocklist、disable_background_throttling、disable_frame_rate_limit（browser args）。
            </p>
            <div class="rks-kv"><span>Browser args</span><strong data-perf="browserArgs">-</strong></div>
          </div>

          <p class="rks-section-title">設定開關狀態</p>
          <div class="rks-card">
            <div class="rks-kv"><span>dpr_cap</span><strong data-perf="dprCap">-</strong></div>
            <div class="rks-kv"><span>garage_opt</span><strong data-perf="garageOpt">-</strong></div>
            <div class="rks-kv"><span>garage_throttle_ms</span><strong data-perf="garageThrottle">-</strong></div>
            <div class="rks-kv"><span>節流繪製/跳過</span><strong data-perf="garageAux">-</strong></div>
            <div class="rks-kv"><span>desynchronized_2d</span><strong data-perf="desync">-</strong></div>
            <div class="rks-kv"><span>車庫掛鉤</span><strong data-perf="uiClasses">-</strong></div>
            <div class="rks-kv"><span>render 次數</span><strong data-perf="renderStats">-</strong></div>
            <div class="rks-kv"><span>模型 LRU</span><strong data-perf="lruStats">-</strong></div>
            <div class="rks-kv"><span>模型釋放/載入</span><strong data-perf="flushStats">-</strong></div>
            <div class="rks-row">
              <button class="rks-btn" type="button" data-action="reset-perf-stats">重設計數</button>
            </div>
          </div>

          <p class="rks-section-title">即時試用 Preset（僅本次工作階段，不寫檔）</p>
          <div class="rks-card">
            <div class="rks-preset-grid">
              <button class="rks-btn" type="button" data-preset="balanced">balanced</button>
              <button class="rks-btn" type="button" data-preset="performance">performance</button>
              <button class="rks-btn" type="button" data-preset="quality">quality</button>
              <button class="rks-btn" type="button" data-preset="debug">debug</button>
            </div>
            <div class="rks-row">
              <button class="rks-btn rks-btn-primary" type="button" data-action="copy-perf-json">複製 custom JSON 到剪貼簿</button>
            </div>
            <p class="rks-hint">
              寫入 performance.json 的規則：<br />
              1. preset 為 balanced / performance / quality / debug 時，<b>直接使用該組合完整值</b>，檔案內其他欄位會被忽略（例如 balanced 的 dpr_cap 永遠是 1.5）。<br />
              2. 要個別調整欄位請設 <b>"preset": "custom"</b>（上方複製鈕會自動帶 custom），貼進 performance.json 存檔後按 F6 即生效；已存在的檔案永不會被程式覆寫。<br />
              3. dpr_cap：0 = 不覆寫（原生 DPR）；&gt;0 = 直接以該值為目標（可低於原生；1.5 在 1x 螢幕屬於超採樣）。<br />
              4. desynchronized_2d：對之後取得的 2D context 傳入該旗標（既有 context 屬性由瀏覽器固定）。<br />
              5. 若重開後 browser args 與預設 profile 不同，會使用獨立 webview-* 資料目錄（首次從 EBWebView 複製登入狀態）。
            </p>
          </div>
        </section>

        <section class="rks-menu-pane" data-pane="debug" hidden>
          <p class="rks-section-title">補丁/掛鉤狀態（即時）</p>
          <div class="rks-card">
            <div class="rks-row">
              <button class="rks-btn" type="button" data-action="refresh-debug">重新整理</button>
              <button class="rks-btn" type="button" data-action="copy-debug">複製狀態 JSON</button>
              <button class="rks-btn" type="button" data-action="clear-console-log">清空輸出</button>
            </div>
            <div class="rks-kv"><span>SW 控制器</span><strong data-debug="sw">-</strong></div>
            <div class="rks-kv"><span>UI hooks</span><strong data-debug="hooks">-</strong></div>
            <div class="rks-kv"><span>Fallback</span><strong data-debug="fallback">-</strong></div>
            <pre class="rks-debug-pre" data-debug="patches">-</pre>
          </div>

          <p class="rks-section-title">小型控制台（JS → 真實 console / CDP 可見）</p>
          <div class="rks-card">
            <textarea class="rks-input rks-debug-input" data-debug="input" rows="4" spellcheck="false" placeholder="輸入 JS，Enter+Ctrl/Cmd 或點執行。例：window.__RKS_PERF__.sample()"></textarea>
            <div class="rks-row">
              <button class="rks-btn rks-btn-primary" type="button" data-action="run-console">執行</button>
              <button class="rks-btn" type="button" data-action="run-sample">sample()</button>
              <button class="rks-btn" type="button" data-action="run-patches">listPatches()</button>
            </div>
            <pre class="rks-debug-pre rks-debug-log" data-debug="log">[RKS console] ready</pre>
            <p class="rks-hint">輸出也會用 console.log / console.error 印出；你看不到頁面 console 時，可用 CDP Runtime.consoleAPICalled 或直接 evaluate 讀 __RKS_PERF__.sample().</p>
          </div>
        </section>
      </div>
      <div class="rks-menu-foot">
        <span class="rks-menu-status" data-status>就緒</span>
        <span data-shortcuts>~ 開關${DEV ? ' · F4 重載 UI' : ''}</span>
      </div>
    </div>`;

  function loadPos() {
    try {
      const raw = localStorage.getItem('rks.menu.pos');
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
    } catch (_) {}
    return null;
  }

  function savePos(p) {
    try { localStorage.setItem('rks.menu.pos', JSON.stringify(p)); } catch (_) {}
  }

  function mount() {
    const root = document.createElement('div');
    root.id = 'rks-menu-root';
    root.hidden = true;

    const style = document.createElement('style');
    style.id = 'rks-menu-style';
    style.textContent = window.__RKS_MENU_CSS__ || '';
    (document.head || document.documentElement).appendChild(style);
    root.innerHTML = MENU_HTML;
    (document.documentElement || document.body).appendChild(root);

    const panel = root.querySelector('.rks-menu');
    const head = root.querySelector('.rks-menu-head');
    const tabs = root.querySelector('.rks-menu-tabs');
    const status = root.querySelector('[data-status]');
    const setStatus = (text) => { status.textContent = text; };

    // Restore last dragged position (defaults to CSS top/left 16px).
    const pos = loadPos();
    if (pos) {
      panel.style.left = `${pos.x}px`;
      panel.style.top = `${pos.y}px`;
    }

    for (const tab of TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rks-menu-tab';
      btn.dataset.tab = tab.id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', tab.id === TABS[0].id ? 'true' : 'false');
      btn.textContent = tab.label;
      tabs.appendChild(btn);
    }

    function selectTab(id) {
      for (const btn of tabs.children) {
        btn.setAttribute('aria-selected', btn.dataset.tab === id ? 'true' : 'false');
      }
      for (const pane of root.querySelectorAll('.rks-menu-pane')) {
        pane.hidden = pane.dataset.pane !== id;
      }
      if (id === 'debug') renderDebug().catch(() => {});
    }

    // --- drag by title bar (pointer events, no document listeners) ---
    let drag = null;
    const onHeadDown = (e) => {
      if (e.target.closest('.rks-menu-close')) return;
      if (e.button !== 0) return;
      const rect = panel.getBoundingClientRect();
      drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      head.classList.add('rks-dragging');
      try { head.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
      e.stopPropagation();
    };
    const onHeadMove = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const maxX = Math.max(0, innerWidth - panel.offsetWidth);
      const maxY = Math.max(0, innerHeight - panel.offsetHeight);
      const x = Math.min(maxX, Math.max(0, e.clientX - drag.dx));
      const y = Math.min(maxY, Math.max(0, e.clientY - drag.dy));
      panel.style.left = `${x}px`;
      panel.style.top = `${y}px`;
      e.stopPropagation();
    };
    const endDrag = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      try { head.releasePointerCapture(drag.id); } catch (_) {}
      head.classList.remove('rks-dragging');
      const left = parseFloat(panel.style.left) || 0;
      const top = parseFloat(panel.style.top) || 0;
      savePos({ x: left, y: top });
      drag = null;
      if (e) e.stopPropagation();
    };
    head.addEventListener('pointerdown', onHeadDown, true);
    head.addEventListener('pointermove', onHeadMove, true);
    head.addEventListener('pointerup', endDrag, true);
    head.addEventListener('pointercancel', endDrag, true);

    // --- on-demand sampling: zero sampling timers / rAF while menu is closed ---
    let perfTimer = 0;
    let rafId = 0;
    let frames = 0;
    let windowStart = 0;
    let lastFrame = 0;
    let currentFps = 0;
    let recentWorst = 0;
    let shownWorst = 0;
    let worstWindowStart = 0;

    const debugLog = [];
    function pushDebugLog(line) {
      const ts = new Date().toLocaleTimeString();
      debugLog.push(`[${ts}] ${line}`);
      if (debugLog.length > 200) debugLog.splice(0, debugLog.length - 200);
      const el = root.querySelector('[data-debug="log"]');
      if (el) el.textContent = debugLog.join('\n');
    }
    pushDebugLog('[RKS console] ready');

    async function getSwPatchStatus() {
      try {
        if (!navigator.serviceWorker) return { ok: false, reason: 'no-serviceWorker' };
        const ctrl = navigator.serviceWorker.controller;
        if (!ctrl) return { ok: false, reason: 'no-controller' };
        return await new Promise((resolve) => {
          const ch = new MessageChannel();
          const timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), 1200);
          ch.port1.onmessage = (e) => {
            clearTimeout(timer);
            const d = e && e.data;
            if (d && d.__rks === 'sw-patch-status') resolve({ ok: true, status: d.status });
            else resolve({ ok: false, reason: 'bad-response', data: d });
          };
          try {
            ctrl.postMessage({ __rks: 'get-sw-patch-status' }, [ch.port2]);
          } catch (e) {
            clearTimeout(timer);
            resolve({ ok: false, reason: String(e && (e.message || e)) });
          }
        });
      } catch (e) {
        return { ok: false, reason: String(e && (e.message || e)) };
      }
    }

    async function renderDebug() {
      const perf = window.__RKS_PERF__;
      const s = perf && typeof perf.sample === 'function' ? perf.sample() : null;
      const sw = navigator.serviceWorker ? (navigator.serviceWorker.controller?.scriptURL || '(no controller)') : '(no sw)';
      const setD = (k, v) => { const el = root.querySelector(`[data-debug="${k}"]`); if (el) el.textContent = v == null || v === '' ? '-' : String(v); };
      setD('sw', sw);
      const u = s && s.ui;
      const installed = u && u.installed ? Object.keys(u.installed).filter(k => u.installed[k]).length : 0;
      setD('hooks', u ? `${installed} installed / source=${u.classesSource || '-'} / received=${!!u.classesReceived}` : 'no perf sample');
      setD('fallback', u ? `${u.runtimeFallback || '-'} ${u.runtimeFallbackDetail ? JSON.stringify(u.runtimeFallbackDetail) : ''}` : '-');

      const swStatus = await getSwPatchStatus();
      const runtimePatches = (perf && typeof perf.listPatches === 'function') ? perf.listPatches() : (u && u.patches ? Object.values(u.patches) : []);
      const registry = window.__RKS_PATCH_REGISTRY__ && typeof window.__RKS_PATCH_REGISTRY__.getStatus === 'function'
        ? window.__RKS_PATCH_REGISTRY__.getStatus()
        : null;
      const swSummary = (() => {
        const st = swStatus && swStatus.status;
        if (!st) return swStatus;
        const localeTotal = st.localeRules ? Object.keys(st.localeRules).length : 0;
        const localeApplied = st.localeRules ? Object.values(st.localeRules).filter(x=>x && x.applied).length : 0;
        return {
          ok: true,
          summary: {
            formats: st.formats || null,
            uiClass: st.uiClass || null,
            localeApplied: localeApplied,
            localeTotal: localeTotal,
          },
          status: st,
        };
      })();
      const payload = {
        page: {
          href: location.href,
          title: document.title,
          hasRksPerf: !!window.__RKS_PERF__,
          hasUiClasses: !!window.__RKS_UI_CLASSES__,
          perfConfig: s ? { dpr: s.dpr, garageOpt: s.garageOpt, desynchronized2d: s.desynchronized2d, garageThrottleMs: s.garageThrottleMs } : null,
        },
        registry,
        runtimePatches,
        ui: u,
        sw: swSummary,
      };
      const pre = root.querySelector('[data-debug="patches"]');
      if (pre) pre.textContent = JSON.stringify(payload, null, 2);
      return payload;
    }

    async function runConsoleCode(code) {
      const src = String(code || '').trim();
      if (!src) return;
      pushDebugLog(`> ${src}`);
      const perf = window.__RKS_PERF__;
      try {
        let result;
        if (perf && typeof perf.evalConsole === 'function') {
          result = await perf.evalConsole(src);
        } else {
          // fallback
          // eslint-disable-next-line no-eval
          const v = (0, eval)(src);
          result = { ok: true, value: v };
          console.log('[RKS console]', src, '=>', v);
        }
        const text = typeof result?.value === 'string' ? result.value : JSON.stringify(result?.value, null, 2);
        pushDebugLog(result?.ok ? `<= ${text}` : `x= ${result?.error || text}`);
      } catch (e) {
        console.error('[RKS console]', src, e);
        pushDebugLog(`x= ${String(e && (e.stack || e))}`);
      }
    }

    // --- coupon (free coupon claim) ---
    const couponState = {
      running: false,
      stopRequested: false,
      claimed: 0,
      totalGranted: 0,
      last: '-',
      log: [],
    };
    function couponSet(key, value) {
      const el = root.querySelector(`[data-coupon="${key}"]`);
      if (el) el.textContent = value == null ? '-' : String(value);
    }
    function couponLog(line) {
      const ts = new Date().toLocaleTimeString();
      couponState.log.push(`[${ts}] ${line}`);
      if (couponState.log.length > 120) couponState.log.splice(0, couponState.log.length - 120);
      couponSet('log', couponState.log.join('\n'));
    }
    function couponRender() {
      couponSet('claimed', couponState.claimed);
      couponSet('total', couponState.totalGranted);
      couponSet('last', couponState.last);
    }
    function newRequestId() {
      const c = globalThis.crypto;
      if (c && typeof c.randomUUID === 'function') return c.randomUUID();
      const bytes = new Uint8Array(16);
      if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
      else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
    }
    function getSessionToken() {
      try {
        const origin = location.origin;
        const direct = localStorage.getItem(`kartsim.multiplayer.session:${origin}`);
        if (direct) return direct;
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('kartsim.multiplayer.session:')) {
            const v = localStorage.getItem(k);
            if (v) return v;
          }
        }
      } catch (_) {}
      return null;
    }
    async function couponApi(path, init) {
      const token = getSessionToken();
      const headers = Object.assign({ Accept: 'application/json' }, (init && init.headers) || {});
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(path, Object.assign({ credentials: 'include' }, init || {}, { headers }));
      let body = null;
      try { body = await res.json(); } catch (_) {}
      return { res, body };
    }
    function couponErrCode(res, body) {
      if (body && typeof body === 'object') {
        const c = body.error || body.code;
        if (typeof c === 'string' && /^[A-Z0-9_]{1,64}$/.test(c)) return c;
      }
      if (res.status === 401) return 'LOGIN_REQUIRED';
      if (res.status === 429) return 'TOO_MANY_ATTEMPTS';
      if (res.status === 503) return 'DATA_SERVICE_UNAVAILABLE';
      return `HTTP_${res.status}`;
    }
    function formatGrant(g) {
      if (!g || typeof g !== 'object') return '-';
      const parts = [];
      if (Number(g.coupon)) parts.push(`${Number(g.coupon)} 點券`);
      if (Number(g.lucci)) parts.push(`${Number(g.lucci)} Lucci`);
      if (Number(g.koin)) parts.push(`${Number(g.koin)} KOIN`);
      return parts.length ? parts.join(' / ') : '無';
    }
    async function refreshCouponStatus() {
      try {
        couponSet('status', '查詢中...');
        const { res, body } = await couponApi('/api/shop/free-coupon', { method: 'GET', cache: 'no-store' });
        if (!res.ok) {
          const code = couponErrCode(res, body);
          couponSet('status', `查詢失敗 (${code})`);
          couponLog(`查詢狀態失敗: ${code}`);
          return null;
        }
        const enabled = !!(body && body.enabled);
        const grantText = formatGrant(body);
        const text = enabled ? `可領取（每次 ${grantText}）` : `目前關閉（每次 ${grantText}）`;
        couponSet('status', text);
        couponLog(`狀態: ${text}`);
        return body;
      } catch (e) {
        couponSet('status', `查詢錯誤: ${String(e && (e.message || e))}`);
        couponLog(`查詢狀態錯誤: ${String(e && (e.message || e))}`);
        return null;
      }
    }
    async function bestEffortSessionRefresh() {
      // Direct API claim does not auto-update in-game UI. Try to nudge existing session.
      // Rust webview eval has same JS context as page (no extra privilege for module-private symbols).
      try {
        const seen = new Set();
        const refreshed = [];
        const tryRefresh = async (obj, path) => {
          if (!obj || (typeof obj !== 'object' && typeof obj !== 'function') || seen.has(obj)) return false;
          seen.add(obj);
          const hasRefresh = typeof obj.refresh === 'function';
          const looksLikeSession = hasRefresh && (typeof obj.summary === 'function' || typeof obj.inventory === 'function' || typeof obj.authorizedFetch === 'function');
          if (looksLikeSession) {
            await obj.refresh();
            refreshed.push(path || 'session');
            return true;
          }
          return false;
        };
        const walk = async (obj, path, depth) => {
          if (!obj || (typeof obj !== 'object' && typeof obj !== 'function') || depth > 3) return false;
          if (await tryRefresh(obj, path)) return true;
          let keys = [];
          try { keys = Object.keys(obj); } catch (_) { return false; }
          for (const k of keys) {
            let v; try { v = obj[k]; } catch (_) { continue; }
            if (!v || (typeof v !== 'object' && typeof v !== 'function')) continue;
            if (await tryRefresh(v, path + '.' + k)) return true;
            if (depth < 2) {
              // shallow nested scan (e.g. readyCoordinator.activeNoticer.session)
              let innerKeys = [];
              try { innerKeys = Object.keys(v); } catch (_) { continue; }
              for (const k2 of innerKeys) {
                let v2; try { v2 = v[k2]; } catch (_) { continue; }
                if (await tryRefresh(v2, path + '.' + k + '.' + k2)) return true;
              }
            }
          }
          return false;
        };

        const app = window.__kartRenderQaApp;
        const roots = [
          ['app', app],
          ['app.ready', app?.ready],
          ['app.readyCoordinator', app?.readyCoordinator],
        ];
        for (const [name, r0] of roots) {
          if (!r0) continue;
          if (await walk(r0, name, 0)) {
            couponLog(`已刷新遊戲 session（${refreshed[refreshed.length - 1] || 'ok'}）`);
            return true;
          }
        }

        // Known path fallback (observed in live app): readyCoordinator.activeNoticer.session
        const known = app?.readyCoordinator?.activeNoticer?.session;
        if (await tryRefresh(known, 'app.readyCoordinator.activeNoticer.session')) {
          couponLog(`已刷新遊戲 session（${refreshed[refreshed.length - 1]}）`);
          return true;
        }
      } catch (e) {
        couponLog(`刷新遊戲 session 失敗（不影響領取）: ${String(e && (e.message || e))}`);
      }
      return false;
    }
    async function claimCouponOnce(auto) {
      const requestId = newRequestId();
      couponSet('last', '領取中...');
      const { res, body } = await couponApi('/api/shop/free-coupon/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId }),
      });
      if (!res.ok) {
        const code = couponErrCode(res, body);
        couponState.last = `失敗 (${code})`;
        couponSet('last', couponState.last);
        couponLog(`${auto ? '自動' : '手動'}領取失敗: ${code}`);
        return { ok: false, code, body };
      }
      const granted = body && body.granted && typeof body.granted === 'object' ? body.granted : {};
      const dup = !!(body && body.duplicate);
      if (!dup) {
        couponState.claimed += 1;
        couponState.totalGranted += Number(granted.coupon || 0);
      }
      couponState.last = dup ? '已處理過（重複 requestId）' : `成功：+${formatGrant(granted)}`;
      couponRender();
      couponLog(`${auto ? '自動' : '手動'}${dup ? '重複' : '成功'}：${formatGrant(granted)}`);
      // best effort UI refresh (may update top-bar/balance; original shop panel may still need reopen)
      bestEffortSessionRefresh().then((ok) => {
        if (!ok) couponLog('未找到可刷新的遊戲 session（領取已成功；可重開商店/重整確認）');
      }).catch(() => {});
      // refresh status but don't fail the claim result
      refreshCouponStatus().catch(() => {});
      return { ok: true, body, duplicate: dup };
    }
    async function runCouponAuto() {
      if (couponState.running) return;
      couponState.running = true;
      couponState.stopRequested = false;
      couponState.claimed = 0;
      couponState.totalGranted = 0;
      couponRender();
      const mode = root.querySelector('[data-coupon="mode"]')?.value || 'count';
      const count = Math.max(1, Math.floor(Number(root.querySelector('[data-coupon="count"]')?.value || 1)));
      const intervalMs = Math.max(300, Math.floor(Number(root.querySelector('[data-coupon="interval"]')?.value || 800)));
      couponLog(`自動領取開始：模式=${mode === 'count' ? '領取次數' : '領到上限/關閉'}，次數=${count}，間隔=${intervalMs}ms`);
      setStatus(`自動領取中...（間隔 ${intervalMs}ms）`);
      let i = 0;
      while (!couponState.stopRequested) {
        if (mode === 'count' && i >= count) break;
        i += 1;
        try {
          const r = await claimCouponOnce(true);
          if (!r.ok) {
            const code = r.code || 'UNKNOWN';
            if (['SHOP_CLAIM_CLOSED','BALANCE_LIMIT','LOGIN_REQUIRED','TOO_MANY_ATTEMPTS','INVALID_REQUEST_ID'].includes(code) || String(code).startsWith('HTTP_4')) {
              couponLog(`自動停止：${code}`);
              break;
            }
            couponLog(`自動停止（錯誤）：${code}`);
            break;
          }
        } catch (e) {
          couponState.last = `例外: ${String(e && (e.message || e))}`;
          couponSet('last', couponState.last);
          couponLog(`自動例外：${String(e && (e.message || e))}`);
          break;
        }
        if (couponState.stopRequested) break;
        if (mode === 'count' && i >= count) break;
        await new Promise(r => setTimeout(r, intervalMs));
      }
      couponState.running = false;
      couponState.stopRequested = false;
      setStatus('自動領取已停止');
      couponLog(`自動領取結束：成功次數=${couponState.claimed}，累計點券=${couponState.totalGranted}`);
      refreshCouponStatus().catch(() => {});
    }
    function stopCouponAuto() {
      if (!couponState.running) { setStatus('自動領取未在執行'); return; }
      couponState.stopRequested = true;
      couponLog('stop requested');
      setStatus('正在停止自動領取...');
    }

    function updatePerf() {
      const perf = window.__RKS_PERF__;
      if (!perf || typeof perf.sample !== 'function') return;
      const s = perf.sample();
      const cfg = perf.config || {};
      const launch = window.__RKS_LAUNCH_CONFIG__ || null;
      const fps = currentFps || (windowStart
        ? Math.round((frames * 1000) / Math.max(1, performance.now() - windowStart))
        : null);
      const set = (key, value) => {
        const el = root.querySelector(`[data-perf="${key}"]`);
        if (el) el.textContent = value == null || value === '' ? '-' : String(value);
        return el;
      };
      set('fps', fps);
      set('worst', (shownWorst || recentWorst)
        ? `${Math.round((shownWorst || recentWorst) * 10) / 10}ms`
        : null);
      set('dpr', `${s.dpr} / ${s.nativeDpr}`);
      set('canvases', s.canvases);
      set('maxCanvas', s.maxCanvas || '-');
      set('drawCalls', s.drawCalls);
      set('rafDelay', s.rafDelayMs == null ? null : `${s.rafDelayMs}ms`);
      set('stage', s.stage);
      set('preset', cfg.preset || '-');
      set('gpu', s.gpu ? s.gpu.slice(0, 46) : null);

      set('cfgPreset', cfg.preset || '-');
      const meta = s.meta || window.__RKS_PERF_META__ || null;
      set('cfgPath', meta && meta.path ? meta.path : 'performance.json');
      const cfgErrEl = set('cfgError', meta && meta.error ? meta.error : '');
      if (cfgErrEl) cfgErrEl.hidden = !(meta && meta.error);

      const u = s.ui || null;
      if (u && u.errors && u.errors.length) {
        const box = set('hookErrorBox', '車庫掛鉤錯誤：' + u.errors.join('；'));
        if (box) box.hidden = false;
      } else {
        const box = root.querySelector('[data-perf="hookErrorBox"]');
        if (box) { box.hidden = true; box.textContent = ''; }
      }

      const browserKeys = [
        'gpu_rasterization',
        'ignore_gpu_blocklist',
        'disable_background_throttling',
        'disable_frame_rate_limit',
      ];
      let argsMatch = true;
      if (launch) {
        for (const k of browserKeys) {
          if (!!cfg[k] !== !!launch[k]) { argsMatch = false; break; }
        }
      }
      const baEl = set('browserArgs', launch
        ? (argsMatch ? '與啟動時一致' : '已變更（需重開遊戲才生效）')
        : '-');
      if (baEl) baEl.style.color = launch && !argsMatch ? '#ffb74d' : '';

      set('dprCap', cfg.dpr_cap === 0 ? '0（原生 DPR，不覆寫）' : String(cfg.dpr_cap));
      set('garageOpt', s.garageOpt ? '開啟' : '關閉（走原始方法）');
      set('garageThrottle', `${s.garageThrottleMs} ms（包裝 ${s.garageWrapped} 個方法）`);
      set('garageAux', `${s.garageDraws} / ${s.garageSkips}`);
      set('desync', s.desynchronized2d ? '開啟（新 2D context）' : '關閉');
      set('uiClasses', u
        ? (u.classesReceived ? `${Object.keys(u.installed || {}).length} 個方法已掛鉤` : '尚未載入車庫 UI chunk')
        : '-');
      set('renderStats', u ? `要求 ${u.renderCalls} / 實畫 ${u.renderRuns} / 合併省去 ${u.renderCoalesced}` : '-');
      set('lruStats', u ? `跨頁保留 ${u.lruRetainedAdded} / LRU 上限淘汰 ${u.lruEvictions}` : '-');
      set('flushStats', u
        ? `釋放 ${u.modelsDisposed} 次 · 未載入呼叫 ${u.modelLoadMisses} 次`
        : '-');

      for (const btn of root.querySelectorAll('[data-preset]')) {
        btn.classList.toggle('rks-btn-active', cfg.preset === btn.dataset.preset);
      }
    }

    function tick(now) {
      frames++;
      if (lastFrame) recentWorst = Math.max(recentWorst, now - lastFrame);
      lastFrame = now;
      if (!windowStart) windowStart = now;
      if (now - windowStart >= 1000) {
        currentFps = Math.round((frames * 1000) / (now - windowStart));
        frames = 0;
        windowStart = now;
      }
      if (!worstWindowStart) worstWindowStart = now;
      if (now - worstWindowStart >= 2000) {
        shownWorst = recentWorst;
        recentWorst = 0;
        worstWindowStart = now;
      }
      rafId = requestAnimationFrame(tick);
    }

    function resetSampleWindow() {
      frames = 0;
      windowStart = 0;
      lastFrame = 0;
      currentFps = 0;
      recentWorst = 0;
      shownWorst = 0;
      worstWindowStart = 0;
    }

    function startSampling() {
      resetSampleWindow();
      updatePerf();
      if (!rafId) rafId = requestAnimationFrame(tick);
      if (!perfTimer) perfTimer = setInterval(updatePerf, 500);
    }

    function stopSampling() {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (perfTimer) { clearInterval(perfTimer); perfTimer = 0; }
      resetSampleWindow();
    }

    let open = false;
    function show(value) {
      open = !!value;
      window.__RKS_MENU_OPEN__ = open;
      root.hidden = !open;
      if (open) {
        startSampling();
        setStatus('就緒（~ / Esc 關閉；F6 重讀設定）');
        renderDebug().catch(() => {});
      } else {
        stopSampling();
      }
    }
    const toggle = () => show(!open);

    function copyText(text) {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(text).then(() => true, () => fallbackCopy(text));
      }
      return Promise.resolve(fallbackCopy(text));
    }

    function fallbackCopy(text) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        root.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (_) {
        return false;
      }
    }

    // Event delegation: one listener for the whole menu.
    const onClick = (e) => {
      e.stopPropagation();
      const tab = e.target.closest('.rks-menu-tab');
      if (tab) { selectTab(tab.dataset.tab); return; }
      if (e.target.closest('.rks-menu-close')) { show(false); return; }

      const presetBtn = e.target.closest('[data-preset]');
      if (presetBtn) {
        const name = presetBtn.dataset.preset;
        const p = PRESET_CONFIGS[name];
        const perf = window.__RKS_PERF__;
        if (p && perf && typeof perf.applyConfig === 'function') {
          perf.applyConfig(Object.assign({}, p));
          setStatus(`已即時試用 ${name}（僅本次工作階段；重開/F6 讀檔會還原）`);
          updatePerf();
        }
        return;
      }

      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;
      const action = actionBtn.dataset.action;
      if (action === 'reset-perf-stats') {
        const perf = window.__RKS_PERF__;
        if (perf && typeof perf.resetStats === 'function') perf.resetStats();
        resetSampleWindow();
        updatePerf();
        setStatus('已重設統計');
      } else if (action === 'coupon-claim-once') {
        claimCouponOnce(false).then((r)=>{
          if (r && r.ok) setStatus('領取一次完成');
          else setStatus(`領取失敗: ${(r && r.code) || 'UNKNOWN'}`);
        }).catch((e)=>setStatus(`領取失敗: ${String(e&&e.message||e)}`));
      } else if (action === 'coupon-auto-start') {
        runCouponAuto().catch((e)=>setStatus(`自動領取錯誤: ${String(e&&e.message||e)}`));
      } else if (action === 'coupon-auto-stop') {
        stopCouponAuto();
      } else if (action === 'copy-perf-json') {
        const perf = window.__RKS_PERF__;
        const cfg = (perf && perf.config) || {};
        const out = {
          preset: 'custom',
          dpr_cap: cfg.dpr_cap,
          gpu_rasterization: !!cfg.gpu_rasterization,
          ignore_gpu_blocklist: !!cfg.ignore_gpu_blocklist,
          disable_background_throttling: !!cfg.disable_background_throttling,
          disable_frame_rate_limit: !!cfg.disable_frame_rate_limit,
          desynchronized_2d: !!cfg.desynchronized_2d,
          garage_throttle_ms: cfg.garage_throttle_ms,
          garage_opt: !!cfg.garage_opt,
        };
        const text = JSON.stringify(out, null, 2) + '\n';
        copyText(text).then((ok) => {
          setStatus(ok ? '已複製 custom JSON' : '複製失敗');
        });
      } else if (action === 'refresh-debug') {
        renderDebug().then(() => setStatus('已更新除錯狀態'));
      } else if (action === 'copy-debug') {
        renderDebug().then((payload) => copyText(JSON.stringify(payload, null, 2) + '\n')).then((ok) => {
          setStatus(ok ? '已複製除錯 JSON' : '複製失敗');
        });
      } else if (action === 'clear-console-log') {
        debugLog.length = 0;
        pushDebugLog('[RKS console] cleared');
      } else if (action === 'run-console') {
        const ta = root.querySelector('[data-debug="input"]');
        runConsoleCode(ta ? ta.value : '');
      } else if (action === 'run-sample') {
        runConsoleCode('window.__RKS_PERF__ && window.__RKS_PERF__.sample()');
      } else if (action === 'run-patches') {
        runConsoleCode('({perf: window.__RKS_PERF__ && window.__RKS_PERF__.listPatches && window.__RKS_PERF__.listPatches(), ui: window.__RKS_PERF__?.sample?.().ui})');
      }
    };
    const onDebugKeydown = (e) => {
      const ta = e.target.closest('[data-debug="input"]');
      if (!ta) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        runConsoleCode(ta.value);
      }
    };
    root.addEventListener('keydown', onDebugKeydown, true);

    const onKeyInner = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') show(false);
    };
    root.addEventListener('click', onClick, true);
    root.addEventListener('keydown', onKeyInner, true);
    root.addEventListener('mousedown', (e) => e.stopPropagation(), true);

    const isTextTarget = (t) =>
      t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

    const onGlobalKey = (e) => {
      if (e.repeat) return;
      const tilde = !isTextTarget(e.target) &&
        (e.code === 'Backquote' || e.key === '~' || e.key === '`');
      if (tilde) {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      }
    };
    window.addEventListener('keydown', onGlobalKey, true);

    const destroy = () => {
      stopSampling();
      endDrag();
      couponState.stopRequested = true;
      couponState.running = false;
      window.removeEventListener('keydown', onGlobalKey, true);
      root.remove();
      style.remove();
      window.__RKS_MENU__ = null;
    };

    window.__RKS_MENU__ = { root, show, hide: () => show(false), toggle, selectTab, destroy };
    if (savedOpen) show(true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
