import { execFile } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ORPHAN_PATTERNS = [
  'sidecar_sdk/register_loader.js',
  'agy-fast/dist/mcp-server.mjs',
  'scripts/external-agent-mcp.mjs'
];

const VALID_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function walkPngFiles(dirPath, rootDir, out = []) {
  let entries = [];
  try {
    entries = readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkPngFiles(full, rootDir, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) {
      try {
        const st = statSync(full);
        out.push({ full, rel: relative(rootDir, full), size: st.size, mtimeMs: st.mtimeMs });
      } catch {}
    }
  }
  return out;
}

function pruneEmptyDirs(dirPath) {
  let entries = [];
  try {
    entries = readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      pruneEmptyDirs(join(dirPath, entry.name));
    }
  }
  try {
    if (readdirSync(dirPath).length === 0) {
      rmdirSync(dirPath);
    }
  } catch {}
}

function getConversationLastActivityMs(paths, cid) {
  let latest = 0;
  const candidates = [
    join(paths.brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl'),
    join(paths.conversationsDir, `${cid}.db`),
    join(paths.conversationsDir, `${cid}.db-wal`)
  ];
  for (const p of candidates) {
    try {
      if (existsSync(p)) {
        latest = Math.max(latest, statSync(p).mtimeMs);
      }
    } catch {}
  }
  return latest;
}

export function inspectHooksHealth(paths) {
  const issues = [];
  const checkFile = (filePath, label) => {
    if (!filePath || !existsSync(filePath)) return;
    try {
      const raw = readFileSync(filePath, 'utf8');
      if (raw.includes('orca-status') && raw.includes('command -p cat') && raw.includes('&')) {
        issues.push(`${label} 含阻塞型 orca-status 后台 cat & Hook`);
      }
    } catch {}
  };
  checkFile(paths.hooksPath, 'hooks.json');
  if (paths.pluginsDir && existsSync(paths.pluginsDir)) {
    try {
      for (const entry of readdirSync(paths.pluginsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        checkFile(join(paths.pluginsDir, entry.name, 'hooks.json'), `${entry.name}/hooks.json`);
      }
    } catch {}
  }
  return {
    ok: issues.length === 0,
    issue: issues.join('; '),
    issues
  };
}

export function inspectLauncherGuard(paths, cfg = {}) {
  const scriptPath = paths.powertoolsLaunchScriptPath;
  if (!scriptPath || !existsSync(scriptPath)) {
    return { present: false, status: 'launcher-script-missing', gomemlimit: '', gogc: '', path: scriptPath || '' };
  }
  try {
    const text = readFileSync(scriptPath, 'utf8');
    const hasGuard = text.includes('GOMEMLIMIT') && text.includes('buildMacMemoryGuardEnv');
    const mMem = text.match(/DEFAULT_LS_GOMEMLIMIT\s*=\s*['"]([^'"]+)['"]/);
    const mGc = text.match(/DEFAULT_LS_GOGC\s*=\s*['"]([^'"]+)['"]/);
    const gomemlimit = mMem ? mMem[1] : '';
    const gogc = mGc ? mGc[1] : '';
    const desiredMem = cfg.default_gomemlimit || '3072MiB';
    const desiredGc = cfg.default_gogc || '50';
    const synced = hasGuard && (!cfg.default_gomemlimit || gomemlimit === desiredMem) && (!cfg.default_gogc || gogc === desiredGc);
    return {
      present: hasGuard,
      synced,
      status: hasGuard ? (synced ? 'ok' : 'out-of-sync') : 'missing-gomemlimit',
      gomemlimit,
      gogc,
      path: scriptPath
    };
  } catch {
    return { present: false, status: 'read-error', gomemlimit: '', gogc: '', path: scriptPath };
  }
}

export async function ensureLauncherMemLimit(paths, cfg) {
  const scriptPath = paths.powertoolsLaunchScriptPath;
  if (!scriptPath || !existsSync(scriptPath)) {
    return { ok: false, present: false, status: 'launcher-script-missing', healed: false };
  }

  const gomem = String(cfg?.default_gomemlimit || '3072MiB');
  const gogc = String(cfg?.default_gogc || '50');
  const original = readFileSync(scriptPath, 'utf8');
  let updated = original;

  if (original.includes('buildMacMemoryGuardEnv')) {
    updated = original
      .replace(/const DEFAULT_LS_GOMEMLIMIT = ['"][^'"]+['"];/, `const DEFAULT_LS_GOMEMLIMIT = '${gomem}';`)
      .replace(/const DEFAULT_LS_GOGC = ['"][^'"]+['"];/, `const DEFAULT_LS_GOGC = '${gogc}';`);
    if (updated === original) {
      return { ok: true, present: true, status: 'ok', healed: false, gomemlimit: gomem, gogc };
    }
  } else {
    const t1 = 'export function buildMacTargetEnv(baseEnv = process.env, spec = { enabled: false }) {';
    const r1 = [
      '// [agy-memory-guard] Inject Go runtime soft memory limit for Antigravity language_server',
      `const DEFAULT_LS_GOMEMLIMIT = '${gomem}';`,
      `const DEFAULT_LS_GOGC = '${gogc}';`,
      '',
      'export function buildMacMemoryGuardEnv(baseEnv = process.env) {',
      "  if (String(baseEnv?.AGY_DISABLE_MEM_LIMIT || '').trim() === '1') return {};",
      '  return {',
      "    GOMEMLIMIT: String(baseEnv?.GOMEMLIMIT || '').trim() || DEFAULT_LS_GOMEMLIMIT,",
      "    GOGC: String(baseEnv?.GOGC || '').trim() || DEFAULT_LS_GOGC",
      '  };',
      '}',
      '',
      t1
    ].join('\n');

    const t2 = [
      '  const proxyEnv = buildMacProxyEnv(spec);',
      '  const targetEnv = buildMacTargetEnv(env, spec);',
      '  const forwardedArgs = (Array.isArray(extraArgs) ? extraArgs : [])',
      "    .filter(arg => typeof arg === 'string' && arg.length > 0 && !/^-psn_/i.test(arg));",
      '  const appArgs = [DEBUG_FLAG, ...chromiumProxyArgs(spec), ...forwardedArgs];',
      "  const envFlags = Object.entries(proxyEnv).flatMap(([key, value]) => ['--env', `${key}=${value}`]);"
    ].join('\n');

    const r2 = [
      '  const proxyEnv = buildMacProxyEnv(spec);',
      '  const memGuardEnv = buildMacMemoryGuardEnv(env);',
      '  const targetEnv = { ...buildMacTargetEnv(env, spec), ...memGuardEnv };',
      '  const forwardedArgs = (Array.isArray(extraArgs) ? extraArgs : [])',
      "    .filter(arg => typeof arg === 'string' && arg.length > 0 && !/^-psn_/i.test(arg));",
      '  const appArgs = [DEBUG_FLAG, ...chromiumProxyArgs(spec), ...forwardedArgs];',
      '  const launchEnv = { ...memGuardEnv, ...proxyEnv };',
      "  const envFlags = Object.entries(launchEnv).flatMap(([key, value]) => ['--env', `${key}=${value}`]);"
    ].join('\n');

    if (!original.includes(t1) || !original.includes(t2)) {
      return { ok: false, present: false, status: 'format-changed-manual-review', healed: false };
    }
    updated = original.replace(t1, r1).replace(t2, r2);
  }

  const backupPath = `${scriptPath}.pre-memguard.bak`;
  try {
    writeFileSync(backupPath, original, 'utf8');
    writeFileSync(scriptPath, updated, 'utf8');
    await execFileAsync(process.execPath, [scriptPath, '--dry-run'], { timeout: 8000 });
    return { ok: true, present: true, status: 'healed', healed: true, gomemlimit: gomem, gogc };
  } catch (err) {
    try { writeFileSync(scriptPath, original, 'utf8'); } catch {}
    return { ok: false, present: false, status: 'verify-failed-reverted', healed: false, error: err?.message || 'verify-failed' };
  }
}

export function scanFdHotspots(paths, cfg, nowMs = Date.now()) {
  const idleMs = Number(cfg?.brain_idle_hours || 6) * 3600 * 1000;
  const threshold = Number(cfg?.brain_png_archive_threshold || 250);
  const brainHotspots = [];

  if (paths.brainDir && existsSync(paths.brainDir)) {
    let entries = [];
    try {
      entries = readdirSync(paths.brainDir, { withFileTypes: true });
    } catch {}
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || !VALID_ID_RE.test(entry.name)) continue;
      const cid = entry.name;
      const convBrain = join(paths.brainDir, cid);
      let subEntries = [];
      try { subEntries = readdirSync(convBrain, { withFileTypes: true }); } catch { continue; }
      const pngs = [];
      for (const sub of subEntries) {
        if (!sub.isDirectory() || sub.name.startsWith('.')) continue;
        walkPngFiles(join(convBrain, sub.name), convBrain, pngs);
      }
      if (pngs.length === 0) continue;
      const totalBytes = pngs.reduce((s, x) => s + x.size, 0);
      const newestPngMs = pngs.reduce((m, x) => Math.max(m, x.mtimeMs), 0);
      const lastActMs = Math.max(getConversationLastActivityMs(paths, cid), newestPngMs);
      const idleHours = lastActMs > 0 ? Number(((nowMs - lastActMs) / 3600_000).toFixed(1)) : 999;
      const isIdle = lastActMs === 0 || (nowMs - lastActMs) >= idleMs;
      brainHotspots.push({
        conversationId: cid,
        pngCount: pngs.length,
        sizeMb: Number((totalBytes / (1024 * 1024)).toFixed(1)),
        idleHours,
        isIdle,
        eligibleForArchive: isIdle && pngs.length >= threshold
      });
    }
  }
  brainHotspots.sort((a, b) => b.pngCount - a.pngCount);

  let cliDbCount = 0;
  let cliStaleCount = 0;
  let cliTotalMb = 0;
  if (paths.cliConversationsDir && existsSync(paths.cliConversationsDir)) {
    const minAgeMs = Number(cfg?.cli_db_min_age_hours || 48) * 3600 * 1000;
    const keepNewest = Number(cfg?.cli_db_keep_newest || 20);
    const dbs = [];
    try {
      for (const f of readdirSync(paths.cliConversationsDir)) {
        if (!f.endsWith('.db') && !f.endsWith('.db-wal') && !f.endsWith('.db-shm')) continue;
        const full = join(paths.cliConversationsDir, f);
        try {
          const st = statSync(full);
          if (st.isFile()) dbs.push({ mtimeMs: st.mtimeMs, size: st.size });
        } catch {}
      }
    } catch {}
    dbs.sort((a, b) => b.mtimeMs - a.mtimeMs);
    cliDbCount = dbs.length;
    cliTotalMb = Number((dbs.reduce((s, d) => s + d.size, 0) / (1024 * 1024)).toFixed(1));
    cliStaleCount = dbs.slice(keepNewest).filter(d => (nowMs - d.mtimeMs) >= minAgeMs).length;
  }

  return {
    brainHotspots: brainHotspots.slice(0, 12),
    eligibleBrainCount: brainHotspots.filter(b => b.eligibleForArchive).length,
    cliDbCount,
    cliStaleCount,
    cliTotalMb
  };
}

