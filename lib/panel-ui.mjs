import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_VERSION = (() => {
  try {
    const pkgPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
    return JSON.parse(readFileSync(pkgPath, 'utf8')).version || '0.1.0';
  } catch {
    return '0.1.0';
  }
})();

function findSidecarPreloadJs(env = process.env) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const file of candidates) {
    if (existsSync(file)) {
      try { return readFileSync(file, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolvePromise, rejectPromise) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        rejectPromise(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) { resolvePromise({}); return; }
      try { resolvePromise(JSON.parse(raw)); }
      catch { rejectPromise(new Error('Invalid JSON')); }
    });
    req.on('error', rejectPromise);
  });
}

export function renderPanelHtml({ version = PKG_VERSION, standalone = false } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Memory Guard</title>
  ${standalone ? '' : '<script src="/preload.js"></script>'}
  <style>
    :root {
      color-scheme: light dark;
      --mg-bg: var(--background, #ffffff);
      --mg-sidebar: var(--sidebar, #f7f8fa);
      --mg-surface: var(--card, #ffffff);
      --mg-muted-bg: var(--sidebar-muted, var(--secondary, #f1f3f6));
      --mg-fg: var(--foreground, #171a1f);
      --mg-muted: var(--muted-foreground, #6b7280);
      --mg-border: var(--border, rgba(15, 23, 42, 0.09));
      --mg-primary: var(--primary, #2563eb);
      --mg-ok: #059669;
      --mg-ok-bg: rgba(16, 185, 129, 0.12);
      --mg-warn: #d97706;
      --mg-warn-bg: rgba(245, 158, 11, 0.13);
      --mg-crit: #dc2626;
      --mg-crit-bg: rgba(239, 68, 68, 0.13);
    }
    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --mg-bg: var(--background, #131519);
        --mg-sidebar: var(--sidebar, #181b20);
        --mg-surface: var(--card, #1c2026);
        --mg-muted-bg: var(--sidebar-muted, var(--secondary, #232830));
        --mg-fg: var(--foreground, #eef1f5);
        --mg-muted: var(--muted-foreground, #94a0b2);
        --mg-border: var(--border, rgba(255, 255, 255, 0.09));
        --mg-primary: var(--primary, #60a5fa);
        --mg-ok: #34d399;
        --mg-warn: #fbbf24;
        --mg-crit: #f87171;
      }
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body {
      margin: 0;
      padding: 0;
      background: var(--mg-bg);
      color: var(--mg-fg);
      font: 12.5px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .app {
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }
    .topbar {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--mg-border);
      background: var(--mg-bg);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .brand-title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: -0.01em;
      white-space: nowrap;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.02em;
      background: var(--mg-ok-bg);
      color: var(--mg-ok);
    }
    .status-pill[data-status="WARN"] { background: var(--mg-warn-bg); color: var(--mg-warn); }
    .status-pill[data-status="CRITICAL"] { background: var(--mg-crit-bg); color: var(--mg-crit); }
    .dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: currentColor;
    }
    .top-actions { display: flex; align-items: center; gap: 4px; }
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      border: 1px solid transparent;
      border-radius: 7px;
      background: transparent;
      color: var(--mg-muted);
      cursor: pointer;
    }
    .icon-btn:hover, .icon-btn[aria-expanded="true"] {
      background: var(--mg-muted-bg);
      color: var(--mg-fg);
      border-color: var(--mg-border);
    }
    .content {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 10px 10px 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .toast {
      padding: 7px 10px;
      border-radius: 8px;
      font-size: 11.5px;
      background: color-mix(in srgb, var(--mg-primary) 12%, var(--mg-surface));
      border: 1px solid color-mix(in srgb, var(--mg-primary) 26%, transparent);
      color: var(--mg-fg);
    }
    .alert-box {
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--mg-warn) 35%, transparent);
      background: var(--mg-warn-bg);
      font-size: 11.5px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .alert-box[data-level="CRITICAL"] {
      border-color: color-mix(in srgb, var(--mg-crit) 40%, transparent);
      background: var(--mg-crit-bg);
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    .kpi {
      background: var(--mg-surface);
      border: 1px solid var(--mg-border);
      border-radius: 10px;
      padding: 9px 10px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .kpi-label {
      font-size: 11px;
      color: var(--mg-muted);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
    }
    .kpi-value {
      font-size: 17px;
      font-weight: 650;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums;
    }
    .kpi-sub {
      font-size: 10.5px;
      color: var(--mg-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tag {
      display: inline-flex;
      align-items: center;
      padding: 1px 5px;
      border-radius: 5px;
      font-size: 10px;
      font-weight: 550;
      background: var(--mg-muted-bg);
      color: var(--mg-muted);
    }
    .tag.ok { background: var(--mg-ok-bg); color: var(--mg-ok); }
    .tag.warn { background: var(--mg-warn-bg); color: var(--mg-warn); }
    .tag.crit { background: var(--mg-crit-bg); color: var(--mg-crit); }
    .actions-row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    .btn {
      appearance: none;
      border: 1px solid var(--mg-border);
      background: var(--mg-surface);
      color: var(--mg-fg);
      border-radius: 8px;
      padding: 7px 9px;
      font: 550 11.5px/1.2 inherit;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .btn:hover:not(:disabled) {
      background: var(--mg-muted-bg);
      border-color: color-mix(in srgb, var(--mg-fg) 20%, transparent);
    }
    .btn.primary {
      background: color-mix(in srgb, var(--mg-primary) 13%, var(--mg-surface));
      border-color: color-mix(in srgb, var(--mg-primary) 32%, transparent);
      color: var(--mg-primary);
    }
    .btn.primary:hover:not(:disabled) {
      background: color-mix(in srgb, var(--mg-primary) 20%, var(--mg-surface));
    }
    .btn.xs {
      padding: 3px 7px;
      font-size: 10.5px;
      border-radius: 6px;
    }
    .btn:disabled { opacity: 0.52; cursor: wait; }
    .card {
      background: var(--mg-surface);
      border: 1px solid var(--mg-border);
      border-radius: 10px;
      padding: 9px 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .card-title {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--mg-fg);
    }
    .card-meta {
      font-size: 10.5px;
      color: var(--mg-muted);
      font-variant-numeric: tabular-nums;
    }
    .spark-wrap {
      width: 100%;
      height: 62px;
      border-radius: 7px;
      background: var(--mg-sidebar);
      border: 1px solid var(--mg-border);
      overflow: hidden;
      padding: 4px;
    }
    .list { display: flex; flex-direction: column; gap: 5px; }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 7px;
      background: var(--mg-sidebar);
      border: 1px solid transparent;
    }
    .row-main { min-width: 0; flex: 1; }
    .row-title {
      font-size: 11.5px;
      font-weight: 550;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-sub {
      font-size: 10.5px;
      color: var(--mg-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: none;
      font-variant-numeric: tabular-nums;
    }
    .mem-val { font-size: 11.5px; font-weight: 600; }
    .settings-drawer {
      flex: none;
      padding: 10px 12px;
      border-bottom: 1px solid var(--mg-border);
      background: var(--mg-sidebar);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    .field { display: flex; flex-direction: column; gap: 3px; }
    .field label { font-size: 10.5px; color: var(--mg-muted); }
    .field input, .field select {
      width: 100%;
      padding: 5px 7px;
      border-radius: 6px;
      border: 1px solid var(--mg-border);
      background: var(--mg-surface);
      color: var(--mg-fg);
      font: 11.5px/1.2 inherit;
    }
    .check-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11.5px;
    }
    .log-box {
      font: 10.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--mg-muted);
      background: var(--mg-sidebar);
      border: 1px solid var(--mg-border);
      border-radius: 7px;
      padding: 6px 8px;
      max-height: 110px;
      overflow-y: auto;
      white-space: pre-wrap;
      word-break: break-all;
    }
    .empty { font-size: 11px; color: var(--mg-muted); padding: 4px 2px; }
    .footer-note { font-size: 10.5px; color: var(--mg-muted); text-align: center; padding-top: 2px; }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <span class="brand-title">Memory Guard</span>
        <span id="status-pill" class="status-pill" data-status="HEALTHY"><span class="dot"></span><span id="status-text">加载中</span></span>
      </div>
      <div class="top-actions">
        <button id="btn-refresh" class="icon-btn" title="立即刷新" aria-label="立即刷新">↻</button>
        <button id="btn-settings" class="icon-btn" title="策略与阈值设置" aria-expanded="false" aria-label="设置">⚙</button>
      </div>
    </header>

    <section id="settings-drawer" class="settings-drawer" hidden>
      <div class="form-grid">
        <div class="field">
          <label for="cfg-gomem">Go 内存软上限 (GOMEMLIMIT)</label>
          <select id="cfg-gomem">
            <option value="2048MiB">2048MiB (2 GB)</option>
            <option value="2560MiB">2560MiB (2.5 GB)</option>
            <option value="3072MiB">3072MiB (3 GB 推荐)</option>
            <option value="4096MiB">4096MiB (4 GB)</option>
          </select>
        </div>
        <div class="field">
          <label for="cfg-gogc">Go GC 触发比 (GOGC)</label>
          <select id="cfg-gogc">
            <option value="35">35（激进省内存）</option>
            <option value="50">50（平衡推荐）</option>
            <option value="75">75</option>
            <option value="100">100（默认）</option>
          </select>
        </div>
        <div class="field">
          <label for="cfg-lswarn">LS 内存预警线 (MB)</label>
          <input id="cfg-lswarn" type="number" min="512" max="16384" step="128" />
        </div>
        <div class="field">
          <label for="cfg-pngth">空闲 PNG 自动归档阈值 (张)</label>
          <input id="cfg-pngth" type="number" min="50" max="5000" step="50" />
        </div>
      </div>
      <label class="check-row">
        <span>自动无损归档空闲会话拆帧 PNG（>6h）</span>
        <input id="cfg-auto-png" type="checkbox" />
      </label>
      <label class="check-row">
        <span>自动无损归档陈旧 CLI 会话 DB（>48h）</span>
        <input id="cfg-auto-cli" type="checkbox" />
      </label>
      <label class="check-row">
        <span>自动清理孤儿 Sidecar / MCP（PPID=1）</span>
        <input id="cfg-auto-orphan" type="checkbox" />
      </label>
      <label class="check-row">
        <span>高风险时发送 macOS 桌面通知</span>
        <input id="cfg-notify" type="checkbox" />
      </label>
      <div style="display:flex;justify-content:flex-end;gap:6px;">
        <button id="btn-save-cfg" class="btn primary xs">保存并同步至 LaunchAgent</button>
      </div>
    </section>

    <main class="content">
      <div id="toast" class="toast" hidden></div>
      <div id="alert-box" class="alert-box" hidden></div>

      <section class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label"><span>language_server</span><span id="kpi-gomem-tag" class="tag">--</span></div>
          <div id="kpi-ls-mem" class="kpi-value">-- MB</div>
          <div id="kpi-ls-sub" class="kpi-sub">斜率 -- · 运行 --</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><span>文件句柄 (FD)</span><span id="kpi-closed-tag" class="tag">CLOSED 0</span></div>
          <div id="kpi-ls-fds" class="kpi-value">--</div>
          <div id="kpi-fds-sub" class="kpi-sub">brain -- · db -- · cli --</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><span>RPC 轮询速率</span><span id="kpi-active-tag" class="tag">0 活跃</span></div>
          <div id="kpi-rpc" class="kpi-value">-- /分</div>
          <div id="kpi-rpc-sub" class="kpi-sub">ListConversations 近 1 分钟</div>
        </div>
        <div class="kpi">
          <div class="kpi-label"><span>AG 总内存 / Swap</span><span id="kpi-self-tag" class="tag">自身 --</span></div>
          <div id="kpi-total" class="kpi-value">-- MB</div>
          <div id="kpi-swap-sub" class="kpi-sub">Swap -- / -- MB</div>
        </div>
      </section>

      <section class="actions-row">
        <button id="btn-gc-all" class="btn primary">温和 V8 垃圾回收</button>
        <button id="btn-heal-now" class="btn">立即安全体检自愈</button>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="card-title">内存与 FD 趋势</span>
          <span id="trend-meta" class="card-meta">蓝: LS 内存 · 绿: FD</span>
        </div>
        <div id="spark-wrap" class="spark-wrap"></div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="card-title">Go 内存软上限守护</span>
          <span id="launcher-badge" class="tag">--</span>
        </div>
        <div id="launcher-desc" class="row-sub">检查启动器 GOMEMLIMIT / GOGC 注入状态...</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button id="btn-heal-launcher" class="btn xs">同步/补齐启动器上限</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="card-title">插件 Sidecar 与进程占用</span>
          <span id="procs-meta" class="card-meta">绝不中断活跃会话</span>
        </div>
        <div id="sidecar-list" class="list"></div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="card-title">Electron 窗口 JS Heap</span>
          <span id="heap-meta" class="card-meta">--</span>
        </div>
        <div id="heap-list" class="list"></div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="card-title">FD 热点与无损归档</span>
          <span id="hotspot-meta" class="card-meta">--</span>
        </div>
        <div id="hotspot-list" class="list"></div>
        <div id="archive-list" class="list"></div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="card-title">系统级 LaunchAgent 兜底守护</span>
          <span id="launchd-badge" class="tag">--</span>
        </div>
        <div id="launchd-desc" class="row-sub">--</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button id="btn-launchd-toggle" class="btn xs">--</button>
          <button id="btn-launchd-run" class="btn xs">立即跑一次系统巡检</button>
        </div>
        <div id="alerts-log" class="log-box" hidden></div>
      </section>

      <div class="footer-note">Memory Guard v${version} · 零 ListConversations RPC · 零 SQLite 打开 · 零 vmmap 暂停</div>
    </main>
  </div>

  <script>
    (() => {
      const tokenParam = new URLSearchParams(window.location.search).get('token') || '';
      const headers = (isJson = false) => {
        const h = {};
        if (tokenParam) h['x-sidecar-token'] = tokenParam;
        if (isJson) h['Content-Type'] = 'application/json';
        return h;
      };
      const api = async (path, opts = {}) => {
        const isPost = opts.method === 'POST';
        const url = tokenParam && !path.includes('token=')
          ? path + (path.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(tokenParam)
          : path;
        const res = await fetch(url, { ...opts, headers: { ...headers(isPost), ...(opts.headers || {}) } });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data;
      };

      let latestData = null;
      let pollInFlight = false;
      let pollTimer = null;
      let toastTimer = null;

      const el = id => document.getElementById(id);
      const fmtMb = v => (Number.isFinite(Number(v)) ? (Number(v) >= 1024 ? (Number(v)/1024).toFixed(2) + ' GB' : Math.round(Number(v)) + ' MB') : '--');

      function showToast(msg) {
        const box = el('toast');
        box.textContent = msg;
        box.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { box.hidden = true; }, 4500);
      }

      function renderSparkline(history) {
        const wrap = el('spark-wrap');
        if (!Array.isArray(history) || history.length < 2) {
          wrap.innerHTML = '<div class="empty" style="padding:16px 6px;text-align:center;">正在累积趋势数据点...</div>';
          return;
        }
        const w = 320, h = 52, pad = 4;
        const mems = history.map(p => Number(p.ls_mem_mb) || 0);
        const fds = history.map(p => Number(p.ls_fds) || 0);
        const maxMem = Math.max(500, ...mems);
        const maxFd = Math.max(500, ...fds);
        const toPts = (vals, maxV) => vals.map((v, i) => {
          const x = pad + (i / Math.max(1, vals.length - 1)) * (w - pad * 2);
          const y = h - pad - (v / maxV) * (h - pad * 2);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        wrap.innerHTML =
          '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="100%" preserveAspectRatio="none">' +
          '<polyline fill="none" stroke="#10b981" stroke-opacity="0.7" stroke-width="1.6" points="' + toPts(fds, maxFd) + '" />' +
          '<polyline fill="none" stroke="#3b82f6" stroke-width="2" points="' + toPts(mems, maxMem) + '" />' +
          '</svg>';
        el('trend-meta').textContent = '近 ' + history.length + ' 次 · 峰 ' + fmtMb(maxMem) + ' / ' + maxFd + ' FD';
      }

      function syncSettingsForm(cfg) {
        if (!cfg) return;
        el('cfg-gomem').value = cfg.default_gomemlimit || '3072MiB';
        el('cfg-gogc').value = cfg.default_gogc || '50';
        el('cfg-lswarn').value = cfg.ls_mem_warn_mb || 3200;
        el('cfg-pngth').value = cfg.brain_png_archive_threshold || 250;
        el('cfg-auto-png').checked = Boolean(cfg.auto_archive_idle_brain_pngs);
        el('cfg-auto-cli').checked = Boolean(cfg.auto_archive_stale_cli_dbs);
        el('cfg-auto-orphan').checked = Boolean(cfg.auto_cleanup_orphan_sidecars);
        el('cfg-notify').checked = Boolean(cfg.enable_notifications);
      }

      function render(data) {
        latestData = data;
        const snap = data.snapshot || {};
        const ls = snap.language_server;
        const pill = el('status-pill');
        pill.dataset.status = snap.status || 'HEALTHY';
        el('status-text').textContent = snap.status === 'CRITICAL' ? '高风险' : (snap.status === 'WARN' ? '偏高预警' : '健康');

        const alertBox = el('alert-box');
        const allAlerts = [...(snap.criticals || []).map(x => '[严重] ' + x), ...(snap.warnings || []).map(x => '[提醒] ' + x)];
        if (allAlerts.length > 0) {
          alertBox.hidden = false;
          alertBox.dataset.level = snap.criticals?.length ? 'CRITICAL' : 'WARN';
          alertBox.textContent = '';
          for (const msg of allAlerts) {
            const d = document.createElement('div');
            d.textContent = msg;
            alertBox.appendChild(d);
          }
        } else {
          alertBox.hidden = true;
        }

        // KPIs
        el('kpi-ls-mem').textContent = ls ? fmtMb(ls.mem_mb) : '未运行';
        const slopeTxt = data.slopeMbPerHour === null || data.slopeMbPerHour === undefined
          ? '斜率采集ing'
          : (data.slopeMbPerHour > 0 ? '+' + data.slopeMbPerHour : String(data.slopeMbPerHour)) + ' MB/h';
        el('kpi-ls-sub').textContent = ls ? (slopeTxt + ' · 运行 ' + ls.etime) : '--';
        const gomemTag = el('kpi-gomem-tag');
        if (ls?.has_gomemlimit) {
          gomemTag.className = 'tag ok';
          gomemTag.textContent = '上限 ' + (ls.gomemlimit_value || 'ON');
        } else {
          gomemTag.className = 'tag warn';
          gomemTag.textContent = '待下次重启生效';
        }

        el('kpi-ls-fds').textContent = ls ? String(ls.total_fds) : '--';
        el('kpi-fds-sub').textContent = ls ? ('brain ' + ls.brain_fds + ' · db ' + ls.conv_db_fds + ' · cli ' + ls.cli_conv_fds) : '--';
        const closedTag = el('kpi-closed-tag');
        const closedN = ls?.closed_sockets || 0;
        closedTag.className = 'tag ' + (closedN >= 50 ? 'crit' : (closedN > 0 ? 'warn' : 'ok'));
        closedTag.textContent = 'CLOSED ' + closedN;

        el('kpi-rpc').textContent = (snap.rpc_listconv_rpm ?? 0) + ' /分';
        el('kpi-active-tag').textContent = (snap.active_conversations_15m ?? 0) + ' 活跃';
        el('kpi-active-tag').className = 'tag ' + ((snap.active_conversations_15m || 0) > 0 ? 'ok' : '');

        el('kpi-total').textContent = fmtMb(snap.ag_total_mb);
        el('kpi-swap-sub').textContent = 'Swap ' + fmtMb(snap.swap?.used_mb) + ' / ' + fmtMb(snap.swap?.total_mb);
        const selfProc = (snap.sidecars || []).find(s => s.isSelf);
        el('kpi-self-tag').textContent = '自身 ' + (selfProc ? fmtMb(selfProc.mem_mb) : '<40 MB');
        el('kpi-self-tag').className = 'tag ok';

        renderSparkline(data.history);

        // Launcher guard
        const lg = snap.launcher_guard || {};
        const lb = el('launcher-badge');
        lb.className = 'tag ' + (lg.present && lg.synced ? 'ok' : 'warn');
        lb.textContent = lg.present ? (lg.synced ? '已注入 ' + lg.gomemlimit : '配置待同步') : '未注入';
        el('launcher-desc').textContent = ls?.has_gomemlimit
          ? ('当前 language_server 已受 GOMEMLIMIT=' + ls.gomemlimit_value + ' 硬保护。')
          : (lg.present
              ? ('启动器已配置 GOMEMLIMIT=' + lg.gomemlimit + ' / GOGC=' + lg.gogc + '；当前活跃会话 ' + (snap.active_conversations_15m || 0) + ' 个，空闲后通过 Antigravity (Powertools).app 重启即生效。')
              : '点击下方按钮向 Powertools macOS 启动器安全注入 Go 内存软上限。');

        // Sidecars & core procs
        const scList = el('sidecar-list');
        scList.textContent = '';
        const items = [
          ...(snap.sidecars || []).map(s => ({
            title: s.name + (s.isSelf ? '（本插件）' : (s.isOrphan ? '（孤儿）' : '')),
            sub: 'PID ' + s.pid + ' · RSS ' + fmtMb(s.rss_mb) + ' · 运行 ' + s.etime,
            mem: s.mem_mb,
            restartable: s.restartable,
            pid: s.pid
          })),
          {
            title: 'Renderer 进程组 (' + (snap.renderers?.count || 0) + ')',
            sub: '单窗口峰值 ' + fmtMb(snap.renderers?.max_mb),
            mem: snap.renderers?.total_mb || 0,
            restartable: false
          },
          {
            title: 'GPU Helper & 主进程',
            sub: 'GPU ' + fmtMb(snap.gpu_mb) + ' · Main ' + fmtMb(snap.ag_main_mb),
            mem: (snap.gpu_mb || 0) + (snap.ag_main_mb || 0),
            restartable: false
          }
        ];
        for (const it of items) {
          const r = document.createElement('div');
          r.className = 'row';
          r.innerHTML =
            '<div class="row-main"><div class="row-title"></div><div class="row-sub"></div></div>' +
            '<div class="row-right"><span class="mem-val"></span></div>';
          r.querySelector('.row-title').textContent = it.title;
          r.querySelector('.row-sub').textContent = it.sub;
          r.querySelector('.mem-val').textContent = fmtMb(it.mem);
          if (it.restartable) {
            const b = document.createElement('button');
            b.className = 'btn xs';
            b.textContent = '单独重启';
            b.onclick = async () => {
              if (!window.confirm('确定优雅重启 Sidecar「' + it.title + '」(PID ' + it.pid + ')？\\n不会影响 language_server 或任何正在执行的会话。')) return;
              b.disabled = true;
              try {
                const res = await api('/api/action/restart-sidecar', { method: 'POST', body: JSON.stringify({ pid: it.pid }) });
                showToast(res.message || '已发送优雅重启信号');
                setTimeout(() => void poll(true), 2000);
              } catch (err) {
                showToast('重启失败：' + err.message);
              } finally {
                b.disabled = false;
              }
            };
            r.querySelector('.row-right').appendChild(b);
          }
          scList.appendChild(r);
        }

        // Renderer JS Heaps
        const heaps = data.rendererHeaps || {};
        el('heap-meta').textContent = heaps.available
          ? ('CDP :' + heaps.port + ' · ' + fmtMb(heaps.totalUsedMb) + ' / ' + fmtMb(heaps.totalHeapMb))
          : '未连接调试端口';
        const hList = el('heap-list');
        hList.textContent = '';
        if (!heaps.available || !(heaps.targets || []).length) {
          hList.innerHTML = '<div class="empty">通过 Antigravity (Powertools).app 启动后可查看各窗口 V8 堆并执行温和 GC。</div>';
        } else {
          for (const t of heaps.targets.slice(0, 6)) {
            const r = document.createElement('div');
            r.className = 'row';
            r.innerHTML =
              '<div class="row-main"><div class="row-title"></div><div class="row-sub"></div></div>' +
              '<div class="row-right"><span class="mem-val"></span><button class="btn xs">GC</button></div>';
            r.querySelector('.row-title').textContent = t.label || t.id;
            r.querySelector('.row-sub').textContent = t.kind + ' · Total ' + fmtMb(t.totalMb);
            r.querySelector('.mem-val').textContent = t.usedMb === null ? '--' : fmtMb(t.usedMb);
            const btn = r.querySelector('button');
            btn.onclick = async () => {
              btn.disabled = true;
              try {
                const res = await api('/api/action/gc', { method: 'POST', body: JSON.stringify({ targetId: t.id }) });
                showToast('温和 V8 GC 完成：释放 ' + res.reclaimedUsedMb + ' MB（页面未刷新）');
                void poll(true);
              } catch (err) {
                showToast('GC 失败：' + err.message);
              } finally {
                btn.disabled = false;
              }
            };
            hList.appendChild(r);
          }
        }

        // FD Hotspots & Archives
        const hs = data.hotspots || {};
        el('hotspot-meta').textContent = 'CLI DB: ' + (hs.cliDbCount || 0) + ' 个 (陈旧 ' + (hs.cliStaleCount || 0) + ')';
        const hsList = el('hotspot-list');
        hsList.textContent = '';
        const topBrains = (hs.brainHotspots || []).slice(0, 4);
        if (!topBrains.length) {
          hsList.innerHTML = '<div class="empty">当前 brain/ 无高密度 PNG 拆帧热点，非常干净。</div>';
        } else {
          for (const b of topBrains) {
            const r = document.createElement('div');
            r.className = 'row';
            r.innerHTML =
              '<div class="row-main"><div class="row-title"></div><div class="row-sub"></div></div>' +
              '<div class="row-right"></div>';
            r.querySelector('.row-title').textContent = 'brain/' + b.conversationId.slice(0, 14) + '…';
            r.querySelector('.row-sub').textContent = b.pngCount + ' 张 PNG · ' + b.sizeMb + ' MB · 空闲 ' + b.idleHours + 'h';
            const right = r.querySelector('.row-right');
            if (!b.isIdle) {
              right.innerHTML = '<span class="tag ok">活跃保护</span>';
            } else {
              const btn = document.createElement('button');
              btn.className = 'btn xs';
              btn.textContent = '无损归档';
              btn.onclick = async () => {
                btn.disabled = true;
                try {
                  const res = await api('/api/action/archive', { method: 'POST', body: JSON.stringify({ conversationId: b.conversationId }) });
                  showToast(res.ok ? ('已无损归档 ' + res.archived[0].pngCount + ' 张 PNG') : '会话不符合空闲条件或无 PNG');
                  void poll(true);
                } catch (err) {
                  showToast('归档失败：' + err.message);
                } finally {
                  btn.disabled = false;
                }
              };
              right.appendChild(btn);
            }
            hsList.appendChild(r);
          }
        }

        const arList = el('archive-list');
        arList.textContent = '';
        const brainArchives = data.archives?.brainArchives || [];
        if (brainArchives.length > 0) {
          for (const a of brainArchives.slice(0, 4)) {
            const r = document.createElement('div');
            r.className = 'row';
            r.innerHTML =
              '<div class="row-main"><div class="row-title"></div><div class="row-sub"></div></div>' +
              '<div class="row-right"><button class="btn xs">还原</button></div>';
            r.querySelector('.row-title').textContent = '归档: ' + a.name;
            r.querySelector('.row-sub').textContent = fmtMb(a.sizeMb) + ' · 会话 ' + a.conversationId.slice(0, 12) + '…';
            const btn = r.querySelector('button');
            btn.onclick = async () => {
              if (!window.confirm('确定将 ' + a.name + ' 解压还原回 brain/' + a.conversationId + '？')) return;
              btn.disabled = true;
              try {
                const res = await api('/api/action/restore', { method: 'POST', body: JSON.stringify({ archiveId: a.id }) });
                showToast('已还原 ' + res.restoredCount + ' 个文件');
                void poll(true);
              } catch (err) {
                showToast('还原失败：' + err.message);
              } finally {
                btn.disabled = false;
              }
            };
            arList.appendChild(r);
          }
        }

        // LaunchAgent
        const la = data.launchAgent || {};
        const laBadge = el('launchd-badge');
        laBadge.className = 'tag ' + (la.loaded ? 'ok' : 'warn');
        laBadge.textContent = la.loaded ? ('运行中 · 每 ' + Math.round((la.intervalSec || 900)/60) + 'm') : (la.installed ? '已停用' : '未安装');
        el('launchd-desc').textContent = la.installed
          ? ('标签: ' + la.label + ' · 状态: ' + la.state + (la.lastExitCode !== null && la.lastExitCode !== undefined ? (' · 上次退出码 ' + la.lastExitCode) : ''))
          : '系统级 LaunchAgent 尚未安装。';
        const toggleBtn = el('btn-launchd-toggle');
        toggleBtn.textContent = la.loaded ? '停用 LaunchAgent' : '启用 LaunchAgent';
        toggleBtn.disabled = !la.installed;
        el('btn-launchd-run').disabled = !la.scriptExists;

        const logBox = el('alerts-log');
        if (Array.isArray(la.recentAlerts) && la.recentAlerts.length > 0) {
          logBox.hidden = false;
          logBox.textContent = la.recentAlerts.slice(0, 8).join('\\n');
        } else {
          logBox.hidden = true;
        }
      }

      function scheduleNext() {
        if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
        if (document.hidden) return;
        pollTimer = setTimeout(() => { void poll(false); }, 10000);
      }

      async function poll(force = false) {
        if (pollInFlight) return;
        pollInFlight = true;
        try {
          const data = await api('/api/state' + (force ? '?force=1' : ''));
          render(data);
          if (el('settings-drawer').hidden) syncSettingsForm(data.config);
        } catch {} finally {
          pollInFlight = false;
          scheduleNext();
        }
      }

      el('btn-refresh').onclick = () => void poll(true);
      el('btn-settings').onclick = () => {
        const d = el('settings-drawer');
        const nextOpen = d.hidden;
        d.hidden = !nextOpen;
        el('btn-settings').setAttribute('aria-expanded', String(nextOpen));
        if (nextOpen && latestData?.config) syncSettingsForm(latestData.config);
      };

      el('btn-save-cfg').onclick = async () => {
        const btn = el('btn-save-cfg');
        btn.disabled = true;
        try {
          const patch = {
            default_gomemlimit: el('cfg-gomem').value,
            default_gogc: el('cfg-gogc').value,
            ls_mem_warn_mb: Number(el('cfg-lswarn').value),
            brain_png_archive_threshold: Number(el('cfg-pngth').value),
            auto_archive_idle_brain_pngs: el('cfg-auto-png').checked,
            auto_archive_stale_cli_dbs: el('cfg-auto-cli').checked,
            auto_cleanup_orphan_sidecars: el('cfg-auto-orphan').checked,
            enable_notifications: el('cfg-notify').checked
          };
          await api('/api/config', { method: 'POST', body: JSON.stringify(patch) });
          await api('/api/action/heal-launcher', { method: 'POST', body: '{}' });
          showToast('配置已保存并同步至 LaunchAgent 与启动器');
          el('settings-drawer').hidden = true;
          el('btn-settings').setAttribute('aria-expanded', 'false');
          void poll(true);
        } catch (err) {
          showToast('保存失败：' + err.message);
        } finally {
          btn.disabled = false;
        }
      };

      el('btn-gc-all').onclick = async () => {
        const btn = el('btn-gc-all');
        btn.disabled = true;
        try {
          const res = await api('/api/action/gc', { method: 'POST', body: '{}' });
          showToast(res.ok
            ? ('温和 V8 GC 完成（' + res.gcCount + ' 窗口）：释放 ' + res.reclaimedUsedMb + ' MB 使用堆 / ' + res.reclaimedTotalMb + ' MB 总堆')
            : ('无法连接调试端口：' + res.reason));
          void poll(true);
        } catch (err) {
          showToast('GC 失败：' + err.message);
        } finally {
          btn.disabled = false;
        }
      };

      el('btn-heal-now').onclick = async () => {
        const btn = el('btn-heal-now');
        btn.disabled = true;
        try {
          const res = await api('/api/action/heal', { method: 'POST', body: '{}' });
          const summary = [
            '孤儿清理 ' + (res.orphansCleaned?.length || 0),
            'PNG 归档 ' + (res.brainArchived?.length || 0) + ' 目录',
            'CLI DB 归档 ' + (res.cliArchived?.archivedCount || 0),
            '清理 spills ' + (res.spillsRemoved || 0)
          ].join(' · ');
          showToast('体检自愈完成：' + summary);
          void poll(true);
        } catch (err) {
          showToast('体检失败：' + err.message);
        } finally {
          btn.disabled = false;
        }
      };

      el('btn-heal-launcher').onclick = async () => {
        const btn = el('btn-heal-launcher');
        btn.disabled = true;
        try {
          const res = await api('/api/action/heal-launcher', { method: 'POST', body: '{}' });
          showToast(res.ok ? ('启动器上限已就绪：GOMEMLIMIT=' + res.gomemlimit + ', GOGC=' + res.gogc) : ('处理失败：' + (res.error || res.status)));
          void poll(true);
        } catch (err) {
          showToast('操作失败：' + err.message);
        } finally {
          btn.disabled = false;
        }
      };

      el('btn-launchd-toggle').onclick = async () => {
        const btn = el('btn-launchd-toggle');
        const targetEnable = !latestData?.launchAgent?.loaded;
        btn.disabled = true;
        try {
          const res = await api('/api/action/launchd-toggle', { method: 'POST', body: JSON.stringify({ enabled: targetEnable }) });
          showToast(res.ok ? (targetEnable ? '已启用 LaunchAgent 兜底守护' : '已停用 LaunchAgent') : ('操作失败：' + res.error));
          void poll(true);
        } catch (err) {
          showToast('操作失败：' + err.message);
        } finally {
          btn.disabled = false;
        }
      };

      el('btn-launchd-run').onclick = async () => {
        const btn = el('btn-launchd-run');
        btn.disabled = true;
        try {
          const res = await api('/api/action/launchd-run', { method: 'POST', body: '{}' });
          showToast(res.ok ? '系统级守护巡检执行完成' : ('执行失败：' + res.error));
          void poll(true);
        } catch (err) {
          showToast('执行失败：' + err.message);
        } finally {
          btn.disabled = false;
        }
      };

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) void poll(false);
        else if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      });

      void poll(true);
    })();
  </script>
</body>
</html>`;
}

export function startSidecarServer({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  version = PKG_VERSION,
  guardService,
  configStore,
  env = process.env,
  standalone = false
} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve({ port: 0, close: async () => {} });
  }

  const preloadJs = findSidecarPreloadJs(env);
  const cleanToken = typeof token === 'string' ? token.trim() : '';

  const isAuthorized = (req, url) => {
    if (standalone || !cleanToken) return true;
    if (url.pathname === '/preload.js' || url.pathname === '/health') return true;
    const rawHeader = req.headers['x-sidecar-token'];
    const provided = String((Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) || url.searchParams.get('token') || '');
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(cleanToken, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const json = (res, code, payload) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      json(res, 200, { ok: true, version, pid: process.pid, rssMb: Number((process.memoryUsage().rss / 1048576).toFixed(1)) });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(preloadJs);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderPanelHtml({ version, standalone }));
      return;
    }

    if (!isAuthorized(req, url)) {
      json(res, 401, { error: 'unauthorized' });
      return;
    }

    try {
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const force = url.searchParams.get('force') === '1';
        const state = await guardService.getFullState({ force });
        json(res, 200, { version, ...state });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/config') {
        const patch = await readJsonBody(req);
        const config = configStore.update(patch);
        json(res, 200, { ok: true, config });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/gc') {
        const body = await readJsonBody(req);
        const result = await guardService.runRendererGc(String(body?.targetId || ''));
        json(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/heal') {
        const result = await guardService.runSafeAutoHeal({ manual: true });
        json(res, 200, { ok: true, ...result });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/heal-launcher') {
        const result = await guardService.healLauncher();
        json(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/restart-sidecar') {
        const body = await readJsonBody(req);
        const result = await guardService.restartSidecar(body?.pid);
        json(res, result.ok ? 200 : 400, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/archive') {
        const body = await readJsonBody(req);
        const result = await guardService.archiveConversation(String(body?.conversationId || ''));
        json(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/restore') {
        const body = await readJsonBody(req);
        const result = await guardService.restoreArchive(String(body?.archiveId || ''));
        json(res, result.ok ? 200 : 400, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/launchd-toggle') {
        const body = await readJsonBody(req);
        const result = await guardService.toggleLaunchAgent(Boolean(body?.enabled));
        json(res, result.ok ? 200 : 400, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/action/launchd-run') {
        const result = await guardService.triggerLaunchAgent();
        json(res, result.ok ? 200 : 400, result);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      json(res, 500, { error: err?.message || 'internal error' });
    }
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({
        port: typeof addr === 'object' && addr ? addr.port : port,
        close: () => new Promise(done => {
          server.closeAllConnections?.();
          server.close(() => done());
        })
      });
    });
  });
}
