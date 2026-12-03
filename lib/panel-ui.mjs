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

// Solar Icons（480 Design，CC BY 4.0）精简子集，遵循 Satin 图标标准：24px 网格、1.5px 线宽、圆润轮廓、次要笔画 .sn-ic-d
const SOLAR_ICONS = {
  'refresh-cw': '<path d="M3.7 13v-1.7C3.7 6.7 7.4 3 12 3c3 0 5.7 1.6 7.2 4M2 11.3 3.7 13l1.7-1.7"/><path d="M20.3 11v1.7A8.4 8.4 0 014.7 17M22 12.7 20.3 11l-1.7 1.7" class="sn-ic-d"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2q1.3 0 1.8.2.7.3 1 1l.2.9q0 .8.8 1.4.7.3 1.5 0l.9-.3q.8-.2 1.4.3t1 1.5q.8 1.1.8 1.6.1.7-.4 1.5-.1.3-.7.5-.6.5-.7 1.4t.7 1.4q.6.3.7.5.5.7.4 1.5 0 .5-.7 1.6l-1 1.5a2 2 0 01-1.5.3q-.4 0-.9-.3-.7-.3-1.5 0-.8.5-.8 1.4 0 .5-.2.9a2 2 0 01-1 1q-.5.3-1.8.2t-1.8-.2a2 2 0 01-1-1l-.2-.9q0-.9-.8-1.4-.7-.3-1.5 0l-.9.3q-.8.1-1.4-.3t-1-1.5l-.8-1.6q-.1-.7.4-1.5.1-.2.7-.5.7-.5.7-1.4t-.7-1.4q-.6-.2-.7-.5a2 2 0 01-.4-1.5q0-.5.7-1.6l1-1.5a2 2 0 011.5-.3q.4 0 .9.3.7.3 1.5 0Q9 5 9 4q0-.5.2-.9a2 2 0 011-1z" class="sn-ic-d"/>',
  x: '<path d="M18 6 6 18"/><path d="M6 6l12 12"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  activity: '<path d="M2 15h3l1.2.1 1 .8 1.1 1.2q.6.6.8.6.4 0 .7-.7l3.7-5q.4-.7.7-.7.4 0 .8.6l1.8 2 1 1 1.3.1H22"/><path d="M2 12c0-4.7 0-7 1.5-8.5C4.9 2 7.3 2 12 2s7 0 8.5 1.5C22 4.9 22 7.3 22 12s0 7-1.5 8.5C19.1 22 16.7 22 12 22s-7 0-8.5-1.5C2 19.1 2 16.7 2 12" class="sn-ic-d"/>',
  monitor: '<path d="M8 17h8c2.8 0 4.2 0 5.1-.9s.9-2.3.9-5.1v-1c0-3.8 0-5.7-1.2-6.8C19.7 2 17.8 2 14 2h-4C6.2 2 4.3 2 3.2 3.2 2 4.3 2 6.2 2 10v1c0 2.8 0 4.2.9 5.1s2.3.9 5.1.9"/><path d="M16 22h-4m0 0H8m4 0v-5" class="sn-ic-d"/><path d="M22 13H2" class="sn-ic-d"/>'
};

