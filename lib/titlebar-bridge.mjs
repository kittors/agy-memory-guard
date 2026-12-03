import { existsSync, readFileSync } from 'node:fs';

const BRIDGE_SCRIPT_VERSION = '0.5.0';
const DEFAULT_SIDECAR_ID = 'agy-memory-guard/memory-guard';
const DEFAULT_SIDECAR_PATH = '/';
const NON_HUB_PATH_RE = /^\/(?:devtools|panel|preload\.js|health|api\/)/i;

export function readLoopbackPort(portFile) {
  if (!portFile || !existsSync(portFile)) return null;
  try {
    const firstLine = readFileSync(portFile, 'utf8').split(/\r?\n/)[0]?.trim();
    const port = Number(firstLine);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
  } catch {
    return null;
  }
}

export function isHubPageTarget(target) {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  try {
    const url = new URL(target.url || '');
    const isLoopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (!isLoopback) return false;
    if (NON_HUB_PATH_RE.test(url.pathname)) return false;
    if (url.protocol === 'https:') return true;
    return /(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?$/.test(target.title || '');
  } catch {
    return false;
  }
}

export function buildPluginSidecarUrl({ port, token = '' } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
  const base = `plugin://agy-memory-guard--memory-guard-${port}/`;
  const clean = typeof token === 'string' ? token.trim() : '';
  return clean ? `${base}?token=${encodeURIComponent(clean)}` : base;
}

export function buildTitlebarMountScript({
  version = BRIDGE_SCRIPT_VERSION,
  sidecarId = DEFAULT_SIDECAR_ID,
  sidecarPath = DEFAULT_SIDECAR_PATH,
  sidecarUrl = '',
  title = 'Memory Guard',
  status = 'HEALTHY',
  totalMb = null
} = {}) {
  const payload = JSON.stringify({ version, sidecarId, sidecarPath, sidecarUrl, title, status, totalMb });
  return `(() => {
  const CFG = ${payload};
  const KEY = '__agyMemoryGuardTitlebar';
  const BTN_ID = 'agy-memory-guard-titlebar-btn';
  const STYLE_ID = 'agy-memory-guard-titlebar-style';
  const SETTINGS_NAV_ID = 'settings-nav-item-MemoryGuard';
  const SETTINGS_WRAP_ID = 'agy-mg-settings-nav-wrap';
  const SETTINGS_PANEL_ID = 'agy-mg-settings-panel';
  const TAB_ID = 'sidecar__' + CFG.sidecarId + '__' + CFG.sidecarPath;

  if (window[KEY] && window[KEY].version === CFG.version) {
    window[KEY].update(CFG);
    return { mounted: true, updated: true };
  }
  if (window[KEY] && typeof window[KEY].unmount === 'function') {
    try { window[KEY].unmount(); } catch {}
  }

  let state = {
    status: CFG.status || 'HEALTHY',
    totalMb: CFG.totalMb ?? null,
    sidecarUrl: CFG.sidecarUrl || ''
  };
  let cachedStore = null;
  let cachedRouter = null;
  let scheduled = false;
  let rafId = 0;
  let timerId = 0;
  let settingsActive = false;
  let pendingActivateSettings = false;
  let hiddenNativeNodes = [];

  const fmtMem = mb => {
    const n = Number(mb);
    if (!Number.isFinite(n) || n <= 0) return '';
    return n >= 1024 ? (n / 1024).toFixed(2) + ' GB' : Math.round(n) + ' MB';
  };

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      '[data-testid="' + BTN_ID + '"]{position:relative;-webkit-app-region:no-drag;transition:transform 100ms cubic-bezier(0,0,.58,1),background-color 140ms cubic-bezier(0,0,.58,1),color 140ms cubic-bezier(0,0,.58,1);}' +
      '[data-testid="' + BTN_ID + '"]:active{transform:scale(.91);}' +
      '[data-testid="' + BTN_ID + '"] .mg-tb-dot{position:absolute;top:5px;right:5px;width:6px;height:6px;border-radius:9999px;pointer-events:none;box-shadow:0 0 0 1.5px var(--background,#fff);opacity:0;transform:scale(.6);transition:opacity 150ms cubic-bezier(0,0,.58,1),transform 180ms cubic-bezier(.22,1,.36,1);}' +
      '[data-testid="' + BTN_ID + '"][data-mg-tone="WARN"] .mg-tb-dot{opacity:1;transform:none;background:#b25000;}' +
      '[data-testid="' + BTN_ID + '"][data-mg-tone="CRITICAL"] .mg-tb-dot{opacity:1;transform:none;background:#d92d20;}' +
      '.dark [data-testid="' + BTN_ID + '"][data-mg-tone="WARN"] .mg-tb-dot{background:#ffd60a;}' +
      '.dark [data-testid="' + BTN_ID + '"][data-mg-tone="CRITICAL"] .mg-tb-dot{background:#ff6961;}' +
      '[data-testid="' + SETTINGS_PANEL_ID + '"]{width:100%;height:100%;display:flex;flex-direction:column;background:var(--background,#fff);}' +
      '[data-testid="' + SETTINGS_PANEL_ID + '"] iframe{width:100%;height:100%;border:0;display:block;background:transparent;}' +
      '[data-mg-settings-active="1"] [data-testid^="settings-nav-item-"]:not([data-testid="' + SETTINGS_NAV_ID + '"]){background:transparent !important;}';
    (document.head || document.documentElement).appendChild(style);
  }

  function findHostHandles() {
    if (
      cachedStore && typeof cachedStore.getState === 'function' && typeof cachedStore.dispatch === 'function' &&
      cachedRouter && typeof cachedRouter.navigate === 'function'
    ) {
      return { store: cachedStore, router: cachedRouter };
    }
    const rootEl = document.getElementById('root') || document.body?.firstElementChild;
    if (!rootEl) return { store: cachedStore, router: cachedRouter };
    const fk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
    if (!fk) return { store: cachedStore, router: cachedRouter };
    const queue = [rootEl[fk]];
    for (let i = 0; i < queue.length && i < 900; i++) {
      const node = queue[i];
      if (!node) continue;
      const v = node.memoizedProps?.value;
      if (!cachedStore) {
        const s = v?.store || node.memoizedProps?.store || node.stateNode?.store;
        if (s && typeof s.getState === 'function' && typeof s.dispatch === 'function') cachedStore = s;
      }
      if (!cachedRouter && v && typeof v.navigate === 'function' && v.state && v.state.location) {
        cachedRouter = v;
      }
      if (cachedStore && cachedRouter) break;
      if (node.child) queue.push(node.child);
      if (node.sibling) queue.push(node.sibling);
    }
    return { store: cachedStore, router: cachedRouter };
  }

  function collectLeafPanes(node, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (node.type === 'pane' && node.cascadeId) {
      out.push(node);
      return out;
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) collectLeafPanes(ch, out);
    }
    if (node.first) collectLeafPanes(node.first, out);
    if (node.second) collectLeafPanes(node.second, out);
    return out;
  }

  function resolvePanelScope(store, { ensureDraft = false } = {}) {
    const m = /^\\/c\\/([a-zA-Z0-9_-]+)/.exec(location.pathname || '');
    if (m && m[1]) return { kind: 'cascadeId', cascadeId: m[1] };
    const st = store?.getState?.();
    if ((location.pathname || '/') === '/') {
      const projectId = new URLSearchParams(location.search || '').get('project') || 'outside-of-project';
      const draftMap = st?.sidePanelV2?.draftCascadeIds || {};
      let draftId = draftMap[projectId];
      if (!draftId && ensureDraft && store) {
        draftId = typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : ('draft-' + Date.now());
        store.dispatch({ type: 'sidePanelV2/ensureDraftCascadeId', payload: { projectId, cascadeId: draftId } });
      }
      if (draftId) return { kind: 'draft', cascadeId: draftId, projectId };
    }
    const layout = st?.multiConvoLayout;
    if (layout?.rootNode) {
      const leaves = collectLeafPanes(layout.rootNode);
      const focused = leaves.find(p => p.id === layout.focusedPaneId || p.cascadeId === layout.focusedPaneId) || leaves[0];
      if (focused?.cascadeId) return { kind: 'cascadeId', cascadeId: focused.cascadeId };
    }
    const convId = st?.conversation?.activeConversationId || st?.conversation?.cascadeId || '';
    if (convId) return { kind: 'cascadeId', cascadeId: convId };
    return null;
  }

  function findGuardIframes() {
    return [...document.querySelectorAll('[data-testid="sidecar-iframe"]')].filter(f => {
      const src = f.getAttribute('src') || '';
      const title = f.getAttribute('title') || '';
      return src.includes('agy-memory-guard--memory-guard') || title === CFG.title;
    });
  }

  function resolveLiveSidecarUrl() {
    if (state.sidecarUrl) return state.sidecarUrl;
    const f = findGuardIframes()[0];
    if (f) {
      try {
        const u = new URL(f.getAttribute('src') || '');
        u.searchParams.delete('conversationId');
        return u.toString();
      } catch {
        return f.getAttribute('src') || '';
      }
    }
    return '';
  }

  function buildSettingsIframeUrl() {
    const raw = resolveLiveSidecarUrl();
    if (!raw) return '';
    try {
      const u = new URL(raw);
      u.searchParams.set('view', 'settings');
      return u.toString();
    } catch {
      return raw + (raw.includes('?') ? '&' : '?') + 'view=settings';
    }
  }

  function collectHostThemeVars() {
    const cs = getComputedStyle(document.documentElement);
    const keys = [
      '--background', '--foreground', '--card', '--primary', '--primary-foreground',
      '--secondary', '--secondary-foreground', '--muted', '--muted-foreground',
      '--border', '--sidebar'
    ];
    const vars = {};
    for (const k of keys) {
      const v = cs.getPropertyValue(k).trim();
      if (v) vars[k] = v;
    }
    return vars;
  }

  function pushThemeToSettingsIframe() {
    const frame = document.querySelector('[data-testid="' + SETTINGS_PANEL_ID + '"] iframe');
    if (frame?.contentWindow) {
      try {
        frame.contentWindow.postMessage({
          type: 'theme-change',
          payload: { cssVariables: collectHostThemeVars() }
        }, '*');
      } catch {}
    }
  }

  function isGuardPaneActive() {
    for (const f of findGuardIframes()) {
      const r = f.getBoundingClientRect();
      if (r.width > 16 && r.height > 16) return true;
    }
    return false;
  }

  function toggleGuardPane() {
    const { store, router } = findHostHandles();
    const panelScope = resolvePanelScope(store, { ensureDraft: true });
    const activeNow = isGuardPaneActive();

    if (store && panelScope) {
      if (activeNow) {
        store.dispatch({ type: 'sidePanelV2/clearContent', payload: { panelScope, tabId: TAB_ID } });
        store.dispatch({ type: 'sidePanel/setSidePanelOpen', payload: { panelScope, isOpen: false } });
        try {
          router?.navigate?.({
            search: prev => {
              const next = { ...(prev || {}) };
              if (next.tab === TAB_ID) delete next.tab;
              return next;
            },
            replace: true,
            unsafeRelative: 'path'
          });
        } catch {}
      } else {
        const url = resolveLiveSidecarUrl();
        const content = {
          type: 'sidecarView',
          sidecarView: {
            sidecarId: CFG.sidecarId,
            path: CFG.sidecarPath,
            url,
            title: CFG.title,
            queryParams: {}
          }
        };
        store.dispatch({ type: 'sidePanelV2/setContent', payload: { panelScope, content, tabId: TAB_ID } });
        store.dispatch({ type: 'sidePanel/setContent', payload: { panelScope, content, tabId: TAB_ID } });
        store.dispatch({ type: 'sidePanel/setSidePanelOpen', payload: { panelScope, isOpen: true } });
        try {
          router?.navigate?.({
            search: prev => ({ ...(prev || {}), tab: TAB_ID }),
            replace: true,
            unsafeRelative: 'path'
          });
        } catch {}
      }
      setTimeout(syncAll, 120);
      setTimeout(syncAll, 360);
      return;
    }

    const tab = [...document.querySelectorAll('[role="tab"], button')].find(el => (el.textContent || '').trim() === CFG.title);
    if (tab) tab.click();
    setTimeout(syncAll, 120);
  }

  function openNativeSettingsToMemoryGuard() {
    pendingActivateSettings = true;
    const existingNav = document.querySelector('[data-testid="' + SETTINGS_NAV_ID + '"]');
    if (existingNav) {
      activateSettingsView();
      pendingActivateSettings = false;
      return;
    }
    const { router } = findHostHandles();
    try {
      router?.navigate?.({
        search: prev => ({ ...(prev || {}), settingsOpen: true }),
        replace: true,
        unsafeRelative: 'path'
      });
    } catch {}
    setTimeout(syncSettingsIntegration, 120);
    setTimeout(syncSettingsIntegration, 320);
  }

  /* —— Antigravity 原生「设置」弹窗左侧菜单集成 —— */
  function findSettingsContainers() {
    const searchInput = document.querySelector('[data-testid="settings-search-input"]');
    const anchorBtn =
      document.querySelector('[data-testid="settings-nav-item-Browser"]') ||
      document.querySelector('[data-testid="settings-nav-item-Models"]') ||
      document.querySelector('[data-testid="settings-nav-item-General"]');
    if (!searchInput || !anchorBtn) return null;

    // 向上定位弹窗双栏 flex 容器：[左栏 sidebar, 右栏 contentPane]
    let sideCol = searchInput.parentElement;
    while (sideCol && sideCol.parentElement && sideCol.parentElement !== document.body) {
      const parent = sideCol.parentElement;
      const kids = [...parent.children].filter(el => el.nodeType === 1);
      if (kids.length >= 2) {
        const idx = kids.indexOf(sideCol);
        const sibling = kids[idx + 1];
        if (sibling && sibling.getBoundingClientRect().width >= 260) {
          return { anchorBtn, sideCol, contentCol: sibling };
        }
      }
      sideCol = parent;
    }
    return null;
  }

  function deactivateSettingsView() {
    settingsActive = false;
    for (const item of hiddenNativeNodes) {
      if (item.node && item.node.isConnected) {
        item.node.style.display = item.prevDisplay;
      }
    }
    hiddenNativeNodes = [];
    const panel = document.querySelector('[data-testid="' + SETTINGS_PANEL_ID + '"]');
    if (panel) panel.remove();
    const ctx = findSettingsContainers();
    if (ctx?.sideCol) delete ctx.sideCol.dataset.mgSettingsActive;
    const navBtn = document.querySelector('[data-testid="' + SETTINGS_NAV_ID + '"]');
    if (navBtn) {
      navBtn.classList.remove('bg-sidebar-secondary');
      navBtn.classList.add('hover:bg-sidebar-muted');
      const sp = navBtn.querySelector('span');
      if (sp) {
        sp.classList.remove('text-foreground');
        sp.classList.add('text-secondary-foreground');
      }
    }
  }

  function activateSettingsView() {
    const ctx = findSettingsContainers();
    if (!ctx) return;
    const { sideCol, contentCol } = ctx;
    const url = buildSettingsIframeUrl();
    if (!url) return;

    if (!settingsActive) {
      hiddenNativeNodes = [];
      for (const ch of [...contentCol.children]) {
        if (ch.getAttribute('data-testid') === SETTINGS_PANEL_ID) continue;
        // 保留弹窗右上角绝对定位的关闭按钮（X）
        const cs = getComputedStyle(ch);
        if (cs.position === 'absolute' && ch.tagName === 'BUTTON') continue;
        hiddenNativeNodes.push({ node: ch, prevDisplay: ch.style.display || '' });
        ch.style.display = 'none';
      }
    }

    settingsActive = true;
    sideCol.dataset.mgSettingsActive = '1';

    const navBtn = document.querySelector('[data-testid="' + SETTINGS_NAV_ID + '"]');
    if (navBtn) {
      navBtn.classList.add('bg-sidebar-secondary');
      navBtn.classList.remove('hover:bg-sidebar-muted');
      const sp = navBtn.querySelector('span');
      if (sp) {
        sp.classList.add('text-foreground');
        sp.classList.remove('text-secondary-foreground');
      }
    }

    let panel = contentCol.querySelector(':scope > [data-testid="' + SETTINGS_PANEL_ID + '"]');
    if (!panel) {
      panel = document.createElement('div');
      panel.setAttribute('data-testid', SETTINGS_PANEL_ID);
      const frame = document.createElement('iframe');
      frame.title = '内存守护设置';
      frame.src = url;
      frame.addEventListener('load', () => {
        pushThemeToSettingsIframe();
        setTimeout(pushThemeToSettingsIframe, 120);
      });
      panel.appendChild(frame);
      contentCol.appendChild(panel);
    } else {
      const frame = panel.querySelector('iframe');
      if (frame && frame.getAttribute('src') !== url) frame.src = url;
      pushThemeToSettingsIframe();
    }
  }

  function syncSettingsIntegration() {
    const ctx = findSettingsContainers();
    if (!ctx) {
      if (settingsActive) {
        settingsActive = false;
        hiddenNativeNodes = [];
      }
      return;
    }
    const { anchorBtn, sideCol } = ctx;
    const anchorWrap = anchorBtn.parentElement;
    if (!anchorWrap || !anchorWrap.parentElement) return;

    let wrap = sideCol.querySelector('[data-testid="' + SETTINGS_WRAP_ID + '"]');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.setAttribute('data-testid', SETTINGS_WRAP_ID);
      wrap.className = 'relative group/nav-item mx-2';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-testid', SETTINGS_NAV_ID);
      btn.className = 'flex items-center gap-1.5 w-full px-2 py-1 rounded-lg cursor-pointer border-none text-left transition-all outline-none hover:bg-sidebar-muted';
      btn.innerHTML = '<span class="transition-colors select-none truncate flex-1 text-secondary-foreground group-hover/nav-item:text-foreground">内存守护</span>';
      btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        activateSettingsView();
      });
      wrap.appendChild(btn);
      anchorWrap.insertAdjacentElement('afterend', wrap);

      // 点击侧栏任意其他原生设置项时，立即切回原生设置页面
      if (!sideCol.dataset.mgClickBound) {
        sideCol.dataset.mgClickBound = '1';
        sideCol.addEventListener('click', e => {
          const hit = e.target?.closest?.('[data-testid^="settings-nav-item-"]');
          if (hit && hit.getAttribute('data-testid') !== SETTINGS_NAV_ID && settingsActive) {
            deactivateSettingsView();
          }
        }, true);
      }
    }

    if (pendingActivateSettings) {
      pendingActivateSettings = false;
      activateSettingsView();
    } else if (settingsActive) {
      pushThemeToSettingsIframe();
    }
  }

  function buildButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-testid', BTN_ID);
    btn.className = 'agy-button agy-button-icon-lg inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 h-7 w-7 shrink-0 rounded-lg group bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary';
    btn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" opacity="0.52"/>' +
      '<rect x="5" y="5" width="14" height="14" rx="3.5"/>' +
      '<path d="M8 12h2l1.2-2.6L13 14.6l1.1-2.6H16"/>' +
      '</svg>' +
      '<span class="mg-tb-dot" aria-hidden="true"></span>';
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      toggleGuardPane();
    });
    return btn;
  }

  function applyBtnMeta(btn, open) {
    const memText = fmtMem(state.totalMb);
    const suffix = state.status === 'CRITICAL' ? '（占用过高）' : (state.status === 'WARN' ? '（占用偏高）' : '');
    const label = '内存守护' + (memText ? ' · ' + memText : '') + suffix;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.setAttribute('aria-pressed', String(open));
    btn.dataset.mgTone = state.status || 'HEALTHY';
    btn.classList.toggle('text-foreground', open);
    btn.classList.toggle('bg-secondary', open);
    btn.classList.toggle('text-secondary-foreground', !open);
    btn.classList.toggle('bg-transparent', !open);
  }

  function syncTitlebarButton() {
    ensureStyle();
    const anchors = [...document.querySelectorAll('[data-testid="titlebar-more-actions"]')];
    const fallbackAnchors = anchors.length ? anchors : [...document.querySelectorAll('[data-testid="toggle-overview-panel"]')];
    const open = isGuardPaneActive();
    const activeParents = new Set();

    for (const anchor of fallbackAnchors) {
      const parent = anchor.parentElement;
      if (!parent) continue;
      activeParents.add(parent);
      let btn = parent.querySelector(':scope > [data-testid="' + BTN_ID + '"]');
      if (!btn) {
        btn = buildButton();
        parent.insertBefore(btn, anchor);
      }
      applyBtnMeta(btn, open);
    }

    for (const btn of document.querySelectorAll('[data-testid="' + BTN_ID + '"]')) {
      if (!activeParents.has(btn.parentElement)) btn.remove();
    }
  }

  function syncAll() {
    syncTitlebarButton();
    syncSettingsIntegration();
  }

  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    timerId = setTimeout(() => {
      timerId = 0;
      rafId = requestAnimationFrame(() => {
        scheduled = false;
        syncAll();
      });
    }, 90);
  }

  const onWindowMessage = event => {
    const msg = event?.data;
    if (msg && typeof msg === 'object' && msg.type === 'agy-mg-open-settings') {
      openNativeSettingsToMemoryGuard();
    }
  };
  window.addEventListener('message', onWindowMessage);

  const observer = new MutationObserver(scheduleSync);
  observer.observe(document.body || document.documentElement, { childList: true, subtree: true });

  window[KEY] = {
    version: CFG.version,
    toggle: toggleGuardPane,
    openSettings: openNativeSettingsToMemoryGuard,
    update(next) {
      if (next && typeof next === 'object') {
        if (next.status) state.status = next.status;
        if (next.totalMb !== undefined) state.totalMb = next.totalMb;
        if (next.sidecarUrl) state.sidecarUrl = next.sidecarUrl;
      }
      syncAll();
    },
    unmount() {
      observer.disconnect();
      window.removeEventListener('message', onWindowMessage);
      if (timerId) clearTimeout(timerId);
      if (rafId) cancelAnimationFrame(rafId);
      deactivateSettingsView();
      for (const btn of document.querySelectorAll('[data-testid="' + BTN_ID + '"]')) btn.remove();
      for (const el of document.querySelectorAll('[data-testid="' + SETTINGS_WRAP_ID + '"]')) el.remove();
      document.getElementById(STYLE_ID)?.remove();
      delete window[KEY];
    }
  };

  syncAll();
  return { mounted: true, updated: false };
})();`;
}

function connectCdp(wsUrl, timeoutMs = 2500) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (typeof WebSocket !== 'function') {
      rejectPromise(new Error('WebSocket unavailable'));
      return;
    }
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let seq = 0;
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      rejectPromise(new Error('CDP connect timeout'));
    }, timeoutMs);

    ws.addEventListener('error', () => {
      clearTimeout(timer);
      rejectPromise(new Error('CDP error'));
    });
    ws.addEventListener('close', () => {
      clearTimeout(timer);
      for (const item of pending.values()) {
        clearTimeout(item.t);
        item.reject(new Error('CDP closed'));
      }
      pending.clear();
    });
    ws.addEventListener('message', event => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      const item = pending.get(msg.id);
      if (!item) return;
      clearTimeout(item.t);
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(msg.error.message || 'CDP call failed'));
      else item.resolve(msg.result);
    });
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolvePromise({
        send(method, params = {}) {
          const id = ++seq;
          return new Promise((res, rej) => {
            const t = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`${method} timeout`));
            }, 3000);
            pending.set(id, { resolve: res, reject: rej, t });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() { try { ws.close(); } catch {} }
      });
    });
  });
}

