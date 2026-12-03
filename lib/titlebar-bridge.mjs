import { existsSync, readFileSync } from 'node:fs';

const BRIDGE_SCRIPT_VERSION = '0.2.0';
const DEFAULT_SIDECAR_URI = 'sidecar://agy-memory-guard/memory-guard/';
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
    // Antigravity Hub runs over local HTTPS or carries Antigravity in the window title
    if (url.protocol === 'https:') return true;
    return /(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?$/.test(target.title || '');
  } catch {
    return false;
  }
}

export function buildTitlebarMountScript({
  version = BRIDGE_SCRIPT_VERSION,
  sidecarUri = DEFAULT_SIDECAR_URI,
  status = 'HEALTHY',
  totalMb = null
} = {}) {
  const payload = JSON.stringify({ version, sidecarUri, status, totalMb });
  return `(() => {
  const CFG = ${payload};
  const KEY = '__agyMemoryGuardTitlebar';
  const BTN_ID = 'agy-memory-guard-titlebar-btn';
  const STYLE_ID = 'agy-memory-guard-titlebar-style';

  if (window[KEY] && window[KEY].version === CFG.version) {
    window[KEY].update(CFG);
    return { mounted: true, updated: true };
  }
  if (window[KEY] && typeof window[KEY].unmount === 'function') {
    try { window[KEY].unmount(); } catch {}
  }

  let state = { status: CFG.status || 'HEALTHY', totalMb: CFG.totalMb ?? null };
  let scheduled = false;
  let rafId = 0;
  let timerId = 0;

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
      '[data-testid="' + BTN_ID + '"]{position:relative;}' +
      '[data-testid="' + BTN_ID + '"] .mg-tb-dot{position:absolute;top:5px;right:5px;width:6px;height:6px;border-radius:9999px;pointer-events:none;box-shadow:0 0 0 1.5px var(--background,#fff);opacity:0;transform:scale(.6);transition:opacity 150ms cubic-bezier(0,0,.58,1),transform 180ms cubic-bezier(.22,1,.36,1);}' +
      '[data-testid="' + BTN_ID + '"][data-mg-tone="WARN"] .mg-tb-dot{opacity:1;transform:none;background:#b25000;}' +
      '[data-testid="' + BTN_ID + '"][data-mg-tone="CRITICAL"] .mg-tb-dot{opacity:1;transform:none;background:#d92d20;}' +
      '.dark [data-testid="' + BTN_ID + '"][data-mg-tone="WARN"] .mg-tb-dot{background:#ffd60a;}' +
      '.dark [data-testid="' + BTN_ID + '"][data-mg-tone="CRITICAL"] .mg-tb-dot{background:#ff6961;}';
    (document.head || document.documentElement).appendChild(style);
  }

  function findGuardIframes() {
    return [...document.querySelectorAll('[data-testid="sidecar-iframe"]')].filter(f => {
      const src = f.getAttribute('src') || '';
      const title = f.getAttribute('title') || '';
      return src.includes('agy-memory-guard--memory-guard') || title === 'Memory Guard';
    });
  }

  function isPaneVisible() {
    for (const frame of findGuardIframes()) {
      const r = frame.getBoundingClientRect();
      if (r.width > 16 && r.height > 16) return true;
    }
    return false;
  }

  function toggleGuardPane() {
    const openNow = isPaneVisible();
    const frames = findGuardIframes();
    const targetFrame = frames.find(f => {
      const r = f.getBoundingClientRect();
      return r.width > 16 && r.height > 16;
    }) || frames[0];

    if (targetFrame && targetFrame.contentWindow) {
      try {
        targetFrame.contentWindow.postMessage({
          type: 'agy-mg-toggle-aux',
          open: !openNow,
          uri: CFG.sidecarUri
        }, '*');
      } catch {}
    } else {
      // Fallback: if a tab labeled Memory Guard already exists in the aux strip, click it
      const tab = [...document.querySelectorAll('[role="tab"], button')].find(el => (el.textContent || '').trim() === 'Memory Guard');
      if (tab) tab.click();
    }
    setTimeout(syncButtonState, 90);
    setTimeout(syncButtonState, 280);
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
    const suffix = state.status === 'CRITICAL' ? '（高风险）' : (state.status === 'WARN' ? '（偏高）' : '');
    const label = 'Memory Guard' + (memText ? ' · ' + memText : '') + suffix;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.setAttribute('aria-pressed', String(open));
    btn.dataset.mgTone = state.status || 'HEALTHY';
    btn.classList.toggle('text-foreground', open);
    btn.classList.toggle('bg-secondary', open);
    btn.classList.toggle('text-secondary-foreground', !open);
    btn.classList.toggle('bg-transparent', !open);
  }

  function syncButtonState() {
    ensureStyle();
    const anchors = [...document.querySelectorAll('[data-testid="titlebar-more-actions"]')];
    const fallbackAnchors = anchors.length ? anchors : [...document.querySelectorAll('[data-testid="toggle-overview-panel"]')];
    const open = isPaneVisible();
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

    // Remove orphaned buttons if titlebar re-rendered elsewhere
    for (const btn of document.querySelectorAll('[data-testid="' + BTN_ID + '"]')) {
      if (!activeParents.has(btn.parentElement)) btn.remove();
    }
  }

  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    timerId = setTimeout(() => {
      timerId = 0;
      rafId = requestAnimationFrame(() => {
        scheduled = false;
        syncButtonState();
      });
    }, 100);
  }

  const observer = new MutationObserver(scheduleSync);
  observer.observe(document.body || document.documentElement, { childList: true, subtree: true });

  window[KEY] = {
    version: CFG.version,
    update(next) {
      if (next && typeof next === 'object') {
        if (next.status) state.status = next.status;
        if (next.totalMb !== undefined) state.totalMb = next.totalMb;
      }
      syncButtonState();
    },
    unmount() {
      observer.disconnect();
      if (timerId) clearTimeout(timerId);
      if (rafId) cancelAnimationFrame(rafId);
      for (const btn of document.querySelectorAll('[data-testid="' + BTN_ID + '"]')) btn.remove();
      document.getElementById(STYLE_ID)?.remove();
      delete window[KEY];
    }
  };

  syncButtonState();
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
  version = BRIDGE_SCRIPT_VERSION,
  sidecarUri = DEFAULT_SIDECAR_URI,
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
        sidecarUri,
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
