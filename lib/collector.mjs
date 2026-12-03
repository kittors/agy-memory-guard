import { execFile } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { humanizeSidecarName } from './ui-foundation.mjs';

const execFileAsync = promisify(execFile);

export function parseSizeMb(token) {
  if (!token) return 0;
  const s = String(token).trim().replace(/[+-]+$/, '');
  const m = s.match(/^([0-9]+(?:\.[0-9]+)?)([BKMGTP])?$/i);
  if (!m) return 0;
  const val = Number(m[1]);
  const unit = (m[2] || 'B').toUpperCase();
  const factors = { B: 1 / (1024 * 1024), K: 1 / 1024, M: 1, G: 1024, T: 1024 * 1024 };
  return Number((val * (factors[unit] || 0)).toFixed(1));
}

export function parseEtimeSec(etime) {
  const raw = String(etime || '').trim();
  if (!raw) return 0;
  let days = 0;
  let rest = raw;
  if (raw.includes('-')) {
    const [dPart, rPart] = raw.split('-', 2);
    days = Number.parseInt(dPart, 10) || 0;
    rest = rPart;
  }
  const parts = rest.split(':').map(x => Number.parseInt(x, 10)).filter(Number.isFinite);
  if (parts.length === 3) return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return days * 86400 + parts[0] * 60 + parts[1];
  if (parts.length === 1) return days * 86400 + parts[0];
  return 0;
}

export function parseSwapUsageOutput(text) {
  const out = String(text || '');
  const res = { total_mb: 0, used_mb: 0, free_mb: 0 };
  for (const key of ['total', 'used', 'free']) {
    const m = out.match(new RegExp(`${key}\\s*=\\s*([0-9.]+)([KMG]?)`, 'i'));
    if (m) res[`${key}_mb`] = parseSizeMb(`${m[1]}${m[2] || 'M'}`);
  }
  return res;
}

export function parseTopMemOutput(text) {
  const map = new Map();
  let started = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line.startsWith('PID')) {
      started = true;
      continue;
    }
    if (!started) continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 3 && /^\d+$/.test(parts[0])) {
      map.set(Number(parts[0]), {
        mem_mb: parseSizeMb(parts[1]),
        cmprs_mb: parseSizeMb(parts[2])
      });
    }
  }
  return map;
}

export function parsePsOutput(text) {
  const procs = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+([\s\S]+)$/);
    if (!m) continue;
    procs.push({
      pid: Number(m[1]),
      ppid: Number(m[2]),
      rss_mb: Number((Number(m[3]) / 1024).toFixed(1)),
      etime: m[4],
      age_sec: parseEtimeSec(m[4]),
      args: m[5]
    });
  }
  return procs;
}

export function parseLsLsofOutput(text) {
  const lines = String(text || '').split(/\r?\n/).slice(1).filter(Boolean);
  let closedSockets = 0;
  let brainFds = 0;
  let convDbFds = 0;
  let cliConvFds = 0;
  const dbCounts = new Map();

  for (const ln of lines) {
    if (ln.includes('(CLOSED)')) closedSockets++;
    if (ln.includes('/.gemini/antigravity/brain/')) {
      brainFds++;
    } else if (ln.includes('/.gemini/antigravity/conversations/')) {
      convDbFds++;
      const idx = ln.indexOf('/.gemini/antigravity/conversations/');
      if (idx >= 0) {
        const path = ln.slice(idx).trim();
        if (path.includes('.db')) {
          const name = basename(path);
          dbCounts.set(name, (dbCounts.get(name) || 0) + 1);
        }
      }
    } else if (ln.includes('/.gemini/antigravity-cli/conversations')) {
      cliConvFds++;
    }
  }

  let maxDupDb = 0;
  let maxDupDbName = '';
  for (const [name, count] of dbCounts.entries()) {
    if (count > maxDupDb) {
      maxDupDb = count;
      maxDupDbName = name;
    }
  }

  return {
    total_fds: lines.length,
    closed_sockets: closedSockets,
    brain_fds: brainFds,
    conv_db_fds: convDbFds,
    cli_conv_fds: cliConvFds,
    max_dup_db: maxDupDb,
    max_dup_db_name: maxDupDbName
  };
}

