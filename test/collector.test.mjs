import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifySessionTask,
  computeGrowthSlopeMbPerHour,
  countRecentListConvRpmFromTail,
  evaluateHealth,
  extractSessionTasks,
  parseEtimeSec,
  parseLsLsofOutput,
  parsePsOutput,
  parseSizeMb,
  parseSwapUsageOutput,
  parseTopMemOutput
} from '../lib/collector.mjs';
import { DEFAULT_CONFIG } from '../lib/config.mjs';

test('parseSizeMb and parseEtimeSec parse macOS top/ps units accurately', () => {
  assert.equal(parseSizeMb('10G'), 10240);
  assert.equal(parseSizeMb('796M'), 796);
  assert.equal(parseSizeMb('512K'), 0.5);
  assert.equal(parseSizeMb('0B'), 0);
  assert.equal(parseEtimeSec('05:13'), 313);
  assert.equal(parseEtimeSec('02:45:09'), 9909);
  assert.equal(parseEtimeSec('1-01:00:05'), 90005);
});

test('parseSwapUsageOutput, parseTopMemOutput, and parsePsOutput parse real macOS formats', () => {
  const swap = parseSwapUsageOutput('total = 9216.00M  used = 8603.44M  free = 612.56M  (encrypted)');
  assert.equal(swap.total_mb, 9216);
  assert.equal(swap.used_mb, 8603.4);

  const topMap = parseTopMemOutput([
    'Processes: 500 total',
    'PID   MEM   CMPRS',
    '51264 10G   8881M',
    '86820 790M  139M'
  ].join('\n'));
  assert.equal(topMap.get(51264).mem_mb, 10240);
  assert.equal(topMap.get(51264).cmprs_mb, 8881);
  assert.equal(topMap.get(86820).mem_mb, 790);

  const procs = parsePsOutput(' 86820 86637 1048576 03:49 /Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone\n');
  assert.equal(procs.length, 1);
  assert.equal(procs[0].pid, 86820);
  assert.equal(procs[0].rss_mb, 1024);
  assert.equal(procs[0].age_sec, 229);
});

test('parseLsLsofOutput detects CLOSED sockets, brain/cli FDs, and duplicate DB handles', () => {
  const sample = [
    'COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME',
    'language_ 1 u 10u IPv4 0x1 0t0 TCP 127.0.0.1:58672->127.0.0.1:61400 (CLOSED)',
    'language_ 1 u 11u IPv4 0x2 0t0 TCP 127.0.0.1:58672->127.0.0.1:61401 (CLOSED)',
    'language_ 1 u 12r REG 1,1 10 1 /Users/x/.gemini/antigravity/brain/abc/shot.png',
    'language_ 1 u 13u REG 1,1 10 2 /Users/x/.gemini/antigravity/conversations/c1.db',
    'language_ 1 u 14u REG 1,1 10 2 /Users/x/.gemini/antigravity/conversations/c1.db',
    'language_ 1 u 15u REG 1,1 10 2 /Users/x/.gemini/antigravity/conversations/c1.db',
    'language_ 1 u 16r REG 1,1 10 3 /Users/x/.gemini/antigravity-cli/conversations/old.db'
  ].join('\n');
  const fds = parseLsLsofOutput(sample);
  assert.equal(fds.total_fds, 7);
  assert.equal(fds.closed_sockets, 2);
  assert.equal(fds.brain_fds, 1);
  assert.equal(fds.conv_db_fds, 3);
  assert.equal(fds.cli_conv_fds, 1);
  assert.equal(fds.max_dup_db, 3);
  assert.equal(fds.max_dup_db_name, 'c1.db');
});

test('countRecentListConvRpmFromTail and computeGrowthSlopeMbPerHour calculate rates accurately', () => {
  const now = new Date(2026, 11, 3, 9, 30, 0);
  const log = [
    'I1203 09:28:10.000001 1 csrf_interceptor.go:551] procedure="/jetski.product.v1.ConversationService/ListConversations"',
    'I1203 09:29:15.000001 1 csrf_interceptor.go:551] procedure="/jetski.product.v1.ConversationService/ListConversations"',
    'I1203 09:29:55.000001 1 csrf_interceptor.go:551] procedure="/jetski.product.v1.ConversationService/ListConversations"'
  ].join('\n');
  assert.equal(countRecentListConvRpmFromTail(log, now), 2);

  const history = [
    { ts: 1000, language_server: { pid: 100, mem_mb: 500 } },
    { ts: 2800, language_server: { pid: 100, mem_mb: 800 } }
  ];
  assert.equal(computeGrowthSlopeMbPerHour(history), 600);
});

