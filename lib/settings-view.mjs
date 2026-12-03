import { renderFoundationCss, renderHostThemeSyncScript, renderIcon, renderLoader } from './ui-foundation.mjs';

// Antigravity 原生「设置 → 内存守护」完整页面
// 严格复刻 Antigravity「通用」设置页视觉：纯白画布、大标题 + 副说明、12px 浅描边分组、
// 淡冰蓝选中态档位卡片、全圆角胶囊分段滑块与拉伸开关。
export function renderSettingsHtml({ standalone = false } = {}) {
  const iconCheck = renderIcon('check', 14);
  const iconShield = renderIcon('shield', 18);
  const iconCpu = renderIcon('cpu', 18);
  const iconArchive = renderIcon('archive', 16);
  const loaderArc = renderLoader('arc', 'xs');
  const loaderMatrix = renderLoader('matrix', 'xs');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>内存守护设置</title>
  ${standalone ? '' : '<script src="/preload.js"></script>'}
  <style>
    ${renderFoundationCss()}

    [hidden] { display: none !important; }
    html, body {
      height: 100%;
      overflow: hidden;
      overscroll-behavior-y: none;
      background: var(--sn-canvas);
      color: var(--sn-label);
      font: 400 13px/20px var(--sn-sans);
      -webkit-font-smoothing: antialiased;
    }
    .st-scroll {
      height: 100dvh;
      overflow-y: auto;
      padding: 28px 32px 48px;
    }
    .st-wrap {
      max-width: 660px;
      display: flex;
      flex-direction: column;
      gap: 24px;
      animation: mg-pane-in 200ms var(--sn-ease-out-strong);
    }

    /* 页头：对齐 Antigravity 设置「通用」大标题 + 副说明 */
    .st-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
    }
    .st-title {
      font: 600 22px/30px var(--sn-sans);
      letter-spacing: -.015em;
      color: var(--sn-label);
    }
    .st-lead {
      margin-top: 4px;
      font: 400 13px/20px var(--sn-sans);
      color: var(--sn-label3);
    }

    /* 分组标题 */
    .st-sec {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .st-sec-hd {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }
    .st-sec-title {
      font: 600 14px/20px var(--sn-sans);
      color: var(--sn-label);
    }
    .st-sec-desc {
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label3);
    }

    /* 淡冰蓝可选模式卡片（复刻「日常工作 / 软件开发」双选卡片） */
    .st-preset-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    .st-preset {
      all: unset;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 14px 16px;
      border-radius: var(--sn-r-lg);
      background: var(--sn-raised);
      box-shadow: inset 0 0 0 1px var(--sn-line-control);
      cursor: pointer;
      text-align: left;
      transition: transform 110ms var(--sn-ease-out), background-color 160ms var(--sn-ease-out), box-shadow 160ms var(--sn-ease-out);
    }
    @media (hover: hover) {
      .st-preset:hover:not([aria-checked="true"]) {
        background: var(--sn-sunken);
        box-shadow: inset 0 0 0 1px var(--sn-line-control-hover);
      }
    }
    .st-preset:active { transform: scale(.985); }
    .st-preset[aria-checked="true"] {
      background: var(--sn-accent-tint);
      box-shadow: inset 0 0 0 1.5px var(--sn-accent-line);
    }
    .st-preset:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 2px; }
    .st-preset-ic {
      color: var(--sn-label2);
      margin-bottom: 2px;
      transition: color 160ms var(--sn-ease-out);
    }
    .st-preset[aria-checked="true"] .st-preset-ic { color: var(--sn-accent); }
    .st-preset-name {
      font: 600 14px/20px var(--sn-sans);
      color: var(--sn-label);
    }
    .st-preset-sub {
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label3);
    }

    /* Antigravity 原生 12px 圆角浅描边分组容器 */
    .st-group {
      background: var(--sn-raised);
      border-radius: var(--sn-r-lg);
      box-shadow: inset 0 0 0 1px var(--sn-line), var(--sn-card-shadow);
      padding: 4px 16px;
    }
    .st-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 14px 0;
      min-height: 60px;
    }
    .st-row + .st-row {
      border-top: 1px solid var(--sn-line);
    }
    .st-row-main {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .st-row-title {
      font: 500 13px/20px var(--sn-sans);
      color: var(--sn-label);
    }
    .st-row-sub {
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label3);
      font-variant-numeric: tabular-nums;
    }
    .st-row-right {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .st-unit {
      font: 400 12px/16px var(--sn-sans);
      color: var(--sn-label3);
      white-space: nowrap;
    }
    .st-inline-tag {
      font: 500 12px/18px var(--sn-sans);
      color: var(--sn-label3);
      white-space: nowrap;
    }
    .st-inline-tag.is-ok { color: var(--sn-success); }
    .st-inline-tag.is-warn { color: var(--sn-warning); }

    /* 归档热点子列表行 */
    .st-sub-list {
      display: flex;
      flex-direction: column;
    }
    .st-item-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 0;
      border-top: 1px solid var(--sn-line);
    }
    .st-item-row:first-child { border-top: 0; }
    .st-item-ic {
      width: 28px;
      height: 28px;
      border-radius: var(--sn-r-md);
      background: var(--sn-badge-bg);
      box-shadow: inset 0 0 0 1px var(--sn-badge-line);
      color: var(--sn-label2);
      display: grid;
      place-items: center;
      flex: none;
    }
    .st-empty {
      padding: 14px 0;
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label3);
    }

    @media (max-width: 560px) {
      .st-scroll { padding: 16px 16px 32px; }
      .st-preset-grid { grid-template-columns: 1fr; }
      .st-row { flex-wrap: wrap; gap: 10px; }
    }
  </style>