function renderIcon(name, size = 16, extraClass = '') {
  const cls = extraClass ? `sn-ic ${extraClass}` : 'sn-ic';
  return `<svg class="${cls}" data-icon="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SOLAR_ICONS[name] || ''}</svg>`;
}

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
  const iconRefresh = renderIcon('refresh-cw', 16);
  const iconSettings = renderIcon('settings', 16);
  const iconClose = renderIcon('x', 16);
  const iconCheck = renderIcon('check', 14, 'sn-tick');
  const iconEmptyActivity = renderIcon('activity', 24);
  const iconEmptyMonitor = renderIcon('monitor', 24);

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Memory Guard</title>
  ${standalone ? '' : '<script src="/preload.js"></script>'}
  <style>
    @layer reset, satin;
    @layer reset {
      * { box-sizing: border-box; margin: 0; padding: 0; }
    }
    @layer satin {
      :root {
        --sn-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
        --sn-mono: "SF Mono", ui-monospace, Menlo, Consolas, monospace;
        --sn-ease-out: cubic-bezier(0, 0, .58, 1);
        --sn-ease-out-strong: cubic-bezier(.22, 1, .36, 1);
        --sn-ease-in: cubic-bezier(.42, 0, 1, 1);
        --sn-ease-in-out: cubic-bezier(.42, 0, .58, 1);
        --sn-ease-overshoot: cubic-bezier(.34, 1.56, .64, 1);
        --sn-press: .97;
        --sn-press-icon: .92;
        --sn-dur-fast: 120ms;
        --sn-dur-base: 200ms;
        --sn-r-xs: 4px;
        --sn-r-sm: 6px;
        --sn-r-md: 8px;
        --sn-r-lg: 12px;
        --sn-r-full: 9999px;
        --sn-btn-r: 8px;
        --sn-ic-duo: 1;
      }
      :root, [data-theme="light"] {
        color-scheme: light;
        --sn-canvas: #f7f7f9;
        --sn-raised: #ffffff;
        --sn-overlay: #ffffff;
        --sn-sunken: #f0f0f4;
        --sn-fill-hover: rgba(0, 0, 0, .04);
        --sn-fill-active: rgba(0, 0, 0, .07);
        --sn-fill-subtle: rgba(0, 0, 0, .05);
        --sn-scrim: rgba(0, 0, 0, .28);
        --sn-label: #1d1d1f;
        --sn-label2: #424245;
        --sn-label3: #6e6e73;
        --sn-label-off: #aeaeb2;
        --sn-on-primary: #ffffff;
        --sn-line: rgba(0, 0, 0, .08);
        --sn-line-control: rgba(0, 0, 0, .14);
        --sn-line-control-hover: rgba(0, 0, 0, .24);
        --sn-focus: rgba(0, 0, 0, .4);
        --sn-accent: #1d1d1f;
        --sn-danger: #d92d20;
        --sn-success: #248a3d;
        --sn-success-ink: #1e7333;
        --sn-warning: #b25000;
        --sn-field: #ffffff;
        --sn-card-line: rgba(0, 0, 0, .06);
        --sn-card-shadow: 0 1px 2px rgba(0, 0, 0, .03);
        --sn-e1: 0 8px 24px rgba(0, 0, 0, .1), 0 0 0 1px rgba(0, 0, 0, .06);
        --sn-tip-bg: #1d1d1f;
        --sn-tip-fg: #f5f5f7;
        --sn-tip-shadow: 0 4px 14px rgba(0, 0, 0, .14);
        --sn-b-primary: #1d1d1f;
        --sn-b-primary-hover: #363638;
        --sn-b-primary-active: #0d0d0e;
        --sn-b-on-primary: #ffffff;
        --sn-b-outline: #ffffff;
        --sn-b-outline-hover: #f5f5f7;
        --sn-b-outline-active: #ebebee;
        --sn-b-outline-line: rgba(0, 0, 0, .12);
        --sn-b-outline-line-hover: rgba(0, 0, 0, .2);
        --sn-b-soft: rgba(0, 0, 0, .05);
        --sn-b-soft-hover: rgba(0, 0, 0, .085);
        --sn-b-soft-active: rgba(0, 0, 0, .12);
        --sn-b-ghost-hover: rgba(0, 0, 0, .055);
        --sn-b-ghost-active: rgba(0, 0, 0, .09);
        --sn-b-danger-soft: rgba(217, 45, 32, .08);
        --sn-b-danger-soft-hover: rgba(217, 45, 32, .13);
        --sn-b-danger-ink: #b42318;
        --sn-b-lift: 0 1px 2px rgba(0, 0, 0, .05);
        --sn-seg-thumb: #ffffff;
        --sn-seg-shadow: 0 1px 2px rgba(0, 0, 0, .08), 0 0 0 .5px rgba(0, 0, 0, .07);
        --sn-knob: #ffffff;
        --sn-knob-on: #ffffff;
        --sn-viz-ls: #1d1d1f;
        --sn-viz-ren: #587898;
        --sn-viz-gpu: #949ba6;
        --sn-viz-sc: #c8ccd2;
        --sn-warn-surface: rgba(178, 80, 0, .06);
        --sn-crit-surface: rgba(217, 45, 32, .06);
        --sn-dot-ok: #248a3d;
      }
      [data-theme="dark"] {
        color-scheme: dark;
        --sn-canvas: #121215;
        --sn-raised: #1c1c21;
        --sn-overlay: #26262c;
        --sn-sunken: #17171b;
        --sn-fill-hover: rgba(255, 255, 255, .06);
        --sn-fill-active: rgba(255, 255, 255, .1);
        --sn-fill-subtle: rgba(255, 255, 255, .08);
        --sn-scrim: rgba(0, 0, 0, .58);
        --sn-label: #f5f5f7;
        --sn-label2: #aeaeb2;
        --sn-label3: #86868b;
        --sn-label-off: #48484a;
        --sn-on-primary: #121215;
        --sn-line: rgba(255, 255, 255, .09);
        --sn-line-control: rgba(255, 255, 255, .14);
        --sn-line-control-hover: rgba(255, 255, 255, .24);
        --sn-focus: rgba(255, 255, 255, .5);
        --sn-accent: #f5f5f7;
        --sn-danger: #ff6961;
        --sn-success: #30d158;
        --sn-success-ink: #30d158;
        --sn-warning: #ffd60a;
        --sn-field: #17171b;
        --sn-card-line: rgba(255, 255, 255, .09);
        --sn-card-shadow: none;
        --sn-e1: 0 8px 24px rgba(0, 0, 0, .5), inset 0 0 0 1px rgba(255, 255, 255, .09);
        --sn-tip-bg: #3a3a3c;
        --sn-tip-fg: #f5f5f7;
        --sn-tip-shadow: 0 4px 14px rgba(0, 0, 0, .5), inset 0 0 0 1px rgba(255, 255, 255, .08);
        --sn-b-primary: #f5f5f7;
        --sn-b-primary-hover: #ffffff;
        --sn-b-primary-active: #dcdce0;
        --sn-b-on-primary: #121215;
        --sn-b-outline: rgba(255, 255, 255, .03);
        --sn-b-outline-hover: rgba(255, 255, 255, .07);
        --sn-b-outline-active: rgba(255, 255, 255, .11);
        --sn-b-outline-line: rgba(255, 255, 255, .13);
        --sn-b-outline-line-hover: rgba(255, 255, 255, .22);
        --sn-b-soft: rgba(255, 255, 255, .08);
        --sn-b-soft-hover: rgba(255, 255, 255, .12);
        --sn-b-soft-active: rgba(255, 255, 255, .16);
        --sn-b-ghost-hover: rgba(255, 255, 255, .08);
        --sn-b-ghost-active: rgba(255, 255, 255, .12);
        --sn-b-danger-soft: rgba(255, 105, 97, .12);
        --sn-b-danger-soft-hover: rgba(255, 105, 97, .18);
        --sn-b-danger-ink: #ff6961;
        --sn-b-lift: 0 0 0 0 transparent;
        --sn-seg-thumb: #3a3a3c;
        --sn-seg-shadow: inset 0 1px 0 rgba(255, 255, 255, .08), 0 1px 2px rgba(0, 0, 0, .5);
        --sn-knob: #f5f5f7;
        --sn-knob-on: #1c1c21;
        --sn-viz-ls: #e5e5ea;
        --sn-viz-ren: #7096bc;
        --sn-viz-gpu: #636366;
        --sn-viz-sc: #4d4d54;
        --sn-warn-surface: rgba(255, 214, 10, .08);
        --sn-crit-surface: rgba(255, 105, 97, .09);
        --sn-dot-ok: #30d158;
      }
      @media (prefers-color-scheme: dark) {
        :root:not([data-theme]) {
          color-scheme: dark;
          --sn-canvas: #121215;
          --sn-raised: #1c1c21;
          --sn-overlay: #26262c;
          --sn-sunken: #17171b;
          --sn-fill-hover: rgba(255, 255, 255, .06);
          --sn-fill-active: rgba(255, 255, 255, .1);
          --sn-fill-subtle: rgba(255, 255, 255, .08);
          --sn-scrim: rgba(0, 0, 0, .58);
          --sn-label: #f5f5f7;
          --sn-label2: #aeaeb2;
          --sn-label3: #86868b;
          --sn-label-off: #48484a;
          --sn-on-primary: #121215;
          --sn-line: rgba(255, 255, 255, .09);
          --sn-line-control: rgba(255, 255, 255, .14);
          --sn-line-control-hover: rgba(255, 255, 255, .24);
          --sn-focus: rgba(255, 255, 255, .5);
          --sn-accent: #f5f5f7;
          --sn-danger: #ff6961;
          --sn-success: #30d158;
          --sn-success-ink: #30d158;
          --sn-warning: #ffd60a;
          --sn-field: #17171b;
          --sn-card-line: rgba(255, 255, 255, .09);
          --sn-card-shadow: none;
          --sn-e1: 0 8px 24px rgba(0, 0, 0, .5), inset 0 0 0 1px rgba(255, 255, 255, .09);
          --sn-tip-bg: #3a3a3c;
          --sn-tip-fg: #f5f5f7;
          --sn-tip-shadow: 0 4px 14px rgba(0, 0, 0, .5), inset 0 0 0 1px rgba(255, 255, 255, .08);
          --sn-b-primary: #f5f5f7;
          --sn-b-primary-hover: #ffffff;
          --sn-b-primary-active: #dcdce0;
          --sn-b-on-primary: #121215;
          --sn-b-outline: rgba(255, 255, 255, .03);
          --sn-b-outline-hover: rgba(255, 255, 255, .07);
          --sn-b-outline-active: rgba(255, 255, 255, .11);
          --sn-b-outline-line: rgba(255, 255, 255, .13);
          --sn-b-outline-line-hover: rgba(255, 255, 255, .22);
          --sn-b-soft: rgba(255, 255, 255, .08);
          --sn-b-soft-hover: rgba(255, 255, 255, .12);
          --sn-b-soft-active: rgba(255, 255, 255, .16);
          --sn-b-ghost-hover: rgba(255, 255, 255, .08);
          --sn-b-ghost-active: rgba(255, 255, 255, .12);
          --sn-b-danger-soft: rgba(255, 105, 97, .12);
          --sn-b-danger-soft-hover: rgba(255, 105, 97, .18);
          --sn-b-danger-ink: #ff6961;
          --sn-b-lift: 0 0 0 0 transparent;
          --sn-seg-thumb: #3a3a3c;
          --sn-seg-shadow: inset 0 1px 0 rgba(255, 255, 255, .08), 0 1px 2px rgba(0, 0, 0, .5);
          --sn-knob: #f5f5f7;
          --sn-knob-on: #1c1c21;
          --sn-viz-ls: #e5e5ea;
          --sn-viz-ren: #7096bc;
          --sn-viz-gpu: #636366;
          --sn-viz-sc: #4d4d54;
          --sn-warn-surface: rgba(255, 214, 10, .08);
          --sn-crit-surface: rgba(255, 105, 97, .09);
          --sn-dot-ok: #30d158;
        }
      }

      /* Satin 图标与控件基础 */
      .sn-ic { flex: none; display: block; }
      .sn-ic .sn-ic-d { opacity: var(--sn-ic-duo, 1); }
      .sn-ic[width="14"], .sn-ic[width="13"], .sn-ic[width="12"] { stroke-width: 1.72; }

      .sn-btn {
        --sn-h: 32px; --sn-px: 12px; --sn-r: var(--sn-btn-r); --sn-fs: 13px;
        --sn-bg: transparent; --sn-fg: var(--sn-label); --sn-line-b: transparent;
        all: unset; box-sizing: border-box; position: relative;
        display: inline-flex; align-items: center; justify-content: center; gap: 6px;
        height: var(--sn-h); padding: 0 var(--sn-px); border-radius: var(--sn-r);
        font: 500 var(--sn-fs)/1 var(--sn-sans); white-space: nowrap; cursor: pointer; user-select: none;
        color: var(--sn-fg); background: var(--sn-bg);
        box-shadow: inset 0 0 0 1px var(--sn-line-b), var(--sn-b-lift-on, 0 0 0 0 transparent);
        transition: transform 100ms var(--sn-ease-out), background-color 120ms var(--sn-ease-out), color 120ms var(--sn-ease-out), box-shadow 120ms var(--sn-ease-out), opacity 120ms var(--sn-ease-out);
      }
      .sn-btn.sn-sm { --sn-h: 28px; --sn-px: 10px; --sn-r: 6px; --sn-fs: 12px; }
      .sn-primary { --sn-bg: var(--sn-b-primary); --sn-fg: var(--sn-b-on-primary); }
      .sn-secondary { --sn-bg: var(--sn-b-outline); --sn-line-b: var(--sn-b-outline-line); --sn-b-lift-on: var(--sn-b-lift); }
      .sn-ghost { --sn-fg: var(--sn-label2); }
      .sn-danger-soft { --sn-bg: var(--sn-b-danger-soft); --sn-fg: var(--sn-b-danger-ink); }
      @media (hover: hover) {
        .sn-primary:hover:not(:disabled) { --sn-bg: var(--sn-b-primary-hover); }
        .sn-secondary:hover:not(:disabled) { --sn-bg: var(--sn-b-outline-hover); --sn-line-b: var(--sn-b-outline-line-hover); }
        .sn-ghost:hover:not(:disabled) { --sn-bg: var(--sn-b-ghost-hover); --sn-fg: var(--sn-label); }
        .sn-danger-soft:hover:not(:disabled) { --sn-bg: var(--sn-b-danger-soft-hover); }
      }
      .sn-primary:active:not(:disabled) { --sn-bg: var(--sn-b-primary-active); }
      .sn-secondary:active:not(:disabled) { --sn-bg: var(--sn-b-outline-active); }
      .sn-ghost:active:not(:disabled) { --sn-bg: var(--sn-b-ghost-active); --sn-fg: var(--sn-label); }
      .sn-btn:active:not(:disabled) { transform: scale(var(--sn-press)); }
      .sn-btn:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 2px; }
      .sn-btn:disabled { opacity: .42; cursor: not-allowed; transform: none; }

      .sn-ibtn { --sn-h: 28px; width: var(--sn-h); padding: 0; border-radius: var(--sn-r-sm); }
      .sn-ibtn::after { content: ""; position: absolute; left: 50%; top: 50%; width: 32px; height: 32px; transform: translate(-50%, -50%); }
      .sn-ibtn:active:not(:disabled) { transform: scale(var(--sn-press-icon)); }
      .sn-ibtn.sn-selected { --sn-bg: var(--sn-b-soft-active); --sn-fg: var(--sn-label); }

      .sn-btn .sn-txt { display: inline-flex; align-items: center; gap: 6px; transition: opacity 140ms var(--sn-ease-out); }
      .sn-btn .sn-spin, .sn-btn .sn-tick {
        position: absolute; left: 50%; top: 50%; width: 14px; height: 14px;
        transform: translate(-50%, -50%) scale(.72); opacity: 0; pointer-events: none;
      }
      .sn-btn .sn-spin {
        border-radius: 50%;
        border: 1.6px solid color-mix(in srgb, currentColor 24%, transparent);
        border-top-color: currentColor; border-right-color: currentColor;
        transition: opacity 140ms var(--sn-ease-out), transform 160ms var(--sn-ease-out);
      }
      .sn-btn.sn-busy .sn-txt, .sn-btn.sn-ok .sn-txt { opacity: 0; }
      .sn-btn.sn-busy .sn-spin { opacity: .95; transform: translate(-50%, -50%) scale(1); animation: sn-spin 780ms linear infinite; }
      .sn-btn .sn-tick { transition: opacity 120ms var(--sn-ease-out), transform 240ms var(--sn-ease-overshoot); }
      .sn-btn.sn-ok .sn-tick { opacity: 1; transform: translate(-50%, -50%) scale(1); }
      .sn-btn.sn-busy, .sn-btn.sn-ok { pointer-events: none; }
      @keyframes sn-spin { to { transform: translate(-50%, -50%) rotate(1turn); } }
      @keyframes sn-spin-ic { to { transform: rotate(1turn); } }
      .is-spinning .sn-ic { animation: sn-spin-ic 680ms linear infinite; }

      .sn-swap { position: relative; display: grid; place-items: center; width: 16px; height: 16px; }
      .sn-swap > * { grid-area: 1 / 1; display: grid; place-items: center; transition: opacity 140ms var(--sn-ease-out), transform 220ms var(--sn-ease-out-strong); }
      .sn-swap > .sn-b, .sn-swap.sn-on > .sn-a { opacity: 0; transform: scale(.65) rotate(-14deg); }
      .sn-swap.sn-on > .sn-b { opacity: 1; transform: none; }

      /* Satin 页签 */
      .sn-tab-list { position: relative; display: flex; align-items: center; gap: 20px; }
      .sn-tab-list button {
        all: unset; position: relative; display: inline-flex; align-items: center; height: 32px;
        font: 500 13px/1 var(--sn-sans); color: var(--sn-label3); white-space: nowrap; cursor: pointer;
        transition: color 150ms var(--sn-ease-out);
      }
      @media (hover: hover) { .sn-tab-list button:hover { color: var(--sn-label2); } }
      .sn-tab-list button.sn-on { color: var(--sn-label); }
      .sn-tab-list button:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 2px; border-radius: var(--sn-r-xs); }
      .sn-tab-list .sn-ink {
        position: absolute; left: 0; bottom: 0; height: 2px; width: 28px; border-radius: 1px;
        background: var(--sn-accent); transform-origin: 0 50%; pointer-events: none;
        transition: transform 220ms var(--sn-ease-out-strong);
      }

      /* Satin 分段控件 */
      .sn-seg {
        position: relative; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr;
        height: 28px; padding: 2px; border-radius: var(--sn-r-sm); background: var(--sn-sunken);
        box-shadow: inset 0 0 0 1px var(--sn-line);
      }
      .sn-seg .sn-thumb {
        pointer-events: none; position: absolute; top: 2px; bottom: 2px; left: 2px;
        border-radius: var(--sn-r-xs); background: var(--sn-seg-thumb); box-shadow: var(--sn-seg-shadow);
        transform-origin: 0 50%; transition: transform 200ms var(--sn-ease-out-strong);
      }
      .sn-seg button {
        all: unset; position: relative; z-index: 1; display: grid; place-items: center;
        padding: 0 6px; font: 500 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
        color: var(--sn-label3); white-space: nowrap; cursor: pointer; border-radius: var(--sn-r-xs);
        transition: color 140ms var(--sn-ease-out);
      }
      @media (hover: hover) { .sn-seg button:hover { color: var(--sn-label); } }
      .sn-seg button[aria-selected="true"] { color: var(--sn-label); }
      .sn-seg button:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: -2px; }

      /* Satin 开关 */
      .sn-switch {
        position: relative; display: inline-flex; align-items: center; gap: 10px;
        cursor: pointer; user-select: none; flex: none;
      }
      .sn-switch input { position: absolute; opacity: 0; pointer-events: none; }
      .sn-switch .sn-track {
        position: relative; width: 34px; height: 20px; border-radius: var(--sn-r-full);
        background: var(--sn-fill-active); box-shadow: inset 0 0 0 1px var(--sn-line-control);
        transition: background-color 180ms var(--sn-ease-out), box-shadow 180ms var(--sn-ease-out);
      }
      .sn-switch .sn-knob {
        position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: var(--sn-r-full);
        background: var(--sn-knob); box-shadow: 0 1px 2px rgba(0, 0, 0, .18);
        transition: transform 220ms var(--sn-ease-overshoot), background-color 180ms var(--sn-ease-out);
      }
      .sn-switch input:checked + .sn-track { background: var(--sn-accent); box-shadow: none; }
      .sn-switch input:checked + .sn-track .sn-knob { transform: translateX(14px); background: var(--sn-knob-on); }
      .sn-switch input:focus-visible + .sn-track { outline: 2px solid var(--sn-focus); outline-offset: 2px; }
      .sn-switch input:disabled + .sn-track { opacity: .4; cursor: not-allowed; }

      /* Satin 输入框 */
      .sn-input {
        width: 100%; height: 28px; padding: 0 8px; border: 0; border-radius: var(--sn-r-sm);
        background: var(--sn-field); color: var(--sn-label);
        box-shadow: inset 0 0 0 1px var(--sn-line-control);
        font: 400 12px/1 var(--sn-sans); font-variant-numeric: tabular-nums;
        transition: box-shadow 140ms var(--sn-ease-out);
      }
      .sn-input:focus { outline: none; box-shadow: inset 0 0 0 1.5px var(--sn-focus); }
      .sn-input:focus-visible { outline: 2px solid var(--sn-focus); outline-offset: 2px; }

      /* Satin 浮动 Tooltip */
      .sn-tip {
        position: fixed; z-index: 90; pointer-events: none; padding: 4px 8px; border-radius: var(--sn-r-sm);
        background: var(--sn-tip-bg); color: var(--sn-tip-fg); box-shadow: var(--sn-tip-shadow);
        font: 500 12px/16px var(--sn-sans); white-space: nowrap;
        opacity: 0; transform: translateY(-4px) scale(.96);
        transition: opacity 130ms var(--sn-ease-out), transform 180ms var(--sn-ease-out-strong);
      }
      .sn-tip.sn-on { opacity: 1; transform: none; }
    }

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

    /* 顶栏：零装饰底边线 */
    .mg-head {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 14px 4px;
    }
    .mg-brand {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .mg-title {
      font: 600 14px/20px var(--sn-sans);
      letter-spacing: -.01em;
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-status-dot {
      width: 6px;
      height: 6px;
      border-radius: var(--sn-r-full);
      background: var(--sn-dot-ok);
      flex: none;
      transition: background-color 180ms var(--sn-ease-out);
    }
    .mg-status-dot[data-status="WARN"] { background: var(--sn-warning); }
    .mg-status-dot[data-status="CRITICAL"] { background: var(--sn-danger); }
    .mg-status-label {
      font: 500 12px/16px var(--sn-sans);
      white-space: nowrap;
      color: var(--sn-label3);
    }
    .mg-status-label[data-status="WARN"] { color: var(--sn-warning); }
    .mg-status-label[data-status="CRITICAL"] { color: var(--sn-danger); }
    .mg-tools {
      display: flex;
      align-items: center;
      gap: 2px;
      flex: none;
    }

    /* 轻页签条 */
    .mg-nav-row {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 0 14px 6px;
    }
    .mg-clock {
      font: 400 11px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      white-space: nowrap;
    }

    /* 主滚动区域 */
    .mg-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 8px 14px 20px;
    }
    .mg-pane {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    /* 异常提示（仅在存在告警时出现，无饱和色大块） */
    .mg-alert {
      padding: 10px 12px;
      border-radius: var(--sn-r-md);
      background: var(--sn-warn-surface);
      box-shadow: inset 2px 0 0 var(--sn-warning);
      display: flex;
      flex-direction: column;
      gap: 4px;
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label);
    }
    .mg-alert[data-level="CRITICAL"] {
      background: var(--sn-crit-surface);
      box-shadow: inset 2px 0 0 var(--sn-danger);
    }

    /* 纯净纸面区块（绝不套娃） */
    .mg-surface {
      background: var(--sn-raised);
      border-radius: var(--sn-r-lg);
      box-shadow: inset 0 0 0 1px var(--sn-card-line), var(--sn-card-shadow);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    /* 概览核心总览区 */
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
    .mg-hero-val-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
    }
    .mg-hero-num {
      font: 600 28px/32px var(--sn-sans);
      letter-spacing: -.02em;
      font-variant-numeric: tabular-nums;
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-hero-sub {
      font: 400 12px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      white-space: nowrap;
    }

    /* 分段内存构成条 */
    .mg-bar-wrap {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mg-seg-bar {
      display: flex;
      align-items: stretch;
      gap: 2px;
      height: 8px;
      width: 100%;
    }
    .mg-seg-piece {
      min-width: 4px;
      border-radius: var(--sn-r-xs);
      cursor: pointer;
      transition: opacity 150ms var(--sn-ease-out), transform 140ms var(--sn-ease-out);
    }
    .mg-seg-piece[data-part="ls"] { background: var(--sn-viz-ls); }
    .mg-seg-piece[data-part="ren"] { background: var(--sn-viz-ren); }
    .mg-seg-piece[data-part="gpu"] { background: var(--sn-viz-gpu); }
    .mg-seg-piece[data-part="sc"] { background: var(--sn-viz-sc); }
    .mg-seg-bar[data-hover] .mg-seg-piece { opacity: .35; }
    .mg-seg-bar[data-hover="ls"] .mg-seg-piece[data-part="ls"],
    .mg-seg-bar[data-hover="ren"] .mg-seg-piece[data-part="ren"],
    .mg-seg-bar[data-hover="gpu"] .mg-seg-piece[data-part="gpu"],
    .mg-seg-bar[data-hover="sc"] .mg-seg-piece[data-part="sc"] {
      opacity: 1;
      transform: scaleY(1.25);
    }
    .mg-legend-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.24fr) minmax(0, 0.88fr);
      gap: 4px 12px;
    }
    .mg-legend-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label2);
      cursor: pointer;
      border-radius: var(--sn-r-xs);
      transition: opacity 140ms var(--sn-ease-out), color 140ms var(--sn-ease-out);
    }
    .mg-legend-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .mg-swatch {
      width: 6px;
      height: 6px;
      border-radius: var(--sn-r-full);
      flex: none;
    }
    .mg-swatch.ls { background: var(--sn-viz-ls); }
    .mg-swatch.ren { background: var(--sn-viz-ren); }
    .mg-swatch.gpu { background: var(--sn-viz-gpu); }
    .mg-swatch.sc { background: var(--sn-viz-sc); }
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
    .mg-legend-grid[data-hover] .mg-legend-item { opacity: .45; }
    .mg-legend-grid[data-hover="ls"] .mg-legend-item[data-part="ls"],
    .mg-legend-grid[data-hover="ren"] .mg-legend-item[data-part="ren"],
    .mg-legend-grid[data-hover="gpu"] .mg-legend-item[data-part="gpu"],
    .mg-legend-grid[data-hover="sc"] .mg-legend-item[data-part="sc"] {
      opacity: 1;
      color: var(--sn-label);
    }

    /* 无框键值指标行 */
    .mg-metrics {
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--sn-line);
      padding-top: 2px;
    }
    .mg-metric-row {
      padding: 10px 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mg-metric-row + .mg-metric-row {
      border-top: 1px solid var(--sn-line);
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
      background: var(--sn-sunken);
      overflow: hidden;
      margin-top: 2px;
    }
    .mg-meter-fill {
      height: 100%;
      width: 100%;
      border-radius: var(--sn-r-full);
      background: var(--sn-viz-ls);
      transform-origin: 0 50%;
      transform: scaleX(0);
      transition: transform 240ms var(--sn-ease-out-strong), background-color 180ms var(--sn-ease-out);
    }
    .mg-meter-fill[data-tone="warn"] { background: var(--sn-warning); }
    .mg-meter-fill[data-tone="crit"] { background: var(--sn-danger); }

    /* 语义字色（克制使用） */
    .tone-ok { color: var(--sn-success-ink); }
    .tone-warn { color: var(--sn-warning); }
    .tone-crit { color: var(--sn-danger); }

    /* 趋势微图 */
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
      height: 84px;
      width: 100%;
    }
    .mg-chart-box svg {
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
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
      width: 10px;
      height: 2px;
      border-radius: 1px;
    }
    .mg-line-key.ls { background: var(--sn-viz-ls); }
    .mg-line-key.fd { background: var(--sn-viz-ren); }

    /* 动作条 */
    .mg-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .mg-actions .sn-btn { width: 100%; }

    /* 分组标题（用于进程与治理页签） */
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
      font: 500 12px/16px var(--sn-sans);
      color: var(--sn-label3);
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

    /* 扁平列表（单层纸面，行间发丝线，无套卡） */
    .mg-list-card {
      background: var(--sn-raised);
      border-radius: var(--sn-r-lg);
      box-shadow: inset 0 0 0 1px var(--sn-card-line), var(--sn-card-shadow);
      padding: 2px 14px;
    }
    .mg-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 0;
      min-height: 48px;
    }
    .mg-row + .mg-row {
      border-top: 1px solid var(--sn-line);
    }
    .mg-row-main {
      min-width: 0;
      flex: 1;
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
      font: 400 12px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label3);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mg-row-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: none;
    }
    .mg-row-metric {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
    }
    .mg-mem {
      font: 500 13px/16px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      color: var(--sn-label);
      white-space: nowrap;
    }
    .mg-mini-bar {
      display: block;
      width: 44px;
      height: 3px;
      border-radius: var(--sn-r-full);
      background: var(--sn-sunken);
      overflow: hidden;
    }
    .mg-mini-fill {
      display: block;
      height: 100%;
      width: 100%;
      background: var(--sn-viz-ls);
      transform-origin: 0 50%;
    }
    .mg-inline-note {
      font: 400 12px/16px var(--sn-sans);
      color: var(--sn-label3);
      white-space: nowrap;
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
    .mg-empty-inline {
      padding: 12px 0;
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label3);
    }

    /* 审计日志 */
    .mg-log {
      font: 400 11px/16px var(--sn-mono);
      color: var(--sn-label2);
      background: var(--sn-sunken);
      border-radius: var(--sn-r-md);
      padding: 10px 12px;
      max-height: 120px;
      overflow-y: auto;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    /* 设置浮层（替代粗糙的边框推挤抽屉） */
    .mg-scrim {
      position: fixed;
      inset: 0;
      padding-bottom: env(safe-area-inset-bottom, 0px);
      z-index: 40;
      background: var(--sn-scrim);
      opacity: 0;
      pointer-events: none;
      transition: opacity 180ms var(--sn-ease-out);
    }
    .mg-scrim.is-open {
      opacity: 1;
      pointer-events: auto;
    }
    .mg-sheet {
      position: fixed;
      top: 10px;
      left: 10px;
      right: 10px;
      max-height: calc(100dvh - 20px);
      z-index: 50;
      background: var(--sn-overlay);
      border-radius: var(--sn-r-lg);
      box-shadow: var(--sn-e1);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      opacity: 0;
      transform: translateY(-6px) scale(.98);
      pointer-events: none;
      transition: opacity 160ms var(--sn-ease-out), transform 220ms var(--sn-ease-out-strong);
    }
    .mg-sheet.is-open {
      opacity: 1;
      transform: none;
      pointer-events: auto;
    }
    .mg-sheet-hd {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 12px 14px 8px;
    }
    .mg-sheet-title {
      font: 600 14px/20px var(--sn-sans);
      color: var(--sn-label);
    }
    .mg-sheet-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 4px 14px 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .mg-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mg-field-lbl {
      font: 500 12px/16px var(--sn-sans);
      color: var(--sn-label2);
    }
    .mg-two-col {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .mg-switch-list {
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--sn-line);
      padding-top: 4px;
    }
    .mg-switch-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      font: 400 12px/18px var(--sn-sans);
      color: var(--sn-label2);
    }
    .mg-switch-row + .mg-switch-row {
      border-top: 1px solid var(--sn-line);
    }
    .mg-sheet-ft {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 10px 14px 12px;
      border-top: 1px solid var(--sn-line);
    }

    /* 悬浮轻反馈条（不推挤布局、贴底安全区） */
    .mg-toast {
      position: fixed;
      left: 14px;
      right: 14px;
      bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      z-index: 60;
      padding: 8px 12px;
      border-radius: var(--sn-r-md);
      background: var(--sn-tip-bg);
      color: var(--sn-tip-fg);
      box-shadow: var(--sn-tip-shadow);
      font: 400 12px/18px var(--sn-sans);
      font-variant-numeric: tabular-nums;
      pointer-events: none;
      opacity: 0;
      transform: translateY(8px);
      transition: opacity 160ms var(--sn-ease-out), transform 220ms var(--sn-ease-out-strong);
    }
    .mg-toast.is-on {
      opacity: 1;
      transform: none;
    }

    @media (min-width: 640px) {
      .mg-body { padding: 10px 20px 24px; }
      .mg-head { padding: 12px 20px 4px; max-width: 720px; width: 100%; margin: 0 auto; }
      .mg-nav-row { padding: 0 20px 6px; max-width: 720px; width: 100%; margin: 0 auto; }
      .mg-pane { max-width: 680px; margin: 0 auto; width: 100%; }
      .mg-sheet { left: auto; width: 380px; right: 16px; top: 14px; }
      .mg-toast { left: 50%; right: auto; transform: translate(-50%, 8px); max-width: 420px; }
      .mg-toast.is-on { transform: translate(-50%, 0); }
    }
  </style>
