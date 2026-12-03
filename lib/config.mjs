import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_CONFIG = Object.freeze({
  ls_mem_warn_mb: 3200,
  ls_mem_crit_mb: 4500,
  ls_fds_warn: 3000,
  ls_fds_crit: 4500,
  ls_closed_sockets_warn: 50,
  ls_closed_sockets_crit: 120,
  ls_dup_db_warn: 12,
  sidecar_mem_warn_mb: 450,
  renderer_mem_warn_mb: 2200,
  task_mem_warn_mb: 2500,
  task_mem_crit_mb: 6000,
  swap_used_warn_mb: 6000,
  rpc_listconv_per_min_warn: 35,
  orphan_min_age_sec: 300,
  brain_idle_hours: 6,
  brain_png_archive_threshold: 250,
  brain_max_archives_per_run: 2,
  cli_db_keep_newest: 20,
  cli_db_archive_trigger_count: 40,
  cli_db_min_age_hours: 48,
  spills_max_age_hours: 24,
  metrics_retention_days: 7,
  notify_cooldown_sec: 3600,
  sidecar_poll_interval_sec: 300,
  enable_notifications: true,
  auto_archive_idle_brain_pngs: true,
  auto_archive_stale_cli_dbs: true,
  auto_cleanup_orphan_sidecars: true,
  auto_cleanup_old_spills: true,
  auto_heal_launcher_mem_limit: true,
  default_gomemlimit: '3072MiB',
  default_gogc: '50'
});

const NUMBER_BOUNDS = {
  ls_mem_warn_mb: [512, 32768],
  ls_mem_crit_mb: [1024, 65536],
  ls_fds_warn: [500, 50000],
  ls_fds_crit: [1000, 65535],
  ls_closed_sockets_warn: [10, 5000],
  ls_closed_sockets_crit: [20, 10000],
  ls_dup_db_warn: [4, 200],
  sidecar_mem_warn_mb: [100, 4096],
  renderer_mem_warn_mb: [512, 16384],
  task_mem_warn_mb: [256, 32768],
  task_mem_crit_mb: [512, 65536],
  swap_used_warn_mb: [1024, 65536],
  rpc_listconv_per_min_warn: [10, 500],
  orphan_min_age_sec: [60, 86400],
  brain_idle_hours: [1, 720],
  brain_png_archive_threshold: [50, 20000],
  brain_max_archives_per_run: [1, 10],
  cli_db_keep_newest: [5, 200],
  cli_db_archive_trigger_count: [10, 500],
  cli_db_min_age_hours: [1, 720],
  spills_max_age_hours: [1, 720],
  metrics_retention_days: [1, 90],
  notify_cooldown_sec: [60, 86400],
  sidecar_poll_interval_sec: [60, 3600]
};

const VALID_GOMEMLIMIT_RE = /^\d+(?:MiB|GiB|MB|GB)$/i;
const VALID_GOGC_RE = /^(?:off|\d{1,4})$/i;

export function sanitizeConfigPatch(patch, base = DEFAULT_CONFIG) {
  const next = { ...base };
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return next;

  for (const [key, val] of Object.entries(patch)) {
    if (!Object.hasOwn(DEFAULT_CONFIG, key)) continue;
    if (typeof DEFAULT_CONFIG[key] === 'boolean') {
      next[key] = Boolean(val);
    } else if (Object.hasOwn(NUMBER_BOUNDS, key)) {
      const n = Number(val);
      const [min, max] = NUMBER_BOUNDS[key];
      if (Number.isFinite(n)) {
        next[key] = Math.min(max, Math.max(min, Math.round(n)));
      }
    } else if (key === 'default_gomemlimit' && typeof val === 'string') {
      const trimmed = val.trim();
      if (VALID_GOMEMLIMIT_RE.test(trimmed)) next[key] = trimmed;
    } else if (key === 'default_gogc' && typeof val === 'string') {
      const trimmed = val.trim();
      if (VALID_GOGC_RE.test(trimmed)) next[key] = trimmed;
    }
  }
  if (next.ls_mem_crit_mb < next.ls_mem_warn_mb) {
    next.ls_mem_crit_mb = next.ls_mem_warn_mb + 512;
  }
  if (next.ls_fds_crit < next.ls_fds_warn) {
    next.ls_fds_crit = next.ls_fds_warn + 500;
  }
  if (next.task_mem_crit_mb < next.task_mem_warn_mb) {
    next.task_mem_crit_mb = next.task_mem_warn_mb + 1024;
  }
  return next;
}

export function createConfigStore(configPath) {
  function read() {
    let raw = {};
    if (configPath && existsSync(configPath)) {
      try {
        const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) raw = parsed;
      } catch {}
    }
    return sanitizeConfigPatch(raw, DEFAULT_CONFIG);
  }

  function write(configObj) {
    if (!configPath) return configObj;
    mkdirSync(dirname(configPath), { recursive: true });
    const tmp = `${configPath}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(configObj, null, 2)}\n`, 'utf8');
    renameSync(tmp, configPath);
    return configObj;
  }

  // Ensure shared config exists on first boot without overwriting user values
  if (configPath && !existsSync(configPath)) {
    try { write(read()); } catch {}
  }

  return {
    get: read,
    update(patch) {
      const merged = sanitizeConfigPatch(patch, read());
      return write(merged);
    }
  };
}
