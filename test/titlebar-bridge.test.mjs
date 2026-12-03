import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPluginSidecarUrl, buildTitlebarMountScript, isHubPageTarget } from '../lib/titlebar-bridge.mjs';

test('isHubPageTarget matches Antigravity Hub windows and rejects devtools/external/preview pages', () => {
  assert.equal(isHubPageTarget({
    type: 'page',
    title: 'Antigravity',
    url: 'https://127.0.0.1:63257/c/abc',
    webSocketDebuggerUrl: 'ws://127.0.0.1:63254/devtools/page/1'
  }), true);

  assert.equal(isHubPageTarget({
    type: 'page',
    title: 'Task - Antigravity',
    url: 'http://127.0.0.1:5192/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:63254/devtools/page/2'
  }), true);

  assert.equal(isHubPageTarget({
    type: 'page',
    title: 'Memory Guard',
    url: 'http://127.0.0.1:49739/?theme=light',
    webSocketDebuggerUrl: 'ws://127.0.0.1:63254/devtools/page/3'
  }), false);

  assert.equal(isHubPageTarget({
    type: 'page',
    title: 'DevTools',
    url: 'https://127.0.0.1:63257/devtools/inspector.html',
    webSocketDebuggerUrl: 'ws://127.0.0.1:63254/devtools/page/4'
  }), false);

  assert.equal(isHubPageTarget({
    type: 'page',
    title: 'External Antigravity',
    url: 'https://example.com/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:63254/devtools/page/5'
  }), false);
});

test('buildTitlebarMountScript generates syntactically valid, idempotent titlebar and native settings bridge script', () => {
  const sidecarUrl = buildPluginSidecarUrl({ port: 65090, token: 'abc123' });
  assert.equal(sidecarUrl, 'plugin://agy-memory-guard--memory-guard-65090/?token=abc123');
  const script = buildTitlebarMountScript({
    sidecarUrl,
    status: 'HEALTHY',
    totalMb: 2450
  });
  assert.doesNotThrow(() => new Function(script), 'titlebar mount script must parse cleanly');
  assert.match(script, /"version":"0\.5\.0"/);
  assert.match(script, /agy-memory-guard-titlebar-btn/);
  assert.match(script, /titlebar-more-actions/);
  assert.match(script, /sidePanelV2\/setContent/);
  assert.match(script, /sidePanelV2\/clearContent/);
  assert.match(script, /sidePanel\/setSidePanelOpen/);
  assert.match(script, /unsafeRelative:\s*'path'/);
  assert.match(script, /settings-nav-item-Browser/);
  assert.match(script, /settings-nav-item-MemoryGuard/);
  assert.match(script, /agy-mg-settings-panel/);
  assert.match(script, /agy-mg-open-settings/);
  assert.match(script, /view=settings/);
  assert.match(script, /openSettings/);
  assert.match(script, /unmount\(\)/);
  assert.doesNotMatch(script, /linear-gradient|radial-gradient/i);
});
