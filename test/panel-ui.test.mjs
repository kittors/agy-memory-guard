import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConfigStore } from '../lib/config.mjs';
import { startSidecarServer } from '../lib/panel-ui.mjs';
import { humanizePageTarget, humanizeSidecarName } from '../lib/ui-foundation.mjs';

function assertInlineScriptsParse(html, label) {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  assert.ok(scripts.length > 0, `${label}: inline script should exist`);
  scripts.forEach((code, idx) => {
    assert.doesNotThrow(() => new Function(code), `${label}: inline script #${idx + 1} must parse cleanly`);
  });
}

test('humanize helpers translate internal identifiers and strip sensitive plugin tokens', () => {
  assert.equal(humanizeSidecarName('agy-powertools/inspector'), 'Powertools 服务');
  assert.equal(humanizeSidecarName('agy-memory-guard', { isSelf: true }), '内存守护（当前插件）');
  assert.equal(humanizeSidecarName('swarm/swarm_board', { isOrphan: true }), '多代理协作面板（残留进程）');

  const pluginPage = humanizePageTarget({
    label: 'plugin://agy-memory-guard--memory-guard-52416/?token=example-token-123',
    kind: 'plugin'
  });
  assert.equal(pluginPage.title, '内存守护面板');
  assert.equal(pluginPage.kindLabel, '插件面板');
  assert.equal(pluginPage.icon, 'blocks');
  assert.doesNotMatch(pluginPage.title, /token|plugin:\/\//i);

  const previewPage = humanizePageTarget({ label: '127.0.0.1:5192', kind: 'preview' });
  assert.equal(previewPage.title, '本地预览（5192 端口）');
  assert.equal(previewPage.icon, 'compass');

  const hubPage = humanizePageTarget({ label: 'Agy插件输入框设计评审 - Outside of Project - Antigravity', kind: 'hub' });
  assert.equal(hubPage.title, 'Agy插件输入框设计评审');
  assert.equal(hubPage.kindLabel, '主窗口');
  assert.equal(hubPage.icon, 'monitor');

  const embeddedPage = humanizePageTarget({ label: 'Embedded WebView', kind: 'embedded' });
  assert.equal(embeddedPage.title, '内置网页视图');

  const srcdocPage = humanizePageTarget({ label: 'about:srcdoc', kind: 'embedded' });
  assert.equal(srcdocPage.title, '内嵌动态页');
  assert.equal(srcdocPage.kindLabel, '内嵌视图');
});

test('startSidecarServer enforces token auth, serves panel & settings views, and enriches UI state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-mg-ui-'));
  const configStore = createConfigStore(join(dir, 'config.json'));
  const mockGuard = {
    async getFullState() {
      return {
        snapshot: {
          status: 'HEALTHY',
          ag_total_mb: 1800,
          swap: { used_mb: 1200, total_mb: 3072 },
          language_server: { pid: 1000, etime: '10:00', mem_mb: 500, total_fds: 420, closed_sockets: 0, brain_fds: 50, conv_db_fds: 30, cli_conv_fds: 20, has_gomemlimit: true, gomemlimit_value: '3072MiB' },
          renderers: { count: 4, total_mb: 600, max_mb: 300 },
          gpu_mb: 300,
          ag_main_mb: 100,
          sidecars: [
            { name: 'agy-powertools/inspector', pid: 2760, mem_mb: 443, rss_mb: 52, etime: '01:29:30', isSelf: false, isOrphan: false },
            { name: 'agy-memory-guard', pid: 37094, mem_mb: 47, rss_mb: 53, etime: '06:25', isSelf: true, isOrphan: false }
          ],
          rpc_listconv_rpm: 6,
          active_conversations_15m: 2,
          launcher_guard: { present: true, synced: true, gomemlimit: '3072MiB', gogc: '50' }
        },
        slopeMbPerHour: 12.5,
        history: [],
        hotspots: { brainHotspots: [], cliDbCount: 20, cliStaleCount: 0 },
        rendererHeaps: {
          available: true,
          port: 63254,
          targets: [
            { id: 't1', label: 'Agy插件输入框设计评审 - Outside of Project - Antigravity', kind: 'hub', usedMb: 266, totalMb: 416 },
            { id: 't2', label: 'plugin://agy-memory-guard--memory-guard-52416/?token=secret123', kind: 'plugin', usedMb: 2, totalMb: 5 }
          ],
          totalUsedMb: 268,
          totalHeapMb: 421
        },
        launchAgent: { installed: true, loaded: true, state: 'running', intervalSec: 900, label: 'com.kittors.agy-memory-guard', recentAlerts: [] },
        archives: { brainArchives: [], cliArchive: { count: 0, sizeMb: 0 } },
        config: configStore.get()
      };
    },
    async runRendererGc() { return { ok: true, gcCount: 2, reclaimedUsedMb: 42.5, reclaimedTotalMb: 60 }; },
    async runSafeAutoHeal() { return { orphansCleaned: [], brainArchived: [], cliArchived: { archivedCount: 0 }, spillsRemoved: 0 }; },
    async healLauncher() { return { ok: true, gomemlimit: '2560MiB', gogc: '50' }; },
    async restartSidecar() { return { ok: true, message: 'restarted' }; },
    async stopSessionTask(pid) { return { ok: true, pid: Number(pid), message: 'stopped' }; },
    async archiveConversation() { return { ok: true, archived: [] }; },
    async restoreArchive() { return { ok: true, restoredCount: 5 }; },
    async toggleLaunchAgent() { return { ok: true }; },
    async triggerLaunchAgent() { return { ok: true }; }
  };

  const server = await startSidecarServer({
    port: 49389,
    token: 'mg-secret-token',
    guardService: mockGuard,
    configStore
  });

  try {
    const health = await fetch(`http://127.0.0.1:${server.port}/health`).then(r => r.json());
    assert.equal(health.ok, true);

    const panelHtml = await fetch(`http://127.0.0.1:${server.port}/`).then(r => r.text());
    assert.match(panelHtml, /Memory Guard/);
    assert.match(panelHtml, /role="tablist"/);
    assert.match(panelHtml, /data-tab="overview"/);
    assert.match(panelHtml, /data-tab="processes"/);
    assert.doesNotMatch(panelHtml, /data-tab="governance"/);
    assert.match(panelHtml, /data-icon="refresh-cw"/);
    assert.match(panelHtml, /data-icon="settings"/);
    assert.match(panelHtml, /agy-mg-open-settings/);
    assert.match(panelHtml, /sn-seg/);
    assert.match(panelHtml, /sn-ld-arc/);
    assert.match(panelHtml, /sn-ld-matrix/);
    assert.match(panelHtml, /id="task-group"/);
    assert.match(panelHtml, /\/api\/action\/stop-task/);
    assert.doesNotMatch(panelHtml, /mg-toast|btn-goto-settings-1|sync-clock|chart-count/);
    assert.doesNotMatch(panelHtml, /id="btn-theme"/);
    assert.doesNotMatch(panelHtml, /<select\b/i);
    assert.doesNotMatch(panelHtml, /linear-gradient|radial-gradient/i);
    assert.doesNotMatch(panelHtml, /一键|智能|赋能|极致/);
    assert.doesNotMatch(panelHtml, /window\.confirm/);
    assertInlineScriptsParse(panelHtml, 'panel');

    for (const settingsPath of ['/?view=settings', '/settings']) {
      const settingsHtml = await fetch(`http://127.0.0.1:${server.port}${settingsPath}`).then(r => r.text());
      assert.match(settingsHtml, /内存守护/);
      assert.match(settingsHtml, /preset-balanced/);
      assert.match(settingsHtml, /preset-strict/);
      assert.match(settingsHtml, /seg-gomem/);
      assert.match(settingsHtml, /sn-switch/);
      assert.match(settingsHtml, /sn-ld-arc/);
      assert.match(settingsHtml, /sn-ld-matrix/);
      assert.doesNotMatch(settingsHtml, /st-toast|alerts-log/);
      assert.doesNotMatch(settingsHtml, /id="btn-theme"/);
      assert.doesNotMatch(settingsHtml, /<select\b/i);
      assert.doesNotMatch(settingsHtml, /linear-gradient|radial-gradient/i);
      assert.doesNotMatch(settingsHtml, /一键|智能|赋能|极致/);
      assert.doesNotMatch(settingsHtml, /window\.confirm/);
      assertInlineScriptsParse(settingsHtml, settingsPath);
    }

    const unauth = await fetch(`http://127.0.0.1:${server.port}/api/state`);
    assert.equal(unauth.status, 401);

    const stateRes = await fetch(`http://127.0.0.1:${server.port}/api/state`, {
      headers: { 'x-sidecar-token': 'mg-secret-token' }
    });
    assert.equal(stateRes.status, 200);
    const stateBody = await stateRes.json();
    assert.equal(stateBody.snapshot.status, 'HEALTHY');
    assert.equal(stateBody.snapshot.sidecars[0].displayName, 'Powertools 服务');
    assert.equal(stateBody.snapshot.sidecars[1].displayName, '内存守护（当前插件）');
    assert.equal(stateBody.rendererHeaps.targets[0].cleanTitle, 'Agy插件输入框设计评审');
    assert.equal(stateBody.rendererHeaps.targets[1].cleanTitle, '内存守护面板');
    assert.equal(stateBody.rendererHeaps.targets[1].icon, 'blocks');

    const cfgRes = await fetch(`http://127.0.0.1:${server.port}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'mg-secret-token' },
      body: JSON.stringify({ default_gomemlimit: '2560MiB', ls_mem_warn_mb: 2560 })
    });
    assert.equal(cfgRes.status, 200);
    const cfgBody = await cfgRes.json();
    assert.equal(cfgBody.config.default_gomemlimit, '2560MiB');
    assert.equal(cfgBody.config.ls_mem_warn_mb, 2560);

    const gcRes = await fetch(`http://127.0.0.1:${server.port}/api/action/gc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'mg-secret-token' },
      body: '{}'
    });
    assert.equal(gcRes.status, 200);
    assert.equal((await gcRes.json()).reclaimedUsedMb, 42.5);

    const stopTaskRes = await fetch(`http://127.0.0.1:${server.port}/api/action/stop-task`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'mg-secret-token' },
      body: JSON.stringify({ pid: 401 })
    });
    assert.equal(stopTaskRes.status, 200);
    assert.equal((await stopTaskRes.json()).pid, 401);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