</head>
<body>
  <div class="st-scroll">
    <div class="st-wrap">
      <header class="st-head">
        <div>
          <h1 class="st-title">内存守护</h1>
          <p class="st-lead">自动防止后台核心引擎内存膨胀、句柄滞留与缓存堆积，全程不中断当前正在进行的会话。</p>
        </div>
      </header>

      <!-- 守护模式（复刻 Antigravity 设置顶部双选模式卡片） -->
      <section class="st-sec">
        <div class="st-sec-hd">
          <span class="st-sec-title">保护强度</span>
          <span id="preset-status" class="st-sec-desc">--</span>
        </div>
        <div class="st-preset-grid" role="radiogroup" aria-label="内存保护强度">
          <button id="preset-balanced" type="button" class="sn-card st-preset" role="radio" aria-checked="true" data-gomem="3072MiB" data-gogc="50">
            <span class="st-preset-ic">${iconShield}</span>
            <span class="st-preset-name">平衡守护</span>
            <span class="st-preset-sub">核心引擎上限 3&nbsp;GB，温和回收，兼顾响应速度与稳定性。</span>
          </button>
          <button id="preset-strict" type="button" class="sn-card st-preset" role="radio" aria-checked="false" data-gomem="2048MiB" data-gogc="35">
            <span class="st-preset-ic">${iconCpu}</span>
            <span class="st-preset-name">紧缩省内存</span>
            <span class="st-preset-sub">核心引擎上限 2&nbsp;GB，更积极触发内存回收，适合小内存设备。</span>
          </button>
        </div>
      </section>

      <!-- 核心引擎内存上限 -->
      <section class="st-sec">
        <div class="st-sec-hd">
          <span class="st-sec-title">核心引擎限制</span>
          <span id="launcher-state" class="st-inline-tag">--</span>
        </div>
        <div class="st-group">
          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">内存软上限</div>
              <div class="st-row-sub">超出上限后后台核心引擎会主动加快回收（GOMEMLIMIT）。</div>
            </div>
            <div class="st-row-right">
              <div id="seg-gomem" class="sn-seg" role="tablist" aria-label="核心引擎内存软上限">
                <span class="sn-thumb" aria-hidden="true"></span>
                <button type="button" role="tab" data-val="2048MiB" aria-selected="false">2&nbsp;GB</button>
                <button type="button" role="tab" data-val="2560MiB" aria-selected="false">2.5&nbsp;GB</button>
                <button type="button" role="tab" data-val="3072MiB" aria-selected="true">3&nbsp;GB</button>
                <button type="button" role="tab" data-val="4096MiB" aria-selected="false">4&nbsp;GB</button>
              </div>
            </div>
          </div>

          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">回收积极度</div>
              <div class="st-row-sub">数值越小回收越早、内存更省；50 为推荐平衡值（GOGC）。</div>
            </div>
            <div class="st-row-right">
              <div id="seg-gogc" class="sn-seg" role="tablist" aria-label="回收积极度">
                <span class="sn-thumb" aria-hidden="true"></span>
                <button type="button" role="tab" data-val="35" aria-selected="false">35</button>
                <button type="button" role="tab" data-val="50" aria-selected="true">50</button>
                <button type="button" role="tab" data-val="75" aria-selected="false">75</button>
                <button type="button" role="tab" data-val="100" aria-selected="false">100</button>
              </div>
            </div>
          </div>

          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">内存预警阈值</div>
              <div id="launcher-desc" class="st-row-sub">核心引擎超过该内存时在顶栏轻提示。</div>
            </div>
            <div class="st-row-right">
              <input id="cfg-lswarn" class="sn-input" type="number" min="512" max="16384" step="128" aria-label="内存预警阈值" />
              <span class="st-unit">MB</span>
              <button id="btn-sync-launcher" type="button" class="sn-btn sn-secondary sn-sm">
                <span class="sn-txt">同步启动器</span>
                <span class="mg-busy-layer">${loaderArc}</span>
                <span class="mg-ok-layer">${iconCheck}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 自动治理策略 -->
      <section class="st-sec">
        <div class="st-sec-hd">
          <span class="st-sec-title">自动防护与无损归档</span>
          <span id="save-hint" class="st-sec-desc">所有更改即时保存</span>
        </div>
        <div class="st-group">
          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">自动归档空闲会话图片</div>
              <div class="st-row-sub">会话超过 6 小时未活动且图片超过阈值时无损打包压缩，可随时还原。</div>
            </div>
            <div class="st-row-right">
              <input id="cfg-pngth" class="sn-input" type="number" min="50" max="5000" step="50" aria-label="图片归档阈值" />
              <span class="st-unit">张</span>
              <label class="sn-switch" aria-label="自动归档空闲会话图片">
                <input id="cfg-auto-png" type="checkbox" />
                <span class="sn-track"><span class="sn-knob"></span></span>
              </label>
            </div>
          </div>

          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">自动归档陈旧命令行记录</div>
              <div class="st-row-sub">保留最新 20 个命令行会话数据库，超过 48 小时的旧库无损移至归档目录。</div>
            </div>
            <div class="st-row-right">
              <label class="sn-switch" aria-label="自动归档陈旧命令行记录">
                <input id="cfg-auto-cli" type="checkbox" />
                <span class="sn-track"><span class="sn-knob"></span></span>
              </label>
            </div>
          </div>

          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">自动回收残留孤儿进程</div>
              <div class="st-row-sub">仅清理已脱离主程序的闲置辅助进程，绝不触碰运行中的活跃插件与会话。</div>
            </div>
            <div class="st-row-right">
              <label class="sn-switch" aria-label="自动回收残留孤儿进程">
                <input id="cfg-auto-orphan" type="checkbox" />
                <span class="sn-track"><span class="sn-knob"></span></span>
              </label>
            </div>
          </div>

          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">高风险系统通知</div>
              <div class="st-row-sub">检测到严重内存膨胀或句柄接近上限时弹出 macOS 桌面提醒。</div>
            </div>
            <div class="st-row-right">
              <label class="sn-switch" aria-label="高风险系统通知">
                <input id="cfg-notify" type="checkbox" />
                <span class="sn-track"><span class="sn-knob"></span></span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <!-- 系统级后台守护 -->
      <section class="st-sec">
        <div class="st-sec-hd">
          <span class="st-sec-title">系统级兜底守护</span>
          <span id="launchd-meta" class="st-sec-desc">--</span>
        </div>
        <div class="st-group">
          <div class="st-row">
            <div class="st-row-main">
              <div class="st-row-title">macOS 定时后台巡检</div>
              <div id="launchd-sub" class="st-row-sub">即使未打开监控面板，也会在后台按低优先级自动巡检防泄漏。</div>
            </div>
            <div class="st-row-right">
              <button id="btn-launchd-run" type="button" class="sn-btn sn-secondary sn-sm">
                <span class="sn-txt">立即巡检</span>
                <span class="mg-busy-layer">${loaderMatrix}</span>
                <span class="mg-ok-layer">${iconCheck}</span>
              </button>
              <label class="sn-switch" aria-label="启用 macOS 定时后台巡检">
                <input id="sw-launchd" type="checkbox" />
                <span class="sn-track"><span class="sn-knob"></span></span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <!-- 会话目录热点与归档还原 -->
      <section class="st-sec">
        <div class="st-sec-hd">
          <span class="st-sec-title">缓存热点与历史归档</span>
          <span id="hotspot-meta" class="st-sec-desc">--</span>
        </div>
        <div class="st-group">
          <div id="hotspot-list" class="st-sub-list"></div>
          <div id="archive-list" class="st-sub-list"></div>
        </div>
      </section>
    </div>
  </div>

  <script>
    (() => {
      const ICON_ARCHIVE = ${JSON.stringify(iconArchive)};
      const ICON_CHECK = ${JSON.stringify(iconCheck)};
      const LOADER_ARC = ${JSON.stringify(loaderArc)};
      const NBSP = '\\u00a0';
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
      const el = id => document.getElementById(id);
      const fmtMb = v => {
        const n = Number(v);
        if (!Number.isFinite(n)) return '--';
        return n >= 1024 ? (n / 1024).toFixed(2) + NBSP + 'GB' : Math.round(n) + NBSP + 'MB';
      };

      ${renderHostThemeSyncScript()}

      let hintTimer = null;
      let latestState = null;
      function flashSaveHint(msg = '已保存') {
        const hint = el('save-hint');
        if (!hint) return;
        hint.textContent = msg;
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => { hint.textContent = '所有更改即时保存'; }, 1800);
      }

      function triggerShake(btn) {
        if (!btn) return;
        btn.classList.remove('mg-shake');
        void btn.offsetWidth;
        btn.classList.add('mg-shake');
        setTimeout(() => btn.classList.remove('mg-shake'), 380);
      }

      async function runButtonAction(btn, fn) {
        if (!btn || btn.classList.contains('sn-busy')) return;
        btn.classList.remove('sn-ok', 'mg-shake');
        btn.classList.add('sn-busy');
        const startedAt = performance.now();
        try {
          const ok = await fn();
          const remain = Math.max(0, 520 - (performance.now() - startedAt));
          if (remain > 0) await new Promise(r => setTimeout(r, remain));
          btn.classList.remove('sn-busy');
          if (ok === false) {
            triggerShake(btn);
            return;
          }
          btn.classList.add('sn-ok');
          setTimeout(() => btn.classList.remove('sn-ok'), 1400);
        } catch {
          const remain = Math.max(0, 320 - (performance.now() - startedAt));
          if (remain > 0) await new Promise(r => setTimeout(r, remain));
          btn.classList.remove('sn-busy');
          triggerShake(btn);
        }
      }

      function bindConfirmAction(btn, idleLabel, confirmLabel, onConfirm) {
        let timer = null;
        btn.onclick = async () => {
          if (btn.dataset.armed !== '1') {
            btn.dataset.armed = '1';
            btn.classList.remove('sn-secondary');
            btn.classList.add('sn-danger-soft');
            btn.querySelector('.sn-txt').textContent = confirmLabel;
            clearTimeout(timer);
            timer = setTimeout(() => {
              btn.dataset.armed = '0';
              btn.classList.remove('sn-danger-soft');
              btn.classList.add('sn-secondary');
              btn.querySelector('.sn-txt').textContent = idleLabel;
            }, 3000);
            return;
          }
          clearTimeout(timer);
          btn.dataset.armed = '0';
          btn.classList.remove('sn-danger-soft');
          btn.classList.add('sn-secondary');
          btn.querySelector('.sn-txt').textContent = idleLabel;
          await runButtonAction(btn, onConfirm);
        };
      }

      let hydrated = false;
      const fmtLimit = raw => {
        const m = /^(\\d+(?:\\.\\d+)?)\\s*MiB$/i.exec(String(raw || '').trim());
        if (!m) return String(raw || '3' + NBSP + 'GB');
        const gb = Number(m[1]) / 1024;
        return (Number.isInteger(gb) ? gb : Number(gb.toFixed(1))) + NBSP + 'GB';
      };

      function syncSegThumb(seg, noAnim = false) {
        if (!seg) return;
        const btns = [...seg.querySelectorAll('button')];
        const idx = Math.max(0, btns.findIndex(b => b.getAttribute('aria-selected') === 'true'));
        const thumb = seg.querySelector('.sn-thumb');
        if (!thumb || !btns.length) return;
        const baseW = Math.max(1, (seg.clientWidth - 4) / btns.length);
        if (noAnim) thumb.style.transition = 'none';
        thumb.style.width = baseW + 'px';
        thumb.style.transform = 'translateX(' + (idx * baseW) + 'px)';
        if (noAnim) {
          void thumb.offsetWidth;
          thumb.style.transition = '';
        }
      }
      function setSegValue(seg, val, noAnim = false) {
        const btns = [...seg.querySelectorAll('button')];
        let matched = false;
        for (const b of btns) {
          const on = b.dataset.val === String(val);
          if (on) matched = true;
          b.setAttribute('aria-selected', String(on));
        }
        if (!matched && btns[0]) btns[0].setAttribute('aria-selected', 'true');
        syncSegThumb(seg, noAnim);
      }
      function getSegValue(seg) {
        return seg?.querySelector('button[aria-selected="true"]')?.dataset?.val || '';
      }

      function syncPresetHighlight(gomem, gogc) {
        const isBal = gomem === '3072MiB' && String(gogc) === '50';
        const isStr = gomem === '2048MiB' && String(gogc) === '35';
        el('preset-balanced').setAttribute('aria-checked', String(isBal));
        el('preset-strict').setAttribute('aria-checked', String(isStr));
        el('preset-status').textContent = isBal ? '当前：平衡守护' : (isStr ? '当前：紧缩省内存' : '当前：自定义参数');
      }

      async function savePatch(patch, hintMsg = '已保存') {
        try {
          const res = await api('/api/config', { method: 'POST', body: JSON.stringify(patch) });
          if (patch.default_gomemlimit || patch.default_gogc) {
            await api('/api/action/heal-launcher', { method: 'POST', body: '{}' });
          }
          if (res.config) {
            syncPresetHighlight(res.config.default_gomemlimit, res.config.default_gogc);
          }
          flashSaveHint(hintMsg);
          void loadState(false);
        } catch {
          flashSaveHint('保存失败');
        }
      }

      for (const id of ['preset-balanced', 'preset-strict']) {
        el(id).onclick = () => {
          const btn = el(id);
          const gomem = btn.dataset.gomem;
          const gogc = btn.dataset.gogc;
          setSegValue(el('seg-gomem'), gomem);
          setSegValue(el('seg-gogc'), gogc);
          syncPresetHighlight(gomem, gogc);
          void savePatch({ default_gomemlimit: gomem, default_gogc: gogc }, '已切换保护强度并同步启动器');
        };
      }

      el('seg-gomem').addEventListener('click', e => {
        const b = e.target?.closest?.('button[data-val]');
        if (!b) return;
        setSegValue(el('seg-gomem'), b.dataset.val);
        syncPresetHighlight(b.dataset.val, getSegValue(el('seg-gogc')));
        void savePatch({ default_gomemlimit: b.dataset.val }, '已更新内存软上限并同步启动器');
      });
      el('seg-gogc').addEventListener('click', e => {
        const b = e.target?.closest?.('button[data-val]');
        if (!b) return;
        setSegValue(el('seg-gogc'), b.dataset.val);
        syncPresetHighlight(getSegValue(el('seg-gomem')), b.dataset.val);
        void savePatch({ default_gogc: b.dataset.val }, '已更新回收积极度并同步启动器');
      });

      el('cfg-lswarn').onchange = () => {
        const v = Number(el('cfg-lswarn').value);
        if (Number.isFinite(v) && v >= 512) void savePatch({ ls_mem_warn_mb: v }, '已更新预警阈值');
      };
      el('cfg-pngth').onchange = () => {
        const v = Number(el('cfg-pngth').value);
        if (Number.isFinite(v) && v >= 50) void savePatch({ brain_png_archive_threshold: v }, '已更新归档阈值');
      };

      const bindBoolSwitch = (id, key, label) => {
        el(id).onchange = () => void savePatch({ [key]: el(id).checked }, (el(id).checked ? '已开启' : '已关闭') + label);
      };
      bindBoolSwitch('cfg-auto-png', 'auto_archive_idle_brain_pngs', '空闲会话图片自动归档');
      bindBoolSwitch('cfg-auto-cli', 'auto_archive_stale_cli_dbs', '陈旧命令行记录自动归档');
      bindBoolSwitch('cfg-auto-orphan', 'auto_cleanup_orphan_sidecars', '残留进程自动清理');
      bindBoolSwitch('cfg-notify', 'enable_notifications', '高风险系统通知');

      el('btn-sync-launcher').onclick = () => runButtonAction(el('btn-sync-launcher'), async () => {
        const res = await api('/api/action/heal-launcher', { method: 'POST', body: '{}' });
        if (!res.ok) return false;
        void loadState(true);
      });

      el('sw-launchd').onchange = async () => {
        const sw = el('sw-launchd');
        const next = sw.checked;
        sw.disabled = true;
        try {
          const res = await api('/api/action/launchd-toggle', { method: 'POST', body: JSON.stringify({ enabled: next }) });
          if (!res.ok) { sw.checked = !next; }
          else { void loadState(true); }
        } catch {
          sw.checked = !next;
        } finally {
          sw.disabled = !latestState?.launchAgent?.installed;
        }
      };

      el('btn-launchd-run').onclick = () => runButtonAction(el('btn-launchd-run'), async () => {
        const res = await api('/api/action/launchd-run', { method: 'POST', body: '{}' });
        if (!res.ok) return false;
        void loadState(true);
      });

      function render(data) {
        latestState = data;
        const cfg = data.config || {};
        const snap = data.snapshot || {};
        const ls = snap.language_server;
        const lg = snap.launcher_guard || {};

        const instant = !hydrated;
        setSegValue(el('seg-gomem'), cfg.default_gomemlimit || '3072MiB', instant);
        setSegValue(el('seg-gogc'), cfg.default_gogc || '50', instant);
        hydrated = true;
        syncPresetHighlight(cfg.default_gomemlimit || '3072MiB', cfg.default_gogc || '50');
        el('cfg-lswarn').value = cfg.ls_mem_warn_mb || 3200;
        el('cfg-pngth').value = cfg.brain_png_archive_threshold || 250;
        el('cfg-auto-png').checked = Boolean(cfg.auto_archive_idle_brain_pngs);
        el('cfg-auto-cli').checked = Boolean(cfg.auto_archive_stale_cli_dbs);
        el('cfg-auto-orphan').checked = Boolean(cfg.auto_cleanup_orphan_sidecars);
        el('cfg-notify').checked = Boolean(cfg.enable_notifications);

        const lsTag = el('launcher-state');
        if (ls?.has_gomemlimit) {
          lsTag.className = 'st-inline-tag is-ok';
          lsTag.textContent = '当前已生效 · ' + fmtLimit(ls.gomemlimit_value);
        } else if (lg.present && lg.synced) {
          lsTag.className = 'st-inline-tag is-warn';
          lsTag.textContent = '已写入启动器，下次重启生效';
        } else {
          lsTag.className = 'st-inline-tag is-warn';
          lsTag.textContent = '配置待同步';
        }

        const la = data.launchAgent || {};
        el('launchd-meta').textContent = la.loaded
          ? ('运行中 · 每 ' + Math.round((la.intervalSec || 900) / 60) + NBSP + '分钟巡检')
          : (la.installed ? '已停用' : '未安装');
        el('sw-launchd').checked = Boolean(la.loaded);
        el('sw-launchd').disabled = !la.installed;
        el('btn-launchd-run').disabled = !la.scriptExists;

        // 热点与归档
        const hs = data.hotspots || {};
        el('hotspot-meta').textContent = '命令行库 ' + (hs.cliDbCount || 0) + NBSP + '个（可归档 ' + (hs.cliStaleCount || 0) + '）';
        const hsList = el('hotspot-list');
        hsList.textContent = '';
        const topBrains = (hs.brainHotspots || []).slice(0, 6);
        if (!topBrains.length) {
          hsList.innerHTML = '<div class="st-empty">当前没有高密度图片缓存目录，空间很干净。</div>';
        } else {
          for (const b of topBrains) {
            const r = document.createElement('div');
            r.className = 'st-item-row';
            r.innerHTML =
              '<span class="st-item-ic">' + ICON_ARCHIVE + '</span>' +
              '<div class="st-row-main"><div class="st-row-title"></div><div class="st-row-sub"></div></div>' +
              '<div class="st-row-right"></div>';
            r.querySelector('.st-row-title').textContent = '会话目录 ' + b.conversationId.slice(0, 12) + '…';
            r.querySelector('.st-row-sub').textContent = b.pngCount + NBSP + '张图片 · ' + fmtMb(b.sizeMb) + ' · 空闲 ' + b.idleHours + NBSP + '小时';
            const right = r.querySelector('.st-row-right');
            if (!b.isIdle) {
              right.innerHTML = '<span class="st-inline-tag">活跃保护中</span>';
            } else {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'sn-btn sn-secondary sn-sm';
              btn.innerHTML = '<span class="sn-txt">无损归档</span><span class="mg-busy-layer">' + LOADER_ARC + '</span><span class="mg-ok-layer">' + ICON_CHECK + '</span>';
              btn.onclick = () => runButtonAction(btn, async () => {
                const res = await api('/api/action/archive', { method: 'POST', body: JSON.stringify({ conversationId: b.conversationId }) });
                if (!res.ok) return false;
                void loadState(true);
              });
              right.appendChild(btn);
            }
            hsList.appendChild(r);
          }
        }

        const arList = el('archive-list');
        arList.textContent = '';
        const brainArchives = data.archives?.brainArchives || [];
        for (const a of brainArchives.slice(0, 6)) {
          const r = document.createElement('div');
          r.className = 'st-item-row';
          r.innerHTML =
            '<span class="st-item-ic">' + ICON_ARCHIVE + '</span>' +
            '<div class="st-row-main"><div class="st-row-title"></div><div class="st-row-sub"></div></div>' +
            '<div class="st-row-right"><button type="button" class="sn-btn sn-secondary sn-sm"><span class="sn-txt">还原</span><span class="mg-busy-layer">' + LOADER_ARC + '</span><span class="mg-ok-layer">' + ICON_CHECK + '</span></button></div>';
          r.querySelector('.st-row-title').textContent = '已归档：' + a.name;
          r.querySelector('.st-row-sub').textContent = fmtMb(a.sizeMb) + ' · 会话 ' + a.conversationId.slice(0, 12) + '…';
          const btn = r.querySelector('button');
          bindConfirmAction(btn, '还原', '确认还原', async () => {
            await api('/api/action/restore', { method: 'POST', body: JSON.stringify({ archiveId: a.id }) });
            void loadState(true);
          });
          arList.appendChild(r);
        }
      }

      async function loadState(force = false) {
        try {
          const data = await api('/api/state' + (force ? '?force=1' : ''));
          render(data);
        } catch {}
      }

      window.addEventListener('resize', () => {
        syncSegThumb(el('seg-gomem'));
        syncSegThumb(el('seg-gogc'));
      });
      void loadState(true);
    })();
  </script>
</body>
</html>`;
}