test('evaluateHealth classifies HEALTHY, WARN, and CRITICAL properly', () => {
  const healthy = evaluateHealth({
    language_server: { mem_mb: 600, total_fds: 450, closed_sockets: 0, max_dup_db: 2 },
    rpc_listconv_rpm: 8,
    renderers: { max_mb: 700 },
    sidecars: [{ name: 'spotlight', pid: 10, mem_mb: 80 }],
    swap: { used_mb: 1500 },
    hooks_health: { ok: true, issue: '' }
  }, DEFAULT_CONFIG);
  assert.equal(healthy.status, 'HEALTHY');

  const crit = evaluateHealth({
    language_server: { mem_mb: 5000, total_fds: 5000, closed_sockets: 150, max_dup_db: 20 },
    rpc_listconv_rpm: 45,
    renderers: { max_mb: 2500 },
    sidecars: [{ name: 'bad', pid: 11, mem_mb: 600 }],
    swap: { used_mb: 7000 },
    hooks_health: { ok: false, issue: 'bad hook' }
  }, DEFAULT_CONFIG);
  assert.equal(crit.status, 'CRITICAL');
  assert.ok(crit.criticals.length >= 3);
  assert.ok(crit.warnings.length >= 4);

  const taskCrit = evaluateHealth({
    language_server: { mem_mb: 1200, total_fds: 900, closed_sockets: 0, max_dup_db: 2 },
    rpc_listconv_rpm: 4,
    renderers: { max_mb: 1200 },
    sidecars: [],
    session_tasks: { total_mb: 11264, count: 2, items: [{ name: '本地 AI 模型推理 (MLX)', mem_mb: 10800 }] },
    swap: { used_mb: 2000 },
    hooks_health: { ok: true, issue: '' }
  }, DEFAULT_CONFIG);
  assert.equal(taskCrit.status, 'CRITICAL');
  assert.ok(taskCrit.criticals.some(m => m.includes('会话派生任务内存过高') && m.includes('MLX')));
});

test('classifySessionTask and extractSessionTasks attribute full process tree without self or sidecar bleed', () => {
  assert.equal(classifySessionTask('uv run --with mlx-audio python run.py').name, '本地 AI 模型推理 (MLX)');
  assert.equal(classifySessionTask('node /Users/x/Developer/demo-web/node_modules/.bin/vite').name, '前端开发服务（demo-web）');
  assert.equal(classifySessionTask('node /Users/x/Developer/work/demo-pnpm/node_modules/.bin/../.pnpm/vite@6.4.2_@types+node@24.12.2/node_modules/vite/bin/vite.js').name, '前端开发服务（demo-pnpm）');
  assert.equal(classifySessionTask('/go/pkg/tool/darwin_arm64/compile -o a.o').name, 'Go 编译与测试');
  assert.equal(classifySessionTask('ffmpeg -i a.wav b.mp3').name, '音视频处理 (ffmpeg)');

  const procs = [
    { pid: 100, ppid: 1, mem_mb: 150, rss_mb: 120, cmprs_mb: 30, etime: '04:00:00', age_sec: 14400, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    { pid: 200, ppid: 100, mem_mb: 1400, rss_mb: 900, cmprs_mb: 500, etime: '04:00:00', age_sec: 14400, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 210, ppid: 100, mem_mb: 22, rss_mb: 18, cmprs_mb: 4, etime: '04:00:00', age_sec: 14400, args: '/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper --type=utility' },
    { pid: 300, ppid: 200, mem_mb: 55, rss_mb: 45, cmprs_mb: 10, etime: '01:00:00', age_sec: 3600, args: 'Antigravity Helper --import=file:///x/sidecar_sdk/register_loader.js main.mjs' },
    { pid: 301, ppid: 300, mem_mb: 80, rss_mb: 80, cmprs_mb: 0, etime: '00:01', age_sec: 1, args: 'top -l 1 -stats pid,mem,cmprs' },
    { pid: 400, ppid: 200, mem_mb: 2, rss_mb: 2, cmprs_mb: 0, etime: '07:00', age_sec: 420, args: 'zsh -c uv run --with mlx-audio python tts.py' },
    { pid: 401, ppid: 400, mem_mb: 45, rss_mb: 30, cmprs_mb: 15, etime: '07:00', age_sec: 420, args: 'uv run --with mlx-audio python tts.py' },
    { pid: 402, ppid: 401, mem_mb: 9200, rss_mb: 6000, cmprs_mb: 3200, etime: '06:58', age_sec: 418, args: '/Users/x/.cache/uv/bin/python tts_mlx.py' },
    { pid: 500, ppid: 200, mem_mb: 460, rss_mb: 300, cmprs_mb: 160, etime: '02:50:00', age_sec: 10200, args: 'node /Users/x/Developer/my-app/node_modules/.bin/vite' },
    { pid: 999, ppid: 1, mem_mb: 2500, rss_mb: 2000, cmprs_mb: 500, etime: '04:00:00', age_sec: 14400, args: 'com.apple.Virtualization.VirtualMachine' }
  ];

  const out = extractSessionTasks(procs, {
    lsPid: 200,
    agMainPid: 100,
    knownPids: new Set([100, 200, 300]),
    selfPid: 300
  });

  // Total includes zsh(2) + uv(45) + python(9200) + vite(460) = 9707 MB; excludes self top(80), helper(22), and external VM(2500)
  assert.equal(out.total_mb, 9707);
  assert.equal(out.extra_helper_mb, 22);
  assert.equal(out.items.length, 3);
  assert.equal(out.items[0].pid, 402);
  assert.equal(out.items[0].stoppable, true);
  assert.equal(out.items[1].pid, 500);
  assert.equal(out.items[1].name, '前端开发服务（my-app）');
  assert.ok(!out.items.some(i => i.pid === 301 || i.pid === 999));
});