</head>
<body>
  <div class="mg-shell">
    <header class="mg-head">
      <div class="mg-brand">
        <span class="mg-title">Memory Guard</span>
        <span id="status-dot" class="mg-status-dot" data-status="HEALTHY" aria-hidden="true"></span>
        <span id="status-label" class="mg-status-label" data-status="HEALTHY" hidden></span>
      </div>
      <div class="mg-tools">
        <button id="btn-refresh" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="立即刷新" aria-label="立即刷新">${iconRefresh}</button>
        <button id="btn-settings" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="策略设置" aria-label="策略设置" aria-expanded="false" aria-controls="settings-sheet">${iconSettings}</button>
      </div>
    </header>

    <div class="mg-nav-row">
      <div id="tab-list" class="sn-tab-list" role="tablist" aria-label="面板视图">
        <button type="button" role="tab" id="tab-overview" data-tab="overview" class="sn-on" aria-selected="true" aria-controls="pane-overview">概览</button>
        <button type="button" role="tab" id="tab-processes" data-tab="processes" aria-selected="false" aria-controls="pane-processes">进程</button>
        <button type="button" role="tab" id="tab-governance" data-tab="governance" aria-selected="false" aria-controls="pane-governance">治理</button>
        <span id="tab-ink" class="sn-ink" aria-hidden="true"></span>
      </div>
      <span id="sync-clock" class="mg-clock">--:--</span>
    </div>

    <main class="mg-body">
      <!-- 概览页签 -->
      <section id="pane-overview" class="mg-pane" role="tabpanel" aria-labelledby="tab-overview">
        <div id="alert-box" class="mg-alert" hidden></div>

        <div class="mg-surface">
          <div class="mg-hero-top">
            <span class="mg-kicker">Antigravity 内存</span>
            <span id="hero-swap" class="mg-swap-note">Swap --</span>
          </div>
          <div class="mg-hero-val-row">
            <div id="hero-total" class="mg-hero-num">--&nbsp;MB</div>
            <div id="hero-active" class="mg-hero-sub">--</div>
          </div>

          <div class="mg-bar-wrap">
            <div id="mem-bar" class="mg-seg-bar" aria-label="内存构成比例">
              <div class="mg-seg-piece" data-part="ls" style="flex: 25 1 0%"></div>
              <div class="mg-seg-piece" data-part="ren" style="flex: 35 1 0%"></div>
              <div class="mg-seg-piece" data-part="gpu" style="flex: 20 1 0%"></div>
              <div class="mg-seg-piece" data-part="sc" style="flex: 20 1 0%"></div>
            </div>
            <div id="mem-legend" class="mg-legend-grid">
              <div class="mg-legend-item" data-part="ls">
                <span class="mg-legend-left"><span class="mg-swatch ls"></span><span class="mg-legend-name">language_server</span></span>
                <span id="leg-ls" class="mg-legend-val">--</span>
              </div>
              <div class="mg-legend-item" data-part="ren">
                <span class="mg-legend-left"><span class="mg-swatch ren"></span><span class="mg-legend-name">Renderer</span></span>
                <span id="leg-ren" class="mg-legend-val">--</span>
              </div>
              <div class="mg-legend-item" data-part="gpu">
                <span class="mg-legend-left"><span class="mg-swatch gpu"></span><span class="mg-legend-name">GPU 与主进程</span></span>
                <span id="leg-gpu" class="mg-legend-val">--</span>
              </div>
              <div class="mg-legend-item" data-part="sc">
                <span class="mg-legend-left"><span class="mg-swatch sc"></span><span class="mg-legend-name">Sidecars</span></span>
                <span id="leg-sc" class="mg-legend-val">--</span>
              </div>
            </div>
          </div>

          <div class="mg-metrics">
            <div class="mg-metric-row">
              <div class="mg-metric-top">
                <span class="mg-metric-name">language_server</span>
                <span id="m-ls-val" class="mg-metric-val">--</span>
              </div>
              <div class="mg-metric-sub">
                <span id="m-ls-sub" class="mg-metric-sub-left">--</span>
                <span id="m-ls-limit" class="mg-metric-sub-right">--</span>
              </div>
            </div>

            <div class="mg-metric-row">
              <div class="mg-metric-top">
                <span class="mg-metric-name">文件句柄</span>
                <span id="m-fd-val" class="mg-metric-val">--</span>
              </div>
              <div class="mg-meter"><div id="m-fd-bar" class="mg-meter-fill"></div></div>
              <div class="mg-metric-sub">
                <span id="m-fd-sub" class="mg-metric-sub-left">--</span>
                <span id="m-fd-closed" class="mg-metric-sub-right">CLOSED 0</span>
              </div>
            </div>

            <div class="mg-metric-row">
              <div class="mg-metric-top">
                <span class="mg-metric-name">轮询速率</span>
                <span id="m-rpc-val" class="mg-metric-val">--</span>
              </div>
              <div class="mg-metric-sub">
                <span class="mg-metric-sub-left">ListConversations 近 1 分钟</span>
                <span id="m-self-val" class="mg-metric-sub-right">本插件 --</span>
              </div>
            </div>
          </div>
        </div>

        <div class="mg-surface">
          <div class="mg-chart-head">
            <span class="mg-sec-label">历史趋势</span>
            <span id="chart-readout" class="mg-chart-readout">--</span>
          </div>
          <div id="chart-box" class="mg-chart-box"></div>
          <div class="mg-chart-foot">
            <span class="mg-chart-keys">
              <span class="mg-chart-key"><span class="mg-line-key ls"></span>LS 内存</span>
              <span class="mg-chart-key"><span class="mg-line-key fd"></span>文件句柄</span>
            </span>
            <span id="chart-count">--</span>
          </div>
        </div>

        <div class="mg-actions">
          <button id="btn-gc-all" type="button" class="sn-btn sn-primary">
            <span class="sn-txt">释放窗口堆</span>
            <span class="sn-spin" aria-hidden="true"></span>
            ${iconCheck}
          </button>
          <button id="btn-heal-now" type="button" class="sn-btn sn-secondary">
            <span class="sn-txt">安全体检</span>
            <span class="sn-spin" aria-hidden="true"></span>
            ${iconCheck}
          </button>
        </div>
      </section>

      <!-- 进程页签 -->
      <section id="pane-processes" class="mg-pane" role="tabpanel" aria-labelledby="tab-processes" hidden>
        <div class="mg-group">
          <div class="mg-group-hd">
            <span class="mg-group-title">核心与插件进程</span>
            <span id="proc-summary" class="mg-group-meta">--</span>
          </div>
          <div id="proc-list" class="mg-list-card"></div>
        </div>

        <div class="mg-group">
          <div class="mg-group-hd">
            <span class="mg-group-title">Electron 窗口堆</span>
            <span id="heap-summary" class="mg-group-meta">--</span>
          </div>
          <div id="heap-list" class="mg-list-card"></div>
        </div>
      </section>

      <!-- 治理页签 -->
      <section id="pane-governance" class="mg-pane" role="tabpanel" aria-labelledby="tab-governance" hidden>
        <div class="mg-group">
          <div class="mg-group-hd">
            <span class="mg-group-title">Go 内存软上限</span>
            <span id="gov-launcher-state" class="mg-group-meta">--</span>
          </div>
          <div class="mg-list-card">
            <div class="mg-row">
              <div class="mg-row-main">
                <div id="gov-launcher-title" class="mg-row-title">--</div>
                <div id="gov-launcher-sub" class="mg-row-sub">--</div>
              </div>
              <div class="mg-row-right">
                <button id="btn-heal-launcher" type="button" class="sn-btn sn-secondary sn-sm">
                  <span class="sn-txt">同步配置</span>
                  <span class="sn-spin" aria-hidden="true"></span>
                  ${iconCheck}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="mg-group">
          <div class="mg-group-hd">
            <span class="mg-group-title">目录热点与无损归档</span>
            <span id="gov-hotspot-meta" class="mg-group-meta">--</span>
          </div>
          <div id="hotspot-list" class="mg-list-card"></div>
          <div id="archive-list" class="mg-list-card" hidden></div>
        </div>

        <div class="mg-group">
          <div class="mg-group-hd">
            <span class="mg-group-title">系统级 LaunchAgent</span>
            <span id="gov-launchd-meta" class="mg-group-meta">--</span>
          </div>
          <div class="mg-list-card">
            <div class="mg-row">
              <div class="mg-row-main">
                <div class="mg-row-title">后台定时守护</div>
                <div id="gov-launchd-sub" class="mg-row-sub">--</div>
              </div>
              <div class="mg-row-right">
                <label class="sn-switch" aria-label="启用或停用 LaunchAgent">
                  <input id="sw-launchd" type="checkbox" />
                  <span class="sn-track"><span class="sn-knob"></span></span>
                </label>
              </div>
            </div>
            <div class="mg-row">
              <div class="mg-row-main">
                <div class="mg-row-title">手动巡检脚本</div>
                <div id="gov-launchd-exit" class="mg-row-sub">低优先级检查并自动归档</div>
              </div>
              <div class="mg-row-right">
                <button id="btn-launchd-run" type="button" class="sn-btn sn-secondary sn-sm">
                  <span class="sn-txt">立即巡检</span>
                  <span class="sn-spin" aria-hidden="true"></span>
                  ${iconCheck}
                </button>
              </div>
            </div>
          </div>
          <div id="alerts-log" class="mg-log" hidden></div>
        </div>
      </section>
    </main>

    <!-- 设置浮层 -->
    <div id="settings-scrim" class="mg-scrim" aria-hidden="true"></div>
    <section id="settings-sheet" class="mg-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title" hidden>
      <div class="mg-sheet-hd">
        <span id="settings-title" class="mg-sheet-title">守护策略</span>
        <button id="btn-settings-close" type="button" class="sn-btn sn-ghost sn-ibtn" data-tip="关闭" aria-label="关闭">${iconClose}</button>
      </div>
      <div class="mg-sheet-body">
        <div class="mg-field">
          <span class="mg-field-lbl">Go 内存软上限（GOMEMLIMIT）</span>
          <div id="seg-gomem" class="sn-seg" role="tablist" aria-label="GOMEMLIMIT">
            <span class="sn-thumb" aria-hidden="true"></span>
            <button type="button" role="tab" data-val="2048MiB" aria-selected="false">2&nbsp;GB</button>
            <button type="button" role="tab" data-val="2560MiB" aria-selected="false">2.5&nbsp;GB</button>
            <button type="button" role="tab" data-val="3072MiB" aria-selected="true">3&nbsp;GB</button>
            <button type="button" role="tab" data-val="4096MiB" aria-selected="false">4&nbsp;GB</button>
          </div>
        </div>

        <div class="mg-field">
          <span class="mg-field-lbl">Go 回收触发比（GOGC）</span>
          <div id="seg-gogc" class="sn-seg" role="tablist" aria-label="GOGC">
            <span class="sn-thumb" aria-hidden="true"></span>
            <button type="button" role="tab" data-val="35" aria-selected="false">35</button>
            <button type="button" role="tab" data-val="50" aria-selected="true">50</button>
            <button type="button" role="tab" data-val="75" aria-selected="false">75</button>
            <button type="button" role="tab" data-val="100" aria-selected="false">100</button>
          </div>
        </div>

        <div class="mg-two-col">
          <label class="mg-field">
            <span class="mg-field-lbl">LS 预警线 (MB)</span>
            <input id="cfg-lswarn" class="sn-input" type="number" min="512" max="16384" step="128" />
          </label>
          <label class="mg-field">
            <span class="mg-field-lbl">PNG 归档阈值 (张)</span>
            <input id="cfg-pngth" class="sn-input" type="number" min="50" max="5000" step="50" />
          </label>
        </div>

        <div class="mg-switch-list">
          <label class="mg-switch-row">
            <span>自动归档空闲会话 PNG（超 6 小时）</span>
            <span class="sn-switch">
              <input id="cfg-auto-png" type="checkbox" />
              <span class="sn-track"><span class="sn-knob"></span></span>
            </span>
          </label>
          <label class="mg-switch-row">
            <span>自动归档陈旧 CLI 数据库（超 48 小时）</span>
            <span class="sn-switch">
              <input id="cfg-auto-cli" type="checkbox" />
              <span class="sn-track"><span class="sn-knob"></span></span>
            </span>
          </label>
          <label class="mg-switch-row">
            <span>自动回收孤儿进程（PPID=1）</span>
            <span class="sn-switch">
              <input id="cfg-auto-orphan" type="checkbox" />
              <span class="sn-track"><span class="sn-knob"></span></span>
            </span>
          </label>
          <label class="mg-switch-row">
            <span>高风险时发送系统通知</span>
            <span class="sn-switch">
              <input id="cfg-notify" type="checkbox" />
              <span class="sn-track"><span class="sn-knob"></span></span>
            </span>
          </label>
        </div>
      </div>
      <div class="mg-sheet-ft">
        <button id="btn-cfg-cancel" type="button" class="sn-btn sn-ghost sn-sm">取消</button>
        <button id="btn-save-cfg" type="button" class="sn-btn sn-primary sn-sm">
          <span class="sn-txt">保存并同步</span>
          <span class="sn-spin" aria-hidden="true"></span>
          ${iconCheck}
        </button>
      </div>
    </section>

    <div id="mg-toast" class="mg-toast" role="status" aria-live="polite"></div>
    <div id="mg-tip" class="sn-tip" role="tooltip"></div>
  </div>

  <script>
    (() => {
      const EMPTY_ACTIVITY_ICON = ${JSON.stringify(iconEmptyActivity)};
      const EMPTY_MONITOR_ICON = ${JSON.stringify(iconEmptyMonitor)};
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
      const fmtInt = v => (Number.isFinite(Number(v)) ? Number(v).toLocaleString('en-US') : '--');
      const fmtTime = ts => {
        const d = ts ? new Date(ts * 1000) : new Date();
        if (Number.isNaN(d.getTime())) return '--:--';
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      };

      let latestData = null;
      let pollInFlight = false;
      let pollTimer = null;
      let toastTimer = null;
      let activeTab = 'overview';
      let chartPoints = [];
      let chartDefaultReadout = '--';

      /* —— 主题同步：完全自动跟随 Antigravity 宿主主题与系统外观 —— */
      const parseColorLum = raw => {
        if (!raw) return null;
        const s = raw.trim();
        let r, g, b;
        const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
        if (hex) {
          const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
          r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
        } else {
          const m = /rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)/i.exec(s);
          if (!m) return null;
          r = Number(m[1]); g = Number(m[2]); b = Number(m[3]);
        }
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      };
      function detectHostTheme() {
        const root = document.documentElement;
        if (root.classList.contains('dark')) return 'dark';
        if (root.classList.contains('light')) return 'light';
        const hostBg = getComputedStyle(root).getPropertyValue('--background').trim();
        const lum = parseColorLum(hostBg);
        if (lum !== null) return lum < 0.45 ? 'dark' : 'light';
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
      function syncHostTheme() {
        const next = detectHostTheme();
        if (document.documentElement.dataset.theme !== next) {
          document.documentElement.dataset.theme = next;
        }
      }
      function initTheme() {
        const urlTheme = new URLSearchParams(window.location.search).get('theme');
        if (urlTheme === 'light' || urlTheme === 'dark') {
          document.documentElement.dataset.theme = urlTheme;
          return;
        }
        syncHostTheme();
        const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
        mq?.addEventListener?.('change', syncHostTheme);
        new MutationObserver(syncHostTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
      }
      initTheme();

      /* —— 宿主双向桥：毫秒级响应主题推送与顶栏快捷入口切换 —— */
      window.addEventListener('message', event => {
        const msg = event?.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'theme-change') {
          setTimeout(syncHostTheme, 0);
        } else if (msg.type === 'agy-mg-toggle-aux') {
          const payload = msg.open
            ? { tabType: 'sidecarView', uri: msg.uri || 'sidecar://agy-memory-guard/memory-guard/' }
            : { open: false };
          if (window.sidecar?.ui?.toggleAuxPane) {
            window.sidecar.ui.toggleAuxPane(payload);
          } else if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'toggle-aux-pane', payload }, '*');
          }
        }
      });

      /* —— 浮动 Tooltip（悬停 450ms / 键盘聚焦即时显示，严格防溢出） —— */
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
        tipTimer = setTimeout(() => showTip(t), 450);
      }, true);
      document.addEventListener('pointerleave', e => {
        if (e.target?.closest?.('[data-tip]')) hideTip();
      }, true);
      document.addEventListener('focusin', e => {
        const t = e.target?.closest?.('[data-tip]');
        if (t && t.matches(':focus-visible')) showTip(t);
      });
      document.addEventListener('focusout', hideTip);
      document.addEventListener('pointerdown', hideTip);

      /* —— 悬浮反馈条 & 按钮原地反馈 —— */
      function showToast(msg) {
        const box = el('mg-toast');
        box.textContent = msg;
        box.classList.add('is-on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => box.classList.remove('is-on'), 3600);
      }
      async function runButtonAction(btn, fn) {
        if (!btn || btn.classList.contains('sn-busy')) return;
        btn.classList.remove('sn-ok');
        btn.classList.add('sn-busy');
        try {
          const ok = await fn();
          btn.classList.remove('sn-busy');
          if (ok !== false) {
            btn.classList.add('sn-ok');
            setTimeout(() => btn.classList.remove('sn-ok'), 1300);
          }
        } catch (err) {
          btn.classList.remove('sn-busy');
          showToast(err?.message || '操作失败');
        }
      }

      /* —— 三段轻页签（仅移动 transform，不触发布局重排） —— */
      const tabButtons = [...document.querySelectorAll('#tab-list button[role="tab"]')];
      const tabInk = el('tab-ink');
      function updateTabInk() {
        const activeBtn = tabButtons.find(b => b.dataset.tab === activeTab) || tabButtons[0];
        if (!activeBtn) return;
        const w = activeBtn.offsetWidth || 28;
        const x = activeBtn.offsetLeft || 0;
        tabInk.style.transform = 'translateX(' + x + 'px) scaleX(' + (w / 28).toFixed(4) + ')';
      }
      function switchTab(next) {
        activeTab = next;
        for (const b of tabButtons) {
          const on = b.dataset.tab === next;
          b.classList.toggle('sn-on', on);
          b.setAttribute('aria-selected', String(on));
        }
        el('pane-overview').hidden = next !== 'overview';
        el('pane-processes').hidden = next !== 'processes';
        el('pane-governance').hidden = next !== 'governance';
        updateTabInk();
      }
      for (const b of tabButtons) {
        b.onclick = () => switchTab(b.dataset.tab);
      }
      window.addEventListener('resize', () => {
        updateTabInk();
        syncSegThumb(el('seg-gomem'));
        syncSegThumb(el('seg-gogc'));
      });
      requestAnimationFrame(updateTabInk);

      /* —— 自绘分段控制器（替代系统下拉框） —— */
      function syncSegThumb(seg) {
        if (!seg) return;
        const btns = [...seg.querySelectorAll('button')];
        const idx = Math.max(0, btns.findIndex(b => b.getAttribute('aria-selected') === 'true'));
        const thumb = seg.querySelector('.sn-thumb');
        const active = btns[idx];
        if (!thumb || !active) return;
        const baseW = Math.max(1, (seg.clientWidth - 4) / Math.max(1, btns.length));
        thumb.style.width = baseW + 'px';
        thumb.style.transform = 'translateX(' + (idx * baseW) + 'px)';
      }
      function getSegValue(seg) {
        return seg?.querySelector('button[aria-selected="true"]')?.dataset?.val || '';
      }
      function setSegValue(seg, val) {
        if (!seg) return;
        const btns = [...seg.querySelectorAll('button')];
        let matched = false;
        for (const b of btns) {
          const on = b.dataset.val === String(val);
          if (on) matched = true;
          b.setAttribute('aria-selected', String(on));
        }
        if (!matched && btns[0]) btns[0].setAttribute('aria-selected', 'true');
        syncSegThumb(seg);
      }
      for (const segId of ['seg-gomem', 'seg-gogc']) {
        const seg = el(segId);
        seg.addEventListener('click', e => {
          const b = e.target?.closest?.('button[data-val]');
          if (!b) return;
          setSegValue(seg, b.dataset.val);
        });
      }

      /* —— 内存构成条悬停联动 —— */
      const memBar = el('mem-bar');
      const memLegend = el('mem-legend');
      const setPartHover = part => {
        if (part) {
          memBar.dataset.hover = part;
          memLegend.dataset.hover = part;
        } else {
          delete memBar.dataset.hover;
          delete memLegend.dataset.hover;
        }
      };
      for (const container of [memBar, memLegend]) {
        container.addEventListener('pointerover', e => {
          const item = e.target?.closest?.('[data-part]');
          if (item) setPartHover(item.dataset.part);
        });
        container.addEventListener('pointerleave', () => setPartHover(''));
      }

      /* —— 设置浮层开关 —— */
      function setSettingsOpen(open) {
        hideTip();
        const sheet = el('settings-sheet');
        const scrim = el('settings-scrim');
        const btn = el('btn-settings');
        btn.setAttribute('aria-expanded', String(open));
        btn.classList.toggle('sn-selected', open);
        if (open) {
          if (latestData?.config) syncSettingsForm(latestData.config);
          sheet.hidden = false;
          scrim.classList.add('is-open');
          requestAnimationFrame(() => {
            sheet.classList.add('is-open');
            syncSegThumb(el('seg-gomem'));
            syncSegThumb(el('seg-gogc'));
          });
        } else {
          sheet.classList.remove('is-open');
          scrim.classList.remove('is-open');
          setTimeout(() => { if (!sheet.classList.contains('is-open')) sheet.hidden = true; }, 180);
        }
      }
      el('btn-settings').onclick = () => setSettingsOpen(el('settings-sheet').hidden);
      el('btn-settings-close').onclick = () => setSettingsOpen(false);
      el('btn-cfg-cancel').onclick = () => setSettingsOpen(false);
      el('settings-scrim').onclick = () => setSettingsOpen(false);
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !el('settings-sheet').hidden) setSettingsOpen(false);
      });

      /* —— 交互式趋势双曲线图 —— */
      function renderTrendChart(history) {
        const box = el('chart-box');
        const countEl = el('chart-count');
        if (!Array.isArray(history) || history.length < 2) {
          chartPoints = [];
          chartDefaultReadout = '等待采样';
          el('chart-readout').textContent = chartDefaultReadout;
          countEl.textContent = '0 次采样';
          box.innerHTML = '<div class="mg-empty" style="padding:10px 0;">' + EMPTY_ACTIVITY_ICON + '<span>至少 2 次采样后显示趋势</span></div>';
          return;
        }
        const w = 320, h = 84, padX = 4, padY = 8;
        const mems = history.map(p => Number(p.ls_mem_mb) || 0);
        const fds = history.map(p => Number(p.ls_fds) || 0);
        const maxMem = Math.max(512, ...mems);
        const maxFd = Math.max(500, ...fds);
        const minMem = Math.min(...mems);
        const minFd = Math.min(...fds);
        const spanMem = Math.max(128, maxMem - minMem * 0.7);
        const spanFd = Math.max(200, maxFd - minFd * 0.7);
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

        chartDefaultReadout = '峰 ' + fmtMb(maxMem) + ' · ' + fmtInt(maxFd) + NBSP + 'FD';
        el('chart-readout').textContent = chartDefaultReadout;
        countEl.textContent = '近 ' + history.length + NBSP + '次采样';

        box.innerHTML =
          '<svg id="trend-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
          '<line x1="0" y1="' + (h / 2) + '" x2="' + w + '" y2="' + (h / 2) + '" stroke="var(--sn-line)" stroke-width="1" stroke-dasharray="2 3" />' +
          '<polyline fill="none" stroke="var(--sn-viz-ren)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="' + fdLine + '" />' +
          '<polyline fill="none" stroke="var(--sn-viz-ls)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="' + memLine + '" />' +
          '<line id="chart-guide" x1="' + last.x.toFixed(1) + '" y1="2" x2="' + last.x.toFixed(1) + '" y2="' + (h - 2) + '" stroke="var(--sn-line-control)" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0" />' +
          '<circle id="dot-fd" cx="' + last.x.toFixed(1) + '" cy="' + last.yFd.toFixed(1) + '" r="3" fill="var(--sn-viz-ren)" stroke="var(--sn-raised)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="0" />' +
          '<circle id="dot-mem" cx="' + last.x.toFixed(1) + '" cy="' + last.yMem.toFixed(1) + '" r="3.5" fill="var(--sn-viz-ls)" stroke="var(--sn-raised)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="0" />' +
          '</svg>';

        const svg = el('trend-svg');
        const guide = el('chart-guide');
        const dotMem = el('dot-mem');
        const dotFd = el('dot-fd');
        const readout = el('chart-readout');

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
          readout.textContent = fmtTime(pt.ts) + ' · ' + fmtMb(pt.mem) + ' · ' + fmtInt(pt.fd) + NBSP + 'FD';
        };
        svg.addEventListener('pointermove', e => focusAt(e.clientX));
        svg.addEventListener('pointerleave', () => {
          guide.setAttribute('opacity', '0');
          dotMem.setAttribute('opacity', '0');
          dotFd.setAttribute('opacity', '0');
          readout.textContent = chartDefaultReadout;
        });
      }

      /* —— 原地二次确认辅助（替代浏览器确认框） —— */
      function bindConfirmAction(btn, idleLabel, confirmLabel, onConfirm, idleVariant = 'sn-ghost') {
        let resetTimer = null;
        btn.onclick = async () => {
          if (btn.dataset.armed !== '1') {
            btn.dataset.armed = '1';
            btn.classList.remove('sn-ghost', 'sn-secondary');
            btn.classList.add('sn-danger-soft');
            const txt = btn.querySelector('.sn-txt');
            if (txt) txt.textContent = confirmLabel;
            else btn.textContent = confirmLabel;
            clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
              btn.dataset.armed = '0';
              btn.classList.remove('sn-danger-soft');
              btn.classList.add(idleVariant);
              const t = btn.querySelector('.sn-txt');
              if (t) t.textContent = idleLabel;
              else btn.textContent = idleLabel;
            }, 3200);
            return;
          }
          clearTimeout(resetTimer);
          btn.dataset.armed = '0';
          btn.classList.remove('sn-danger-soft');
          btn.classList.add(idleVariant);
          const t = btn.querySelector('.sn-txt');
          if (t) t.textContent = idleLabel;
          else btn.textContent = idleLabel;
          await runButtonAction(btn, onConfirm);
        };
      }

      function syncSettingsForm(cfg) {
        if (!cfg) return;
        setSegValue(el('seg-gomem'), cfg.default_gomemlimit || '3072MiB');
        setSegValue(el('seg-gogc'), cfg.default_gogc || '50');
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
        const status = snap.status || 'HEALTHY';

        el('sync-clock').textContent = fmtTime(snap.ts);
        el('status-dot').dataset.status = status;
        const statusLabel = el('status-label');
        statusLabel.dataset.status = status;
        if (status === 'CRITICAL' || status === 'WARN') {
          statusLabel.textContent = status === 'CRITICAL' ? '高风险' : '偏高';
          statusLabel.hidden = false;
        } else {
          statusLabel.hidden = true;
        }

        // 告警提示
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

        // 概览主数字与构成条
        const lsMb = Number(ls?.mem_mb || 0);
        const renMb = Number(snap.renderers?.total_mb || 0);
        const gpuMb = Number(snap.gpu_mb || 0) + Number(snap.ag_main_mb || 0);
        const scMb = (snap.sidecars || []).reduce((acc, s) => acc + Number(s.mem_mb || 0), 0);
        const totalMb = Math.max(1, Number(snap.ag_total_mb || (lsMb + renMb + gpuMb + scMb)));

        el('hero-total').textContent = fmtMb(snap.ag_total_mb);
        el('hero-swap').textContent = 'Swap ' + fmtMb(snap.swap?.used_mb) + ' / ' + fmtMb(snap.swap?.total_mb);
        el('hero-active').textContent = (snap.active_conversations_15m ?? 0) + NBSP + '个活跃会话';

        const parts = { ls: lsMb, ren: renMb, gpu: gpuMb, sc: scMb };
        const sumParts = Math.max(1, lsMb + renMb + gpuMb + scMb);
        for (const key of ['ls', 'ren', 'gpu', 'sc']) {
          const piece = memBar.querySelector('[data-part="' + key + '"]');
          const pct = Math.max(2, Math.round((parts[key] / sumParts) * 100));
          if (piece) piece.style.flex = pct + ' 1 0%';
        }
        el('leg-ls').textContent = fmtMb(lsMb);
        el('leg-ren').textContent = fmtMb(renMb);
        el('leg-gpu').textContent = fmtMb(gpuMb);
        el('leg-sc').textContent = fmtMb(scMb);

        // 3 条核心健康指标
        const slope = data.slopeMbPerHour;
        const slopeTxt = slope === null || slope === undefined
          ? '斜率采集中'
          : (slope > 0 ? '+' + slope : String(slope)) + NBSP + 'MB/h';
        el('m-ls-val').textContent = ls ? fmtMb(ls.mem_mb) : '未运行';
        el('m-ls-sub').textContent = ls ? (slopeTxt + ' · 运行 ' + ls.etime) : '未检测到进程';
        const limitEl = el('m-ls-limit');
        if (ls?.has_gomemlimit) {
          limitEl.className = 'mg-metric-sub-right';
          limitEl.textContent = '上限 ' + (ls.gomemlimit_value || '已生效');
        } else {
          limitEl.className = 'mg-metric-sub-right tone-warn';
          limitEl.textContent = '待下次重启生效';
        }

        const totalFds = Number(ls?.total_fds || 0);
        const fdRatio = Math.max(0.01, Math.min(1, totalFds / FD_SOFT_LIMIT));
        const fdBar = el('m-fd-bar');
        fdBar.style.transform = 'scaleX(' + fdRatio.toFixed(4) + ')';
        fdBar.dataset.tone = fdRatio >= 0.75 ? 'crit' : (fdRatio >= 0.5 ? 'warn' : '');
        el('m-fd-val').textContent = ls ? (fmtInt(totalFds) + ' / ' + fmtInt(FD_SOFT_LIMIT)) : '--';
        el('m-fd-sub').textContent = ls ? ('会话目录 ' + ls.brain_fds + ' · db ' + ls.conv_db_fds + ' · cli ' + ls.cli_conv_fds) : '--';
        const closedN = Number(ls?.closed_sockets || 0);
        const closedEl = el('m-fd-closed');
        closedEl.textContent = 'CLOSED ' + closedN;
        closedEl.className = 'mg-metric-sub-right' + (closedN >= 50 ? ' tone-crit' : (closedN > 0 ? ' tone-warn' : ''));

        el('m-rpc-val').textContent = (snap.rpc_listconv_rpm ?? 0) + NBSP + '次/分';
        const selfProc = (snap.sidecars || []).find(s => s.isSelf);
        el('m-self-val').textContent = '本插件 ' + (selfProc ? fmtMb(selfProc.mem_mb) : '<40' + NBSP + 'MB');

        renderTrendChart(data.history);

        // 页签 2：进程
        const procList = el('proc-list');
        procList.textContent = '';
        const procItems = [
          ...(ls ? [{
            title: 'language_server',
            sub: 'PID ' + ls.pid + ' · 运行 ' + ls.etime,
            mem: ls.mem_mb,
            restartable: false
          }] : []),
          ...(snap.sidecars || []).map(s => ({
            title: s.name,
            badge: s.isSelf ? '本插件' : (s.isOrphan ? '孤儿' : ''),
            badgeWarn: Boolean(s.isOrphan),
            sub: 'PID ' + s.pid + ' · RSS ' + fmtMb(s.rss_mb) + ' · 运行 ' + s.etime,
            mem: s.mem_mb,
            restartable: Boolean(s.restartable),
            pid: s.pid
          })),
          {
            title: 'Renderer 进程组（' + (snap.renderers?.count || 0) + '）',
            sub: '单窗口峰值 ' + fmtMb(snap.renderers?.max_mb),
            mem: snap.renderers?.total_mb || 0,
            restartable: false
          },
          {
            title: 'GPU 与主进程',
            sub: 'GPU ' + fmtMb(snap.gpu_mb) + ' · 主进程 ' + fmtMb(snap.ag_main_mb),
            mem: gpuMb,
            restartable: false
          }
        ];
        el('proc-summary').textContent = procItems.length + NBSP + '项 · 合计 ' + fmtMb(totalMb);
        for (const it of procItems) {
          const r = document.createElement('div');
          r.className = 'mg-row';
          const ratio = Math.max(0.06, Math.min(1, Number(it.mem || 0) / totalMb));
          r.innerHTML =
            '<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div>' +
            '<div class="mg-row-right"><div class="mg-row-metric"><span class="mg-mem"></span><span class="mg-mini-bar"><span class="mg-mini-fill"></span></span></div></div>';
          r.querySelector('.mg-row-title').textContent = it.title + (it.badge ? ' · ' + it.badge : '');
          if (it.badgeWarn) r.querySelector('.mg-row-title').classList.add('tone-warn');
          r.querySelector('.mg-row-sub').textContent = it.sub;
          r.querySelector('.mg-mem').textContent = fmtMb(it.mem);
          r.querySelector('.mg-mini-fill').style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
          if (it.restartable) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'sn-btn sn-ghost sn-sm';
            b.innerHTML = '<span class="sn-txt">重启</span><span class="sn-spin" aria-hidden="true"></span>';
            bindConfirmAction(b, '重启', '确认重启', async () => {
              const res = await api('/api/action/restart-sidecar', { method: 'POST', body: JSON.stringify({ pid: it.pid }) });
              showToast(res.message || '已发送平滑重启信号');
              setTimeout(() => void poll(true), 1800);
            });
            r.querySelector('.mg-row-right').appendChild(b);
          }
          procList.appendChild(r);
        }

        // Electron 窗口堆
        const heaps = data.rendererHeaps || {};
        el('heap-summary').textContent = heaps.available
          ? ('CDP :' + heaps.port + ' · ' + fmtMb(heaps.totalUsedMb) + ' / ' + fmtMb(heaps.totalHeapMb))
          : '未连接调试端口';
        const hList = el('heap-list');
        hList.textContent = '';
        if (!heaps.available || !(heaps.targets || []).length) {
          hList.innerHTML = '<div class="mg-empty">' + EMPTY_MONITOR_ICON + '<span>通过 Powertools 启动器打开后可查看各窗口 V8 堆并执行温和 GC</span></div>';
        } else {
          const maxHeap = Math.max(64, ...heaps.targets.map(t => Number(t.usedMb || 0)));
          for (const t of heaps.targets.slice(0, 8)) {
            const r = document.createElement('div');
            r.className = 'mg-row';
            const ratio = Math.max(0.04, Math.min(1, Number(t.usedMb || 0) / maxHeap));
            r.innerHTML =
              '<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div>' +
              '<div class="mg-row-right"><div class="mg-row-metric"><span class="mg-mem"></span><span class="mg-mini-bar"><span class="mg-mini-fill"></span></span></div>' +
              '<button type="button" class="sn-btn sn-ghost sn-sm"><span class="sn-txt">GC</span><span class="sn-spin" aria-hidden="true"></span></button></div>';
            r.querySelector('.mg-row-title').textContent = t.label || t.id;
            r.querySelector('.mg-row-sub').textContent = t.kind + ' · 总堆 ' + fmtMb(t.totalMb);
            r.querySelector('.mg-mem').textContent = t.usedMb === null ? '--' : fmtMb(t.usedMb);
            r.querySelector('.mg-mini-fill').style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
            const btn = r.querySelector('button');
            btn.onclick = () => runButtonAction(btn, async () => {
              const res = await api('/api/action/gc', { method: 'POST', body: JSON.stringify({ targetId: t.id }) });
              showToast('已释放 ' + res.reclaimedUsedMb + NBSP + 'MB 窗口堆（页面未刷新）');
              void poll(true);
            });
            hList.appendChild(r);
          }
        }

        // 页签 3：治理
        const lg = snap.launcher_guard || {};
        el('gov-launcher-state').textContent = ls?.has_gomemlimit
          ? '当前生效'
          : (lg.present && lg.synced ? '已就绪' : '待同步');
        el('gov-launcher-title').textContent = lg.present
          ? ('GOMEMLIMIT=' + lg.gomemlimit + ' · GOGC=' + lg.gogc)
          : '尚未注入启动器内存上限';
        el('gov-launcher-sub').textContent = ls?.has_gomemlimit
          ? ('当前 language_server 已受 ' + ls.gomemlimit_value + ' 上限约束')
          : (lg.present
              ? ('活跃会话 ' + (snap.active_conversations_15m || 0) + NBSP + '个，空闲后重启即生效')
              : '向 Powertools 启动脚本写入上限配置');

        // 目录热点与归档
        const hs = data.hotspots || {};
        el('gov-hotspot-meta').textContent = 'CLI DB ' + (hs.cliDbCount || 0) + NBSP + '个（陈旧 ' + (hs.cliStaleCount || 0) + '）';
        const hsList = el('hotspot-list');
        hsList.textContent = '';
        const topBrains = (hs.brainHotspots || []).slice(0, 5);
        if (!topBrains.length) {
          hsList.innerHTML = '<div class="mg-empty-inline">当前 brain/ 无高密度 PNG 拆帧热点</div>';
        } else {
          for (const b of topBrains) {
            const r = document.createElement('div');
            r.className = 'mg-row';
            r.innerHTML = '<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div><div class="mg-row-right"></div>';
            r.querySelector('.mg-row-title').textContent = 'brain/' + b.conversationId.slice(0, 14) + '…';
            r.querySelector('.mg-row-sub').textContent = b.pngCount + NBSP + '张 PNG · ' + b.sizeMb + NBSP + 'MB · 空闲 ' + b.idleHours + 'h';
            const right = r.querySelector('.mg-row-right');
            if (!b.isIdle) {
              const span = document.createElement('span');
              span.className = 'mg-inline-note';
              span.textContent = '活跃保护';
              right.appendChild(span);
            } else {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'sn-btn sn-secondary sn-sm';
              btn.innerHTML = '<span class="sn-txt">归档</span><span class="sn-spin" aria-hidden="true"></span>';
              btn.onclick = () => runButtonAction(btn, async () => {
                const res = await api('/api/action/archive', { method: 'POST', body: JSON.stringify({ conversationId: b.conversationId }) });
                showToast(res.ok ? ('已归档 ' + res.archived[0].pngCount + NBSP + '张 PNG') : '当前不符合空闲归档条件');
                void poll(true);
              });
              right.appendChild(btn);
            }
            hsList.appendChild(r);
          }
        }

        const arList = el('archive-list');
        arList.textContent = '';
        const brainArchives = data.archives?.brainArchives || [];
        if (brainArchives.length > 0) {
          arList.hidden = false;
          for (const a of brainArchives.slice(0, 5)) {
            const r = document.createElement('div');
            r.className = 'mg-row';
            r.innerHTML =
              '<div class="mg-row-main"><div class="mg-row-title"></div><div class="mg-row-sub"></div></div>' +
              '<div class="mg-row-right"><button type="button" class="sn-btn sn-secondary sn-sm"><span class="sn-txt">还原</span><span class="sn-spin" aria-hidden="true"></span></button></div>';
            r.querySelector('.mg-row-title').textContent = a.name;
            r.querySelector('.mg-row-sub').textContent = fmtMb(a.sizeMb) + ' · 会话 ' + a.conversationId.slice(0, 12) + '…';
            const btn = r.querySelector('button');
            bindConfirmAction(btn, '还原', '确认还原', async () => {
              const res = await api('/api/action/restore', { method: 'POST', body: JSON.stringify({ archiveId: a.id }) });
              showToast('已还原 ' + res.restoredCount + NBSP + '个文件');
              void poll(true);
            }, 'sn-secondary');
            arList.appendChild(r);
          }
        } else {
          arList.hidden = true;
        }

        // LaunchAgent
        const la = data.launchAgent || {};
        el('gov-launchd-meta').textContent = la.loaded
          ? ('每 ' + Math.round((la.intervalSec || 900) / 60) + NBSP + '分钟')
          : (la.installed ? '已停用' : '未安装');
        el('gov-launchd-sub').textContent = la.installed
          ? (la.label + ' · ' + (la.state || '--'))
          : '系统级 LaunchAgent 尚未安装';
        el('gov-launchd-exit').textContent = la.lastExitCode !== null && la.lastExitCode !== undefined
          ? ('上次退出码 ' + la.lastExitCode)
          : '低优先级巡检并自动归档';
        const swLaunchd = el('sw-launchd');
        swLaunchd.checked = Boolean(la.loaded);
        swLaunchd.disabled = !la.installed;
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
        if (force) el('btn-refresh').classList.add('is-spinning');
        try {
          const data = await api('/api/state' + (force ? '?force=1' : ''));
          render(data);
          if (el('settings-sheet').hidden) syncSettingsForm(data.config);
        } catch {} finally {
          pollInFlight = false;
          el('btn-refresh').classList.remove('is-spinning');
          scheduleNext();
        }
      }

      el('btn-refresh').onclick = () => void poll(true);

      el('btn-save-cfg').onclick = () => runButtonAction(el('btn-save-cfg'), async () => {
        const patch = {
          default_gomemlimit: getSegValue(el('seg-gomem')) || '3072MiB',
          default_gogc: getSegValue(el('seg-gogc')) || '50',
          ls_mem_warn_mb: Number(el('cfg-lswarn').value),
          brain_png_archive_threshold: Number(el('cfg-pngth').value),
          auto_archive_idle_brain_pngs: el('cfg-auto-png').checked,
          auto_archive_stale_cli_dbs: el('cfg-auto-cli').checked,
          auto_cleanup_orphan_sidecars: el('cfg-auto-orphan').checked,
          enable_notifications: el('cfg-notify').checked
        };
        await api('/api/config', { method: 'POST', body: JSON.stringify(patch) });
        await api('/api/action/heal-launcher', { method: 'POST', body: '{}' });
        showToast('策略已保存并同步');
        setSettingsOpen(false);
        void poll(true);
      });

      el('btn-gc-all').onclick = () => runButtonAction(el('btn-gc-all'), async () => {
        const res = await api('/api/action/gc', { method: 'POST', body: '{}' });
        if (!res.ok) {
          showToast('未连接调试端口：' + (res.reason || ''));
          return false;
        }
        showToast('释放 ' + res.reclaimedUsedMb + NBSP + 'MB 使用堆 / ' + res.reclaimedTotalMb + NBSP + 'MB 总堆（' + res.gcCount + NBSP + '窗口）');
        void poll(true);
      });

      el('btn-heal-now').onclick = () => runButtonAction(el('btn-heal-now'), async () => {
        const res = await api('/api/action/heal', { method: 'POST', body: '{}' });
        showToast('体检完成 · 孤儿 ' + (res.orphansCleaned?.length || 0) + ' · PNG ' + (res.brainArchived?.length || 0) + ' · CLI ' + (res.cliArchived?.archivedCount || 0));
        void poll(true);
      });

      el('btn-heal-launcher').onclick = () => runButtonAction(el('btn-heal-launcher'), async () => {
        const res = await api('/api/action/heal-launcher', { method: 'POST', body: '{}' });
        if (!res.ok) {
          showToast('同步失败：' + (res.error || res.status || ''));
          return false;
        }
        showToast('已同步 GOMEMLIMIT=' + res.gomemlimit + ', GOGC=' + res.gogc);
        void poll(true);
      });

      el('sw-launchd').onchange = async () => {
        const sw = el('sw-launchd');
        const targetEnable = sw.checked;
        sw.disabled = true;
        try {
          const res = await api('/api/action/launchd-toggle', { method: 'POST', body: JSON.stringify({ enabled: targetEnable }) });
          if (!res.ok) {
            sw.checked = !targetEnable;
            showToast('操作失败：' + (res.error || ''));
          } else {
            showToast(targetEnable ? '已启用 LaunchAgent 守护' : '已停用 LaunchAgent');
            void poll(true);
          }
        } catch (err) {
          sw.checked = !targetEnable;
          showToast('操作失败：' + err.message);
        } finally {
          sw.disabled = !latestData?.launchAgent?.installed;
        }
      };

      el('btn-launchd-run').onclick = () => runButtonAction(el('btn-launchd-run'), async () => {
        const res = await api('/api/action/launchd-run', { method: 'POST', body: '{}' });
        if (!res.ok) {
          showToast('执行失败：' + (res.error || ''));
          return false;
        }
        showToast('系统巡检执行完成');
        void poll(true);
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
