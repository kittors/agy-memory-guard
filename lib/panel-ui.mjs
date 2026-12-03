import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSettingsHtml } from './settings-view.mjs';
import {
  humanizePageTarget,
  humanizeSidecarName,
  renderFoundationCss,
  renderHostThemeSyncScript,
  renderIcon,
  renderLoader
} from './ui-foundation.mjs';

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

// 实时监控辅助面板：聚焦实时总内存、趋势、进程列表与快捷释放，
// 配置策略统一收纳在 Antigravity 原生「设置 → 内存守护」页面（点齿轮直达）。
export function renderPanelHtml({ version = PKG_VERSION, standalone = false } = {}) {
  const iconRefresh = renderIcon('refresh-cw', 16);
  const iconSettings = renderIcon('settings', 16);
  const iconCheck = renderIcon('check', 14);
  const iconCpu = renderIcon('cpu', 15);
  const iconPlug = renderIcon('plug', 15);
  const iconMonitor = renderIcon('monitor', 15);
  const iconLayers = renderIcon('layers', 15);
  const iconBlocks = renderIcon('blocks', 15);
  const iconCompass = renderIcon('compass', 15);
  const iconActivity = renderIcon('activity', 15);
  const iconFolder = renderIcon('folder', 15);
  const iconEmptyActivity = renderIcon('activity', 24);
  const iconEmptyMonitor = renderIcon('monitor', 24);
  const loaderArc = renderLoader('arc', 'xs');
  const loaderMatrix = renderLoader('matrix', 'xs');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Memory Guard</title>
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

    .mg-shell {
      position: relative;
      display: flex;
      flex-direction: column;
      height: 100dvh;
      overflow: hidden;
      background: var(--sn-canvas);
    }

    /* 单行利落顶栏：左置胶囊切页 + 仅异常时显示状态点，右置刷新与设置 */
    .mg-head {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 16px 10px;
    }
    .mg-head-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .mg-nav-seg {
      height: 30px;
    }
    .mg-nav-seg button {
      padding: 0 16px;
      font-size: 12px;
    }
    .mg-status-dot {
      width: 6px;
      height: 6px;
      border-radius: var(--sn-r-full);
      background: var(--sn-warning);
      flex: none;
      transition: background-color 200ms var(--sn-ease-out), transform 200ms var(--sn-ease-overshoot);
    }
    .mg-status-dot[data-status="CRITICAL"] { background: var(--sn-danger); }
    .mg-status-label {
      font: 500 12px/16px var(--sn-sans);
      white-space: nowrap;
      color: var(--sn-warning);
    }
    .mg-status-label[data-status="CRITICAL"] { color: var(--sn-danger); }
    .mg-tools {
      display: flex;
      align-items: center;
      gap: 4px;
      flex: none;
    }

    /* 内容滚动区 */
    .mg-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 4px 16px 24px;
    }
    .mg-pane {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .mg-pane.is-entering {
      animation: mg-pane-in 210ms var(--sn-ease-out-strong);
    }

    /* 异常轻提示条（无左侧竖条，采用全周柔和轻描边，仅异常时出现） */
    .mg-alert {
      padding: 10px 12px;
      border-radius: var(--sn-r-lg);
      background: var(--sn-warning-bg);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-warning) 24%, transparent);
      display: flex;
      flex-direction: column;
      gap: 4px;
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label);
    }
    .mg-alert[data-level="CRITICAL"] {
      background: var(--sn-danger-bg);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sn-danger) 28%, transparent);
    }

    /* Antigravity 原生 12px 圆角浅描边分组容器 */
    .mg-card {
      background: var(--sn-raised);
      border-radius: var(--sn-r-lg);
      box-shadow: inset 0 0 0 1px var(--sn-line), var(--sn-card-shadow);
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    /* 总内存主视觉 */
    .mg-hero-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }
    .mg-kicker {
      font: 500 12px/16px var(--sn-sans);
      color: var(--sn-label3);
      white-space: nowrap;
    }
    .mg-swap-note {
      font: 400 12px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      white-space: nowrap;
    }
    .mg-hero-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
    }
    .mg-hero-left {
      display: inline-flex;
      align-items: baseline;
      gap: 8px;
      min-width: 0;
    }
    .mg-hero-num {
      font: 600 28px/32px var(--sn-sans);
      letter-spacing: -.022em;
      font-variant-numeric: tabular-nums;
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-delta-badge {
      padding: 2px 8px;
      border-radius: var(--sn-r-full);
      background: var(--sn-success-bg);
      color: var(--sn-success);
      font: 500 11px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      animation: mg-delta-pop 2.6s var(--sn-ease-out) forwards;
    }
    .mg-hero-sub {
      font: 400 12px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      white-space: nowrap;
    }

    /* 四段冰蓝内存构成条（可悬停联动 + 点击跳转对应进程） */
    .mg-bar-wrap {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .mg-seg-bar {
      display: flex;
      align-items: stretch;
      gap: 2px;
      height: 8px;
      width: 100%;
    }
    .mg-seg-piece {
      min-width: 6px;
      border-radius: var(--sn-r-full);
      cursor: pointer;
      transition: opacity 160ms var(--sn-ease-out), transform 160ms var(--sn-ease-out-strong);
    }
    .mg-seg-piece[data-part="ls"] { background: var(--sn-viz-1); }
    .mg-seg-piece[data-part="ren"] { background: var(--sn-viz-2); }
    .mg-seg-piece[data-part="gpu"] { background: var(--sn-viz-3); }
    .mg-seg-piece[data-part="sc"] { background: var(--sn-viz-4); }
    .mg-seg-piece[data-part="task"] { background: var(--sn-viz-5); }
    .mg-seg-bar[data-hover] .mg-seg-piece { opacity: .32; }
    .mg-seg-bar[data-hover="ls"] .mg-seg-piece[data-part="ls"],
    .mg-seg-bar[data-hover="ren"] .mg-seg-piece[data-part="ren"],
    .mg-seg-bar[data-hover="gpu"] .mg-seg-piece[data-part="gpu"],
    .mg-seg-bar[data-hover="sc"] .mg-seg-piece[data-part="sc"],
    .mg-seg-bar[data-hover="task"] .mg-seg-piece[data-part="task"] {
      opacity: 1;
      transform: scaleY(1.35);
    }
    .mg-legend-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px 12px;
    }
    .mg-legend-item {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 6px;
      margin: 0 -6px;
      border-radius: var(--sn-r-sm);
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label2);
      cursor: pointer;
      transition: opacity 150ms var(--sn-ease-out), background-color 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out);
    }
    @media (hover: hover) {
      .mg-legend-item:hover { background: var(--sn-row-hover); color: var(--sn-label); }
    }
    .mg-legend-item:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 1px; }
    .mg-legend-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .mg-swatch {
      width: 7px;
      height: 7px;
      border-radius: var(--sn-r-full);
      flex: none;
    }
    .mg-swatch.ls { background: var(--sn-viz-1); }
    .mg-swatch.ren { background: var(--sn-viz-2); }
    .mg-swatch.gpu { background: var(--sn-viz-3); }
    .mg-swatch.sc { background: var(--sn-viz-4); }
    .mg-swatch.task { background: var(--sn-viz-5); }
    .mg-legend-item.mg-legend-span { grid-column: 1 / -1; }
    .mg-legend-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mg-legend-val {
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      white-space: nowrap;
      flex: none;
    }
    .mg-legend-grid[data-hover] .mg-legend-item { opacity: .42; }
    .mg-legend-grid[data-hover="ls"] .mg-legend-item[data-part="ls"],
    .mg-legend-grid[data-hover="ren"] .mg-legend-item[data-part="ren"],
    .mg-legend-grid[data-hover="gpu"] .mg-legend-item[data-part="gpu"],
    .mg-legend-grid[data-hover="sc"] .mg-legend-item[data-part="sc"],
    .mg-legend-grid[data-hover="task"] .mg-legend-item[data-part="task"] {
      opacity: 1;
      color: var(--sn-label);
    }

    /* 健康指标行（带统一 28×28 Solar 图标徽标） */
    .mg-metrics {
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--sn-line);
      padding-top: 4px;
    }
    .mg-metric-row {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr);
      align-items: start;
      gap: 10px;
      padding: 10px 0;
    }
    .mg-metric-row + .mg-metric-row {
      border-top: 1px solid var(--sn-line);
    }
    .mg-ic-badge {
      width: 28px;
      height: 28px;
      border-radius: var(--sn-r-md);
      background: var(--sn-badge-bg);
      box-shadow: inset 0 0 0 1px var(--sn-badge-line);
      color: var(--sn-label2);
      display: grid;
      place-items: center;
      flex: none;
      transition: background-color 150ms var(--sn-ease-out), color 150ms var(--sn-ease-out);
    }
    .mg-metric-content {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mg-metric-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }
    .mg-metric-name {
      font: 500 13px/18px var(--sn-sans);
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-metric-val {
      font: 500 13px/18px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-metric-sub {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font: 400 12px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
    }
    .mg-metric-sub-left {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mg-metric-sub-right {
      flex: none;
      white-space: nowrap;
    }
    .mg-meter {
      height: 4px;
      width: 100%;
      border-radius: var(--sn-r-full);
      background: var(--sn-pill-bg);
      overflow: hidden;
      margin: 2px 0;
    }
    .mg-meter-fill {
      display: block;
      height: 100%;
      width: 100%;
      border-radius: var(--sn-r-full);
      background: var(--sn-accent);
      transform-origin: 0 50%;
      transform: scaleX(0);
      transition: transform 320ms var(--sn-ease-out-strong), background-color 180ms var(--sn-ease-out);
    }
    .mg-meter-fill[data-tone="warn"] { background: var(--sn-warning); }
    .mg-meter-fill[data-tone="crit"] { background: var(--sn-danger); }

    .tone-ok { color: var(--sn-success); }
    .tone-warn { color: var(--sn-warning); }
    .tone-crit { color: var(--sn-danger); }

    /* 交互式历史趋势微图（带平滑焦点追踪与就近浮动数据微卡） */
    .mg-chart-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }
    .mg-sec-label {
      font: 500 13px/18px var(--sn-sans);
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-chart-readout {
      font: 400 11px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mg-chart-box {
      position: relative;
      height: 90px;
      width: 100%;
    }
    .mg-chart-box svg {
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    .mg-chart-pop {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 5;
      pointer-events: none;
      padding: 4px 8px;
      border-radius: var(--sn-r-sm);
      background: var(--sn-tip-bg);
      color: var(--sn-tip-fg);
      box-shadow: var(--sn-tip-shadow);
      font: 500 11px/15px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      opacity: 0;
      transform: translate3d(0, 4px, 0) scale(.96);
      transition: opacity 130ms var(--sn-ease-out), transform 140ms var(--sn-ease-out-strong);
    }
    .mg-chart-pop.is-on {
      opacity: 1;
    }
    .mg-chart-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font: 400 11px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
    }
    .mg-chart-keys {
      display: inline-flex;
      align-items: center;
      gap: 12px;
    }
    .mg-chart-key {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .mg-line-key {
      width: 12px;
      height: 2px;
      border-radius: var(--sn-r-full);
    }
    .mg-line-key.ls { background: var(--sn-viz-1); }
    .mg-line-key.fd { height: 0; border-top: 2px dashed var(--sn-viz-3); border-radius: 0; }

    /* 主副胶囊操作条 */
    .mg-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .mg-actions .sn-btn { width: 100%; height: 34px; }

    /* 进程页分组 + 固定四列笔直对齐网格 */
    .mg-group {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mg-group-hd {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding: 0 2px;
    }
    .mg-group-title {
      font: 600 12px/16px var(--sn-sans);
      color: var(--sn-label2);
      white-space: nowrap;
    }
    .mg-group-meta {
      font: 400 11px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mg-list-card {
      background: var(--sn-raised);
      border-radius: var(--sn-r-lg);
      box-shadow: inset 0 0 0 1px var(--sn-line), var(--sn-card-shadow);
      padding: 6px 8px;
    }
    /* 四列严格垂直对齐：[28px 图标] [自适应名称] [58px 内存+微条] [50px 胶囊动作] */
    .mg-proc-row {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr) 58px 50px;
      align-items: center;
      gap: 8px;
      padding: 8px 8px;
      border-radius: var(--sn-r-md);
      transition: background-color 140ms var(--sn-ease-out);
    }
    .mg-proc-row + .mg-proc-row {
      position: relative;
    }
    .mg-proc-row + .mg-proc-row::before {
      content: "";
      position: absolute;
      left: 44px;
      right: 8px;
      top: 0;
      height: 1px;
      background: var(--sn-line);
      pointer-events: none;
    }
    @media (hover: hover) {
      .mg-proc-row:hover { background: var(--sn-row-hover); }
      .mg-proc-row:hover .mg-ic-badge { background: var(--sn-accent-tint); color: var(--sn-accent); }
    }
    .mg-proc-row.is-flash {
      animation: mg-row-flash 900ms var(--sn-ease-out);
    }
    .mg-row-main {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .mg-row-title {
      font: 500 13px/18px var(--sn-sans);
      color: var(--sn-label);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mg-row-sub {
      font: 400 11px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mg-row-metric {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
    }
    .mg-mem {
      font: 500 12px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-mini-bar {
      display: block;
      width: 48px;
      height: 3px;
      border-radius: var(--sn-r-full);
      background: var(--sn-pill-bg);
      overflow: hidden;
    }
    .mg-mini-fill {
      display: block;
      height: 100%;
      width: 100%;
      border-radius: var(--sn-r-full);
      background: var(--sn-viz-1);
      transform-origin: 0 50%;
      transition: transform 320ms var(--sn-ease-out-strong);
    }
    .mg-mini-fill.is-task { background: var(--sn-viz-5); }
    .mg-row-act {
      display: flex;
      align-items: center;
      justify-content: flex-end;
    }
    .mg-row-act .sn-btn {
      min-width: 50px;
      padding: 0 10px;
    }
    .mg-row-static {
      font: 400 11px/16px var(--sn-sans);
      color: var(--sn-label3);
      white-space: nowrap;
      padding-right: 2px;
    }

    /* 空状态 */
    .mg-empty {
      padding: 20px 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-align: center;
      color: var(--sn-label3);
      font: 400 12px/18px var(--sn-sans);
    }

    @media (min-width: 640px) {
      .mg-head { padding: 14px 20px 10px; max-width: 680px; width: 100%; margin: 0 auto; }
      .mg-body { padding: 4px 20px 28px; }
      .mg-pane { max-width: 640px; margin: 0 auto; width: 100%; }
    }
  </style>
</head>
<body>
  <div class="mg-shell">
    <header class="mg-head">
      <div class="mg-head-left">
        <div id="nav-seg" class="sn-seg mg-nav-seg" role="tablist" aria-label="视图切换">
          <span class="sn-thumb" aria-hidden="true"></span>
          <button type="button" role="tab" id="tab-overview" data-tab="overview" aria-selected="true" aria-controls="pane-overview">监控</button>
          <button type="button" role="tab" id="tab-processes" data-tab="processes" aria-selected="false" aria-controls="pane-processes">进程</button>
        </div>
        <span id="status-dot" class="mg-status-dot" data-status="HEALTHY" hidden aria-hidden="true"></span>
        <span id="status-label" class="mg-status-label" data-status="HEALTHY" hidden></span>
      </div>
      <div class="mg-tools">
        <button id="btn-refresh" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="立即刷新" aria-label="立即刷新">${iconRefresh}</button>
        <button id="btn-open-settings" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="内存守护设置" aria-label="内存守护设置">${iconSettings}</button>
      </div>
    </header>

    <main class="mg-body">
      <!-- 监控页签 -->
      <section id="pane-overview" class="mg-pane" role="tabpanel" aria-labelledby="tab-overview">
        <div id="alert-box" class="mg-alert" hidden></div>

        <div class="mg-card">
          <div class="mg-hero-top">
            <span class="mg-kicker">应用总内存</span>
            <span id="hero-swap" class="mg-swap-note">虚拟内存 --</span>
          </div>
          <div class="mg-hero-row">
            <div class="mg-hero-left">
              <div id="hero-total" class="mg-hero-num">--&nbsp;MB</div>
              <span id="hero-delta" class="mg-delta-badge" hidden></span>
            </div>
            <div id="hero-active" class="mg-hero-sub">--</div>
          </div>

          <div class="mg-bar-wrap">
            <div id="mem-bar" class="mg-seg-bar" aria-label="内存占用构成">
              <div class="mg-seg-piece" data-part="ls" style="flex: 25 1 0%" title="点击查看核心引擎"></div>
              <div class="mg-seg-piece" data-part="ren" style="flex: 35 1 0%" title="点击查看界面窗口"></div>
              <div class="mg-seg-piece" data-part="gpu" style="flex: 20 1 0%" title="点击查看图形与主程序"></div>
              <div class="mg-seg-piece" data-part="sc" style="flex: 20 1 0%" title="点击查看插件服务"></div>
              <div id="seg-task" class="mg-seg-piece" data-part="task" style="flex: 0 1 0%" title="点击查看会话派生任务" hidden></div>
            </div>
            <div id="mem-legend" class="mg-legend-grid">
              <button type="button" class="sn-item mg-legend-item" data-part="ls">
                <span class="mg-legend-left"><span class="mg-swatch ls"></span><span class="mg-legend-name">核心引擎</span></span>
                <span id="leg-ls" class="mg-legend-val">--</span>
              </button>
              <button type="button" class="sn-item mg-legend-item" data-part="ren">
                <span class="mg-legend-left"><span class="mg-swatch ren"></span><span class="mg-legend-name">界面窗口</span></span>
                <span id="leg-ren" class="mg-legend-val">--</span>
              </button>
              <button type="button" class="sn-item mg-legend-item" data-part="gpu">
                <span class="mg-legend-left"><span class="mg-swatch gpu"></span><span class="mg-legend-name">图形与主程序</span></span>
                <span id="leg-gpu" class="mg-legend-val">--</span>
              </button>
              <button type="button" class="sn-item mg-legend-item" data-part="sc">
                <span class="mg-legend-left"><span class="mg-swatch sc"></span><span class="mg-legend-name">插件服务</span></span>
                <span id="leg-sc" class="mg-legend-val">--</span>
              </button>
              <button id="leg-task-row" type="button" class="sn-item mg-legend-item mg-legend-span" data-part="task" hidden>
                <span class="mg-legend-left"><span class="mg-swatch task"></span><span id="leg-task-name" class="mg-legend-name">会话派生任务</span></span>
                <span id="leg-task" class="mg-legend-val">--</span>
              </button>
            </div>
          </div>

          <div class="mg-metrics">
            <div class="mg-metric-row">
              <span class="mg-ic-badge">${iconCpu}</span>
              <div class="mg-metric-content">
                <div class="mg-metric-top">
                  <span class="mg-metric-name">核心引擎</span>
                  <span id="m-ls-val" class="mg-metric-val">--</span>
                </div>
                <div class="mg-metric-sub">
                  <span id="m-ls-sub" class="mg-metric-sub-left">--</span>
                  <span id="m-ls-limit" class="mg-metric-sub-right">--</span>
                </div>
              </div>
            </div>

            <div class="mg-metric-row">
              <span class="mg-ic-badge">${iconFolder}</span>
              <div class="mg-metric-content">
                <div class="mg-metric-top">
                  <span class="mg-metric-name">文件打开数</span>
                  <span id="m-fd-val" class="mg-metric-val">--</span>
                </div>
                <div class="mg-meter"><span id="m-fd-bar" class="mg-meter-fill"></span></div>
                <div class="mg-metric-sub">
                  <span id="m-fd-sub" class="mg-metric-sub-left">--</span>
                  <span id="m-fd-closed" class="mg-metric-sub-right">--</span>
                </div>
              </div>
            </div>

            <div class="mg-metric-row">
              <span class="mg-ic-badge">${iconActivity}</span>
              <div class="mg-metric-content">
                <div class="mg-metric-top">
                  <span class="mg-metric-name">后台请求频率</span>
                  <span id="m-rpc-val" class="mg-metric-val">--</span>
                </div>
                <div class="mg-metric-sub">
                  <span class="mg-metric-sub-left">近 1 分钟会话列表刷新</span>
                  <span id="m-self-val" class="mg-metric-sub-right">本插件 --</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="mg-card">
          <div class="mg-chart-head">
            <span class="mg-sec-label">历史趋势</span>
            <span id="chart-readout" class="mg-chart-readout">--</span>
          </div>
          <div id="chart-box" class="mg-chart-box"></div>
          <div class="mg-chart-foot">
            <span class="mg-chart-keys">
              <span class="mg-chart-key"><span class="mg-line-key ls"></span>核心引擎内存</span>
              <span class="mg-chart-key"><span class="mg-line-key fd"></span>文件打开数</span>
            </span>
          </div>
        </div>

        <div class="mg-actions">
          <button id="btn-gc-all" type="button" class="sn-btn sn-primary">
            <span class="sn-txt">释放页面内存</span>
            <span class="mg-busy-layer">${loaderArc}<span>释放中</span></span>
            <span class="mg-ok-layer">${iconCheck}<span class="mg-ok-txt">已释放</span></span>
          </button>
          <button id="btn-heal-now" type="button" class="sn-btn sn-secondary">
            <span class="sn-txt">体检并归档</span>
            <span class="mg-busy-layer">${loaderMatrix}<span>体检中</span></span>
            <span class="mg-ok-layer">${iconCheck}<span class="mg-ok-txt">已完成</span></span>
          </button>
        </div>
      </section>

      <!-- 进程页签 -->
      <section id="pane-processes" class="mg-pane" role="tabpanel" aria-labelledby="tab-processes" hidden>
        <div id="task-group" class="mg-group" hidden>
          <div class="mg-group-hd">
            <span class="mg-group-title">会话派生任务</span>
            <span id="task-summary" class="mg-group-meta">--</span>
          </div>
          <div id="task-list" class="mg-list-card"></div>
        </div>

        <div class="mg-group">
          <div class="mg-group-hd">
            <span class="mg-group-title">核心与后台服务</span>
            <span id="proc-summary" class="mg-group-meta">--</span>
          </div>
          <div id="proc-list" class="mg-list-card"></div>
        </div>

        <div class="mg-group">
          <div class="mg-group-hd">
            <span class="mg-group-title">打开的页面内存</span>
            <span id="heap-summary" class="mg-group-meta">--</span>
          </div>
          <div id="heap-list" class="mg-list-card"></div>
        </div>
      </section>
    </main>

    <div id="mg-tip" class="sn-tip" role="tooltip"></div>
  </div>

  <script>
    (() => {
      const ICONS = {
        cpu: ${JSON.stringify(iconCpu)},
        plug: ${JSON.stringify(iconPlug)},
        monitor: ${JSON.stringify(iconMonitor)},
        layers: ${JSON.stringify(iconLayers)},
        blocks: ${JSON.stringify(iconBlocks)},
        compass: ${JSON.stringify(iconCompass)},
        activity: ${JSON.stringify(iconActivity)},
        emptyActivity: ${JSON.stringify(iconEmptyActivity)},
        emptyMonitor: ${JSON.stringify(iconEmptyMonitor)},
        check: ${JSON.stringify(iconCheck)},
        loaderArc: ${JSON.stringify(loaderArc)}
      };
      const STANDALONE = ${standalone ? 'true' : 'false'};
      const NBSP = '\\u00a0';
      const FD_SOFT_LIMIT = 10240;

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
      const fmtLimit = raw => {
        const m = /^(\\d+(?:\\.\\d+)?)\\s*MiB$/i.exec(String(raw || '').trim());
        if (!m) return String(raw || '3' + NBSP + 'GB');
        const gb = Number(m[1]) / 1024;
        return (Number.isInteger(gb) ? gb : Number(gb.toFixed(1))) + NBSP + 'GB';
      };
      const fmtInt = v => (Number.isFinite(Number(v)) ? Number(v).toLocaleString('en-US') : '--');
      const fmtTime = ts => {
        const d = ts ? new Date(ts * 1000) : new Date();
        if (Number.isNaN(d.getTime())) return '--:--';
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      };
      const fmtUptime = raw => {
        const s = String(raw || '').trim();
        if (!s) return '运行中';
        const mDay = /^(\\d+)-(\\d+):(\\d+)/.exec(s);
        if (mDay) return '已运行 ' + mDay[1] + NBSP + '天 ' + Number(mDay[2]) + NBSP + '小时';
        const parts = s.split(':').map(Number);
        if (parts.length === 3 && parts.every(Number.isFinite)) {
          return parts[0] > 0 ? ('已运行 ' + parts[0] + NBSP + '小时 ' + parts[1] + NBSP + '分') : ('已运行 ' + parts[1] + NBSP + '分钟');
        }
        if (parts.length === 2 && parts.every(Number.isFinite)) {
          return parts[0] > 0 ? ('已运行 ' + parts[0] + NBSP + '分钟') : '刚刚启动';
        }
        return '已运行 ' + s;
      };

      ${renderHostThemeSyncScript()}

      /* —— 数字平滑滚变动画（Tween，仅在数值变化时触发） —— */
      const tweenValues = new Map();
      function animateValue(node, key, targetVal, formatter) {
        const next = Number(targetVal);
        if (!Number.isFinite(next)) { node.textContent = '--'; return; }
        const prev = tweenValues.get(key);
        tweenValues.set(key, next);
        if (prev === undefined || Math.abs(next - prev) < 0.5) {
          node.textContent = formatter(next);
          return;
        }
        const start = performance.now();
        const dur = 360;
        const step = now => {
          const t = Math.min(1, (now - start) / dur);
          const eased = 1 - Math.pow(1 - t, 3);
          node.textContent = formatter(prev + (next - prev) * eased);
          if (t < 1 && tweenValues.get(key) === next) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }

      function showDelta(mb) {
        if (!Number.isFinite(mb) || mb <= 0.5) return;
        const b = el('hero-delta');
        b.hidden = false;
        b.textContent = '-' + fmtMb(mb);
        b.style.animation = 'none';
        void b.offsetWidth;
        b.style.animation = '';
        setTimeout(() => { b.hidden = true; }, 2700);
      }

      /* —— 浮动 Tooltip —— */
      const tipEl = el('mg-tip');
      let tipTimer = null;
      function showTip(target) {
        const text = target?.dataset?.tip;
        if (!text) return;
        const r = target.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        tipEl.textContent = text;
        tipEl.classList.add('sn-on');
        const tr = tipEl.getBoundingClientRect();
        const left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, r.left + r.width / 2 - tr.width / 2));
        const top = (r.bottom + 6 + tr.height <= window.innerHeight) ? (r.bottom + 6) : Math.max(8, r.top - tr.height - 6);
        tipEl.style.left = left + 'px';
        tipEl.style.top = top + 'px';
      }
      function hideTip() {
        clearTimeout(tipTimer);
        tipEl.classList.remove('sn-on');
      }
      document.addEventListener('pointerenter', e => {
        const t = e.target?.closest?.('[data-tip]');
        if (!t) return;
        clearTimeout(tipTimer);
        tipTimer = setTimeout(() => showTip(t), 420);
      }, true);
      document.addEventListener('pointerleave', e => { if (e.target?.closest?.('[data-tip]')) hideTip(); }, true);
      document.addEventListener('focusin', e => {
        const t = e.target?.closest?.('[data-tip]');
        if (t && t.matches(':focus-visible')) showTip(t);
      });
      document.addEventListener('focusout', hideTip);
      document.addEventListener('pointerdown', hideTip);

      let pollInFlight = false;
      let pollTimer = null;
      let activeTab = 'overview';
      let chartPoints = [];
      let chartDefaultReadout = '--';

      function triggerShake(btn) {
        if (!btn) return;
        btn.classList.remove('mg-shake');
        void btn.offsetWidth;
        btn.classList.add('mg-shake');
        setTimeout(() => btn.classList.remove('mg-shake'), 380);
      }

      // 遵循 Satin busy() 节奏：加载态至少平滑驻留 520ms 防闪烁，完成后弹性切入对勾与结果短句
      async function runButtonAction(btn, fn) {
        if (!btn || btn.classList.contains('sn-busy')) return;
        const okTxt = btn.querySelector('.mg-ok-txt');
        const defaultOk = okTxt ? (okTxt.dataset.default || okTxt.textContent) : '';
        if (okTxt && !okTxt.dataset.default) okTxt.dataset.default = defaultOk;
        btn.classList.remove('sn-ok', 'mg-shake');
        btn.classList.add('sn-busy');
        const startedAt = performance.now();
        try {
          const outcome = await fn();
          const remain = Math.max(0, 520 - (performance.now() - startedAt));
          if (remain > 0) await new Promise(r => setTimeout(r, remain));
          btn.classList.remove('sn-busy');
          if (outcome === false) {
            triggerShake(btn);
            return;
          }
          if (okTxt) okTxt.textContent = typeof outcome === 'string' && outcome ? outcome : defaultOk;
          btn.classList.add('sn-ok');
          setTimeout(() => btn.classList.remove('sn-ok'), 1600);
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

      /* —— 打开 Antigravity 原生「设置 → 内存守护」（静默直达，零多余提示） —— */
      function openNativeSettings() {
        hideTip();
        if (!STANDALONE && window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'agy-mg-open-settings' }, '*');
          return;
        }
        const url = new URL(window.location.href);
        url.searchParams.set('view', 'settings');
        window.location.href = url.toString();
      }
      el('btn-open-settings').onclick = openNativeSettings;

      /* —— 两段胶囊页签（带弹簧滑块与淡入上浮入场动效） —— */
      const navSeg = el('nav-seg');
      const tabBtns = [...navSeg.querySelectorAll('button[role="tab"]')];
      function syncNavThumb() {
        const idx = Math.max(0, tabBtns.findIndex(b => b.dataset.tab === activeTab));
        const thumb = navSeg.querySelector('.sn-thumb');
        if (!thumb || !tabBtns.length) return;
        const baseW = Math.max(1, (navSeg.clientWidth - 4) / tabBtns.length);
        thumb.style.width = baseW + 'px';
        thumb.style.transform = 'translateX(' + (idx * baseW) + 'px)';
      }
      function switchTab(next, highlightPart = '') {
        activeTab = next;
        for (const b of tabBtns) {
          b.setAttribute('aria-selected', String(b.dataset.tab === next));
        }
        const pOverview = el('pane-overview');
        const pProcesses = el('pane-processes');
        pOverview.hidden = next !== 'overview';
        pProcesses.hidden = next !== 'processes';
        const activePane = next === 'overview' ? pOverview : pProcesses;
        activePane.classList.remove('is-entering');
        void activePane.offsetWidth;
        activePane.classList.add('is-entering');
        syncNavThumb();
        if (highlightPart && next === 'processes') {
          requestAnimationFrame(() => {
            const target = document.querySelector('#pane-processes [data-part="' + highlightPart + '"]');
            if (target) {
              target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              target.classList.remove('is-flash');
              void target.offsetWidth;
              target.classList.add('is-flash');
            }
          });
        }
      }
      for (const b of tabBtns) b.onclick = () => switchTab(b.dataset.tab);
      window.addEventListener('resize', syncNavThumb);
      requestAnimationFrame(syncNavThumb);

      /* —— 构成条悬停联动 + 点击定位进程 —— */
      const memBar = el('mem-bar');
      const memLegend = el('mem-legend');
      const setPartHover = part => {
        if (part) { memBar.dataset.hover = part; memLegend.dataset.hover = part; }
        else { delete memBar.dataset.hover; delete memLegend.dataset.hover; }
      };
      for (const container of [memBar, memLegend]) {
        container.addEventListener('pointerover', e => {
          const item = e.target?.closest?.('[data-part]');
          if (item) setPartHover(item.dataset.part);
        });
        container.addEventListener('pointerleave', () => setPartHover(''));
        container.addEventListener('click', e => {
          const item = e.target?.closest?.('[data-part]');
          if (item) switchTab('processes', item.dataset.part);
        });
      }

      /* —— 交互式趋势双曲线图（带就近浮动微卡与平滑焦点追踪） —— */
      function renderTrendChart(history) {
        const box = el('chart-box');
        if (!Array.isArray(history) || history.length < 2) {
          chartPoints = [];
          chartDefaultReadout = '等待采样';
          el('chart-readout').textContent = chartDefaultReadout;
          box.innerHTML = '<div class="mg-empty" style="padding:12px 0;">' + ICONS.emptyActivity + '<span>累计 2 次采样后自动绘制趋势</span></div>';
          return;
        }
        const w = 320, h = 90, padX = 4, padY = 12;
        const mems = history.map(p => Number(p.ls_mem_mb) || 0);
        const fds = history.map(p => Number(p.ls_fds) || 0);
        const maxMem = Math.max(512, ...mems);
        const maxFd = Math.max(500, ...fds);
        const minMem = Math.min(...mems);
        const minFd = Math.min(...fds);
        const spanMem = Math.max(128, maxMem - minMem * 0.72);
        const spanFd = Math.max(200, maxFd - minFd * 0.72);
        const baseMem = Math.max(0, maxMem - spanMem);
        const baseFd = Math.max(0, maxFd - spanFd);

        chartPoints = history.map((p, i) => {
          const x = padX + (i / Math.max(1, history.length - 1)) * (w - padX * 2);
          const yMem = h - padY - ((mems[i] - baseMem) / spanMem) * (h - padY * 2);
          const yFd = h - padY - ((fds[i] - baseFd) / spanFd) * (h - padY * 2);
          return { x, yMem, yFd, mem: mems[i], fd: fds[i], ts: p.ts };
        });

        const memLine = chartPoints.map(p => p.x.toFixed(1) + ',' + p.yMem.toFixed(1)).join(' ');
        const fdLine = chartPoints.map(p => p.x.toFixed(1) + ',' + p.yFd.toFixed(1)).join(' ');
        const last = chartPoints[chartPoints.length - 1];

        chartDefaultReadout = '峰值 ' + fmtMb(maxMem) + ' · ' + fmtInt(maxFd) + NBSP + '个文件';
        el('chart-readout').textContent = chartDefaultReadout;

        box.innerHTML =
          '<svg id="trend-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
          '<line x1="0" y1="' + (h / 2) + '" x2="' + w + '" y2="' + (h / 2) + '" stroke="var(--sn-line)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" />' +
          '<polyline fill="none" stroke="var(--sn-viz-3)" stroke-width="1.5" stroke-dasharray="3.5 3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="' + fdLine + '" />' +
          '<polyline fill="none" stroke="var(--sn-viz-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="' + memLine + '" />' +
          '<line id="chart-guide" x1="' + last.x.toFixed(1) + '" y1="4" x2="' + last.x.toFixed(1) + '" y2="' + (h - 4) + '" stroke="var(--sn-accent-line)" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0" />' +
          '<circle id="dot-fd" cx="' + last.x.toFixed(1) + '" cy="' + last.yFd.toFixed(1) + '" r="3" fill="var(--sn-viz-3)" stroke="var(--sn-raised)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="0" />' +
          '<circle id="dot-mem" cx="' + last.x.toFixed(1) + '" cy="' + last.yMem.toFixed(1) + '" r="3.8" fill="var(--sn-viz-1)" stroke="var(--sn-raised)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="0" />' +
          '</svg>' +
          '<div id="chart-pop" class="mg-chart-pop"></div>';

        const svg = el('trend-svg');
        const guide = el('chart-guide');
        const dotMem = el('dot-mem');
        const dotFd = el('dot-fd');
        const pop = el('chart-pop');

        const focusAt = clientX => {
          if (!chartPoints.length) return;
          const rect = svg.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
          const idx = Math.round(ratio * (chartPoints.length - 1));
          const pt = chartPoints[idx];
          guide.setAttribute('x1', pt.x.toFixed(1));
          guide.setAttribute('x2', pt.x.toFixed(1));
          guide.setAttribute('opacity', '1');
          dotMem.setAttribute('cx', pt.x.toFixed(1));
          dotMem.setAttribute('cy', pt.yMem.toFixed(1));
          dotMem.setAttribute('opacity', '1');
          dotFd.setAttribute('cx', pt.x.toFixed(1));
          dotFd.setAttribute('cy', pt.yFd.toFixed(1));
          dotFd.setAttribute('opacity', '1');
          pop.textContent = fmtTime(pt.ts) + ' · ' + fmtMb(pt.mem) + ' · ' + fmtInt(pt.fd) + NBSP + '个文件';
          pop.classList.add('is-on');
          const pxX = (pt.x / w) * rect.width;
          const popW = pop.offsetWidth || 140;
          const left = Math.max(2, Math.min(rect.width - popW - 2, pxX - popW / 2));
          pop.style.transform = 'translate3d(' + left.toFixed(1) + 'px, 0px, 0)';
        };
        svg.addEventListener('pointermove', e => focusAt(e.clientX));
        svg.addEventListener('pointerleave', () => {
          guide.setAttribute('opacity', '0');
          dotMem.setAttribute('opacity', '0');
          dotFd.setAttribute('opacity', '0');
          pop.classList.remove('is-on');
        });
      }

      function render(data) {
        const snap = data.snapshot || {};
        const ls = snap.language_server;
        const status = snap.status || 'HEALTHY';

        const statusDot = el('status-dot');
        const statusLabel = el('status-label');
        statusDot.dataset.status = status;
        statusLabel.dataset.status = status;
        if (status === 'CRITICAL' || status === 'WARN') {
          statusDot.hidden = false;
          statusLabel.textContent = status === 'CRITICAL' ? '占用过高' : '占用偏高';
          statusLabel.hidden = false;
        } else {
          statusDot.hidden = true;
          statusLabel.hidden = true;
        }

        const alertBox = el('alert-box');
        const allAlerts = [...(snap.criticals || []), ...(snap.warnings || [])];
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

        const lsMb = Number(ls?.mem_mb || 0);
        const renMb = Number(snap.renderers?.total_mb || 0);
        const gpuMb = Number(snap.gpu_mb || 0) + Number(snap.ag_main_mb || 0);
        const scMb = (snap.sidecars || []).reduce((acc, s) => acc + Number(s.mem_mb || 0), 0);
        const taskInfo = snap.session_tasks || { count: 0, total_count: 0, total_mb: 0, items: [] };
        const taskMb = Number(taskInfo.total_mb || 0);
        const coreMb = Number(snap.ag_core_mb || (lsMb + renMb + gpuMb + scMb));
        const totalMb = Math.max(1, Number(snap.ag_total_mb || (coreMb + taskMb)));

        animateValue(el('hero-total'), 'total', snap.ag_total_mb, fmtMb);
        el('hero-swap').textContent = '虚拟内存 ' + fmtMb(snap.swap?.used_mb) + ' / ' + fmtMb(snap.swap?.total_mb);
        el('hero-active').textContent = taskMb >= 20
          ? ('本体 ' + fmtMb(coreMb))
          : ((snap.active_conversations_15m ?? 0) + NBSP + '个活跃会话');

        const showTasks = taskMb >= 20 || (taskInfo.items && taskInfo.items.length > 0);
        const parts = { ls: lsMb, ren: renMb, gpu: gpuMb, sc: scMb, task: showTasks ? taskMb : 0 };
        const sumParts = Math.max(1, lsMb + renMb + gpuMb + scMb + parts.task);
        for (const key of ['ls', 'ren', 'gpu', 'sc', 'task']) {
          const piece = memBar.querySelector('[data-part="' + key + '"]');
          if (!piece) continue;
          if (key === 'task') {
            piece.hidden = !showTasks;
            if (!showTasks) continue;
          }
          const pct = Math.max(3, Math.round((parts[key] / sumParts) * 100));
          piece.style.flex = pct + ' 1 0%';
        }
        el('leg-ls').textContent = fmtMb(lsMb);
        el('leg-ren').textContent = fmtMb(renMb);
        el('leg-gpu').textContent = fmtMb(gpuMb);
        el('leg-sc').textContent = fmtMb(scMb);
        const taskRow = el('leg-task-row');
        taskRow.hidden = !showTasks;
        if (showTasks) {
          const nTasks = taskInfo.count || taskInfo.items?.length || 0;
          el('leg-task-name').textContent = nTasks > 0 ? ('会话派生任务（' + nTasks + NBSP + '项）') : '会话派生任务';
          el('leg-task').textContent = fmtMb(taskMb);
        }

        // 核心引擎指标
        const slope = data.slopeMbPerHour;
        const slopeRounded = slope === null || slope === undefined ? null : Math.round(Number(slope));
        const slopeTxt = slopeRounded === null || !Number.isFinite(slopeRounded)
          ? '趋势采集中'
          : (Math.abs(slopeRounded) < 5 ? '走势平稳' : ((slopeRounded > 0 ? '+' : '') + slopeRounded + NBSP + 'MB/时'));
        if (ls) animateValue(el('m-ls-val'), 'ls', ls.mem_mb, fmtMb);
        else el('m-ls-val').textContent = '未运行';
        el('m-ls-sub').textContent = ls ? (slopeTxt + ' · ' + fmtUptime(ls.etime)) : '未检测到核心进程';
        const limitEl = el('m-ls-limit');
        if (ls?.has_gomemlimit) {
          limitEl.className = 'mg-metric-sub-right tone-ok';
          limitEl.textContent = '上限保护中';
        } else {
          limitEl.className = 'mg-metric-sub-right tone-warn';
          limitEl.textContent = '重启后生效';
        }

        // 文件打开数
        const totalFds = Number(ls?.total_fds || 0);
        const fdRatio = Math.max(0.02, Math.min(1, totalFds / FD_SOFT_LIMIT));
        const fdBar = el('m-fd-bar');
        fdBar.style.transform = 'scaleX(' + fdRatio.toFixed(4) + ')';
        fdBar.dataset.tone = fdRatio >= 0.75 ? 'crit' : (fdRatio >= 0.5 ? 'warn' : '');
        if (ls) animateValue(el('m-fd-val'), 'fds', totalFds, v => fmtInt(Math.round(v)) + ' / ' + fmtInt(FD_SOFT_LIMIT));
        else el('m-fd-val').textContent = '--';
        el('m-fd-sub').textContent = ls ? ('会话文件 ' + ls.brain_fds + ' · 记录库 ' + ls.conv_db_fds) : '--';
        const closedN = Number(ls?.closed_sockets || 0);
        const closedEl = el('m-fd-closed');
        if (closedN > 0) {
          closedEl.textContent = '滞留连接 ' + closedN;
          closedEl.className = 'mg-metric-sub-right ' + (closedN >= 50 ? 'tone-crit' : 'tone-warn');
        } else {
          closedEl.textContent = '无连接滞留';
          closedEl.className = 'mg-metric-sub-right';
        }

        // 后台请求频率
        el('m-rpc-val').textContent = (snap.rpc_listconv_rpm ?? 0) + NBSP + '次/分';
        const selfProc = (snap.sidecars || []).find(s => s.isSelf);
        el('m-self-val').textContent = '本插件 ' + (selfProc ? fmtMb(selfProc.mem_mb) : '<40' + NBSP + 'MB');

        renderTrendChart(data.history);

        // 页签 2：会话派生任务（按内存降序，支持手动二次确认安全停止）
        const taskGroup = el('task-group');
        const taskList = el('task-list');
        const taskItems = taskInfo.items || [];
        if (taskItems.length > 0) {
          taskGroup.hidden = false;
          el('task-summary').textContent = taskItems.length + NBSP + '项 · 共 ' + fmtMb(taskMb);
          taskList.textContent = '';
          const maxTaskMb = Math.max(64, ...taskItems.map(t => Number(t.mem_mb || 0)));
          for (const t of taskItems.slice(0, 10)) {
            const r = document.createElement('div');
            r.className = 'mg-proc-row';
            r.dataset.part = 'task';
            const ratio = Math.max(0.06, Math.min(1, Number(t.mem_mb || 0) / maxTaskMb));
            const subParts = [t.category || '会话任务', fmtUptime(t.etime)];
            if (Number(t.cmprs_mb || 0) >= 64) subParts.push('压缩 ' + fmtMb(t.cmprs_mb));
            r.innerHTML =
              '<span class="mg-ic-badge">' + (ICONS[t.icon || 'activity'] || ICONS.activity) + '</span>' +
              '<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div>' +
              '<div class="mg-row-metric"><span class="mg-mem"></span><span class="mg-mini-bar"><span class="mg-mini-fill is-task"></span></span></div>' +
              '<div class="mg-row-act"></div>';
            const titleEl = r.querySelector('.mg-row-title');
            titleEl.textContent = t.name || '会话任务';
            if (Number(t.mem_mb || 0) >= 2048) titleEl.classList.add('tone-warn');
            r.querySelector('.mg-row-sub').textContent = subParts.join(' · ');
            r.querySelector('.mg-mem').textContent = fmtMb(t.mem_mb);
            r.querySelector('.mg-mini-fill').style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
            const act = r.querySelector('.mg-row-act');
            if (t.stoppable) {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'sn-btn sn-secondary sn-sm';
              b.innerHTML = '<span class="sn-txt">停止</span><span class="mg-busy-layer">' + ICONS.loaderArc + '</span><span class="mg-ok-layer">' + ICONS.check + '</span>';
              bindConfirmAction(b, '停止', '确认', async () => {
                const res = await api('/api/action/stop-task', { method: 'POST', body: JSON.stringify({ pid: t.pid }) });
                if (!res.ok) return false;
                setTimeout(() => void poll(true), 1200);
              });
              act.appendChild(b);
            }
            taskList.appendChild(r);
          }
        } else {
          taskGroup.hidden = true;
          taskList.textContent = '';
        }

        // 页签 2：固定四列笔直对齐的进程列表
        const procList = el('proc-list');
        procList.textContent = '';
        const procItems = [
          ...(ls ? [{
            part: 'ls',
            icon: 'cpu',
            title: '核心引擎',
            sub: fmtUptime(ls.etime),
            mem: ls.mem_mb,
            restartable: false,
            staticLabel: '受保护'
          }] : []),
          {
            part: 'ren',
            icon: 'monitor',
            title: '界面窗口（' + (snap.renderers?.count || 0) + ' 个）',
            sub: '单窗口最高 ' + fmtMb(snap.renderers?.max_mb),
            mem: snap.renderers?.total_mb || 0,
            restartable: false,
            staticLabel: ''
          },
          {
            part: 'gpu',
            icon: 'layers',
            title: '图形渲染与主程序',
            sub: '图形 ' + fmtMb(snap.gpu_mb) + ' · 主程序 ' + fmtMb(snap.ag_main_mb),
            mem: gpuMb,
            restartable: false,
            staticLabel: ''
          },
          ...(snap.sidecars || []).map(s => ({
            part: 'sc',
            icon: 'plug',
            title: s.displayName || s.name,
            warn: Boolean(s.isOrphan),
            sub: fmtUptime(s.etime),
            mem: s.mem_mb,
            restartable: Boolean(s.restartable),
            staticLabel: s.isSelf ? '本插件' : '',
            pid: s.pid
          }))
        ];
        el('proc-summary').textContent = procItems.length + NBSP + '项 · 共 ' + fmtMb(coreMb);

        for (const it of procItems) {
          const r = document.createElement('div');
          r.className = 'mg-proc-row';
          r.dataset.part = it.part;
          const ratio = Math.max(0.06, Math.min(1, Number(it.mem || 0) / totalMb));
          r.innerHTML =
            '<span class="mg-ic-badge">' + (ICONS[it.icon] || ICONS.plug) + '</span>' +
            '<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div>' +
            '<div class="mg-row-metric"><span class="mg-mem"></span><span class="mg-mini-bar"><span class="mg-mini-fill"></span></span></div>' +
            '<div class="mg-row-act"></div>';
          const titleEl = r.querySelector('.mg-row-title');
          titleEl.textContent = it.title;
          if (it.warn) titleEl.classList.add('tone-warn');
          r.querySelector('.mg-row-sub').textContent = it.sub;
          r.querySelector('.mg-mem').textContent = fmtMb(it.mem);
          r.querySelector('.mg-mini-fill').style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
          const act = r.querySelector('.mg-row-act');
          if (it.restartable) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'sn-btn sn-secondary sn-sm';
            b.innerHTML = '<span class="sn-txt">重启</span><span class="mg-busy-layer">' + ICONS.loaderArc + '</span><span class="mg-ok-layer">' + ICONS.check + '</span>';
            bindConfirmAction(b, '重启', '确认', async () => {
              await api('/api/action/restart-sidecar', { method: 'POST', body: JSON.stringify({ pid: it.pid }) });
              setTimeout(() => void poll(true), 1600);
            });
            act.appendChild(b);
          } else if (it.staticLabel) {
            const s = document.createElement('span');
            s.className = 'mg-row-static';
            s.textContent = it.staticLabel;
            act.appendChild(s);
          }
          procList.appendChild(r);
        }

        // 打开的页面内存（经过人话清洗与去重，零原始 URL/token）
        const heaps = data.rendererHeaps || {};
        el('heap-summary').textContent = heaps.available
          ? ('已用 ' + fmtMb(heaps.totalUsedMb) + ' / 分配 ' + fmtMb(heaps.totalHeapMb))
          : '未连接调试通道';
        const hList = el('heap-list');
        hList.textContent = '';
        const targets = heaps.targets || [];
        if (!heaps.available || !targets.length) {
          hList.innerHTML = '<div class="mg-empty">' + ICONS.emptyMonitor + '<span>通过 Powertools 启动器打开后可查看并温和释放各页面内存</span></div>';
        } else {
          // 合并同标题的重复低占用插件面板，减少杂乱噪音
          const merged = [];
          const seen = new Map();
          for (const t of targets) {
            const key = (t.cleanTitle || t.label || t.id) + '|' + (t.kindLabel || t.kind);
            if (t.kind === 'plugin' && seen.has(key)) {
              const ex = seen.get(key);
              ex.count += 1;
              ex.usedMb = (Number(ex.usedMb) || 0) + (Number(t.usedMb) || 0);
              ex.totalMb = (Number(ex.totalMb) || 0) + (Number(t.totalMb) || 0);
              continue;
            }
            const item = { ...t, count: 1 };
            seen.set(key, item);
            merged.push(item);
          }
          const maxHeap = Math.max(64, ...merged.map(t => Number(t.usedMb || 0)));
          for (const t of merged.slice(0, 8)) {
            const r = document.createElement('div');
            r.className = 'mg-proc-row';
            const ratio = Math.max(0.06, Math.min(1, Number(t.usedMb || 0) / maxHeap));
            r.innerHTML =
              '<span class="mg-ic-badge">' + (ICONS[t.icon || 'monitor'] || ICONS.monitor) + '</span>' +
              '<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div>' +
              '<div class="mg-row-metric"><span class="mg-mem"></span><span class="mg-mini-bar"><span class="mg-mini-fill"></span></span></div>' +
              '<div class="mg-row-act"><button type="button" class="sn-btn sn-secondary sn-sm"><span class="sn-txt">释放</span><span class="mg-busy-layer">' + ICONS.loaderArc + '</span><span class="mg-ok-layer">' + ICONS.check + '</span></button></div>';
            const titleTxt = (t.cleanTitle || t.label || '应用页面') + (t.count > 1 ? ' ×' + t.count : '');
            r.querySelector('.mg-row-title').textContent = titleTxt;
            r.querySelector('.mg-row-sub').textContent = (t.kindLabel || '应用页面') + ' · 分配 ' + fmtMb(t.totalMb);
            r.querySelector('.mg-mem').textContent = t.usedMb === null ? '--' : fmtMb(t.usedMb);
            r.querySelector('.mg-mini-fill').style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
            const btn = r.querySelector('button');
            btn.onclick = () => runButtonAction(btn, async () => {
              await api('/api/action/gc', { method: 'POST', body: JSON.stringify({ targetId: t.id }) });
              void poll(true);
            });
            hList.appendChild(r);
          }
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
        if (force) el('btn-refresh').classList.add('is-spinning');
        try {
          const data = await api('/api/state' + (force ? '?force=1' : ''));
          render(data);
        } catch {} finally {
          pollInFlight = false;
          el('btn-refresh').classList.remove('is-spinning');
          scheduleNext();
        }
      }

      el('btn-refresh').onclick = () => void poll(true);

      el('btn-gc-all').onclick = () => runButtonAction(el('btn-gc-all'), async () => {
        const res = await api('/api/action/gc', { method: 'POST', body: '{}' });
        if (!res.ok) return false;
        const freed = Number(res.reclaimedTotalMb || res.reclaimedUsedMb || 0);
        showDelta(freed);
        void poll(true);
        return freed >= 1 ? ('已释放 ' + fmtMb(freed)) : '内存已紧凑';
      });

      el('btn-heal-now').onclick = () => runButtonAction(el('btn-heal-now'), async () => {
        const res = await api('/api/action/heal', { method: 'POST', body: '{}' });
        void poll(true);
        const cleaned = (res.orphansCleaned?.length || 0) + (res.brainArchived?.length || 0) + (res.cliArchived?.archivedCount || 0);
        return cleaned > 0 ? ('已整理 ' + cleaned + NBSP + '项') : '空间很干净';
      });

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

// 统一在服务端响应前为前端附带清洗后的人话字段，同时保留原始字段向后兼容
function enrichStateForUi(state) {
  if (!state || typeof state !== 'object') return state;
  const sidecars = (state.snapshot?.sidecars || []).map(s => ({
    ...s,
    displayName: humanizeSidecarName(s.name, { isSelf: s.isSelf, isOrphan: s.isOrphan })
  }));
  const targets = (state.rendererHeaps?.targets || []).map(t => {
    const clean = humanizePageTarget(t);
    return {
      ...t,
      cleanTitle: clean.title,
      kindLabel: clean.kindLabel,
      icon: clean.icon
    };
  });
  return {
    ...state,
    snapshot: state.snapshot ? { ...state.snapshot, sidecars } : state.snapshot,
    rendererHeaps: state.rendererHeaps ? { ...state.rendererHeaps, targets } : state.rendererHeaps
  };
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

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/settings')) {
      const isSettingsView = url.pathname === '/settings' || url.searchParams.get('view') === 'settings';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(isSettingsView ? renderSettingsHtml({ standalone }) : renderPanelHtml({ version, standalone }));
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
        json(res, 200, enrichStateForUi({ version, ...state }));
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

      if (req.method === 'POST' && url.pathname === '/api/action/stop-task') {
        const body = await readJsonBody(req);
        const result = await guardService.stopSessionTask(body?.pid);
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