export async function archiveIdleBrainPngs(paths, cfg, { conversationId = '', forceThreshold = false, nowMs = Date.now() } = {}) {
  if (!paths.brainDir || !existsSync(paths.brainDir)) return [];
  const idleMs = Number(cfg?.brain_idle_hours || 6) * 3600 * 1000;
  const threshold = forceThreshold ? 1 : Number(cfg?.brain_png_archive_threshold || 250);
  const maxPerRun = conversationId ? 1 : Number(cfg?.brain_max_archives_per_run || 2);

  mkdirSync(paths.autoBrainArchiveDir, { recursive: true });
  const targetCids = conversationId
    ? (VALID_ID_RE.test(conversationId) ? [conversationId] : [])
    : readdirSync(paths.brainDir, { withFileTypes: true })
        .filter(e => e.isDirectory() && !e.name.startsWith('.') && VALID_ID_RE.test(e.name))
        .map(e => e.name)
        .sort();

  const archived = [];
  for (const cid of targetCids) {
    if (archived.length >= maxPerRun) break;
    const convBrain = join(paths.brainDir, cid);
    if (!existsSync(convBrain)) continue;

    const lastActMs = getConversationLastActivityMs(paths, cid);
    if (lastActMs > 0 && (nowMs - lastActMs) < idleMs) continue;

    const pngs = [];
    let subEntries = [];
    try { subEntries = readdirSync(convBrain, { withFileTypes: true }); } catch { continue; }
    for (const sub of subEntries) {
      if (!sub.isDirectory() || sub.name.startsWith('.')) continue;
      walkPngFiles(join(convBrain, sub.name), convBrain, pngs);
    }
    if (pngs.length < threshold) continue;
    const newestPngMs = pngs.reduce((m, x) => Math.max(m, x.mtimeMs), 0);
    if (newestPngMs > 0 && (nowMs - newestPngMs) < idleMs) continue;

    const stamp = new Date(nowMs).toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const tarName = `brain-${cid}-png-${stamp}.tar.gz`;
    const tarPath = join(paths.autoBrainArchiveDir, tarName);
    const listFile = join(paths.autoBrainArchiveDir, `.${tarName}.files.tmp`);
    const totalBytes = pngs.reduce((s, x) => s + x.size, 0);

    try {
      writeFileSync(listFile, `${pngs.map(x => x.rel).join('\n')}\n`, 'utf8');
      await execFileAsync('tar', ['-czf', tarPath, '-C', convBrain, '-T', listFile], { timeout: 60000 });
      const { stdout: listing } = await execFileAsync('tar', ['-tzf', tarPath], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
      const memberCount = listing.split(/\r?\n/).filter(Boolean).length;
      if (memberCount !== pngs.length) {
        try { unlinkSync(tarPath); } catch {}
        continue;
      }

      for (const item of pngs) {
        try { unlinkSync(item.full); } catch {}
      }
      for (const sub of subEntries) {
        if (sub.isDirectory() && !sub.name.startsWith('.')) {
          pruneEmptyDirs(join(convBrain, sub.name));
        }
      }

      const readme = join(convBrain, 'ARCHIVED_FRAMES_README.txt');
      appendFileSync(
        readme,
        `\n[${new Date(nowMs).toISOString()}] Archived ${pngs.length} PNG files (${(totalBytes / 1024 / 1024).toFixed(1)} MB)\nArchive: ${tarPath}\nRestore: tar -xzf ${tarPath} -C ${convBrain}\n`,
        'utf8'
      );

      archived.push({
        conversationId: cid,
        pngCount: pngs.length,
        sizeMb: Number((totalBytes / (1024 * 1024)).toFixed(1)),
        archiveName: tarName,
        archivePath: tarPath
      });
    } catch {
      try { unlinkSync(tarPath); } catch {}
    } finally {
      try { unlinkSync(listFile); } catch {}
    }
  }
  return archived;
}

export function archiveStaleCliDbs(paths, cfg, rawProcs = [], { forceTrigger = false, nowMs = Date.now() } = {}) {
  if (!paths.cliConversationsDir || !existsSync(paths.cliConversationsDir)) {
    return { archivedCount: 0, sizeMb: 0, skippedReason: '' };
  }
  if (rawProcs.some(p => String(p.args || '').includes('antigravity-cli'))) {
    return { archivedCount: 0, sizeMb: 0, skippedReason: 'cli-running' };
  }

  const trigger = forceTrigger ? 0 : Number(cfg?.cli_db_archive_trigger_count || 40);
  const keepNewest = Number(cfg?.cli_db_keep_newest || 20);
  const minAgeMs = Number(cfg?.cli_db_min_age_hours || 48) * 3600 * 1000;

  const dbs = [];
  for (const name of readdirSync(paths.cliConversationsDir)) {
    if (!name.endsWith('.db') && !name.endsWith('.db-wal') && !name.endsWith('.db-shm')) continue;
    const full = join(paths.cliConversationsDir, name);
    try {
      const st = statSync(full);
      if (st.isFile()) dbs.push({ name, full, mtimeMs: st.mtimeMs, size: st.size });
    } catch {}
  }

  if (dbs.length <= trigger) {
    return { archivedCount: 0, sizeMb: 0, skippedReason: '' };
  }

  dbs.sort((a, b) => b.mtimeMs - a.mtimeMs);
  mkdirSync(paths.cliArchiveDir, { recursive: true });

  let moved = 0;
  let movedBytes = 0;
  for (const item of dbs.slice(keepNewest)) {
    if ((nowMs - item.mtimeMs) < minAgeMs) continue;
    try {
      renameSync(item.full, join(paths.cliArchiveDir, item.name));
      moved++;
      movedBytes += item.size;
    } catch {}
  }

  return {
    archivedCount: moved,
    sizeMb: Number((movedBytes / (1024 * 1024)).toFixed(1)),
    skippedReason: ''
  };
}

export function listArchives(paths) {
  const archives = [];
  const scanDir = (dirPath, scope) => {
    if (!dirPath || !existsSync(dirPath)) return;
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.tar.gz')) continue;
      const full = join(dirPath, entry.name);
      try {
        const st = statSync(full);
        const m = entry.name.match(/^brain-([a-zA-Z0-9_-]+)-png-/);
        archives.push({
          id: `${scope}/${entry.name}`,
          scope,
          name: entry.name,
          conversationId: m ? m[1] : '',
          sizeMb: Number((st.size / (1024 * 1024)).toFixed(1)),
          createdAtMs: st.mtimeMs,
          path: full
        });
      } catch {}
    }
  };
  scanDir(paths.archiveDir, 'root');
  scanDir(paths.autoBrainArchiveDir, 'auto-brain-frames');
  archives.sort((a, b) => b.createdAtMs - a.createdAtMs);

  let cliArchivedCount = 0;
  let cliArchivedMb = 0;
  if (paths.cliArchiveDir && existsSync(paths.cliArchiveDir)) {
    for (const f of readdirSync(paths.cliArchiveDir)) {
      if (!f.endsWith('.db') && !f.endsWith('.db-wal') && !f.endsWith('.db-shm')) continue;
      try {
        const st = statSync(join(paths.cliArchiveDir, f));
        if (st.isFile()) {
          cliArchivedCount++;
          cliArchivedMb += st.size;
        }
      } catch {}
    }
  }

  return {
    brainArchives: archives,
    cliArchive: {
      count: cliArchivedCount,
      sizeMb: Number((cliArchivedMb / (1024 * 1024)).toFixed(1)),
      path: paths.cliArchiveDir
    }
  };
}

