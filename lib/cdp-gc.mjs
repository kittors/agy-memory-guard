import { existsSync, readFileSync } from 'node:fs';

function readDevToolsPort(portFile) {
  if (!portFile || !existsSync(portFile)) return null;
  try {
    const first = readFileSync(portFile, 'utf8').split(/\r?\n/)[0]?.trim();
    const port = Number(first);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
  } catch {
    return null;
  }
}

function connectCdpOnce(wsUrl, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== 'function') {
      reject(new Error('WebSocket unavailable'));
      return;
    }
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let seq = 0;
    const openTimer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('CDP connect timeout'));
    }, timeoutMs);

    ws.addEventListener('error', () => {
      clearTimeout(openTimer);
      reject(new Error('CDP socket error'));
    });

    ws.addEventListener('close', () => {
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
      if (msg.error) item.reject(new Error(msg.error.message || 'CDP error'));
      else item.resolve(msg.result);
    });

    ws.addEventListener('open', () => {
      clearTimeout(openTimer);
      resolve({
        send(method, params = {}, callTimeoutMs = 4000) {
          if (ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP closed'));
          const id = ++seq;
          return new Promise((res, rej) => {
            const t = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`${method} timeout`));
            }, callTimeoutMs);
            pending.set(id, { resolve: res, reject: rej, t });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          try { ws.close(); } catch {}
        }
      });
    });
  });
}

function classifyTarget(target) {
  const urlStr = String(target?.url || '');
  const title = String(target?.title || '');
  let kind = 'other';
  let label = title || urlStr;
  try {
    const u = new URL(urlStr);
    if (u.protocol === 'https:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) {
      kind = 'hub';
      label = title || u.pathname;
    } else if (u.protocol === 'plugin:') {
      kind = 'plugin';
      label = title || u.host;
    } else if (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) {
      kind = 'preview';
      label = title || u.host;
    } else if (u.protocol === 'data:') {
      kind = 'embedded';
      label = 'Embedded WebView';
    }
  } catch {
    if (urlStr.startsWith('data:')) {
      kind = 'embedded';
      label = 'Embedded WebView';
    }
  }
  return {
    id: String(target.id || ''),
    kind,
    label: label.replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').slice(0, 64),
    url: urlStr.slice(0, 120),
    wsUrl: target.webSocketDebuggerUrl
  };
}

function toMb(bytes) {
  return Number(((Number(bytes) || 0) / (1024 * 1024)).toFixed(1));
}

export async function inspectRendererHeaps({ portFile, fetchImpl = globalThis.fetch } = {}) {
  const port = readDevToolsPort(portFile);
  if (!port || typeof fetchImpl !== 'function') {
    return { available: false, port: null, reason: 'debug-port-unavailable', targets: [], totalUsedMb: 0, totalHeapMb: 0 };
  }

  let rawTargets = [];
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { available: false, port, reason: `http-${res.status}`, targets: [], totalUsedMb: 0, totalHeapMb: 0 };
    rawTargets = await res.json();
  } catch {
    return { available: false, port, reason: 'debug-port-unreachable', targets: [], totalUsedMb: 0, totalHeapMb: 0 };
  }

  const pageTargets = (Array.isArray(rawTargets) ? rawTargets : [])
    .filter(t => t && (t.type === 'page' || t.type === 'iframe') && t.webSocketDebuggerUrl && !String(t.url || '').startsWith('devtools://'))
    .slice(0, 12)
    .map(classifyTarget);

  const inspected = [];
  for (const target of pageTargets) {
    let conn = null;
    try {
      conn = await connectCdpOnce(target.wsUrl, 2000);
      const usage = await conn.send('Runtime.getHeapUsage', {}, 2500);
      inspected.push({
        id: target.id,
        kind: target.kind,
        label: target.label,
        usedMb: toMb(usage?.usedSize),
        totalMb: toMb(usage?.totalSize)
      });
    } catch {
      inspected.push({
        id: target.id,
        kind: target.kind,
        label: target.label,
        usedMb: null,
        totalMb: null
      });
    } finally {
      conn?.close();
    }
  }

  inspected.sort((a, b) => (b.usedMb || 0) - (a.usedMb || 0));
  const totalUsedMb = Number(inspected.reduce((acc, t) => acc + (t.usedMb || 0), 0).toFixed(1));
  const totalHeapMb = Number(inspected.reduce((acc, t) => acc + (t.totalMb || 0), 0).toFixed(1));

  return {
    available: true,
    port,
    reason: 'ok',
    targets: inspected,
    totalUsedMb,
    totalHeapMb
  };
}

/**
 * 温和触发 Electron 窗口原生 V8 垃圾回收（HeapProfiler.collectGarbage）。
 * 不刷新页面、不清空 DOM 状态、不中断任何正在运行的对话或后台任务。
 */
export async function triggerGentleRendererGc({ portFile, targetId = '', fetchImpl = globalThis.fetch } = {}) {
  const port = readDevToolsPort(portFile);
  if (!port || typeof fetchImpl !== 'function') {
    return { ok: false, reason: 'debug-port-unavailable', results: [], reclaimedUsedMb: 0, reclaimedTotalMb: 0 };
  }

  let rawTargets = [];
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { ok: false, reason: `http-${res.status}`, results: [], reclaimedUsedMb: 0, reclaimedTotalMb: 0 };
    rawTargets = await res.json();
  } catch {
    return { ok: false, reason: 'debug-port-unreachable', results: [], reclaimedUsedMb: 0, reclaimedTotalMb: 0 };
  }

  const candidates = (Array.isArray(rawTargets) ? rawTargets : [])
    .filter(t => t && (t.type === 'page' || t.type === 'iframe') && t.webSocketDebuggerUrl && !String(t.url || '').startsWith('devtools://'))
    .filter(t => !targetId || t.id === targetId)
    .slice(0, 12)
    .map(classifyTarget);

  const results = [];
  let reclaimedUsed = 0;
  let reclaimedTotal = 0;

  for (const target of candidates) {
    let conn = null;
    try {
      conn = await connectCdpOnce(target.wsUrl, 2500);
      const before = await conn.send('Runtime.getHeapUsage', {}, 2500);
      await conn.send('HeapProfiler.collectGarbage', {}, 5000);
      const after = await conn.send('Runtime.getHeapUsage', {}, 2500);
      const beforeUsedMb = toMb(before?.usedSize);
      const afterUsedMb = toMb(after?.usedSize);
      const beforeTotalMb = toMb(before?.totalSize);
      const afterTotalMb = toMb(after?.totalSize);
      const savedUsedMb = Number(Math.max(0, beforeUsedMb - afterUsedMb).toFixed(1));
      const savedTotalMb = Number(Math.max(0, beforeTotalMb - afterTotalMb).toFixed(1));
      reclaimedUsed += savedUsedMb;
      reclaimedTotal += savedTotalMb;
      results.push({
        id: target.id,
        kind: target.kind,
        label: target.label,
        ok: true,
        beforeUsedMb,
        afterUsedMb,
        beforeTotalMb,
        afterTotalMb,
        savedUsedMb,
        savedTotalMb
      });
    } catch (err) {
      results.push({
        id: target.id,
        kind: target.kind,
        label: target.label,
        ok: false,
        error: err?.message || 'gc-failed'
      });
    } finally {
      conn?.close();
    }
  }

  return {
    ok: true,
    port,
    gcCount: results.filter(r => r.ok).length,
    reclaimedUsedMb: Number(reclaimedUsed.toFixed(1)),
    reclaimedTotalMb: Number(reclaimedTotal.toFixed(1)),
    results
  };
}
