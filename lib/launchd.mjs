import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function getUid() {
  return typeof process.getuid === 'function' ? process.getuid() : 501;
}

export async function getLaunchAgentStatus(paths) {
  if (paths.platform !== 'darwin') {
    return { supported: false, installed: false, loaded: false, state: 'unsupported', label: paths.launchAgentLabel, recentAlerts: [] };
  }
  const plistExists = existsSync(paths.launchAgentPlistPath);
  const scriptExists = existsSync(paths.launchAgentScriptPath);
  const installed = plistExists && scriptExists;
  let loaded = false;
  let state = 'unloaded';
  let lastExitCode = null;
  let intervalSec = 900;

  if (installed) {
    try {
      const uid = getUid();
      const { stdout } = await execFileAsync('launchctl', ['print', `gui/${uid}/${paths.launchAgentLabel}`], { timeout: 5000 });
      loaded = true;
      const mState = stdout.match(/state\s*=\s*([^\n]+)/);
      if (mState) state = mState[1].trim();
      const mExit = stdout.match(/last exit code\s*=\s*(-?\d+)/);
      if (mExit) lastExitCode = Number(mExit[1]);
    } catch {
      loaded = false;
      state = 'stopped';
    }
    try {
      const plistText = readFileSync(paths.launchAgentPlistPath, 'utf8');
      const mInt = plistText.match(/<key>StartInterval<\/key>\s*<integer>(\d+)<\/integer>/);
      if (mInt) intervalSec = Number(mInt[1]);
    } catch {}
  }

  let recentAlerts = [];
  if (paths.alertsPath && existsSync(paths.alertsPath)) {
    try {
      recentAlerts = readFileSync(paths.alertsPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .slice(-15)
        .reverse();
    } catch {}
  }

  return {
    supported: true,
    installed,
    plistExists,
    scriptExists,
    loaded,
    state,
    lastExitCode,
    intervalSec,
    label: paths.launchAgentLabel,
    plistPath: paths.launchAgentPlistPath,
    scriptPath: paths.launchAgentScriptPath,
    recentAlerts
  };
}

export async function setLaunchAgentEnabled(paths, enabled) {
  if (paths.platform !== 'darwin') {
    return { ok: false, error: '仅 macOS 支持 LaunchAgent 托管' };
  }
  if (!existsSync(paths.launchAgentPlistPath) || !existsSync(paths.launchAgentScriptPath)) {
    return { ok: false, error: 'LaunchAgent plist 或守护脚本尚未安装' };
  }
  const uid = getUid();
  try {
    if (enabled) {
      try {
        await execFileAsync('launchctl', ['bootout', `gui/${uid}/${paths.launchAgentLabel}`], { timeout: 5000 });
      } catch {}
      await execFileAsync('launchctl', ['bootstrap', `gui/${uid}`, paths.launchAgentPlistPath], { timeout: 8000 });
    } else {
      await execFileAsync('launchctl', ['bootout', `gui/${uid}/${paths.launchAgentLabel}`], { timeout: 8000 });
    }
    const status = await getLaunchAgentStatus(paths);
    return { ok: true, status };
  } catch (err) {
    return { ok: false, error: err?.stderr || err?.message || 'launchctl 操作失败' };
  }
}

export async function runLaunchAgentScriptOnce(paths) {
  if (!existsSync(paths.launchAgentScriptPath)) {
    return { ok: false, error: '守护脚本不存在' };
  }
  try {
    const { stdout } = await execFileAsync('/usr/bin/python3', [paths.launchAgentScriptPath, '--run'], { timeout: 25000 });
    return { ok: true, output: (stdout || '').trim() };
  } catch (err) {
    return { ok: false, error: err?.stderr || err?.message || '执行守护脚本失败' };
  }
}