export async function restoreBrainArchive(paths, archiveId) {
  const list = listArchives(paths).brainArchives;
  const target = list.find(a => a.id === archiveId || a.name === archiveId);
  if (!target || !target.conversationId || !VALID_ID_RE.test(target.conversationId)) {
    return { ok: false, error: 'Archive not found or invalid conversation ID' };
  }
  const safeArchiveRoot = resolve(paths.archiveDir);
  const resolvedTar = resolve(target.path);
  if (!resolvedTar.startsWith(`${safeArchiveRoot}/`)) {
    return { ok: false, error: 'Archive path outside allowed archive root' };
  }
  const destDir = join(paths.brainDir, target.conversationId);
  mkdirSync(destDir, { recursive: true });
  // Validate archive entries contain no path traversal before extracting
  const { stdout } = await execFileAsync('tar', ['-tzf', resolvedTar], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
  const members = stdout.split(/\r?\n/).filter(Boolean);
  for (const m of members) {
    if (m.startsWith('/') || m.split('/').includes('..')) {
      return { ok: false, error: `Unsafe archive entry rejected: ${m}` };
    }
  }
  await execFileAsync('tar', ['-xzf', resolvedTar, '-C', destDir], { timeout: 60000 });
  return { ok: true, restoredCount: members.length, conversationId: target.conversationId, destDir };
}

export async function cleanOrphanSidecars(rawProcs = [], cfg = {}, killFn = process.kill) {
  const minAge = Number(cfg?.orphan_min_age_sec || 300);
  const cleaned = [];

  for (const p of rawProcs) {
    if (p.ppid !== 1 || p.age_sec < minAge) continue;
    const args = String(p.args || '');
    if (!ORPHAN_PATTERNS.some(pat => args.includes(pat))) continue;
    if (args.includes('Contents/MacOS/Antigravity') || args.includes('bin/language_server')) continue;

    try {
      killFn(p.pid, 'SIGTERM');
      await sleep(1200);
      try {
        killFn(p.pid, 0);
        killFn(p.pid, 'SIGKILL');
      } catch {}
      cleaned.push({ pid: p.pid, rss_mb: p.rss_mb, args: args.slice(0, 120) });
    } catch {}
  }
  return cleaned;
}

export function cleanOldSpills(paths, cfg, nowMs = Date.now()) {
  if (!paths.spillsDir || !existsSync(paths.spillsDir)) return 0;
  const maxAgeMs = Number(cfg?.spills_max_age_hours || 24) * 3600 * 1000;
  let removed = 0;
  try {
    for (const name of readdirSync(paths.spillsDir)) {
      const full = join(paths.spillsDir, name);
      try {
        const st = statSync(full);
        if (st.isFile() && (nowMs - st.mtimeMs) > maxAgeMs) {
          unlinkSync(full);
          removed++;
        }
      } catch {}
    }
  } catch {}
  return removed;
}

/**
 * 仅允许安全重启由当前 language_server 管理的第三方非自身 Sidecar 进程。
 * 发送 SIGTERM 优雅退出，由 language_server 按 restart_policy 自动拉起全新实例。
 * 严禁触碰 language_server、Antigravity 主进程、Renderer 或活跃任务子进程。
 */
export function restartSidecarProcess({ pid, rawProcs = [], currentPid = process.pid, killFn = process.kill } = {}) {
  const targetPid = Number(pid);
  if (!Number.isInteger(targetPid) || targetPid <= 1) {
    return { ok: false, error: '无效的 PID' };
  }
  if (targetPid === currentPid) {
    return { ok: false, error: '不允许重启 Memory Guard 自身进程' };
  }
  const lsProc = rawProcs.find(p => String(p.args || '').includes('Antigravity.app/Contents/Resources/bin/language_server --standalone'));
  if (!lsProc) {
    return { ok: false, error: '未检测到运行中的 language_server' };
  }
  const target = rawProcs.find(p => p.pid === targetPid);
  if (!target) {
    return { ok: false, error: `进程 PID ${targetPid} 不存在` };
  }
  if (target.ppid !== lsProc.pid || !String(target.args || '').includes('sidecar_sdk/register_loader.js')) {
    return { ok: false, error: '安全拦截：目标不是受 language_server 托管的第三方 Sidecar 进程' };
  }
  try {
    killFn(targetPid, 'SIGTERM');
    return { ok: true, pid: targetPid, message: `已向 Sidecar (PID ${targetPid}) 发送 SIGTERM 优雅重启，language_server 将自动拉起新实例（不影响任何活跃会话）` };
  } catch (err) {
    return { ok: false, error: err?.message || '发送 SIGTERM 失败' };
  }
}

/**
 * 仅允许用户主动二次确认后，安全终止由当前 language_server 派生的会话子任务进程。
 * 严格拦截：Antigravity 主进程、language_server、Renderer/GPU Helper、自身进程、Sidecar、MCP 以及非 Antigravity 进程树的外部进程。
 */
export function terminateSessionTaskProcess({ pid, rawProcs = [], currentPid = process.pid, killFn = process.kill } = {}) {
  const targetPid = Number(pid);
  if (!Number.isInteger(targetPid) || targetPid <= 1) {
    return { ok: false, error: '无效的进程号' };
  }
  if (targetPid === currentPid) {
    return { ok: false, error: '安全拦截：不允许终止 Memory Guard 自身进程' };
  }
  const byPid = new Map(rawProcs.map(p => [p.pid, p]));
  const lsProc = rawProcs.find(p => String(p.args || '').includes('Antigravity.app/Contents/Resources/bin/language_server --standalone'));
  if (!lsProc) {
    return { ok: false, error: '未检测到运行中的核心引擎进程' };
  }
  if (targetPid === lsProc.pid) {
    return { ok: false, error: '安全拦截：不允许终止核心引擎进程' };
  }
  const target = byPid.get(targetPid);
  if (!target) {
    return { ok: false, error: '目标任务进程已退出或不存在' };
  }
  const args = String(target.args || '');
  if (
    args.includes('Antigravity.app/Contents/')
    || args.includes('Antigravity Helper')
    || args.includes('sidecar_sdk/register_loader.js')
    || args.includes('agy-fast/dist/mcp-server.mjs')
    || args.includes('external-agent-mcp.mjs')
    || args.includes('magpie mcp artifacts')
  ) {
    return { ok: false, error: '安全拦截：目标为核心程序、插件服务或 MCP，不可作为会话任务终止' };
  }

  // 沿 ppid 向上核实目标确实由当前 language_server 派生，且不属于 Memory Guard 自身子树
  let cur = target.ppid;
  let underLs = false;
  for (let depth = 0; depth < 24 && cur > 1; depth++) {
    if (cur === currentPid) {
      return { ok: false, error: '安全拦截：目标属于 Memory Guard 内部诊断子进程' };
    }
    if (cur === lsProc.pid) {
      underLs = true;
      break;
    }
    const parent = byPid.get(cur);
    if (!parent) break;
    const pArgs = String(parent.args || '');
    if (pArgs.includes('sidecar_sdk/register_loader.js')) {
      return { ok: false, error: '安全拦截：目标属于后台插件内部进程，请从插件列表安全重启' };
    }
    cur = parent.ppid;
  }
  if (!underLs) {
    return { ok: false, error: '安全拦截：目标不属于当前 Antigravity 会话派生的子任务进程' };
  }

  try {
    killFn(targetPid, 'SIGTERM');
    return { ok: true, pid: targetPid, message: `已温和停止会话任务进程（PID ${targetPid}）` };
  } catch (err) {
    return { ok: false, error: err?.message || '停止任务失败' };
  }
}
