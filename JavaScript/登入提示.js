// ==UserScript==
// @name        自動登入器
// @name:zh-TW  自動登入器
// @name:zh-CN  自動登入器
// @name:en     自動登入器
// @version      0.0.1-Alpha
// @author       Canaan HS
// @description        自動登入器
// @description:zh-TW  自動登入器
// @description:zh-CN  自動登入器
// @description:en     自動登入器

// @match        *://*/*

// @noframes
// @license      MPL-2.0
// @namespace    https://greasyfork.org/users/989635
// @supportURL   https://github.com/Canaan-HS/MonkeyScript/issues
// @icon         https://cdn-icons-png.flaticon.com/512/7960/7960597.png

// @require      https://update.greasyfork.org/scripts/487608/1983254/SyntaxLite_min.js

// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand

// @run-at       document-end
// ==/UserScript==

(() => {
    const Namespace = 'chs';

    /* ======================================================================
     * 儲存
     * ==================================================================== */

    const KeyVault = {
        storageKey() {
            return `${Lib.$domain}-key`;
        },
        get() {
            return Lib.getV(this.storageKey(), null) || null;
        },
        set(passphrase) {
            Lib.setV(this.storageKey(), passphrase);
        },
        remove() {
            Lib.delV(this.storageKey());
        }
    };

    // 一個網域只保存一組帳號，儲存鍵直接使用 hostname
    const Account = {
        template() {
            return {
                url: '', // 儲存時所在頁面的 origin + pathname，用來判斷此帳號的適用範圍
                account: '',
                password: '',
                encryptedMode: false,
                saveKey: false,
                encMeta: null, // { accSalt, accIv, pwSalt, pwIv } base64
                mode: 'autofill', // 'autofill' | 'autoprompt'
                autoLoginAfterFill: false,
                customLoginScript: ''
            };
        },
        currentUrl() {
            const url = new URL(Lib.$url);
            return (url.origin + url.pathname).toLowerCase();
        },
        getStored() {
            const data = Lib.getV(Lib.$domain, null);
            return data?.url ? data : null;
        },
        get() {
            const data = Account.getStored();
            if (!data) return null;

            return Account.currentUrl().startsWith(data.url) ? data : null;
        },
        save(data) {
            Lib.setV(Lib.$domain, data);
        },
        updateConfig(patch) {
            const stored = Account.getStored();
            if (!stored) return false;

            Account.save({ ...stored, ...patch });
            return true;
        },
        remove() {
            Lib.delV(Lib.$domain);
            KeyVault.remove();
        }
    };

    /* ======================================================================
     * 樣式 / 面板幾何
     * ==================================================================== */

    const Appearance = (() => {
        const StorageKey = `${Namespace}-style`;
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
            const stored = Lib.getV(StorageKey, {}) || {};
            const next = { ...stored };
            mutator(next);

            if (next.panel) {
                const cleanedPanel = cleanPanel(next.panel);
                if (Object.keys(cleanedPanel).length) next.panel = cleanedPanel;
                else delete next.panel;
            }

            Lib.setV(StorageKey, next);
        }

        function load() {
            const stored = Lib.getV(StorageKey, null) || {};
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
            const input = Lib.createElement('input', { type: 'checkbox' });
            input.checked = checked;
            if (onChange) input.addEventListener('change', () => onChange(input.checked));

            const label = Lib.createElement('label', { class: `${Namespace}-switch` });
            label.append(input, Lib.createElement('span', { class: `${Namespace}-slider` }));
            label._input = input;
            return label;
        },
        row({ label, desc, control }) {
            const left = Lib.createElement('div');
            left.appendChild(Lib.createElement('div', { class: `${Namespace}-row-label`, text: label }));
            if (desc) left.appendChild(Lib.createElement('div', { class: `${Namespace}-row-desc`, text: desc }));

            const row = Lib.createElement('div', { class: `${Namespace}-row` });
            row.append(left, control);
            return row;
        },
        textInput({ label, type = 'text', value = '', placeholder = '', onInput, iconBtn } = {}) {
            const input = Lib.createElement('input', { class: `${Namespace}-input`, type, placeholder });
            input.value = value;
            if (onInput) input.addEventListener('input', () => onInput(input.value));

            const wrap = Lib.createElement('div', { class: `${Namespace}-input-wrap` });
            wrap.appendChild(input);

            if (iconBtn) {
                const button = Lib.createElement('button', {
                    class: `${Namespace}-icon-btn`,
                    type: 'button',
                    title: iconBtn.title || '',
                    text: iconBtn.text || '👁'
                });
                button.addEventListener('click', () => iconBtn.onClick(button, input));
                wrap.appendChild(button);
                input.style.paddingRight = '32px';
            }

            const field = Lib.createElement('div', { class: `${Namespace}-field` });
            if (label) field.appendChild(Lib.createElement('label', { class: `${Namespace}-label`, text: label }));
            field.appendChild(wrap);
            field._input = input;
            return field;
        },
        textArea({ label, value = '', placeholder = '', onInput } = {}) {
            const textarea = Lib.createElement('textarea', { class: `${Namespace}-textarea`, placeholder });
            textarea.value = value;
            if (onInput) textarea.addEventListener('input', () => onInput(textarea.value));

            const field = Lib.createElement('div', { class: `${Namespace}-field` });
            if (label) field.appendChild(Lib.createElement('label', { class: `${Namespace}-label`, text: label }));
            field.appendChild(textarea);
            field._input = textarea;
            return field;
        },
        button(label, { variant = '', onClick } = {}) {
            const button = Lib.createElement('button', {
                class: `${Namespace}-btn ${variant}`.trim(),
                type: 'button',
                text: label
            });
            if (onClick) button.addEventListener('click', onClick);
            return button;
        },
        tabs(tabDefinitions) {
            const tabBar = Lib.createElement('div', { class: `${Namespace}-tabs` });
            const tabBody = Lib.createElement('div');
            const tabPanels = {};

            tabDefinitions.forEach((definition, index) => {
                const activeClass = index === 0 ? ' active' : '';
                const button = Lib.createElement('button', {
                    class: `${Namespace}-tab-btn${activeClass}`,
                    type: 'button',
                    text: definition.label
                });
                const panel = Lib.createElement('div', { class: `${Namespace}-tab-panel${activeClass}` });
                definition.render(panel);

                tabPanels[definition.key] = { button, panel };
                button.addEventListener('click', () => {
                    Object.values(tabPanels).forEach(item => {
                        item.button.classList.remove('active');
                        item.panel.classList.remove('active');
                    });
                    button.classList.add('active');
                    panel.classList.add('active');
                    definition.onShow?.();
                });

                tabBar.appendChild(button);
                tabBody.appendChild(panel);
            });

            const container = Lib.createElement('div');
            container.append(tabBar, tabBody);
            return container;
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
        function bufToB64(buf) {
            const bytes = new Uint8Array(buf);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            return btoa(bin);
        };
        function b64ToBuf(b64) {
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return bytes.buffer;
        };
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
                salt: bufToB64(salt.buffer),
                iv: bufToB64(iv.buffer)
            };
        };
        async function decrypt(cipherB64, passphrase, saltB64, ivB64) {
            const salt = new Uint8Array(b64ToBuf(saltB64));
            const iv = new Uint8Array(b64ToBuf(ivB64));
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
            const lightField = [...document.querySelectorAll(passwordInputSelector)].find(isVisible);
            if (lightField) return lightField;

            for (const root of openShadowRoots()) {
                const shadowField = [...root.querySelectorAll(passwordInputSelector)].find(isVisible);
                if (shadowField) return shadowField;
            }

            return null;
        }

        function findSubmitButton(searchScope) {
            const explicit = searchScope.querySelector("button[type='submit'], input[type='submit']");
            if (isVisible(explicit)) return explicit;

            return [...searchScope.querySelectorAll("button, [role='button'], input[type='button']")]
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

            const highConfidenceField = [...searchScope.querySelectorAll("input[autocomplete='username'], input[autocomplete='email']")]
                .find(input => input !== passwordField && isVisible(input));
            if (highConfidenceField) {
                return { accountField: highConfidenceField, passwordField, submitButton };
            }

            const passwordRect = passwordField.getBoundingClientRect();
            const candidates = [...searchScope.querySelectorAll(accountInputSelector)]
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

        function createPopup(suffix, title, width) {
            const { host, shadow } = createUI.shadowHost(`${suffix}-${Date.now()}`);
            Appearance.apply(host, Appearance.load().theme);

            const closeButton = Lib.createElement('button', {
                class: `${Namespace}-close-btn`,
                type: 'button',
                text: '✕'
            });
            closeButton.addEventListener('click', () => host.remove());

            const handle = Lib.createElement('div', { class: `${Namespace}-handle` });
            handle.append(
                Lib.createElement('span', { class: `${Namespace}-title`, text: title }),
                closeButton
            );

            const body = Lib.createElement('div', { style: 'padding: 14px;' });
            const box = Lib.createElement('div', {
                class: `${Namespace}-panel`,
                style: `position: fixed; top: 16px; right: 16px; left: auto; transform: none; width: ${width}px;`
            });
            box.append(handle, body);
            shadow.appendChild(box);

            return { host, body };
        }

        function showCredentials({ account, password, onFillClick, allowFill }) {
            const { host, body } = createPopup('prompt', '🔔 登入資訊提示', 280);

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
        }

        function showDecrypt(account, onDecrypted) {
            const { host, body } = createPopup('decrypt', '🔐 需要金鑰解密', 300);

            const keyField = createUI.textInput({ label: '請輸入解密金鑰', type: 'password' });
            const decryptButton = createUI.button('🔓 解密', {
                variant: 'primary',
                onClick: async () => {
                    try {
                        const credentials = await Crypto.decryptPair(account, keyField._input.value);
                        host.remove();
                        await onDecrypted(credentials.account, credentials.password);
                    } catch (error) {
                        alert('解密失敗，金鑰錯誤');
                    }
                }
            });

            const buttonRow = Lib.createElement('div', { class: `${Namespace}-btn-row` });
            buttonRow.appendChild(decryptButton);
            body.append(keyField, buttonRow);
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
                else frame.addEventListener('load', initFrame, { once: true });
            }

            textarea.addEventListener('input', () => onChange?.(textarea.value));
            textarea.addEventListener('keydown', event => {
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

        function presentCredentials(account, fields, credentials, options = {}) {
            if (account.mode === 'autofill') {
                return fillCredentials(fields, credentials, account, options);
            }

            LoginPrompt.showCredentials({
                account: credentials.account,
                password: credentials.password,
                allowFill: true,
                onFillClick: () => fillCredentials(fields, credentials, account)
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

                if (account.saveKey) {
                    const savedKey = KeyVault.get();
                    if (savedKey) {
                        try {
                            const credentials = await Crypto.decryptPair(account, savedKey);
                            await presentCredentials(account, fields, credentials, options);
                            return;
                        } catch (error) {
                            console.warn('[AutoLogin] 保存金鑰失效，改為手動輸入金鑰');
                        }
                    }
                }

                LoginPrompt.showDecrypt(account, (accountText, passwordText) => {
                    return handleDecryptedCredentials(account, fields, accountText, passwordText, options);
                });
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
            if (account.encryptedMode && (!account.saveKey || !KeyVault.get())) return;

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

        function makeDraggable(panelElement, handleElement, onDragEnd) {
            let dragging = false;
            let startX = 0;
            let startY = 0;
            let startLeft = 0;
            let startTop = 0;

            handleElement.addEventListener('pointerdown', event => {
                if (event.target.closest(`.${Namespace}-close-btn`)) return;

                const rect = panelElement.getBoundingClientRect();
                dragging = true;
                startX = event.clientX;
                startY = event.clientY;
                startLeft = rect.left;
                startTop = rect.top;

                panelElement.style.transform = 'none';
                panelElement.style.left = `${startLeft}px`;
                panelElement.style.top = `${startTop}px`;
                handleElement.setPointerCapture(event.pointerId);
            });

            handleElement.addEventListener('pointermove', event => {
                if (!dragging) return;

                const nextLeft = startLeft + event.clientX - startX;
                const nextTop = startTop + event.clientY - startY;
                const maxLeft = window.innerWidth - 40;
                const maxTop = window.innerHeight - 40;

                panelElement.style.left = `${Math.min(Math.max(nextLeft, -panelElement.offsetWidth + 60), maxLeft)}px`;
                panelElement.style.top = `${Math.min(Math.max(nextTop, 0), maxTop)}px`;
            });

            ['pointerup', 'pointercancel'].forEach(type => {
                handleElement.addEventListener(type, () => {
                    if (!dragging) return;
                    dragging = false;

                    const left = parseFloat(panelElement.style.left);
                    const top = parseFloat(panelElement.style.top);
                    onDragEnd?.({
                        left: Number.isFinite(left) ? left : null,
                        top: Number.isFinite(top) ? top : null
                    });
                });
            });
        }

        function makeResizable(panelElement, handleElement, onResizeEnd) {
            let resizing = false;
            let startX = 0;
            let startY = 0;
            let startWidth = 0;
            let startHeight = 0;

            handleElement.addEventListener('pointerdown', event => {
                const rect = panelElement.getBoundingClientRect();
                resizing = true;
                startX = event.clientX;
                startY = event.clientY;
                startWidth = rect.width;
                startHeight = rect.height;
                handleElement.setPointerCapture(event.pointerId);
                event.stopPropagation();
            });

            handleElement.addEventListener('pointermove', event => {
                if (!resizing) return;

                const nextWidth = Math.max(360, startWidth + event.clientX - startX);
                const nextHeight = Math.max(220, startHeight + event.clientY - startY);
                panelElement.style.setProperty(`--${Namespace}-panel-w`, `${nextWidth}px`);
                panelElement.style.maxHeight = `${nextHeight}px`;
            });

            ['pointerup', 'pointercancel'].forEach(type => {
                handleElement.addEventListener(type, () => {
                    if (!resizing) return;
                    resizing = false;
                    onResizeEnd?.({ width: panelElement.offsetWidth, height: panelElement.offsetHeight });
                });
            });
        }

        async function loadAccount() {
            const stored = Account.getStored();
            if (!stored) return { ...Account.template(), url: Account.currentUrl(), _locked: false };

            const current = { ...Account.template(), ...stored, _locked: false };
            try {
                const passphrase = stored.encryptedMode
                    ? (stored.saveKey ? KeyVault.get() : null)
                    : await Crypto.getDefaultPassphrase(Lib.$domain);

                if (!passphrase) {
                    current.account = '';
                    current.password = '';
                    current._locked = true;
                    return current;
                }

                const credentials = await Crypto.decryptPair(stored, passphrase);
                current.account = credentials.account;
                current.password = credentials.password;
            } catch (error) {
                console.warn('[AutoLogin] 無法自動解密帳號資料:', error);
                current.account = '';
                current.password = '';
                current._locked = true;
            }

            return current;
        }

        async function open() {
            if (state) {
                state.panelElement.style.display = 'flex';
                return;
            }
            if (opening) return;

            opening = true;
            try {
                const { host, shadow } = createUI.shadowHost('panel');
                const styleConfig = Appearance.load();
                const current = await loadAccount();
                let encryptedSource = Account.getStored();
                const homeRefs = {
                    container: null,
                    accountInput: null,
                    passwordInput: null,
                    keyInput: null,
                    keyWrap: null
                };

                let panelElement = null;
                let advancedEditorHandle = null;
                let showAdvancedEditor = null;
                let refreshSettingsStatus = null;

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

                    let passphrase = '';
                    if (current.encryptedMode) {
                        passphrase = homeRefs.keyInput?.value || '';
                        if (!passphrase) {
                            alert('已啟用自訂加密金鑰，請先輸入金鑰');
                            return;
                        }
                    }

                    let encryptedResult;
                    try {
                        if (!passphrase) passphrase = await Crypto.getDefaultPassphrase(Lib.$domain);
                        encryptedResult = await Crypto.encryptPair(account, password, passphrase);
                    } catch (error) {
                        console.error('[AutoLogin] 加密帳號資料失敗:', error);
                        alert('加密失敗，此頁面可能不支援 Web Crypto（需 HTTPS）');
                        return;
                    }

                    const data = {
                        url: current.url || Account.currentUrl(),
                        account: encryptedResult.account,
                        password: encryptedResult.password,
                        encryptedMode: current.encryptedMode,
                        saveKey: current.encryptedMode ? current.saveKey : false,
                        encMeta: encryptedResult.encMeta,
                        mode: current.mode,
                        autoLoginAfterFill: current.autoLoginAfterFill,
                        customLoginScript: current.customLoginScript
                    };

                    Account.save(data);
                    encryptedSource = { ...data };
                    Object.assign(current, data, { account, password, _locked: false });

                    if (current.encryptedMode && current.saveKey) KeyVault.set(passphrase);
                    else KeyVault.remove();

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
                        placeholder: current._locked ? '輸入金鑰以解密目前資料' : '輸入金鑰以加密 / 解密'
                    });
                    if (current.saveKey) {
                        keyField._input.value = KeyVault.get() || '';
                    }
                    homeRefs.keyInput = keyField._input;
                    keyWrap.appendChild(keyField);

                    keyWrap.appendChild(createUI.button('🔓 使用此金鑰解密', {
                        onClick: async () => {
                            if (!encryptedSource?.encMeta) {
                                alert('目前尚無加密資料');
                                return;
                            }
                            try {
                                const credentials = await Crypto.decryptPair(encryptedSource, keyField._input.value);
                                homeRefs.accountInput.value = credentials.account;
                                homeRefs.passwordInput.value = credentials.password;
                                current.account = credentials.account;
                                current.password = credentials.password;
                                current._locked = false;
                                alert('解密成功，已帶入表單');
                            } catch (error) {
                                alert('解密失敗，金鑰錯誤或資料已損毀');
                            }
                        }
                    }));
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
                        onInput: value => current.account = value
                    });
                    homeRefs.accountInput = accountField._input;

                    let passwordVisible = false;
                    const passwordField = createUI.textInput({
                        label: '密碼',
                        type: 'password',
                        value: current.password || '',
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
                            text: '這組帳號資料已加密，請先輸入金鑰解密，或直接輸入新的帳號密碼。'
                        }));
                    }
                    container.appendChild(keyWrap);
                    renderKeySection();

                    const buttonRow = Lib.createElement('div', { class: `${Namespace}-btn-row` });
                    buttonRow.appendChild(createUI.button('💾 保存', { variant: 'primary', onClick: persistAccount }));
                    if (Account.getStored()) {
                        buttonRow.appendChild(createUI.button('🗑 刪除此帳號', { variant: 'danger', onClick: deleteCurrentAccount }));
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

                    const modeGroup = Lib.createElement('div', { class: `${Namespace}-radio-group` });
                    [['autofill', '自動填入'], ['autoprompt', '自動提示']].forEach(([value, label]) => {
                        const radio = Lib.createElement('input', {
                            type: 'radio',
                            name: `${Namespace}-mode`,
                            value
                        });
                        radio.checked = current.mode === value;
                        radio.addEventListener('change', () => {
                            if (!radio.checked) return;
                            current.mode = value;
                            refreshAutoLoginState();
                            applyBehaviorSettings();
                        });

                        const item = Lib.createElement('label', { class: `${Namespace}-radio-item` });
                        item.append(radio, Lib.createElement('span', { text: label }));
                        modeGroup.appendChild(item);
                    });

                    const modeField = Lib.createElement('div', { class: `${Namespace}-field` });
                    modeField.append(
                        Lib.createElement('label', { class: `${Namespace}-label`, text: '偵測到登入欄位時的行為（二選一）' }),
                        modeGroup
                    );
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
                            if (value && current.mode === 'autofill') {
                                current.mode = 'autoprompt';
                                modeGroup.querySelectorAll('input').forEach(radio => {
                                    radio.checked = radio.value === current.mode;
                                });
                            }
                            if (!value) {
                                current.saveKey = false;
                                saveKeySwitch._input.checked = false;
                            }
                            refreshAutoLoginState();
                            refreshSaveKeyRow();
                            renderKeySection();
                        }
                    });

                    container.appendChild(Lib.createElement('hr', {
                        style: `border-color: var(--${Namespace}-border); opacity: .4; margin: 14px 0;`
                    }));
                    container.appendChild(createUI.row({
                        label: '啟用自訂加密金鑰',
                        desc: '啟用後將強制改為「自動提示」模式（無法背景自動登入，除非保存金鑰）',
                        control: encryptionSwitch
                    }));
                    container.appendChild(Lib.createElement('div', {
                        class: `${Namespace}-hint`,
                        text: '加密與金鑰設定不會即時套用，需回到主頁按「保存」才會生效'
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

                    const themeGroup = Lib.createElement('div', { class: `${Namespace}-radio-group` });
                    [['default', '預設主題'], ['custom', '自訂主題']].forEach(([value, label]) => {
                        const radio = Lib.createElement('input', {
                            type: 'radio',
                            name: `${Namespace}-theme-mode`,
                            value
                        });
                        radio.checked = value === 'custom'
                            ? styleConfig.theme.mode === 'custom'
                            : styleConfig.theme.mode !== 'custom';
                        radio.addEventListener('change', () => {
                            if (!radio.checked) return;

                            styleConfig.theme.mode = value === 'custom' ? 'custom' : 'light';
                            Appearance.saveTheme(styleConfig.theme);
                            Appearance.apply(host, styleConfig.theme);
                            advancedEditorHandle?.setTheme(styleConfig.theme.mode === 'dark');
                            renderMenu(container);
                        });

                        const item = Lib.createElement('label', { class: `${Namespace}-radio-item` });
                        item.append(radio, Lib.createElement('span', { text: label }));
                        themeGroup.appendChild(item);
                    });

                    const themeField = Lib.createElement('div', { class: `${Namespace}-field` });
                    themeField.append(
                        Lib.createElement('label', { class: `${Namespace}-label`, text: '主題模式' }),
                        themeGroup
                    );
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
                            style: 'width: 44px; height: 30px; border: none; background: none; cursor: pointer;'
                        });
                        input.addEventListener('input', () => {
                            styleConfig.theme.vars[key] = input.value;
                            Appearance.saveTheme(styleConfig.theme);
                            Appearance.apply(host, styleConfig.theme);
                        });
                        container.appendChild(createUI.row({ label, control: input }));
                    });
                }

                const tabs = createUI.tabs([
                    { key: 'home', label: '主頁', render: renderHome },
                    { key: 'settings', label: '功能設置', render: renderSettings, onShow: () => refreshSettingsStatus?.() },
                    { key: 'advanced', label: '自訂腳本', render: renderAdvanced, onShow: () => showAdvancedEditor?.() },
                    { key: 'menu', label: '菜單設置', render: renderMenu }
                ]);

                const closeButton = Lib.createElement('button', {
                    class: `${Namespace}-close-btn`,
                    type: 'button',
                    title: '關閉',
                    text: '✕'
                });
                closeButton.addEventListener('click', () => { panelElement.style.display = 'none'; });

                const handle = Lib.createElement('div', { class: `${Namespace}-handle` });
                handle.append(
                    Lib.createElement('span', { class: `${Namespace}-title`, text: '🔐 帳號管理面板' }),
                    closeButton
                );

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

    function bootstrap() {
        Lib.regMenu({
            '🔐 開啟帳號管理面板': () => AccountPanel.open()
        }, { name: 'AutoLogin' });

        LoginFlow.restart();
    }

    bootstrap();

})();