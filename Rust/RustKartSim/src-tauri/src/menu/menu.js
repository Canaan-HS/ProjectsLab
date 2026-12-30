(() => {
  'use strict';

  if (window !== window.top) return;

  // Hot-reload friendly: preserve open/tab/position state, then drop old instance.
  const prev = window.__RKS_MENU__;
  const savedOpen = window.__RKS_MENU_OPEN__ && prev ? !prev.root.hidden : false;
  if (prev && typeof prev.destroy === 'function') prev.destroy();

  const DEV = !!window.__RKS_MENU_DEV__;
  const TABS = [
    { id: 'coupon', label: '點券' },
    { id: 'shop', label: '商城' },
    { id: 'garage', label: '車庫' },
    { id: 'perf', label: '效能' },
  ];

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
              <select class="rks-select" disabled>
                <option>領取次數</option>
                <option>目標點券</option>
                <option>領到上限</option>
              </select>
            </div>
            <div class="rks-row">
              <label>數量</label>
              <input class="rks-input" type="number" min="1" value="10" disabled />
            </div>
            <div class="rks-row">
              <button class="rks-btn rks-btn-primary" type="button" disabled>開始</button>
              <button class="rks-btn" type="button" disabled>停止</button>
            </div>
            <p class="rks-hint">每次獨立 requestId，共用 300 次/分鐘寫入配額。</p>
          </div>
          <div class="rks-card">
            <div class="rks-kv"><span>已領取次數</span><strong>0</strong></div>
            <div class="rks-kv"><span>累計點券</span><strong>0</strong></div>
          </div>
          <div class="rks-placeholder">功能尚未啟用</div>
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
            <div class="rks-kv"><span>最慢幀</span><strong data-perf="worst">-</strong></div>
            <div class="rks-kv"><span>DPR / 原生</span><strong data-perf="dpr">-</strong></div>
            <div class="rks-kv"><span>Canvas 數</span><strong data-perf="canvases">-</strong></div>
            <div class="rks-kv"><span>最大 Canvas</span><strong data-perf="maxCanvas">-</strong></div>
            <div class="rks-kv"><span>Draw calls</span><strong data-perf="drawCalls">-</strong></div>
            <div class="rks-kv"><span>rafDelay</span><strong data-perf="rafDelay">-</strong></div>
            <div class="rks-kv"><span>階段</span><strong data-perf="stage">-</strong></div>
            <div class="rks-kv"><span>Preset</span><strong data-perf="preset">-</strong></div>
            <div class="rks-kv"><span>GPU</span><strong data-perf="gpu">-</strong></div>
          </div>
          <p class="rks-hint">改 data/performance.json 後按 F6 即時生效（browser args 需重開）。</p>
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

    // --- on-demand sampling: zero timers / rAF while menu is closed ---
    let perfTimer = 0;
    let rafId = 0;
    let frames = 0;
    let windowStart = 0;
    let lastFrame = 0;
    let worstFrame = 0;

    function updatePerf() {
      const perf = window.__RKS_PERF__;
      if (!perf || typeof perf.sample !== 'function') return;
      const s = perf.sample();
      const fps = windowStart
        ? Math.round((frames * 1000) / Math.max(1, performance.now() - windowStart))
        : null;
      const set = (key, value) => {
        const el = root.querySelector(`[data-perf="${key}"]`);
        if (el) el.textContent = value == null || value === '' ? '-' : String(value);
      };
      set('fps', fps);
      set('worst', worstFrame ? `${(Math.round(worstFrame * 10) / 10)}ms` : null);
      set('dpr', `${s.dpr} / ${s.nativeDpr}`);
      set('canvases', s.canvases);
      set('maxCanvas', s.maxCanvas || '-');
      set('drawCalls', s.drawCalls);
      set('rafDelay', s.rafDelayMs == null ? null : `${s.rafDelayMs}ms`);
      set('stage', s.stage);
      set('preset', (perf.config && perf.config.preset) || '-');
      set('gpu', s.gpu ? s.gpu.slice(0, 46) : null);
    }

    function tick(now) {
      frames++;
      if (lastFrame) worstFrame = Math.max(worstFrame, now - lastFrame);
      lastFrame = now;
      if (!windowStart) windowStart = now;
      rafId = requestAnimationFrame(tick);
    }

    function startSampling() {
      frames = 0;
      windowStart = 0;
      lastFrame = 0;
      worstFrame = 0;
      updatePerf();
      if (!rafId) rafId = requestAnimationFrame(tick);
      if (!perfTimer) perfTimer = setInterval(updatePerf, 500);
    }

    function stopSampling() {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (perfTimer) { clearInterval(perfTimer); perfTimer = 0; }
      frames = 0;
      windowStart = 0;
      lastFrame = 0;
      worstFrame = 0;
    }

    let open = false;
    function show(value) {
      open = !!value;
      window.__RKS_MENU_OPEN__ = open;
      root.hidden = !open;
      if (open) {
        startSampling();
        setStatus('UI 預覽，功能尚未啟用');
      } else {
        stopSampling();
      }
    }
    const toggle = () => show(!open);

    // Event delegation: one listener for the whole menu.
    const onClick = (e) => {
      e.stopPropagation();
      const tab = e.target.closest('.rks-menu-tab');
      if (tab) { selectTab(tab.dataset.tab); return; }
      if (e.target.closest('.rks-menu-close')) show(false);
    };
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