async function listHubTargets(portFile) {
  const port = readLoopbackPort(portFile);
  if (!port) return [];
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: controller.signal });
    clearTimeout(t);
    if (!res.ok) return [];
    const list = await res.json();
    return Array.isArray(list) ? list.filter(isHubPageTarget) : [];
  } catch {
    return [];
  }
}

export function createTitlebarBridge({
  portFile,
  getStatusSummary = () => ({ status: 'HEALTHY', totalMb: null }),
  sidecarUrl = '',
  version = BRIDGE_SCRIPT_VERSION,
  sidecarId = DEFAULT_SIDECAR_ID,
  sidecarPath = DEFAULT_SIDECAR_PATH,
  syncIntervalMs = 20_000
} = {}) {
  let running = false;
  let timer = null;
  let syncing = false;

  async function evaluateOnHubs(expression) {
    const targets = await listHubTargets(portFile);
    let okCount = 0;
    for (const target of targets) {
      let conn = null;
      try {
        conn = await connectCdp(target.webSocketDebuggerUrl, 2000);
        await conn.send('Runtime.evaluate', { expression, returnByValue: true });
        okCount++;
      } catch {} finally {
        conn?.close();
      }
    }
    return okCount;
  }

  async function syncNow() {
    if (syncing || !portFile) return 0;
    syncing = true;
    try {
      const summary = getStatusSummary() || {};
      const script = buildTitlebarMountScript({
        version,
        sidecarId,
        sidecarPath,
        sidecarUrl,
        status: summary.status || 'HEALTHY',
        totalMb: summary.totalMb ?? null
      });
      return await evaluateOnHubs(script);
    } catch {
      return 0;
    } finally {
      syncing = false;
    }
  }

  function scheduleNext() {
    if (!running) return;
    timer = setTimeout(async () => {
      timer = null;
      if (!running) return;
      await syncNow();
      scheduleNext();
    }, syncIntervalMs);
    timer.unref?.();
  }

  return {
    start() {
      if (running) return;
      running = true;
      timer = setTimeout(async () => {
        timer = null;
        if (!running) return;
        await syncNow();
        scheduleNext();
      }, 1200);
      timer.unref?.();
    },
    syncNow,
    async stop() {
      running = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await Promise.race([
        evaluateOnHubs('window.__agyMemoryGuardTitlebar?.unmount?.();'),
        new Promise(r => setTimeout(r, 800))
      ]).catch(() => {});
    }
  };
}