export function countRecentListConvRpmFromTail(tailText, nowDate = new Date()) {
  const year = nowDate.getFullYear();
  const nowMs = nowDate.getTime();
  const cutoffMs = nowMs - 60_000;
  const re = /[IWEF](\d{2})(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\.\d+.*ListConversations/;
  let count = 0;
  for (const line of String(tailText || '').split(/\r?\n/)) {
    if (!line.includes('ListConversations')) continue;
    const m = line.match(re);
    if (!m) continue;
    const dt = new Date(year, Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
    const ms = dt.getTime();
    if (ms >= cutoffMs && ms <= nowMs + 5000) count++;
  }
  return count;
}

export function computeGrowthSlopeMbPerHour(history = []) {
  const points = (Array.isArray(history) ? history : [])
    .map(item => ({
      ts: Number(item?.ts) || 0,
      pid: item?.language_server?.pid || 0,
      mem: Number(item?.language_server?.mem_mb)
    }))
    .filter(p => p.ts > 0 && p.pid > 0 && Number.isFinite(p.mem));

  if (points.length < 2) return null;
  const latestPid = points[points.length - 1].pid;
  const samePid = points.filter(p => p.pid === latestPid);
  if (samePid.length < 2) return null;

  const first = samePid[0];
  const last = samePid[samePid.length - 1];
  const dtHours = (last.ts - first.ts) / 3600;
  if (dtHours < 0.08) return null; // need >= ~5 minutes span for reliable slope
  return Number(((last.mem - first.mem) / dtHours).toFixed(1));
}

async function execSafe(cmd, args, timeout = 8000) {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 });
    return stdout || '';
  } catch {
    return '';
  }
}

async function getProcCwd(pid) {
  const out = await execSafe('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], 4000);
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('n')) return line.slice(1);
  }
  return '';
}

