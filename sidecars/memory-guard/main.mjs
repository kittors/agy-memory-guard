import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfigStore } from '../../lib/config.mjs';
import { createGuardService } from '../../lib/guard-service.mjs';
import { startSidecarServer } from '../../lib/panel-ui.mjs';
import { resolvePaths } from '../../lib/paths.mjs';
import { buildPluginSidecarUrl, createTitlebarBridge } from '../../lib/titlebar-bridge.mjs';

const PKG_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json'), 'utf8')).version || '0.1.0';
  } catch {
    return '0.1.0';
  }
})();
const VERSION = process.env.AGY_MEMORY_GUARD_VERSION || PKG_VERSION;

export function watchParentExit({
  onParentExit,
  initialParentPid = process.ppid,
  intervalMs = 2000,
  platform = process.platform,
  getPpid = () => process.ppid,
  kill = process.kill
} = {}) {
  if (typeof onParentExit !== 'function' || !Number.isInteger(initialParentPid) || initialParentPid <= 1) {
    return () => {};
  }
  let stopped = false;
  const check = () => {
    if (stopped) return;
    let gone = false;
    if (platform !== 'win32') {
      const cur = getPpid();
      if (!Number.isInteger(cur) || cur <= 1 || cur !== initialParentPid) gone = true;
    }
    if (!gone) {
      try { kill(initialParentPid, 0); }
      catch (err) { if (err?.code === 'ESRCH') gone = true; }
    }
    if (gone) {
      stop();
      onParentExit();
    }
  };
  const timer = setInterval(check, intervalMs);
  timer.unref?.();
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  };
  return stop;
}

async function main() {
  const paths = resolvePaths();
  const configStore = createConfigStore(paths.configPath);
  const guardService = createGuardService({ paths, configStore });

  const server = await startSidecarServer({
    version: VERSION,
    guardService,
    configStore
  });

  const titlebarBridge = createTitlebarBridge({
    portFile: paths.devToolsPortFile,
    getStatusSummary: () => guardService.getLatestSummary(),
    sidecarUrl: buildPluginSidecarUrl({
      port: server.port,
      token: process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || ''
    })
  });

  guardService.start();
  titlebarBridge.start();

  let closing = false;
  let stopParentWatch = () => {};
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    stopParentWatch();
    guardService.stop();
    const forceTimer = setTimeout(() => process.exit(0), 1500);
    forceTimer.unref?.();
    await Promise.allSettled([
      titlebarBridge.stop(),
      server.close()
    ]);
    process.exit(0);
  };

  stopParentWatch = watchParentExit({ onParentExit: () => void shutdown() });
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  const norm = p => {
    let resolved = resolve(p);
    try { resolved = realpathSync(resolved); } catch {}
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(fileURLToPath(import.meta.url)) === norm(process.argv[1]);
})();

if (isDirectRun) {
  main().catch(err => {
    console.error('[agy-memory-guard] sidecar fatal error:', err);
    process.exit(1);
  });
}
