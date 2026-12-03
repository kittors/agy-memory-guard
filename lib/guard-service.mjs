import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { inspectRendererHeaps, triggerGentleRendererGc } from './cdp-gc.mjs';
import { collectSystemSnapshot, computeGrowthSlopeMbPerHour, readRecentMetrics } from './collector.mjs';
import {
  archiveIdleBrainPngs,
  archiveStaleCliDbs,
  cleanOldSpills,
  cleanOrphanSidecars,
  ensureLauncherMemLimit,
  inspectHooksHealth,
  inspectLauncherGuard,
  listArchives,
  restartSidecarProcess,
  restoreBrainArchive,
  scanFdHotspots,
  terminateSessionTaskProcess
} from './healer.mjs';
import { getLaunchAgentStatus, runLaunchAgentScriptOnce, setLaunchAgentEnabled } from './launchd.mjs';

const SNAPSHOT_TTL_MS = 6000;
const MAX_HISTORY_POINTS = 48;

export function createGuardService({ paths, configStore } = {}) {
  let latestSnapshot = null;
  let latestFetchedAtMs = 0;
  let latestHotspots = null;
  let latestHotspotsAtMs = 0;
  let latestHeaps = null;
  let latestHeapsAtMs = 0;
  let inFlightRefresh = null;
  let bgTimer = null;
  let running = false;

  function appendAlert(level, message) {
    try {
      mkdirSync(paths.guardDir, { recursive: true });
      appendFileSync(paths.alertsPath, `[${new Date().toISOString()}] [${level}] [plugin] ${message}\n`, 'utf8');
    } catch {}
  }

  function loadNotifyState() {
    if (!existsSync(paths.statePath)) return { last_notify_ts: {} };
    try {
      const parsed = JSON.parse(readFileSync(paths.statePath, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : { last_notify_ts: {} };
    } catch {
      return { last_notify_ts: {} };
    }
  }

  function saveNotifyState(state) {
    try {
      mkdirSync(paths.guardDir, { recursive: true });
      const tmp = `${paths.statePath}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
      renameSync(tmp, paths.statePath);
    } catch {}
  }

  function maybeNotify(cfg, key, title, subtitle, body) {
    if (paths.platform !== 'darwin' || !cfg.enable_notifications) return;
    const state = loadNotifyState();
    const nowSec = Date.now() / 1000;
    const lastTs = Number(state.last_notify_ts?.[key] || 0);
    if (nowSec - lastTs < Number(cfg.notify_cooldown_sec || 3600)) return;
    state.last_notify_ts = { ...(state.last_notify_ts || {}), [key]: nowSec };
    saveNotifyState(state);
    const sTitle = String(title).replace(/"/g, "'");
    const sSub = String(subtitle).replace(/"/g, "'");
    const sBody = String(body).replace(/"/g, "'").slice(0, 180);
    execFile('osascript', ['-e', `display notification "${sBody}" with title "${sTitle}" subtitle "${sSub}"`], { timeout: 5000 }, () => {});
  }

  function appendMetricPoint(snap, cfg) {
    try {
      mkdirSync(paths.guardDir, { recursive: true });
      const slim = {
        timestamp: snap.timestamp,
        ts: snap.ts,
        status: snap.status,
        ag_total_mb: snap.ag_total_mb,
        swap: snap.swap,
        language_server: snap.language_server,
        ag_main_mb: snap.ag_main_mb,
        gpu_mb: snap.gpu_mb,
        renderers: snap.renderers,
        sidecars: (snap.sidecars || []).map(s => ({ pid: s.pid, name: s.name, mem_mb: s.mem_mb, rss_mb: s.rss_mb })),
        rpc_listconv_rpm: snap.rpc_listconv_rpm,
        active_conversations_15m: snap.active_conversations_15m,
        warnings: snap.warnings,
        criticals: snap.criticals,
        source: 'plugin'
      };
      appendFileSync(paths.metricsPath, `${JSON.stringify(slim)}\n`, 'utf8');
      // Bound file size cleanly
      if (statSync(paths.metricsPath).size > 384 * 1024) {
        const cutoff = Math.floor(Date.now() / 1000) - Number(cfg.metrics_retention_days || 7) * 86400;
        const kept = readFileSync(paths.metricsPath, 'utf8')
          .split(/\r?\n/)
          .filter(Boolean)
          .filter(ln => {
            try { return (JSON.parse(ln).ts || 0) >= cutoff; } catch { return false; }
          });
        writeFileSync(paths.metricsPath, kept.length ? `${kept.join('\n')}\n` : '', 'utf8');
      }
    } catch {}
  }

  async function refreshSnapshot({ force = false, persistMetric = false, includeHeaps = false, includeHotspots = false } = {}) {
    const now = Date.now();
    if (!force && !persistMetric && latestSnapshot && (now - latestFetchedAtMs) < SNAPSHOT_TTL_MS) {
      if (includeHotspots && (!latestHotspots || (now - latestHotspotsAtMs) > 30_000)) {
        latestHotspots = scanFdHotspots(paths, configStore.get());
        latestHotspotsAtMs = now;
      }
      if (includeHeaps && (!latestHeaps || (now - latestHeapsAtMs) > 15_000)) {
        latestHeaps = await inspectRendererHeaps({ portFile: paths.devToolsPortFile });
        latestHeapsAtMs = now;
      }
      return latestSnapshot;
    }

    if (inFlightRefresh) return inFlightRefresh;

    inFlightRefresh = (async () => {
      const cfg = configStore.get();
      const rawSnap = await collectSystemSnapshot({
        paths,
        cfg,
        inspectHooksHealth: () => inspectHooksHealth(paths),
        inspectLauncherGuard: () => inspectLauncherGuard(paths, cfg)
      });
      const { _rawProcs, ...publicSnap } = rawSnap;
      latestSnapshot = { ...publicSnap, _rawProcs };
      latestFetchedAtMs = Date.now();

      if (persistMetric) {
        appendMetricPoint(publicSnap, cfg);
      }
      if (includeHotspots || !latestHotspots || (Date.now() - latestHotspotsAtMs) > 60_000) {
        latestHotspots = scanFdHotspots(paths, cfg);
        latestHotspotsAtMs = Date.now();
      }
      if (includeHeaps || !latestHeaps || (Date.now() - latestHeapsAtMs) > 30_000) {
        latestHeaps = await inspectRendererHeaps({ portFile: paths.devToolsPortFile });
        latestHeapsAtMs = Date.now();
      }
      return latestSnapshot;
    })().finally(() => {
      inFlightRefresh = null;
    });

    return inFlightRefresh;
  }

  async function runSafeAutoHeal({ manual = false } = {}) {
    const cfg = configStore.get();
    const snap = await refreshSnapshot({ force: true, persistMetric: true, includeHotspots: true, includeHeaps: manual });
    const rawProcs = snap._rawProcs || [];
    const results = {
      orphansCleaned: [],
      brainArchived: [],
      cliArchived: { archivedCount: 0, sizeMb: 0 },
      spillsRemoved: 0,
      launcherHealed: null
    };

    if (manual || cfg.auto_cleanup_orphan_sidecars) {
      results.orphansCleaned = await cleanOrphanSidecars(rawProcs, cfg);
      if (results.orphansCleaned.length > 0) {
        appendAlert('HEAL', `回收 ${results.orphansCleaned.length} 个孤儿辅助进程`);
      }
    }
    if (manual || cfg.auto_archive_idle_brain_pngs) {
      results.brainArchived = await archiveIdleBrainPngs(paths, cfg);
      for (const item of results.brainArchived) {
        appendAlert('HEAL', `无损归档空闲会话 brain/${item.conversationId} 的 ${item.pngCount} 张 PNG (${item.sizeMb} MB)`);
      }
    }
    if (manual || cfg.auto_archive_stale_cli_dbs) {
      results.cliArchived = archiveStaleCliDbs(paths, cfg, rawProcs, { forceTrigger: manual });
      if (results.cliArchived.archivedCount > 0) {
        appendAlert('HEAL', `无损归档 ${results.cliArchived.archivedCount} 个陈旧 CLI 数据库 (${results.cliArchived.sizeMb} MB)`);
      }
    }
    if (manual || cfg.auto_cleanup_old_spills) {
      results.spillsRemoved = cleanOldSpills(paths, cfg);
    }
    if (manual || cfg.auto_heal_launcher_mem_limit) {
      const guardStatus = inspectLauncherGuard(paths, cfg);
      if (!guardStatus.present || !guardStatus.synced) {
        results.launcherHealed = await ensureLauncherMemLimit(paths, cfg);
        if (results.launcherHealed?.healed) {
          appendAlert('HEAL', `已守护启动器内存上限 GOMEMLIMIT=${cfg.default_gomemlimit}, GOGC=${cfg.default_gogc}`);
        }
      }
    }

    if (snap.criticals?.length) {
      const msg = snap.criticals.join('；');
      appendAlert('CRITICAL', msg);
      maybeNotify(cfg, 'critical', 'Antigravity Memory Guard', '检测到高内存/句柄风险（未中断会话）', msg);
    } else if (snap.warnings?.length) {
      const msg = snap.warnings.join('；');
      appendAlert('WARN', msg);
      maybeNotify(cfg, 'warn', 'Antigravity Memory Guard', '资源占用提醒', msg);
    }

    // Refresh hotspots after any archive action
    latestHotspots = scanFdHotspots(paths, cfg);
    latestHotspotsAtMs = Date.now();
    return results;
  }

  async function getFullState({ force = false } = {}) {
    const cfg = configStore.get();
    const snap = await refreshSnapshot({ force, includeHotspots: true, includeHeaps: true });
    const history = readRecentMetrics(paths.metricsPath, MAX_HISTORY_POINTS);
    const slopeMbPerHour = computeGrowthSlopeMbPerHour(history);
    const launchAgent = await getLaunchAgentStatus(paths);
    const archives = listArchives(paths);
    const { _rawProcs, ...publicSnap } = snap;

    return {
      snapshot: publicSnap,
      slopeMbPerHour,
      history: history.map(h => ({
        ts: h.ts,
        timestamp: h.timestamp,
        status: h.status,
        ls_mem_mb: h.language_server?.mem_mb ?? 0,
        ls_fds: h.language_server?.total_fds ?? 0,
        closed_sockets: h.language_server?.closed_sockets ?? 0,
        ag_total_mb: h.ag_total_mb ?? 0,
        swap_used_mb: h.swap?.used_mb ?? 0,
        rpc_rpm: h.rpc_listconv_rpm ?? 0
      })),
      hotspots: latestHotspots || { brainHotspots: [], eligibleBrainCount: 0, cliDbCount: 0, cliStaleCount: 0, cliTotalMb: 0 },
      rendererHeaps: latestHeaps || { available: false, targets: [], totalUsedMb: 0, totalHeapMb: 0 },
      launchAgent,
      archives,
      config: cfg
    };
  }

  async function runRendererGc(targetId = '') {
    const res = await triggerGentleRendererGc({ portFile: paths.devToolsPortFile, targetId });
    if (res.ok) {
      appendAlert('ACTION', `温和触发 Renderer V8 GC (${res.gcCount} 窗口)，释放使用堆 ${res.reclaimedUsedMb} MB / 总堆 ${res.reclaimedTotalMb} MB`);
      latestHeaps = await inspectRendererHeaps({ portFile: paths.devToolsPortFile });
      latestHeapsAtMs = Date.now();
    }
    return res;
  }

  async function restartSidecar(pid) {
    const snap = await refreshSnapshot({ force: true });
    const res = restartSidecarProcess({ pid, rawProcs: snap._rawProcs || [] });
    if (res.ok) {
      appendAlert('ACTION', res.message);
    }
    return res;
  }

  async function stopSessionTask(pid) {
    const snap = await refreshSnapshot({ force: true });
    const res = terminateSessionTaskProcess({ pid, rawProcs: snap._rawProcs || [] });
    if (res.ok) {
      appendAlert('ACTION', res.message);
    }
    return res;
  }

  async function archiveConversation(conversationId) {
    const cfg = configStore.get();
    const res = await archiveIdleBrainPngs(paths, cfg, { conversationId, forceThreshold: true });
    latestHotspots = scanFdHotspots(paths, cfg);
    latestHotspotsAtMs = Date.now();
    if (res.length > 0) {
      appendAlert('ACTION', `手动无损归档 brain/${conversationId} 的 ${res[0].pngCount} 张 PNG (${res[0].sizeMb} MB)`);
    }
    return { ok: res.length > 0, archived: res };
  }

  async function restoreArchive(archiveId) {
    const res = await restoreBrainArchive(paths, archiveId);
    if (res.ok) {
      appendAlert('ACTION', `已还原归档 ${archiveId} (${res.restoredCount} 文件) -> brain/${res.conversationId}`);
      latestHotspots = scanFdHotspots(paths, configStore.get());
      latestHotspotsAtMs = Date.now();
    }
    return res;
  }

  async function healLauncher() {
    const cfg = configStore.get();
    const res = await ensureLauncherMemLimit(paths, cfg);
    latestSnapshot = null;
    if (res.healed) {
      appendAlert('ACTION', `已更新启动器上限 GOMEMLIMIT=${cfg.default_gomemlimit}, GOGC=${cfg.default_gogc}`);
    }
    return res;
  }

  function scheduleBgTick() {
    if (!running) return;
    const cfg = configStore.get();
    const intervalMs = Math.max(60, Number(cfg.sidecar_poll_interval_sec || 300)) * 1000;
    bgTimer = setTimeout(async () => {
      bgTimer = null;
      if (!running) return;
      try {
        await runSafeAutoHeal({ manual: false });
      } catch {}
      scheduleBgTick();
    }, intervalMs);
    bgTimer.unref?.();
  }

  return {
    start() {
      if (running) return;
      running = true;
      // Warm initial snapshot without blocking boot; first background heal runs after 15s
      bgTimer = setTimeout(async () => {
        bgTimer = null;
        if (!running) return;
        try {
          await refreshSnapshot({ force: true, persistMetric: true, includeHotspots: true, includeHeaps: true });
        } catch {}
        scheduleBgTick();
      }, 15_000);
      bgTimer.unref?.();
    },
    stop() {
      running = false;
      if (bgTimer) {
        clearTimeout(bgTimer);
        bgTimer = null;
      }
    },
    getFullState,
    getLatestSummary() {
      if (!latestSnapshot) return { status: 'HEALTHY', totalMb: null };
      return {
        status: latestSnapshot.status || 'HEALTHY',
        totalMb: latestSnapshot.ag_total_mb ?? null
      };
    },
    runSafeAutoHeal,
    runRendererGc,
    restartSidecar,
    stopSessionTask,
    archiveConversation,
    restoreArchive,
    healLauncher,
    toggleLaunchAgent: enabled => setLaunchAgentEnabled(paths, enabled),
    triggerLaunchAgent: () => runLaunchAgentScriptOnce(paths)
  };
}