function readTailUtf8(filePath, maxBytes = 262144) {
  if (!filePath || !existsSync(filePath)) return '';
  let fd;
  try {
    const st = statSync(filePath);
    if (st.size <= 0) return '';
    const readLen = Math.min(st.size, maxBytes);
    const start = st.size - readLen;
    fd = openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(readLen);
    let offset = 0;
    while (offset < readLen) {
      const n = readSync(fd, buf, offset, readLen - offset, start + offset);
      if (n <= 0) break;
      offset += n;
    }
    return buf.subarray(0, offset).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

export function listActiveConversations(brainDir, windowSec = 900, nowMs = Date.now()) {
  if (!brainDir || !existsSync(brainDir)) return [];
  const active = [];
  let entries = [];
  try {
    entries = readdirSync(brainDir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const tp = join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
    try {
      const st = statSync(tp);
      if (nowMs - st.mtimeMs <= windowSec * 1000) {
        active.push({ id: entry.name, updatedAtMs: st.mtimeMs });
      }
    } catch {}
  }
  active.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return active;
}

export function readRecentMetrics(metricsPath, limit = 60) {
  if (!metricsPath || !existsSync(metricsPath)) return [];
  try {
    const raw = readTailUtf8(metricsPath, 512 * 1024);
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const parsed = [];
    for (const ln of lines.slice(-limit)) {
      try {
        const obj = JSON.parse(ln);
        if (obj && typeof obj === 'object' && obj.ts) parsed.push(obj);
      } catch {}
    }
    return parsed;
  } catch {
    return [];
  }
}

export function evaluateHealth(snap, cfg) {
  const warnings = [];
  const criticals = [];
  const ls = snap.language_server;

  if (ls) {
    if (ls.mem_mb >= cfg.ls_mem_crit_mb) {
      criticals.push(`核心引擎内存过高：${Math.round(ls.mem_mb)} MB（高危线 ${cfg.ls_mem_crit_mb} MB）`);
    } else if (ls.mem_mb >= cfg.ls_mem_warn_mb) {
      warnings.push(`核心引擎内存偏高：${Math.round(ls.mem_mb)} MB（预警线 ${cfg.ls_mem_warn_mb} MB）`);
    }
    if (ls.total_fds >= cfg.ls_fds_crit) {
      criticals.push(`打开文件数过高：${ls.total_fds}（接近系统上限 10,240）`);
    } else if (ls.total_fds >= cfg.ls_fds_warn) {
      warnings.push(`打开文件数偏高：${ls.total_fds}`);
    }
    if (ls.closed_sockets >= cfg.ls_closed_sockets_crit) {
      criticals.push(`存在 ${ls.closed_sockets} 个滞留连接未释放`);
    } else if (ls.closed_sockets >= cfg.ls_closed_sockets_warn) {
      warnings.push(`存在 ${ls.closed_sockets} 个滞留连接`);
    }
    if (ls.max_dup_db >= cfg.ls_dup_db_warn) {
      warnings.push(`会话记录库重复打开异常（×${ls.max_dup_db}）`);
    }
  }

  if (snap.rpc_listconv_rpm >= cfg.rpc_listconv_per_min_warn) {
    warnings.push(`后台会话列表刷新过于频繁：${snap.rpc_listconv_rpm} 次/分`);
  }
  if ((snap.renderers?.max_mb || 0) >= cfg.renderer_mem_warn_mb) {
    warnings.push(`单个界面窗口内存偏高：${Math.round(snap.renderers.max_mb)} MB`);
  }
  for (const s of snap.sidecars || []) {
    if (s.mem_mb >= cfg.sidecar_mem_warn_mb) {
      warnings.push(`插件服务内存偏高：${humanizeSidecarName(s.name)}（${Math.round(s.mem_mb)} MB）`);
    }
  }
  if ((snap.swap?.used_mb || 0) >= cfg.swap_used_warn_mb) {
    warnings.push(`系统虚拟内存占用偏高：${Math.round(snap.swap.used_mb)} MB`);
  }
  const taskTotal = Number(snap.session_tasks?.total_mb || 0);
  const topTask = snap.session_tasks?.items?.[0];
  const fmtTaskMb = mb => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`);
  const taskWarnMb = Number(cfg.task_mem_warn_mb || 2500);
  const taskCritMb = Number(cfg.task_mem_crit_mb || 6000);
  if (taskTotal >= taskCritMb) {
    const lead = topTask ? `${topTask.name}（${fmtTaskMb(topTask.mem_mb)}）` : `共 ${fmtTaskMb(taskTotal)}`;
    criticals.push(`会话派生任务内存过高：${lead}，任务组共占 ${fmtTaskMb(taskTotal)}`);
  } else if (taskTotal >= taskWarnMb) {
    const lead = topTask ? `${topTask.name}（${fmtTaskMb(topTask.mem_mb)}）` : `共 ${fmtTaskMb(taskTotal)}`;
    warnings.push(`会话派生任务内存偏高：${lead}，任务组共占 ${fmtTaskMb(taskTotal)}`);
  }
  if (snap.hooks_health && !snap.hooks_health.ok) {
    warnings.push(snap.hooks_health.issue);
  }

  const status = criticals.length > 0 ? 'CRITICAL' : (warnings.length > 0 ? 'WARN' : 'HEALTHY');
  return { status, warnings, criticals };
}

function extractProjectHint(args) {
  const m = /\/([^/\s]+)\/node_modules\b/i.exec(args);
  if (m && m[1] && !/^\.|@/.test(m[1])) return m[1];
  return '';
}

export function classifySessionTask(args = '') {
  const s = String(args || '').trim();
  const lower = s.toLowerCase();
  if (/mlx[-_]?audio|mlx[-_]?lm|mlx[-_]?vlm|\bmlx\b|whisper|kokoro|qwen.*tts|fish[-_]?speech/i.test(s)) {
    return { name: '本地 AI 模型推理 (MLX)', category: '本地模型', icon: 'cpu' };
  }
  if (/\b(ollama|llama-server|vllm|torch|transformers|diffusers)\b/i.test(s)) {
    return { name: '本地 AI 模型推理', category: '本地模型', icon: 'cpu' };
  }
  if (/\bvite\b|@vitejs|next\s+dev|nuxt|webpack-dev-server|astro\s+dev/i.test(s)) {
    const proj = extractProjectHint(s);
    return { name: proj ? `前端开发服务（${proj}）` : '前端开发服务', category: '开发服务', icon: 'compass' };
  }
  if (/(?:golang\.org\/toolchain|\/go\/pkg\/tool)\/.*\/(?:compile|link)\b|\bgo\s+(?:test|build|run)\b/i.test(s)) {
    return { name: 'Go 编译与测试', category: '编译测试', icon: 'layers' };
  }
  if (/\b(cargo|rustc|tsc|esbuild|swc|clang|gcc|swiftc|xcodebuild|gradle|mvn)\b/i.test(s)) {
    const tool = /\b(cargo|rustc|tsc|esbuild|swc|clang|gcc|swiftc|xcodebuild|gradle|mvn)\b/i.exec(s)?.[1] || '编译器';
    return { name: `代码编译（${tool}）`, category: '编译测试', icon: 'layers' };
  }
  if (/\b(ffmpeg|ffprobe|sox)\b/i.test(s)) {
    return { name: '音视频处理 (ffmpeg)', category: '媒体处理', icon: 'activity' };
  }
  if (/\b(playwright|chromium|chrome-headless|puppeteer)\b/i.test(s)) {
    return { name: '自动化浏览器任务', category: '浏览器任务', icon: 'compass' };
  }
  if (/\bpython\d*(?:\.\d+)?\b|\buv\s+run\b/i.test(s)) {
    const script = /([^/\s]+\.py)\b/i.exec(s)?.[1];
    return { name: script ? `Python 任务（${script}）` : 'Python 后台任务', category: 'Python 任务', icon: 'activity' };
  }
  if (/\b(node|bun|deno|pnpm|npm|yarn)\b/i.test(s)) {
    const proj = extractProjectHint(s);
    const script = /([^/\s]+\.(?:mjs|cjs|js|ts))\b/i.exec(s)?.[1];
    const hint = proj || script;
    return { name: hint ? `Node 任务（${hint}）` : 'Node 后台任务', category: 'Node 任务', icon: 'activity' };
  }
  const firstBin = basename((s.split(/\s+/)[0] || '').replace(/^[(-]+|[)]+$/g, ''));
  if (!firstBin || /^(?:sh|zsh|bash|fish)$/.test(lower)) {
    return { name: '终端命令任务', category: '终端任务', icon: 'activity' };
  }
  return { name: `后台任务（${firstBin.slice(0, 24)}）`, category: '会话任务', icon: 'activity' };
}

export function extractSessionTasks(procs = [], {
  lsPid = null,
  agMainPid = null,
  knownPids = new Set(),
  selfPid = process.pid,
  minDisplayMb = 15
} = {}) {
  const byPid = new Map();
  const childrenMap = new Map();
  for (const p of procs) {
    byPid.set(p.pid, p);
    if (!childrenMap.has(p.ppid)) childrenMap.set(p.ppid, []);
    childrenMap.get(p.ppid).push(p);
  }

  // 排除当前 Memory Guard 自身及其临时采集子进程（如 ps / top / lsof / sysctl）
  const selfSubtree = new Set();
  if (selfPid) {
    const q = [selfPid];
    while (q.length > 0) {
      const id = q.shift();
      if (selfSubtree.has(id)) continue;
      selfSubtree.add(id);
      for (const ch of childrenMap.get(id) || []) q.push(ch.pid);
    }
  }

  const visited = new Set();
  const rawTasks = [];
  const extraHelpers = [];
  const roots = [lsPid, agMainPid].filter(id => Number.isInteger(id) && id > 1);
  const queue = [];

  for (const rootId of roots) {
    visited.add(rootId);
    for (const ch of childrenMap.get(rootId) || []) {
      queue.push({ proc: ch, underLs: rootId === lsPid });
    }
  }

  while (queue.length > 0) {
    const { proc, underLs } = queue.shift();
    if (!proc || visited.has(proc.pid) || selfSubtree.has(proc.pid)) continue;
    visited.add(proc.pid);

    const args = String(proc.args || '');
    const isKnown = knownPids.has(proc.pid);
    const isAntigravityHelper = args.includes('Antigravity Helper') || args.includes('Antigravity.app/Contents/');
    const isMcpOrSidecar = args.includes('sidecar_sdk/register_loader.js')
      || args.includes('agy-fast/dist/mcp-server.mjs')
      || args.includes('external-agent-mcp.mjs')
      || args.includes('magpie mcp artifacts');

    if (isKnown || isMcpOrSidecar) {
      // 不把已知 Sidecar / MCP 的内部辅助子进程算成用户会话任务，但主程序/核心引擎的子节点已在 roots 中展开
      continue;
    }

    if (isAntigravityHelper) {
      extraHelpers.push(proc);
    } else {
      rawTasks.push({ proc, underLs });
    }

    for (const ch of childrenMap.get(proc.pid) || []) {
      queue.push({ proc: ch, underLs: underLs || proc.pid === lsPid });
    }
  }

  const totalMb = Number(rawTasks.reduce((sum, x) => sum + Number(x.proc.mem_mb || 0), 0).toFixed(1));
  const extraHelperMb = Number(extraHelpers.reduce((sum, p) => sum + Number(p.mem_mb || 0), 0).toFixed(1));
  const items = rawTasks
    .filter(x => Number(x.proc.mem_mb || 0) >= minDisplayMb)
    .map(({ proc, underLs }) => {
      const meta = classifySessionTask(proc.args);
      return {
        pid: proc.pid,
        ppid: proc.ppid,
        name: meta.name,
        category: meta.category,
        icon: meta.icon,
        mem_mb: proc.mem_mb,
        cmprs_mb: proc.cmprs_mb || 0,
        rss_mb: proc.rss_mb || 0,
        etime: proc.etime,
        age_sec: proc.age_sec || 0,
        stoppable: Boolean(underLs)
      };
    })
    .sort((a, b) => b.mem_mb - a.mem_mb);

  const maxMb = Number(items.reduce((m, it) => Math.max(m, Number(it.mem_mb || 0)), 0).toFixed(1));
  return {
    total_count: rawTasks.length,
    count: items.length,
    total_mb: totalMb,
    max_mb: maxMb,
    items: items.slice(0, 20),
    extra_helper_mb: extraHelperMb
  };
}

function classifySidecarName(cwd, pid) {
  if (!cwd) return `sidecar-${pid}`;
  if (cwd.includes('agy-memory-guard')) return 'agy-memory-guard';
  if (cwd.includes('agy-session-spotlight')) return 'agy-session-spotlight';
  if (cwd.includes('agy-powertools')) return 'agy-powertools/inspector';
  if (cwd.includes('swarm_board')) return 'swarm/swarm_board';
  return basename(cwd) || `sidecar-${pid}`;
}

export async function collectSystemSnapshot({ paths, cfg, inspectHooksHealth, inspectLauncherGuard, currentPid = process.pid } = {}) {
  const [psOut, topOut, swapOut] = await Promise.all([
    execSafe('ps', ['-axo', 'pid=,ppid=,rss=,etime=,args='], 8000),
    execSafe('top', ['-l', '1', '-stats', 'pid,mem,cmprs'], 10000),
    execSafe('sysctl', ['-n', 'vm.swapusage'], 5000)
  ]);

  const procs = parsePsOutput(psOut);
  const topMap = parseTopMemOutput(topOut);
  const swap = parseSwapUsageOutput(swapOut);

  let lsProc = null;
  let agMain = null;
  const renderers = [];
  const gpuProcs = [];
  const rawSidecars = [];
  const mcps = [];

  for (const p of procs) {
    const t = topMap.get(p.pid);
    p.mem_mb = t ? t.mem_mb : p.rss_mb;
    p.cmprs_mb = t ? t.cmprs_mb : 0;

    if (p.args.includes('Antigravity.app/Contents/Resources/bin/language_server --standalone')) {
      lsProc = p;
    } else if (p.args.includes('Antigravity.app/Contents/MacOS/Antigravity') && p.ppid === 1) {
      agMain = p;
    } else if (p.args.includes('Antigravity Helper (Renderer)')) {
      renderers.push(p);
    } else if (p.args.includes('Antigravity Helper') && p.args.includes('--type=gpu-process')) {
      gpuProcs.push(p);
    } else if (p.args.includes('sidecar_sdk/register_loader.js')) {
      rawSidecars.push(p);
    } else if (
      p.args.includes('agy-fast/dist/mcp-server.mjs')
      || p.args.includes('external-agent-mcp.mjs')
      || p.args.includes('magpie mcp artifacts')
    ) {
      mcps.push({
        pid: p.pid,
        ppid: p.ppid,
        mem_mb: p.mem_mb,
        rss_mb: p.rss_mb,
        etime: p.etime,
        cmd: p.args.slice(0, 90)
      });
    }
  }

  const sidecars = await Promise.all(
    rawSidecars.map(async p => {
      const cwd = await getProcCwd(p.pid);
      const name = classifySidecarName(cwd, p.pid);
      const isSelf = p.pid === currentPid || name === 'agy-memory-guard';
      const isOrphan = p.ppid === 1;
      const restartable = !isSelf && !isOrphan && lsProc !== null && p.ppid === lsProc.pid;
      return {
        pid: p.pid,
        ppid: p.ppid,
        name,
        cwd,
        mem_mb: p.mem_mb,
        rss_mb: p.rss_mb,
        cmprs_mb: p.cmprs_mb,
        etime: p.etime,
        age_sec: p.age_sec,
        isSelf,
        isOrphan,
        restartable
      };
    })
  );
  sidecars.sort((a, b) => b.mem_mb - a.mem_mb);

  let lsFds = { total_fds: 0, closed_sockets: 0, brain_fds: 0, conv_db_fds: 0, cli_conv_fds: 0, max_dup_db: 0, max_dup_db_name: '' };
  let lsHasGomemlimit = false;
  let lsGomemlimitVal = '';

  if (lsProc) {
    const [lsofOut, envOut] = await Promise.all([
      execSafe('lsof', ['-nP', '-p', String(lsProc.pid)], 12000),
      execSafe('ps', ['eww', '-p', String(lsProc.pid)], 4000)
    ]);
    lsFds = parseLsLsofOutput(lsofOut);
    const gm = envOut.match(/\bGOMEMLIMIT=([^\s]+)/);
    if (gm) {
      lsHasGomemlimit = true;
      lsGomemlimitVal = gm[1];
    }
  }

  const rpcRpm = countRecentListConvRpmFromTail(readTailUtf8(paths.lsLogPath, 262144));
  const activeConvs = listActiveConversations(paths.brainDir, 900);
  const hooksHealth = typeof inspectHooksHealth === 'function' ? inspectHooksHealth() : { ok: true, issue: '' };
  const launcherGuard = typeof inspectLauncherGuard === 'function' ? inspectLauncherGuard() : { present: false, status: 'unknown' };

  const knownPids = new Set([
    ...(lsProc ? [lsProc.pid] : []),
    ...(agMain ? [agMain.pid] : []),
    ...renderers.map(p => p.pid),
    ...gpuProcs.map(p => p.pid),
    ...rawSidecars.map(p => p.pid),
    ...mcps.map(p => p.pid)
  ]);
  const sessionTasks = extractSessionTasks(procs, {
    lsPid: lsProc?.pid || null,
    agMainPid: agMain?.pid || null,
    knownPids,
    selfPid: currentPid
  });

  const rendererTotalMb = Number(renderers.reduce((sum, r) => sum + r.mem_mb, 0).toFixed(1));
  const rendererMaxMb = Number(renderers.reduce((max, r) => Math.max(max, r.mem_mb), 0).toFixed(1));
  const gpuTotalMb = Number(gpuProcs.reduce((sum, g) => sum + g.mem_mb, 0).toFixed(1));
  const sidecarTotalMb = Number(sidecars.reduce((sum, s) => sum + s.mem_mb, 0).toFixed(1));
  const mcpTotalMb = Number(mcps.reduce((sum, m) => sum + m.mem_mb, 0).toFixed(1));
  const agMainWithHelpersMb = Number(((agMain ? agMain.mem_mb : 0) + (sessionTasks.extra_helper_mb || 0)).toFixed(1));
  const agCoreMb = Number((
    (lsProc ? lsProc.mem_mb : 0)
    + agMainWithHelpersMb
    + rendererTotalMb
    + gpuTotalMb
    + sidecarTotalMb
    + mcpTotalMb
  ).toFixed(1));
  const agTotalMb = Number((agCoreMb + sessionTasks.total_mb).toFixed(1));

  const baseSnap = {
    timestamp: new Date().toISOString(),
    ts: Math.floor(Date.now() / 1000),
    ag_total_mb: agTotalMb,
    ag_core_mb: agCoreMb,
    swap,
    language_server: lsProc ? {
      pid: lsProc.pid,
      etime: lsProc.etime,
      age_sec: lsProc.age_sec,
      mem_mb: lsProc.mem_mb,
      cmprs_mb: lsProc.cmprs_mb,
      rss_mb: lsProc.rss_mb,
      has_gomemlimit: lsHasGomemlimit,
      gomemlimit_value: lsGomemlimitVal,
      ...lsFds
    } : null,
    ag_main_mb: agMainWithHelpersMb,
    gpu_mb: gpuTotalMb,
    renderers: { count: renderers.length, total_mb: rendererTotalMb, max_mb: rendererMaxMb },
    sidecars,
    mcps,
    session_tasks: {
      count: sessionTasks.count,
      total_count: sessionTasks.total_count,
      total_mb: sessionTasks.total_mb,
      max_mb: sessionTasks.max_mb,
      items: sessionTasks.items
    },
    rpc_listconv_rpm: rpcRpm,
    active_conversations_15m: activeConvs.length,
    active_conversation_ids: activeConvs.slice(0, 10).map(c => c.id),
    hooks_health: hooksHealth,
    launcher_guard: launcherGuard
  };

  const health = evaluateHealth(baseSnap, cfg);
  return {
    ...baseSnap,
    ...health,
    _rawProcs: procs
  };
}
