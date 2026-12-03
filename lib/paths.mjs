import { homedir } from 'node:os';
import { join } from 'node:path';

export function resolvePaths({ env = process.env, home = homedir(), platform = process.platform } = {}) {
  const geminiDir = join(home, '.gemini');
  const appDataDir = env.ANTIGRAVITY_APP_DATA_DIR || join(geminiDir, 'antigravity');
  const cliAppDataDir = join(geminiDir, 'antigravity-cli');
  const archiveDir = join(geminiDir, 'archive');
  const guardDir = join(appDataDir, 'memory-guard');
  const devToolsPortFile = env.ANTIGRAVITY_CDP_PORT_FILE
    || env.AGY_BROWSER_ACTIVE_PORT_FILE
    || (env.ANTIGRAVITY_USER_DATA_DIR ? join(env.ANTIGRAVITY_USER_DATA_DIR, 'DevToolsActivePort') : '')
    || (platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort')
      : platform === 'win32'
        ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity', 'DevToolsActivePort')
        : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity', 'DevToolsActivePort'));

  return {
    home,
    platform,
    geminiDir,
    appDataDir,
    cliAppDataDir,
    brainDir: join(appDataDir, 'brain'),
    conversationsDir: join(appDataDir, 'conversations'),
    cliConversationsDir: join(cliAppDataDir, 'conversations'),
    archiveDir,
    autoBrainArchiveDir: join(archiveDir, 'auto-brain-frames'),
    cliArchiveDir: join(archiveDir, 'antigravity-cli-conversations'),
    guardDir,
    configPath: join(guardDir, 'config.json'),
    metricsPath: join(guardDir, 'metrics.jsonl'),
    alertsPath: join(guardDir, 'alerts.log'),
    statePath: join(guardDir, 'state.json'),
    reportPath: join(guardDir, 'latest-report.md'),
    lsLogPath: platform === 'darwin'
      ? join(home, 'Library', 'Logs', 'Antigravity', 'language_server.log')
      : join(appDataDir, 'logs', 'language_server.log'),
    hooksPath: join(geminiDir, 'config', 'hooks.json'),
    pluginsDir: join(geminiDir, 'config', 'plugins'),
    powertoolsLaunchScriptPath: join(geminiDir, 'config', 'plugins', 'agy-powertools', 'scripts', 'launch-macos.mjs'),
    spillsDir: join(geminiDir, 'cache', 'agy-fast', 'spills'),
    devToolsPortFile,
    launchAgentLabel: 'com.kittors.agy-memory-guard',
    launchAgentPlistPath: join(home, 'Library', 'LaunchAgents', 'com.kittors.agy-memory-guard.plist'),
    launchAgentScriptPath: join(home, '.local', 'bin', 'agy-memory-guard.py'),
    launchAgentOutLog: join(guardDir, 'launchd.out.log'),
    launchAgentErrLog: join(guardDir, 'launchd.err.log')
  };
}
