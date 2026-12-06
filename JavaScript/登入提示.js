// ==UserScript==
// @name        密碼管理器
// @name:zh-TW  密碼管理器
// @name:zh-CN  密碼管理器
// @name:en     Password Manager
// @version      0.0.1-Alpha
// @author       Canaan HS
// @description        Password Manager
// @description:zh-TW  Password Manager
// @description:zh-CN  Password Manager
// @description:en     Password Manager

// @match        *://*/*

// @noframes
// @license      MPL-2.0
// @namespace    https://greasyfork.org/users/989635
// @supportURL   https://github.com/Canaan-HS/MonkeyScript/issues
// @icon         https://cdn-icons-png.flaticon.com/512/7960/7960597.png

// @require      https://update.greasyfork.org/scripts/487608/1983254/SyntaxLite_min.js
// @resource     pako https://cdnjs.cloudflare.com/ajax/libs/pako/3.0.3/browser/pako.umd.min.js

// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_getResourceText
// @grant        GM_registerMenuCommand

// @run-at       document-end
// ==/UserScript==

(() => {
    const Namespace = 'chs';

    /* ======================================================================
     * 儲存（壓縮 + 記憶體快取 + 序列化寫入）
     * ==================================================================== */

    const Store = (() => {
        // min 版 createStrCompress 會把 onmessage 直接接在 pako 後面，
        // pako 結尾的 sourceMappingURL 沒換行就會把 onmessage 註解掉
        const pako = GM_getResourceText('pako');
        const keys = {
            account: Lib.$domain,
            style: `${Namespace}-style`
        };

        const cache = new Map();
        let worker = null;
        let chain = Promise.resolve();
        let ready = null;

        const codec = () => (worker ??= Lib.createStrCompress(pako ? `${pako}\n` : undefined));
        const queue = task => (chain = chain.then(task, task));

        function init() {
            return ready ??= Promise.all(Object.entries(keys).map(async ([name, key]) => {
                const stored = Lib.getV(key, null);
                if (stored == null) return;
                cache.set(name, await codec().decompress(stored));
            }));
        }

        function get(name, fallback = null) {
            return cache.has(name) ? cache.get(name) : fallback;
        }

        function set(name, value) {
            if (value == null) return del(name);

            cache.set(name, value);
            return queue(async () => Lib.setV(keys[name], await codec().compress(value)));
        }

        function del(name) {
            cache.delete(name);
            return queue(() => Lib.delV(keys[name]));
        }

        return { init, get, set, del };
    })();

    // 一個網域只保存一組帳號，儲存鍵直接使用 hostname
    const Account = (() => {
        function template() {
            return {
                url: '', // 儲存時所在頁面的 origin + pathname，用來判斷此帳號的適用範圍
                account: '',
                password: '',
                encryptedMode: false,
                saveKey: false,
                key: null, // 保存金鑰時才寫入，否則為 null
                encMeta: null, // { accSalt, accIv, pwSalt, pwIv } base64
                mode: 'autofill', // 'autofill' | 'autoprompt'
                autoLoginAfterFill: false,
                customLoginScript: ''
            };
        }

        function currentUrl() {
            const url = new URL(Lib.$url);
            return (url.origin + url.pathname).toLowerCase();
        }

        function getStored() {
            const data = Store.get('account', null);
            return data?.url ? data : null;
        }

        function get() {
            const data = getStored();
            if (!data) return null;

            return currentUrl().startsWith(data.url) ? data : null;
        }

        function updateConfig(patch) {
            const stored = getStored();
            if (!stored) return false;

            Store.set('account', { ...stored, ...patch });
            return true;
        }

        // 讀：Store 已解壓，這裡只負責解密
        async function read(passphrase) {
            const stored = getStored();
            if (!stored) return null;

            const key = passphrase || stored.key
                || (stored.encryptedMode ? null : await Crypto.getDefaultPassphrase(Lib.$domain));

            if (!key) return { ...stored, account: '', password: '', _locked: true };

            try {
                const credentials = await Crypto.decryptPair(stored, key);
                return { ...stored, ...credentials, _locked: false };
            } catch (error) {
                console.warn('[AutoLogin] 無法解密帳號資料:', error);
                return { ...stored, account: '', password: '', _locked: true };
            }
        }

        // 寫：加密 → 壓縮 → 存
        async function write(config, account, password) {
            const key = config.key || await Crypto.getDefaultPassphrase(Lib.$domain);

            const encrypted = await Crypto.encryptPair(account, password, key);
            return Store.set('account', {
                ...config,
                ...encrypted,
                key: config.saveKey ? key : null
            });
        }

        function remove() {
            Store.del('account');
        }

        return { template, currentUrl, getStored, get, updateConfig, read, write, remove };
    })();

    /* ======================================================================
     * 樣式 / 面板幾何
     * ==================================================================== */

    const Appearance = (() => {
        const Defaults = {
            theme: {
                mode: 'light', // 'light' | 'dark' | 'custom'
                vars: {}
            },
            panel: { x: null, y: null, w: 540, h: null }
        };
        const themeVariableKeys = ['bg', 'bg-2', 'fg', 'accent', 'border'];

        const css = `
            :host {
                all: initial;
                --${Namespace}-bg: #ffffff;
                --${Namespace}-bg-2: #f4f5f7;
                --${Namespace}-fg: #1f2328;
                --${Namespace}-fg-muted: #6b7280;
                --${Namespace}-border: #e2e4e8;
                --${Namespace}-accent: #3b82f6;
                --${Namespace}-accent-fg: #ffffff;
                --${Namespace}-danger: #ef4444;
                --${Namespace}-radius: 10px;
                --${Namespace}-shadow: 0 8px 30px rgba(0,0,0,.18);
                --${Namespace}-font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Microsoft JhengHei", sans-serif;
            }
            :host([data-theme="dark"]) {
                --${Namespace}-bg: #1e2126;
                --${Namespace}-bg-2: #262a31;
                --${Namespace}-fg: #eef0f2;
                --${Namespace}-fg-muted: #9aa0a8;
                --${Namespace}-border: #33373e;
                --${Namespace}-accent: #5b9bff;
                --${Namespace}-accent-fg: #0b0d10;
            }
            * { box-sizing: border-box; font-family: var(--${Namespace}-font); }
            .${Namespace}-panel {
                position: fixed;
                top: var(--${Namespace}-panel-top, 16vh);
                left: var(--${Namespace}-panel-left, 50%);
                transform: var(--${Namespace}-panel-transform, translateX(-50%));
                width: clamp(360px, var(--${Namespace}-panel-w, 540px), 96vw);
                max-height: 88vh;
                background: var(--${Namespace}-bg);
                color: var(--${Namespace}-fg);
                border: 1px solid var(--${Namespace}-border);
                border-radius: var(--${Namespace}-radius);
                box-shadow: var(--${Namespace}-shadow);
                z-index: 2147483000;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                font-size: 13px;
            }
            .${Namespace}-handle {
                cursor: grab;
                padding: 10px 12px;
                background: var(--${Namespace}-bg-2);
                border-bottom: 1px solid var(--${Namespace}-border);
                display: flex;
                align-items: center;
                justify-content: space-between;
                user-select: none;
                touch-action: none;
            }
            .${Namespace}-handle:active { cursor: grabbing; }
            .${Namespace}-title { font-weight: 600; font-size: 13px; }
            .${Namespace}-close-btn {
                border: none; background: transparent; color: var(--${Namespace}-fg-muted);
                cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 6px; border-radius: 6px;
            }
            .${Namespace}-close-btn:hover { background: var(--${Namespace}-border); color: var(--${Namespace}-fg); }
            .${Namespace}-tabs {
                display: flex;
                border-bottom: 1px solid var(--${Namespace}-border);
                overflow-x: auto;
            }
            .${Namespace}-tab-btn {
                flex: 1 0 auto;
                padding: 9px 10px;
                text-align: center;
                border: none; background: transparent; color: var(--${Namespace}-fg-muted);
                cursor: pointer; font-size: 12.5px; white-space: nowrap;
                border-bottom: 2px solid transparent;
            }
            .${Namespace}-tab-btn.active { color: var(--${Namespace}-accent); border-bottom-color: var(--${Namespace}-accent); font-weight: 600; }
            .${Namespace}-tab-panel { display: none; padding: 14px; overflow-y: auto; }
            .${Namespace}-tab-panel.active { display: block; }
            .${Namespace}-field { margin-bottom: 12px; }
            .${Namespace}-label { display: block; margin-bottom: 5px; font-size: 12px; color: var(--${Namespace}-fg-muted); }
            .${Namespace}-input-wrap { position: relative; display: flex; align-items: center; }
            .${Namespace}-input, .${Namespace}-textarea, .${Namespace}-select {
                width: 100%; padding: 8px 10px; border: 1px solid var(--${Namespace}-border);
                border-radius: 8px; background: var(--${Namespace}-bg); color: var(--${Namespace}-fg); font-size: 13px;
            }
            .${Namespace}-input:focus, .${Namespace}-textarea:focus, .${Namespace}-select:focus { outline: 2px solid var(--${Namespace}-accent); outline-offset: 1px; }
            .${Namespace}-textarea { min-height: 90px; font-family: monospace; resize: vertical; }
            .${Namespace}-icon-btn {
                position: absolute; right: 6px; border: none; background: transparent;
                cursor: pointer; color: var(--${Namespace}-fg-muted); padding: 4px; border-radius: 6px; font-size: 13px;
            }
            .${Namespace}-icon-btn:hover { background: var(--${Namespace}-border); }
            .${Namespace}-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
            .${Namespace}-row-label { font-size: 13px; }
            .${Namespace}-row-desc { font-size: 11.5px; color: var(--${Namespace}-fg-muted); margin-top: 2px; }
            .${Namespace}-switch { position: relative; width: 38px; height: 22px; flex: none; }
            .${Namespace}-switch input { opacity: 0; width: 0; height: 0; }
            .${Namespace}-slider {
                position: absolute; inset: 0; background: var(--${Namespace}-border); border-radius: 999px;
                cursor: pointer; transition: .15s;
            }
            .${Namespace}-slider::before {
                content: ''; position: absolute; width: 16px; height: 16px; left: 3px; top: 3px;
                background: #fff; border-radius: 50%; transition: .15s;
            }
            .${Namespace}-switch input:checked + .${Namespace}-slider { background: var(--${Namespace}-accent); }
            .${Namespace}-switch input:checked + .${Namespace}-slider::before { transform: translateX(16px); }
            .${Namespace}-btn {
                padding: 8px 14px; border-radius: 8px; border: 1px solid var(--${Namespace}-border);
                background: var(--${Namespace}-bg-2); color: var(--${Namespace}-fg); cursor: pointer; font-size: 12.5px; font-weight: 500;
            }
            .${Namespace}-btn:hover { filter: brightness(0.97); }
            .${Namespace}-btn.primary { background: var(--${Namespace}-accent); color: var(--${Namespace}-accent-fg); border-color: var(--${Namespace}-accent); }
            .${Namespace}-btn.danger { background: transparent; color: var(--${Namespace}-danger); border-color: var(--${Namespace}-danger); }
            .${Namespace}-btn-row { display: flex; gap: 8px; margin-top: 6px; }
            .${Namespace}-resize-handle {
                position: absolute; right: 2px; bottom: 2px; width: 14px; height: 14px; cursor: nwse-resize;
                opacity: .5;
            }
            .${Namespace}-resize-handle svg { width: 100%; height: 100%; }
            .${Namespace}-radio-group { display: flex; gap: 14px; }
            .${Namespace}-radio-item { display: flex; align-items: center; gap: 5px; font-size: 12.5px; }
            .${Namespace}-hint { font-size: 11.5px; color: var(--${Namespace}-fg-muted); line-height: 1.5; margin: 10px; }
            .${Namespace}-mask-value { font-family: monospace; font-size: 13px; }
            .${Namespace}-script-editor {
                position: relative; height: 300px; margin: 0 0 12px; overflow: hidden;
                background: var(--${Namespace}-bg-2); border: 1px solid var(--${Namespace}-border);
                border-radius: 8px;
            }
            .${Namespace}-script-textarea {
                position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 12px;
                border: none; outline: none; resize: none; font-family: Consolas, monospace;
                font-size: 13px; line-height: 1.5; background: var(--${Namespace}-bg); color: var(--${Namespace}-fg);
            }
            .${Namespace}-script-frame {
                position: absolute; inset: 0; width: 100%; height: 100%; border: 0;
                opacity: 0; pointer-events: none; background: var(--${Namespace}-bg);
            }
            .${Namespace}-script-editor.${Namespace}-script-editor-ready .${Namespace}-script-frame {
                opacity: 1; pointer-events: auto;
            }
            .${Namespace}-script-editor.${Namespace}-script-editor-ready .${Namespace}-script-textarea {
                display: none;
            }
            @media (max-width: 480px) {
                .${Namespace}-panel { width: 94vw !important; left: 3vw !important; transform: none !important; top: 8px !important; }
                .${Namespace}-popup { width: 94vw !important; left: 50% !important; top: 50% !important; transform: translate(-50%, -50%) !important; }
                .${Namespace}-tab-btn { font-size: 11.5px; padding: 8px 6px; }
            }
        `;

        function toNumber(value) {
            if (typeof value === 'number') return Number.isFinite(value) ? value : null;
            if (typeof value === 'string') {
                const parsed = Number.parseFloat(value);
                return Number.isFinite(parsed) ? parsed : null;
            }
            return null;
        }

        function normalizePanel(panel) {
            const width = toNumber(panel?.w);
            const height = toNumber(panel?.h);
            return {
                x: toNumber(panel?.x),
                y: toNumber(panel?.y),
                w: width !== null && width > 0 ? width : Defaults.panel.w,
                h: height !== null && height > 0 ? height : null
            };
        }

        function cleanPanel(panel) {
            const cleaned = {};
            const x = toNumber(panel?.x);
            const y = toNumber(panel?.y);
            const width = toNumber(panel?.w);
            const height = toNumber(panel?.h);

            if (x !== null) cleaned.x = x;
            if (y !== null) cleaned.y = y;
            if (width !== null && width > 0) cleaned.w = width;
            if (height !== null && height > 0) cleaned.h = height;

            if (Object.keys(cleaned).length === 1 && cleaned.w === Defaults.panel.w) {
                return {};
            }
            return cleaned;
        }

        function updateStored(mutator) {
            const stored = Store.get('style', null) || {};
            const next = { ...stored };
            mutator(next);

            if (next.panel) {
                const cleanedPanel = cleanPanel(next.panel);
                if (Object.keys(cleanedPanel).length) next.panel = cleanedPanel;
                else delete next.panel;
            }

            Store.set('style', next);
        }

        function load() {
            const stored = Store.get('style', null) || {};
            const storedTheme = stored.theme || {};
            return {
                theme: {
                    ...Defaults.theme,
                    ...storedTheme,
                    vars: { ...(storedTheme.vars || {}) }
                },
                panel: normalizePanel(stored.panel)
            };
        }

        function apply(hostElement, themeConfig) {
            themeVariableKeys.forEach(key => hostElement.style.removeProperty(`--${Namespace}-${key}`));

            if (themeConfig.mode === 'dark') hostElement.setAttribute('data-theme', 'dark');
            else hostElement.removeAttribute('data-theme');

            if (themeConfig.mode === 'custom' && themeConfig.vars) {
                Object.entries(themeConfig.vars).forEach(([key, value]) => {
                    hostElement.style.setProperty(`--${Namespace}-${key}`, value);
                });
            }
        }

        function saveTheme(themeConfig) {
            updateStored(style => { style.theme = themeConfig; });
        }

        function savePosition(left, top) {
            updateStored(style => {
                style.panel = { ...(style.panel || {}), x: left, y: top };
            });
        }

        function saveSize(width, height) {
            updateStored(style => {
                style.panel = { ...(style.panel || {}), w: width, h: height };
            });
        }

        return { css, load, apply, saveTheme, savePosition, saveSize };
    })();

    /* ======================================================================
     * UI 基礎元件
     * ==================================================================== */

    const createUI = {
        switch({ checked = false, onChange } = {}) {
            const label = Lib.createElement('label', { class: `${Namespace}-switch` });
            const input = Lib.createElement(label, 'input', {
                type: 'checkbox',
                checked,
                on: { change: event => onChange?.(event.target.checked) }
            });
            Lib.createElement(label, 'span', { class: `${Namespace}-slider` });

            label._input = input;
            return label;
        },
        row({ label, desc, control }) {
            const row = Lib.createElement('div', { class: `${Namespace}-row` });
            const left = Lib.createElement(row, 'div');
            Lib.createElement(left, 'div', { class: `${Namespace}-row-label`, text: label });
            if (desc) Lib.createElement(left, 'div', { class: `${Namespace}-row-desc`, text: desc });
            row.append(control);
            return row;
        },
        field({ label, control }) {
            const field = Lib.createElement('div', { class: `${Namespace}-field` });
            if (label) Lib.createElement(field, 'label', { class: `${Namespace}-label`, text: label });
            field.append(control);
            return field;
        },
        radioGroup({ name, options, value, onChange }) {
            const group = Lib.createElement('div', { class: `${Namespace}-radio-group` });
            const radios = [];

            options.forEach(([optionValue, label]) => {
                const item = Lib.createElement('label', { class: `${Namespace}-radio-item` });
                const radio = Lib.createElement(item, 'input', {
                    type: 'radio',
                    name,
                    value: optionValue,
                    checked: value === optionValue,
                    on: { change: event => event.target.checked && onChange?.(optionValue) }
                });
                Lib.createElement(item, 'span', { text: label });
                radios.push(radio);
                group.appendChild(item);
            });

            group._radios = radios;
            group._setValue = next => {
                radios.forEach(radio => { radio.checked = radio.value === next; });
            };

            return group;
        },
        textInput({ label, type = 'text', value = '', placeholder = '', onInput, iconBtn } = {}) {
            const wrap = Lib.createElement('div', { class: `${Namespace}-input-wrap` });
            const input = Lib.createElement(wrap, 'input', {
                class: `${Namespace}-input`,
                type,
                placeholder,
                value,
                on: { input: event => onInput?.(event.target.value) }
            });

            if (iconBtn) {
                Lib.createElement(wrap, 'button', {
                    class: `${Namespace}-icon-btn`,
                    type: 'button',
                    title: iconBtn.title || '',
                    text: iconBtn.text || '👁',
                    on: { click: event => iconBtn.onClick(event.currentTarget, input) }
                });
                input.style.paddingRight = '32px';
            }

            const field = createUI.field({ label, control: wrap });
            field._input = input;
            return field;
        },
        textArea({ label, value = '', placeholder = '', onInput } = {}) {
            const textarea = Lib.createElement('textarea', {
                class: `${Namespace}-textarea`,
                placeholder,
                on: { input: event => onInput?.(event.target.value) }
            });
            textarea.value = value;

            const field = createUI.field({ label, control: textarea });
            field._input = textarea;
            return field;
        },
        button(label, { variant = '', onClick } = {}) {
            return Lib.createElement('button', {
                class: `${Namespace}-btn ${variant}`.trim(),
                type: 'button',
                text: label,
                on: { click: onClick }
            });
        },
        tabs(tabDefinitions) {
            const tabBar = Lib.createElement('div', { class: `${Namespace}-tabs` });
            const tabBody = Lib.createElement('div');
            const tabPanels = {};

            function activate(key) {
                Object.values(tabPanels).forEach(item => {
                    item.button.classList.remove('active');
                    item.panel.classList.remove('active');
                });

                const target = tabPanels[key];
                if (!target) return;

                target.button.classList.add('active');
                target.panel.classList.add('active');
                tabDefinitions.find(definition => definition.key === key)?.onShow?.();
            }

            tabDefinitions.forEach((definition, index) => {
                const activeClass = index === 0 ? ' active' : '';
                const panel = Lib.createElement('div', { class: `${Namespace}-tab-panel${activeClass}` });
                definition.render(panel);

                const button = Lib.createElement('button', {
                    class: `${Namespace}-tab-btn${activeClass}`,
                    type: 'button',
                    text: definition.label,
                    on: { click: () => activate(definition.key) }
                });

                tabPanels[definition.key] = { button, panel };
                tabBar.appendChild(button);
                tabBody.appendChild(panel);
            });

            const container = Lib.createElement('div');
            container.append(tabBar, tabBody);
            return container;
        },
        frame({ suffix, title, onClose } = {}) {
            const { host, shadow } = createUI.shadowHost(suffix);
            Appearance.apply(host, Appearance.load().theme);

            const closeButton = Lib.createElement('button', {
                class: `${Namespace}-close-btn`,
                type: 'button',
                title: '關閉',
                text: '✕',
                on: { click: () => (onClose ? onClose(host) : host.remove()) }
            });
            const handle = Lib.createElement('div', { class: `${Namespace}-handle` });
            handle.append(
                Lib.createElement('span', { class: `${Namespace}-title`, text: title }),
                closeButton
            );

            return { host, shadow, handle, closeButton };
        },
        popup({ suffix, title, width = 280, anchor = null } = {}) {
            const { host, shadow, handle } = createUI.frame({ suffix, title });
            const body = Lib.createElement('div', { style: 'padding: 14px;' });
            const box = Lib.createElement('div', {
                class: `${Namespace}-panel ${Namespace}-popup`,
                style: `position: fixed; top: 50%; left: 50%; right: auto; bottom: auto; transform: translate(-50%, -50%); width: ${width}px;`
            });
            box.append(handle, body);
            shadow.appendChild(box);
            createUI.makeDraggable(box, handle);

            return {
                host,
                body,
                position: () => {
                    if (anchor) createUI.positionPopup(box, anchor);
                }
            };
        },
        makeDraggable(box, handle) {
            let active = false;
            let startX = 0;
            let startY = 0;
            let startLeft = 0;
            let startTop = 0;

            handle.on('pointerdown', event => {
                if (event.target.closest(`.${Namespace}-close-btn`)) return;

                const rect = box.getBoundingClientRect();
                active = true;
                startX = event.clientX;
                startY = event.clientY;
                startLeft = rect.left;
                startTop = rect.top;
                box.style.left = `${rect.left}px`;
                box.style.top = `${rect.top}px`;
                box.style.transform = 'none';
                handle.setPointerCapture?.(event.pointerId);
            });

            handle.on('pointermove', event => {
                if (!active) return;

                const rect = box.getBoundingClientRect();
                const left = Math.min(Math.max(startLeft + event.clientX - startX, 0), Math.max(0, window.innerWidth - rect.width));
                const top = Math.min(Math.max(startTop + event.clientY - startY, 0), Math.max(0, window.innerHeight - rect.height));
                box.style.left = `${left}px`;
                box.style.top = `${top}px`;
            });

            ['pointerup', 'pointercancel'].forEach(type => {
                handle.on(type, () => { active = false; });
            });
        },
        positionPopup(box, anchor) {
            const container = anchor?.closest?.('form') || anchor?.parentElement || anchor;
            const rect = container?.getBoundingClientRect?.();
            if (!rect?.width || !rect?.height) return;

            const margin = 12;
            const gap = 12;
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;

            if (rect.right < 0 || rect.left > viewportWidth || rect.bottom < 0 || rect.top > viewportHeight) return;

            const { width, height } = box.getBoundingClientRect();
            const clampedLeft = Math.min(Math.max(rect.left, margin), viewportWidth - width - margin);
            const candidates = [
                { left: rect.right + gap, top: rect.top },
                { left: rect.left - gap - width, top: rect.top },
                { left: rect.right + gap, top: rect.bottom - height },
                { left: rect.left - gap - width, top: rect.bottom - height },
                { left: clampedLeft, top: rect.bottom + gap },
                { left: clampedLeft, top: rect.top - gap - height }
            ];
            const fits = ({ left, top }) => left >= margin && top >= margin
                && left + width <= viewportWidth - margin
                && top + height <= viewportHeight - margin;

            const position = candidates.find(fits) || {
                left: Math.min(Math.max(rect.right + gap, margin), viewportWidth - width - margin),
                top: Math.min(Math.max(rect.top, margin), viewportHeight - height - margin)
            };

            box.style.left = `${position.left}px`;
            box.style.top = `${position.top}px`;
            box.style.transform = 'none';
        },
        shadowHost(suffix) {
            const host = Lib.createElement(document.documentElement, 'div', {
                id: `${Namespace}-host-${suffix}`
            });
            host.style.all = 'initial';

            const shadow = host.attachShadow({ mode: 'open' });
            shadow.appendChild(Lib.createElement('style', { text: Appearance.css }));

            return { host, shadow };
        }
    };

    /* ======================================================================
     * 加密 Web Crypto API (PBKDF2 + AES-GCM)
     * ==================================================================== */

    const Crypto = (() => {
        const bufToB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
        const b64ToBuf = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const bufToHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

        async function deriveKey(passphrase, saltBuf) {
            const keyMaterial = await crypto.subtle.importKey(
                'raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']
            );
            const key = await crypto.subtle.deriveKey(
                { name: 'PBKDF2', salt: saltBuf, iterations: 120000, hash: 'SHA-256' },
                keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
            );
            return key;
        };
        async function encrypt(plaintext, passphrase) {
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const key = await deriveKey(passphrase, salt);
            const cipherBuf = await crypto.subtle.encrypt(
                { name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext)
            );

            return {
                cipher: bufToB64(cipherBuf),
                salt: bufToB64(salt),
                iv: bufToB64(iv)
            };
        };
        async function decrypt(cipherB64, passphrase, saltB64, ivB64) {
            const salt = b64ToBuf(saltB64);
            const iv = b64ToBuf(ivB64);
            const key = await deriveKey(passphrase, salt);
            const plainBuf = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv }, key, b64ToBuf(cipherB64)
            );

            return new TextDecoder().decode(plainBuf);
        };

        return {
            async getDefaultPassphrase(hostname) {
                const data = new TextEncoder().encode(hostname + `::${Namespace}::v1-key::It-doesn't-offer-true-security::it-merely-ensures-that-the-data-isn't-stored-directly-in-plaintext`);
                const hashBuf = await crypto.subtle.digest('SHA-256', data);
                return bufToHex(hashBuf);
            },
            // 用金鑰加密一組帳密，回傳可直接存進 account entry 的欄位
            async encryptPair(account, password, passphrase) {
                const accEnc = await encrypt(account, passphrase);
                const pwEnc = await encrypt(password, passphrase);

                return {
                    account: accEnc.cipher,
                    password: pwEnc.cipher,
                    encMeta: {
                        accSalt: accEnc.salt, accIv: accEnc.iv,
                        pwSalt: pwEnc.salt, pwIv: pwEnc.iv
                    }
                };
            },
            async decryptPair(entry, passphrase) {
                const { encMeta } = entry;
                return {
                    account: await decrypt(entry.account, passphrase, encMeta.accSalt, encMeta.accIv),
                    password: await decrypt(entry.password, passphrase, encMeta.pwSalt, encMeta.pwIv)
                };
            }
        }
    })();

    /* ======================================================================
     * 登入欄位查找
     * ==================================================================== */

    const LoginFields = (() => {
        const passwordInputSelector = "input[type='password']:not([disabled]):not([readonly])";
        const accountInputSelector = "input[type='text'], input[type='email'], input[type='tel']";
        const accountMetaRegex = /user|acc|mail|login|id|auth|ident|帳號|賬號|用戶|信箱/i;
        const submitTextRegex = /login|sign|submit|confirm|enter|next|登入|登錄|送出|確定/i;

        function isVisible(element) {
            return Boolean(element) && element.getClientRects().length > 0;
        }

        // Lib 的選擇器只支援 Element / Document，ShadowRoot 需走原生 API
        function query(scope, selector) {
            const nodeType = scope?.nodeType;
            return nodeType === 1 || nodeType === 9 ? Lib.$Q(scope, selector) : scope.querySelector(selector);
        }

        function queryAll(scope, selector) {
            const nodeType = scope?.nodeType;
            return nodeType === 1 || nodeType === 9 ? [...Lib.$Qa(scope, selector)] : [...scope.querySelectorAll(selector)];
        }

        function* openShadowRoots(root = document) {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
            let node = walker.nextNode();
            while (node) {
                const shadow = node.shadowRoot;
                if (shadow && !node.id?.startsWith(`${Namespace}-host-`)) {
                    yield shadow;
                    yield* openShadowRoots(shadow);
                }
                node = walker.nextNode();
            }
        }

        function findPasswordField() {
            const lightField = queryAll(document, passwordInputSelector).find(isVisible);
            if (lightField) return lightField;

            for (const root of openShadowRoots()) {
                const shadowField = queryAll(root, passwordInputSelector).find(isVisible);
                if (shadowField) return shadowField;
            }

            return null;
        }

        function findSubmitButton(searchScope) {
            const explicit = query(searchScope, "button[type='submit'], input[type='submit']");
            if (isVisible(explicit)) return explicit;

            return queryAll(searchScope, "button, [role='button'], input[type='button']")
                .find(element => isVisible(element) && submitTextRegex.test(element.textContent || element.value || '')) || null;
        }

        function scoreAccountField(input, passwordRect) {
            let score = 0;
            const meta = [input.id, input.name, input.placeholder, input.getAttribute('aria-label'), input.type].join(' ');
            if (input.type === 'email') score += 5;
            if (accountMetaRegex.test(meta)) score += 6;

            const rect = input.getBoundingClientRect();
            const verticalDistance = passwordRect.top - rect.bottom;
            const horizontalOffset = Math.abs((passwordRect.left + passwordRect.width / 2) - (rect.left + rect.width / 2));
            if (verticalDistance >= 0 && verticalDistance < 150 && horizontalOffset < 120) {
                score += 15 + (150 - verticalDistance) / 10 + (120 - horizontalOffset) / 10;
            }

            return score;
        }

        function find() {
            const passwordField = findPasswordField();
            if (!passwordField) return null;

            const searchScope = passwordField.closest('form') || passwordField.getRootNode();
            const submitButton = findSubmitButton(searchScope);

            const highConfidenceField = queryAll(searchScope, "input[autocomplete='username'], input[autocomplete='email']")
                .find(input => input !== passwordField && isVisible(input));
            if (highConfidenceField) {
                return { accountField: highConfidenceField, passwordField, submitButton };
            }

            const passwordRect = passwordField.getBoundingClientRect();
            const candidates = queryAll(searchScope, accountInputSelector)
                .filter(input => input !== passwordField && isVisible(input) && !input.disabled && !input.readOnly)
                .map(input => ({ input, score: scoreAccountField(input, passwordRect) }))
                .filter(candidate => candidate.score > 0)
                .sort((a, b) => b.score - a.score);

            return {
                accountField: candidates[0]?.input || null,
                passwordField,
                submitButton
            };
        }

        return { find };
    })();

    /* ======================================================================
     * 模擬真人輸入 / 點擊
     * ==================================================================== */

    const HumanInput = (() => {
        const typingDelay = {
            beforeType: [120, 320],
            perCharacter: [18, 55],
            afterType: [80, 180],
            beforeClick: [300, 700],
            beforeSubmit: [350, 900]
        };

        function randomInRange([min, max]) {
            return min + Math.random() * (max - min);
        }

        function setNativeValue(element, value) {
            const prototype = Object.getPrototypeOf(element);
            const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
            if (valueSetter) valueSetter.call(element, value);
            else element.value = value;
        }

        function dispatchKeyboardEvent(element, type, key) {
            element.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
        }

        function dispatchMouseEvent(element, type, options) {
            element.dispatchEvent(new MouseEvent(type, options));
        }

        function dispatchPointerEvent(element, type, options) {
            element.dispatchEvent(new PointerEvent(type, options));
        }

        async function typeText(element, text) {
            if (!element || element.value === text) return;

            element.focus({ preventScroll: true });
            element.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            await Lib.sleep(randomInRange(typingDelay.beforeType));

            element.select?.();

            let typed = '';
            for (const character of text) {
                dispatchKeyboardEvent(element, 'keydown', character);

                let inserted = false;
                try {
                    inserted = document.execCommand('insertText', false, character);
                } catch (error) {
                    inserted = false;
                }

                typed += character;
                if (!inserted) {
                    setNativeValue(element, typed);
                    try {
                        element.setSelectionRange(typed.length, typed.length);
                    } catch (error) {
                        // 部分 input type 不支援 selection range
                    }
                    element.dispatchEvent(new InputEvent('input', {
                        bubbles: true,
                        inputType: 'insertText',
                        data: character
                    }));
                }

                dispatchKeyboardEvent(element, 'keyup', character);
                await Lib.sleep(randomInRange(typingDelay.perCharacter));
            }

            element.dispatchEvent(new Event('change', { bubbles: true }));
            await Lib.sleep(randomInRange(typingDelay.afterType));
            element.blur();
            element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        }

        async function clickElement(element) {
            if (!element || element.disabled) return;

            element.scrollIntoView({ block: 'center' });
            await Lib.sleep(randomInRange(typingDelay.beforeClick));

            const rect = element.getBoundingClientRect();
            const x = rect.left + rect.width * (0.35 + Math.random() * 0.3);
            const y = rect.top + rect.height * (0.35 + Math.random() * 0.3);
            const mouseOptions = {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: x,
                clientY: y,
                screenX: window.screenX + x,
                screenY: window.screenY + y
            };
            const pointerOptions = { ...mouseOptions, pointerType: 'mouse', isPrimary: true };

            dispatchPointerEvent(element, 'pointerover', pointerOptions);
            dispatchMouseEvent(element, 'mouseover', mouseOptions);
            dispatchPointerEvent(element, 'pointerenter', { ...pointerOptions, bubbles: false });
            dispatchMouseEvent(element, 'mouseenter', { ...mouseOptions, bubbles: false });
            dispatchPointerEvent(element, 'pointermove', pointerOptions);
            dispatchMouseEvent(element, 'mousemove', mouseOptions);
            await Lib.sleep(randomInRange([30, 90]));

            dispatchPointerEvent(element, 'pointerdown', { ...pointerOptions, buttons: 1 });
            dispatchMouseEvent(element, 'mousedown', { ...mouseOptions, buttons: 1 });
            element.focus?.({ preventScroll: true });
            await Lib.sleep(randomInRange([40, 100]));

            dispatchPointerEvent(element, 'pointerup', { ...pointerOptions, buttons: 0 });
            dispatchMouseEvent(element, 'mouseup', { ...mouseOptions, buttons: 0 });
            element.click();
        }

        async function pressEnter(element) {
            await Lib.sleep(randomInRange(typingDelay.beforeSubmit));

            ['keydown', 'keypress', 'keyup'].forEach(type => {
                element.dispatchEvent(new KeyboardEvent(type, {
                    key: 'Enter',
                    code: 'Enter',
                    bubbles: true,
                    cancelable: true
                }));
            });

            const form = element.closest('form');
            if (!form) return;

            if (typeof form.requestSubmit === 'function') form.requestSubmit();
            else form.submit();
        }

        async function submit({ submitButton, passwordField }) {
            await Lib.sleep(randomInRange(typingDelay.beforeSubmit));
            if (submitButton) await clickElement(submitButton);
            else await pressEnter(passwordField);
        }

        return { typeText, click: clickElement, pressEnter, submit };
    })();

    /* ======================================================================
     * 提示 / 解密彈窗
     * ==================================================================== */

    const LoginPrompt = (() => {
        function maskPassword(password) {
            if (!password) return '';
            return password.slice(0, Math.min(3, password.length)) + '***';
        }

        async function copyToClipboard(text) {
            try {
                await navigator.clipboard.writeText(text);
            } catch (error) {
                const textarea = Lib.createElement(document.body, 'textarea');
                textarea.value = text;
                textarea.select();
                document.execCommand('copy');
                textarea.remove();
            }
        }

        function showCredentials({ account, password, onFillClick, allowFill, anchor }) {
            const { host, body, position } = createUI.popup({ suffix: `prompt-${Date.now()}`, title: '🔔 登入資訊提示', width: 280, anchor });

            const accountRow = Lib.createElement('div', { class: `${Namespace}-row` });
            accountRow.append(
                Lib.createElement('span', { text: `帳號：${account}` }),
                createUI.button('複製', { onClick: () => copyToClipboard(account) })
            );

            const passwordRow = Lib.createElement('div', { class: `${Namespace}-row` });
            passwordRow.append(
                Lib.createElement('span', { class: `${Namespace}-mask-value`, text: `密碼：${maskPassword(password)}` }),
                createUI.button('複製', { onClick: () => copyToClipboard(password) })
            );

            body.append(accountRow, passwordRow);

            if (allowFill) {
                const buttonRow = Lib.createElement('div', { class: `${Namespace}-btn-row` });
                buttonRow.appendChild(createUI.button('✍️ 自動填寫', {
                    variant: 'primary',
                    onClick: async () => {
                        try {
                            await onFillClick();
                            host.remove();
                        } catch (error) {
                            console.error('[AutoLogin] 自動填寫失敗:', error);
                        }
                    }
                }));
                body.appendChild(buttonRow);
            }

            position();
        }

        function showDecrypt(account, onDecrypted, errorText = '') {
            const { host, body } = createUI.popup({ suffix: `decrypt-${Date.now()}`, title: '🔐 需要金鑰解密', width: 300 });

            const errorHint = Lib.createElement('div', {
                class: `${Namespace}-hint`,
                style: `color: var(--${Namespace}-danger);${errorText ? '' : ' display: none;'}`,
                text: errorText
            });
            const keyField = createUI.textInput({ label: '請輸入解密金鑰', type: 'password' });
            let busy = false;
            const submit = async () => {
                if (busy) return;
                busy = true;
                try {
                    const credentials = await Crypto.decryptPair(account, keyField._input.value);
                    host.remove();
                    await onDecrypted(credentials.account, credentials.password);
                } catch (error) {
                    errorHint.textContent = '金鑰錯誤或已失效，請重新輸入';
                    errorHint.style.display = '';
                } finally {
                    busy = false;
                }
            };
            const decryptButton = createUI.button('解密', { variant: 'primary', onClick: submit });

            keyField._input.on('keydown', event => {
                if (event.key !== 'Enter' || event.isComposing) return;
                event.preventDefault();
                submit();
            });

            const buttonRow = Lib.createElement('div', { class: `${Namespace}-btn-row` });
            buttonRow.appendChild(decryptButton);
            body.append(errorHint, keyField, buttonRow);
            keyField._input.focus();
        }

        return { showCredentials, showDecrypt };
    })();

    /* ======================================================================
     * Monaco 腳本編輯器（同源 iframe 隔離）
     * ==================================================================== */

    const ScriptEditor = (() => {
        const MonacoCdn = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.58.0/min';
        const MonacoLoadTimeout = 15000;
        const MonacoFrameStyle = [
            'html,body{margin:0;height:100%;overflow:hidden;background:transparent}',
            'body>div{position:absolute;inset:0}'
        ].join('');

        function create(mount, { initialValue = '', dark = false, onChange, onSave } = {}) {
            const textarea = Lib.createElement('textarea', {
                class: `${Namespace}-script-textarea`,
                attr: { spellcheck: 'false' },
                placeholder: '（尚未撰寫腳本）'
            });
            textarea.value = initialValue || '';
            mount.appendChild(textarea);

            let disposed = false;
            let loadFailed = false;
            let frame = null;
            let frameWindow = null;
            let editor = null;
            let loadTimer = null;

            const readValue = () => editor ? editor.getValue() : textarea.value;

            function clearLoadTimer() {
                if (loadTimer === null) return;
                clearTimeout(loadTimer);
                loadTimer = null;
            }

            function destroyFrame() {
                clearLoadTimer();
                try { editor?.dispose(); } catch (error) { /* ignore */ }
                editor = null;
                frameWindow = null;
                try { frame?.remove(); } catch (error) { /* ignore */ }
                frame = null;
                mount.classList.remove(`${Namespace}-script-editor-ready`);
            }

            function failLoad(message, error) {
                if (disposed || editor) return;
                loadFailed = true;
                console.warn(message, error || '');
                destroyFrame();
            }

            function attachEditor(monaco, editorHost) {
                editor = monaco.editor.create(editorHost, {
                    value: textarea.value,
                    language: 'javascript',
                    theme: dark ? 'vs-dark' : 'vs',
                    minimap: { enabled: false },
                    automaticLayout: true,
                    fontSize: 16,
                    tabSize: 4,
                    wordWrap: 'on',
                    scrollBeyondLastLine: false,
                    fixedOverflowWidgets: true
                });
                editor.onDidChangeModelContent(() => onChange?.(editor.getValue()));
                editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => onSave?.(editor.getValue()));
                editor.focus();
                clearLoadTimer();
                mount.classList.add(`${Namespace}-script-editor-ready`);
            }

            function startRequire(editorHost) {
                if (disposed || loadFailed || editor) return;

                try {
                    frameWindow.require.config({ paths: { vs: `${MonacoCdn}/vs` } });
                    frameWindow.require(['vs/editor/editor.main'], () => {
                        if (disposed || loadFailed) return;
                        try {
                            attachEditor(frameWindow.monaco, editorHost);
                        } catch (error) {
                            failLoad('[AutoLogin] Monaco 編輯器初始化失敗，沿用純文字編輯器:', error);
                        }
                    }, error => failLoad('[AutoLogin] Monaco 載入失敗，沿用純文字編輯器:', error));
                } catch (error) {
                    failLoad('[AutoLogin] Monaco 載入失敗，沿用純文字編輯器:', error);
                }
            }

            function initFrame() {
                if (disposed) return;

                const doc = frame.contentDocument;
                frameWindow = frame.contentWindow;
                if (!doc?.body || !frameWindow) {
                    failLoad('[AutoLogin] Monaco iframe 初始化失敗，沿用純文字編輯器');
                    return;
                }

                doc.head.appendChild(Lib.createElement('style', { text: MonacoFrameStyle }));

                // Monaco 需要由 iframe 文件建立的節點，這裡把 Lib 建立的節點帶進 iframe realm
                const editorHost = doc.importNode(Lib.createElement('div'), true);
                doc.body.appendChild(editorHost);

                // script 直接 append，保留 Lib 綁定的 load / error 監聽器
                const loaderScript = Lib.createElement('script', {
                    attr: { src: `${MonacoCdn}/vs/loader.js` },
                    on: {
                        load: () => startRequire(editorHost),
                        error: () => failLoad('[AutoLogin] Monaco loader 載入失敗，沿用純文字編輯器')
                    }
                });
                doc.head.appendChild(loaderScript);

                loadTimer = setTimeout(
                    () => failLoad('[AutoLogin] Monaco 載入逾時，沿用純文字編輯器'),
                    MonacoLoadTimeout
                );
            }

            function bootMonaco() {
                frame = Lib.createElement('iframe', {
                    class: `${Namespace}-script-frame`,
                    attr: { title: 'JavaScript 編輯器' }
                });
                mount.appendChild(frame);

                if (frame.contentDocument?.body) initFrame();
                else frame.on('load', initFrame, { once: true });
            }

            textarea.on('input', () => onChange?.(textarea.value));
            textarea.on('keydown', event => {
                if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
                event.preventDefault();
                onSave?.(textarea.value);
            });

            bootMonaco();
            textarea.focus();

            return {
                getValue: readValue,
                setTheme(isDark) {
                    try { frameWindow?.monaco?.editor.setTheme(isDark ? 'vs-dark' : 'vs'); } catch (error) { /* ignore */ }
                },
                dispose() {
                    disposed = true;
                    textarea.remove();
                    destroyFrame();
                }
            };
        }

        return { create };
    })();

    /* ======================================================================
     * 登入流程
     * ==================================================================== */

    const LoginFlow = (() => {
        let inProgress = false;
        let observer = null;

        function runCustomScript(code, context) {
            const trimmed = code?.trim();
            if (!trimmed) return;

            const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor;
            try {
                const runner = new AsyncFunction(
                    'account', 'password', 'accountField', 'passwordField', 'submitButton', code
                );
                // 自訂腳本可能永遠 pending 或拋錯，讓它在背景執行，不阻塞登入流程
                runner(
                    context.account,
                    context.password,
                    context.accountField,
                    context.passwordField,
                    context.submitButton
                ).catch(error => {
                    console.error('[AutoLogin] 自訂腳本執行錯誤:', error);
                });
            } catch (error) {
                console.error('[AutoLogin] 自訂腳本編譯錯誤:', error);
            }
        }

        async function fillCredentials(fields, credentials, account, options = {}) {
            const { autoSubmit = true, runScript = true } = options;

            await HumanInput.typeText(fields.accountField, credentials.account);
            await HumanInput.typeText(fields.passwordField, credentials.password);

            if (autoSubmit && account.mode === 'autofill' && account.autoLoginAfterFill) {
                await HumanInput.submit(fields);
            }

            if (!runScript) return;

            runCustomScript(account.customLoginScript, {
                account: credentials.account,
                password: credentials.password,
                accountField: fields.accountField,
                passwordField: fields.passwordField,
                submitButton: fields.submitButton
            });
        }

        function resolveFields(fields) {
            if (fields?.accountField?.isConnected && fields?.passwordField?.isConnected) return fields;
            return LoginFields.find() || fields;
        }

        function presentCredentials(account, fields, credentials, options = {}) {
            const liveFields = resolveFields(fields);

            if (account.mode === 'autofill') {
                return fillCredentials(liveFields, credentials, account, options);
            }

            LoginPrompt.showCredentials({
                account: credentials.account,
                password: credentials.password,
                allowFill: true,
                anchor: liveFields?.passwordField || null,
                onFillClick: () => fillCredentials(resolveFields(liveFields), credentials, account)
            });
            return Promise.resolve();
        }

        async function handleDecryptedCredentials(account, fields, accountText, passwordText, options) {
            try {
                await presentCredentials(account, fields, { account: accountText, password: passwordText }, options);
            } catch (error) {
                console.error('[AutoLogin] 使用解密後的帳密登入失敗:', error);
            }
        }

        async function attempt(options = {}) {
            if (inProgress) return;

            const account = Account.get();
            if (!account) return;

            const fields = LoginFields.find();
            if (!fields?.accountField || !fields?.passwordField) return;

            inProgress = true;
            stop();

            try {
                if (!account.encryptedMode) {
                    const passphrase = await Crypto.getDefaultPassphrase(Lib.$domain);
                    const credentials = await Crypto.decryptPair(account, passphrase);
                    await presentCredentials(account, fields, credentials, options);
                    return;
                }

                if (account.saveKey && account.key) {
                    try {
                        const credentials = await Crypto.decryptPair(account, account.key);
                        await presentCredentials(account, fields, credentials, options);
                        return;
                    } catch (error) {
                        console.warn('[AutoLogin] 保存金鑰失效，改為手動輸入金鑰');
                    }
                }

                LoginPrompt.showDecrypt(account, (accountText, passwordText) => {
                    return handleDecryptedCredentials(account, fields, accountText, passwordText, options);
                }, account.saveKey && account.key ? '保存金鑰已失效，請重新輸入金鑰' : '');
            } catch (error) {
                console.error('[AutoLogin] 登入嘗試失敗:', error);
            } finally {
                inProgress = false;
            }
        }

        function start() {
            if (observer) return;

            Lib.observer(document.body, () => attempt(), {
                throttle: 1000,
                attributes: false
            }, ({ ob }) => {
                observer = ob;
            });
        }

        function stop() {
            observer?.disconnect();
            observer = null;
        }

        function restart() {
            if (!Account.get() || inProgress) return;
            start();
            attempt();
        }

        function afterSave() {
            const account = Account.get();
            if (!account || inProgress) return;

            // 保存後不主動提示、不自動送出，也不執行自訂腳本；下次載入頁面再依設定運作
            stop();
            if (account.mode !== 'autofill') return;
            if (account.encryptedMode && (!account.saveKey || !account.key)) return;

            attempt({ autoSubmit: false, runScript: false });
        }

        return { start, stop, restart, afterSave };
    })();

    /* ======================================================================
     * 帳號管理面板
     * ==================================================================== */

    function createAccountPanel() {
        let state = null;
        let opening = false;

        function bindPointerGesture(element, { onStart, onMove, onEnd, capture = true } = {}) {
            let active = false;

            element.on('pointerdown', event => {
                if (onStart?.(event) === false) return;
                active = true;
                if (capture) element.setPointerCapture(event.pointerId);
            });

            element.on('pointermove', event => {
                if (active) onMove?.(event);
            });

            ['pointerup', 'pointercancel'].forEach(type => {
                element.on(type, event => {
                    if (!active) return;
                    active = false;
                    onEnd?.(event);
                });
            });
        }

        function makeDraggable(panelElement, handleElement, onDragEnd) {
            let startX = 0;
            let startY = 0;
            let startLeft = 0;
            let startTop = 0;

            bindPointerGesture(handleElement, {
                onStart(event) {
                    if (event.target.closest(`.${Namespace}-close-btn`)) return false;

                    const rect = panelElement.getBoundingClientRect();
                    startX = event.clientX;
                    startY = event.clientY;
                    startLeft = rect.left;
                    startTop = rect.top;

                    panelElement.style.transform = 'none';
                    panelElement.style.left = `${startLeft}px`;
                    panelElement.style.top = `${startTop}px`;
                    return true;
                },
                onMove(event) {
                    const nextLeft = startLeft + event.clientX - startX;
                    const nextTop = startTop + event.clientY - startY;
                    const maxLeft = window.innerWidth - 40;
                    const maxTop = window.innerHeight - 40;

                    panelElement.style.left = `${Math.min(Math.max(nextLeft, -panelElement.offsetWidth + 60), maxLeft)}px`;
                    panelElement.style.top = `${Math.min(Math.max(nextTop, 0), maxTop)}px`;
                },
                onEnd() {
                    const left = parseFloat(panelElement.style.left);
                    const top = parseFloat(panelElement.style.top);
                    onDragEnd?.({
                        left: Number.isFinite(left) ? left : null,
                        top: Number.isFinite(top) ? top : null
                    });
                }
            });
        }

        function makeResizable(panelElement, handleElement, onResizeEnd) {
            let startX = 0;
            let startY = 0;
            let startWidth = 0;
            let startHeight = 0;

            bindPointerGesture(handleElement, {
                onStart(event) {
                    const rect = panelElement.getBoundingClientRect();
                    startX = event.clientX;
                    startY = event.clientY;
                    startWidth = rect.width;
                    startHeight = rect.height;
                    event.stopPropagation();
                    return true;
                },
                onMove(event) {
                    const nextWidth = Math.max(360, startWidth + event.clientX - startX);
                    const nextHeight = Math.max(220, startHeight + event.clientY - startY);
                    panelElement.style.setProperty(`--${Namespace}-panel-w`, `${nextWidth}px`);
                    panelElement.style.maxHeight = `${nextHeight}px`;
                },
                onEnd() {
                    onResizeEnd?.({ width: panelElement.offsetWidth, height: panelElement.offsetHeight });
                }
            });
        }

        async function loadAccount() {
            return (await Account.read())
                || { ...Account.template(), url: Account.currentUrl(), _locked: false };
        }

        async function open() {
            if (state) {
                state.panelElement.style.display = 'flex';
                return;
            }
            if (opening) return;

            opening = true;
            try {
                let panelElement = null;
                const { host, shadow, handle } = createUI.frame({
                    suffix: 'panel',
                    title: '🔐 帳號管理面板',
                    onClose: () => { if (panelElement) panelElement.style.display = 'none'; }
                });
                const styleConfig = Appearance.load();
                const current = await loadAccount();
                const homeRefs = {
                    container: null,
                    accountInput: null,
                    passwordInput: null,
                    keyInput: null,
                    keyWrap: null
                };

                let advancedEditorHandle = null;
                let showAdvancedEditor = null;
                let refreshSettingsStatus = null;
                let syncSettingsUI = null;

                function readPlainCredentials() {
                    return {
                        account: (homeRefs.accountInput?.value ?? '').trim(),
                        password: homeRefs.passwordInput?.value ?? ''
                    };
                }

                function applyBehaviorSettings() {
                    Account.updateConfig({
                        mode: current.mode,
                        autoLoginAfterFill: current.autoLoginAfterFill
                    });
                    refreshSettingsStatus?.();
                }

                async function persistAccount() {
                    const { account, password } = readPlainCredentials();
                    if (!account || !password) {
                        alert('請先輸入帳號與密碼再保存');
                        return;
                    }

                    const keyInput = (homeRefs.keyInput?.value || '').trim();
                    const encryptedMode = Boolean(keyInput);
                    const saveKey = encryptedMode && current.saveKey;

                    const data = {
                        url: current.url || Account.currentUrl(),
                        encryptedMode,
                        saveKey,
                        key: keyInput || null,
                        mode: current.mode,
                        autoLoginAfterFill: current.autoLoginAfterFill,
                        customLoginScript: current.customLoginScript
                    };

                    try {
                        await Account.write(data, account, password);
                    } catch (error) {
                        console.error('[AutoLogin] 加密帳號資料失敗:', error);
                        alert('加密失敗，此頁面可能不支援 Web Crypto（需 HTTPS）');
                        return;
                    }

                    Object.assign(current, data, { account, password, _locked: false });
                    syncSettingsUI?.();
                    renderHome(homeRefs.container);
                    LoginFlow.afterSave();

                    alert('已保存此帳號設定');
                }

                function saveCustomScript(script) {
                    current.customLoginScript = script;
                    if (Account.updateConfig({ customLoginScript: script })) {
                        alert('已保存腳本');
                        return;
                    }

                    alert('尚未保存帳號，腳本會在主頁保存帳號時一併寫入');
                }

                function renderKeySection() {
                    const keyWrap = homeRefs.keyWrap;
                    if (!keyWrap) return;

                    keyWrap.innerHTML = '';
                    homeRefs.keyInput = null;
                    if (!current.encryptedMode) return;

                    const keyField = createUI.textInput({
                        label: '自訂加密金鑰',
                        type: 'password',
                        placeholder: '輸入金鑰以加密 / 解密'
                    });
                    keyField._input.value = current.key || '';
                    homeRefs.keyInput = keyField._input;
                    keyWrap.appendChild(keyField);

                    if (!current._locked) return;

                    const decryptButton = createUI.button('解密', {
                        onClick: async () => {
                            const decrypted = await Account.read(keyField._input.value);
                            if (!decrypted || decrypted._locked) {
                                alert('金鑰錯誤或已失效，請重新輸入');
                                return;
                            }

                            homeRefs.accountInput.value = decrypted.account;
                            homeRefs.passwordInput.value = decrypted.password;
                            current.account = decrypted.account;
                            current.password = decrypted.password;
                            current._locked = false;
                            decryptButton.remove();
                            alert('解密成功，已帶入表單');
                        }
                    });
                    keyWrap.appendChild(decryptButton);
                }

                function deleteCurrentAccount() {
                    if (!confirm('確定要刪除這組帳號設定？')) return;

                    Account.remove();
                    LoginFlow.stop();
                    advancedEditorHandle?.dispose();
                    advancedEditorHandle = null;
                    host.remove();
                    state = null;
                    alert('已刪除');
                }

                /* ---------------- 主頁 ---------------- */
                function renderHome(container) {
                    container.innerHTML = '';
                    homeRefs.container = container;

                    container.appendChild(Lib.createElement('div', {
                        class: `${Namespace}-hint`,
                        text: `目前網址：${location.hostname}${location.pathname}`
                    }));

                    const accountField = createUI.textInput({
                        label: '帳號',
                        value: current.account || '',
                        placeholder: current._locked ? '🔒 已加密' : '',
                        onInput: value => current.account = value
                    });
                    homeRefs.accountInput = accountField._input;

                    let passwordVisible = false;
                    const passwordField = createUI.textInput({
                        label: '密碼',
                        type: 'password',
                        value: current.password || '',
                        placeholder: current._locked ? '🔒 已加密' : '',
                        onInput: value => current.password = value,
                        iconBtn: {
                            text: '👁',
                            title: '顯示 / 隱藏密碼',
                            onClick: (button, input) => {
                                passwordVisible = !passwordVisible;
                                input.type = passwordVisible ? 'text' : 'password';
                            }
                        }
                    });
                    homeRefs.passwordInput = passwordField._input;

                    const keyWrap = Lib.createElement('div');
                    homeRefs.keyWrap = keyWrap;

                    container.append(accountField, passwordField);
                    if (current._locked) {
                        container.appendChild(Lib.createElement('div', {
                            class: `${Namespace}-hint`,
                            text: current.encryptedMode
                                ? '此帳號已加密，請輸入金鑰後按「解密」；或直接輸入新的帳號密碼重新保存。'
                                : '無法解密此帳號資料；請直接輸入新的帳號密碼重新保存。'
                        }));
                    }
                    container.appendChild(keyWrap);
                    renderKeySection();

                    const buttonRow = Lib.createElement('div', { class: `${Namespace}-btn-row` });
                    buttonRow.appendChild(createUI.button('💾 保存', { variant: 'primary', onClick: persistAccount }));
                    if (Account.getStored()) {
                        buttonRow.appendChild(createUI.button('刪除', { variant: 'danger', onClick: deleteCurrentAccount }));
                    }
                    container.appendChild(buttonRow);
                }

                /* ---------------- 功能設置 ---------------- */
                function renderSettings(container) {
                    container.innerHTML = '';

                    const statusHint = Lib.createElement('div', { class: `${Namespace}-hint` });
                    refreshSettingsStatus = () => {
                        statusHint.textContent = Account.getStored()
                            ? '設定修改後會立即套用'
                            : '尚未保存帳號，以下設定會在保存帳號時一併寫入';
                    };
                    refreshSettingsStatus();
                    container.appendChild(statusHint);

                    const modeGroup = createUI.radioGroup({
                        name: `${Namespace}-mode`,
                        options: [['autofill', '自動填入'], ['autoprompt', '自動提示']],
                        value: current.mode,
                        onChange: value => {
                            current.mode = value;
                            refreshAutoLoginState();
                            applyBehaviorSettings();
                        }
                    });

                    const modeField = createUI.field({
                        label: '偵測到登入欄位時的行為（二選一）',
                        control: modeGroup
                    });
                    container.appendChild(modeField);

                    const autoLoginSwitch = createUI.switch({
                        checked: current.autoLoginAfterFill,
                        onChange: value => {
                            current.autoLoginAfterFill = value;
                            applyBehaviorSettings();
                        }
                    });
                    const autoLoginRow = createUI.row({
                        label: '填入後自動點擊登入',
                        desc: '僅在「自動填入」模式下生效',
                        control: autoLoginSwitch
                    });
                    container.appendChild(autoLoginRow);

                    const saveKeySwitch = createUI.switch({
                        checked: current.saveKey,
                        onChange: value => current.saveKey = value
                    });
                    const saveKeyRow = createUI.row({
                        label: '保存金鑰於此網站',
                        desc: '保存後可自動解密並自動填入 / 登入；不保存則每次需手動輸入金鑰',
                        control: saveKeySwitch
                    });

                    function refreshAutoLoginState() {
                        const disabled = current.mode !== 'autofill';
                        autoLoginSwitch._input.disabled = disabled;
                        autoLoginRow.style.opacity = disabled ? '.5' : '1';
                    }

                    function refreshSaveKeyRow() {
                        saveKeyRow.style.display = current.encryptedMode ? 'flex' : 'none';
                    }

                    const encryptionSwitch = createUI.switch({
                        checked: current.encryptedMode,
                        onChange: value => {
                            current.encryptedMode = value;
                            if (!value) {
                                current.saveKey = false;
                                saveKeySwitch._input.checked = false;
                            }
                            refreshAutoLoginState();
                            refreshSaveKeyRow();
                            renderKeySection();
                        }
                    });

                    syncSettingsUI = () => {
                        modeGroup._setValue(current.mode);
                        autoLoginSwitch._input.checked = current.autoLoginAfterFill;
                        encryptionSwitch._input.checked = current.encryptedMode;
                        saveKeySwitch._input.checked = current.saveKey;
                        refreshAutoLoginState();
                        refreshSaveKeyRow();
                    };

                    container.appendChild(Lib.createElement('hr', {
                        style: `border-color: var(--${Namespace}-border); opacity: .4; margin: 14px 0;`
                    }));
                    container.appendChild(Lib.createElement('div', {
                        class: `${Namespace}-hint`,
                        text: '加密與金鑰設定需按主頁「保存」才會套用'
                    }));
                    container.appendChild(createUI.row({
                        label: '啟用自訂加密金鑰',
                        desc: '未保存金鑰時，每次載入都會先詢問金鑰',
                        control: encryptionSwitch
                    }));
                    container.appendChild(saveKeyRow);

                    refreshAutoLoginState();
                    refreshSaveKeyRow();
                }

                /* ---------------- 自訂腳本 ---------------- */
                function renderAdvanced(container) {
                    container.innerHTML = '';

                    container.appendChild(Lib.createElement('div', {
                        class: `${Namespace}-hint`,
                        text: '腳本會在自動填入（含自動點擊登入）之後執行，用來處理額外的機器人驗證或登入提問\n內容以 async function 執行'
                    }));

                    const editorMount = Lib.createElement('div', { class: `${Namespace}-script-editor` });
                    container.appendChild(editorMount);

                    const buttonRow = Lib.createElement('div', { class: `${Namespace}-btn-row` });
                    buttonRow.appendChild(createUI.button('💾 保存腳本', {
                        variant: 'primary',
                        onClick: () => saveCustomScript(current.customLoginScript)
                    }));
                    container.appendChild(buttonRow);

                    showAdvancedEditor = () => {
                        if (advancedEditorHandle) return;
                        advancedEditorHandle = ScriptEditor.create(editorMount, {
                            initialValue: current.customLoginScript,
                            dark: styleConfig.theme.mode === 'dark',
                            onChange: value => current.customLoginScript = value,
                            onSave: value => saveCustomScript(value)
                        });
                    };
                }

                /* ---------------- 菜單設置 ---------------- */
                function renderMenu(container) {
                    container.innerHTML = '';

                    const themeGroup = createUI.radioGroup({
                        name: `${Namespace}-theme-mode`,
                        options: [['default', '預設主題'], ['custom', '自訂主題']],
                        value: styleConfig.theme.mode === 'custom' ? 'custom' : 'default',
                        onChange: value => {
                            styleConfig.theme.mode = value === 'custom' ? 'custom' : 'light';
                            Appearance.saveTheme(styleConfig.theme);
                            Appearance.apply(host, styleConfig.theme);
                            advancedEditorHandle?.setTheme(styleConfig.theme.mode === 'dark');
                            renderMenu(container);
                        }
                    });

                    const themeField = createUI.field({
                        label: '主題模式',
                        control: themeGroup
                    });
                    container.appendChild(themeField);

                    if (styleConfig.theme.mode !== 'custom') {
                        const darkSwitch = createUI.switch({
                            checked: styleConfig.theme.mode === 'dark',
                            onChange: value => {
                                styleConfig.theme.mode = value ? 'dark' : 'light';
                                Appearance.saveTheme(styleConfig.theme);
                                Appearance.apply(host, styleConfig.theme);
                                advancedEditorHandle?.setTheme(value);
                            }
                        });
                        container.appendChild(createUI.row({ label: '暗黑模式', control: darkSwitch }));
                        return;
                    }

                    [
                        ['bg', '背景色', '#ffffff'],
                        ['bg-2', '次要背景', '#f4f5f7'],
                        ['fg', '文字色', '#1f2328'],
                        ['accent', '強調色', '#3b82f6'],
                        ['border', '邊框色', '#e2e4e8']
                    ].forEach(([key, label, fallback]) => {
                        const input = Lib.createElement('input', {
                            type: 'color',
                            value: styleConfig.theme.vars[key] || fallback,
                            style: 'width: 44px; height: 30px; border: none; background: none; cursor: pointer;',
                            on: {
                                input: event => {
                                    styleConfig.theme.vars[key] = event.currentTarget.value;
                                    Appearance.saveTheme(styleConfig.theme);
                                    Appearance.apply(host, styleConfig.theme);
                                }
                            }
                        });
                        container.appendChild(createUI.row({ label, control: input }));
                    });
                }

                const tabs = createUI.tabs([
                    { key: 'home', label: '主頁', render: renderHome },
                    { key: 'settings', label: '功能設置', render: renderSettings, onShow: () => { syncSettingsUI?.(); refreshSettingsStatus?.(); } },
                    { key: 'advanced', label: '自訂腳本', render: renderAdvanced, onShow: () => showAdvancedEditor?.() },
                    { key: 'menu', label: '菜單設置', render: renderMenu }
                ]);

                const resizeHandle = Lib.createElement('div', {
                    class: `${Namespace}-resize-handle`,
                    html: '<svg viewBox="0 0 16 16"><path d="M16 16H10L16 10Z" fill="currentColor"/><path d="M16 8L8 16" stroke="currentColor" stroke-width="1.2"/></svg>'
                });

                panelElement = Lib.createElement('div', { class: `${Namespace}-panel` });
                panelElement.append(handle, tabs, resizeHandle);

                if (styleConfig.panel.w) {
                    panelElement.style.setProperty(`--${Namespace}-panel-w`, `${styleConfig.panel.w}px`);
                }
                if (styleConfig.panel.h) {
                    panelElement.style.maxHeight = `${styleConfig.panel.h}px`;
                }
                if (styleConfig.panel.x !== null) {
                    panelElement.style.left = `${styleConfig.panel.x}px`;
                    panelElement.style.transform = 'none';
                }
                if (styleConfig.panel.y !== null) {
                    panelElement.style.top = `${styleConfig.panel.y}px`;
                }

                Appearance.apply(host, styleConfig.theme);
                shadow.appendChild(panelElement);

                makeDraggable(panelElement, handle, ({ left, top }) => {
                    styleConfig.panel = { ...styleConfig.panel, x: left, y: top };
                    Appearance.savePosition(left, top);
                });
                makeResizable(panelElement, resizeHandle, ({ width, height }) => {
                    styleConfig.panel = { ...styleConfig.panel, w: width, h: height };
                    Appearance.saveSize(width, height);
                });

                state = { host, panelElement };
            } catch (error) {
                console.error('[AutoLogin] 建立帳號管理面板失敗:', error);
            } finally {
                opening = false;
            }
        }

        return { open };
    }

    const AccountPanel = createAccountPanel();

    /* ======================================================================
     * 啟動
     * ==================================================================== */

    async function bootstrap() {
        await Store.init();

        Lib.regMenu({
            '🔐 開啟帳號管理面板': () => AccountPanel.open()
        }, { name: 'AutoLogin' });

        LoginFlow.restart();
    }

    bootstrap().catch(error => console.error('[AutoLogin] 啟動失敗:', error));

})();