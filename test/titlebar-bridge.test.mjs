import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTitlebarMountScript, isHubPageTarget } from '../lib/titlebar-bridge.mjs';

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

test('buildTitlebarMountScript generates syntactically valid, idempotent titlebar script', () => {
  const script = buildTitlebarMountScript({
    version: '0.2.0',
    sidecarUri: 'sidecar://agy-memory-guard/memory-guard/',
    status: 'HEALTHY',
    totalMb: 2450
  });
  assert.doesNotThrow(() => new Function(script), 'titlebar mount script must parse cleanly');
  assert.match(script, /agy-memory-guard-titlebar-btn/);
  assert.match(script, /titlebar-more-actions/);
  assert.match(script, /agy-mg-toggle-aux/);
  assert.match(script, /unmount\(\)/);
  assert.doesNotMatch(script, /linear-gradient|radial-gradient/i);
});
