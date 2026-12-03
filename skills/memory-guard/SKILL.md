---
name: memory-guard
description: Diagnose and remediate Antigravity memory bloat, file-descriptor exhaustion, RPC polling storms, orphan sidecars, and Renderer JS heap growth without interrupting running sessions. Use when the user asks to check Antigravity memory/FD health, archive idle PNG/CLI DB floods, run gentle Renderer V8 GC, verify GOMEMLIMIT, or inspect leaking sidecars.
---

# Antigravity Memory Guard

Use this skill whenever the user asks to inspect, prevent, or remediate Antigravity memory usage, swap pressure, file-descriptor bloat, or leaking plugins/sidecars.

## Non-Negotiable Safety Guardrails

1. **Never interrupt active sessions**: Never kill `Antigravity` main process, `language_server`, Renderer processes, or active conversation subprocesses.
2. **Never run `vmmap` against `language_server`**: On macOS, `vmmap` suspends the target process to capture a corpse and can trigger watchdog restarts under swap pressure. Always use zero-intrusion `ps`, `top -l 1`, `lsof`, and `sysctl vm.swapusage`.
3. **Never delete user history destructively**: Always archive idle PNG frame floods and stale CLI `.db` files losslessly into `~/.gemini/archive/` with integrity verification before removing scattered originals.

## Quick Diagnostics & Remediation

### 1. Live Health & Trend Check
Run the shared local doctor script (or inspect `~/.gemini/antigravity/memory-guard/latest-report.md`):

```bash
/usr/bin/python3 ~/.local/bin/agy-memory-guard.py --doctor
```

Check:
- `language_server` physical memory (`MEM`), growth slope (`MB/h`), total FDs, `CLOSED` sockets, and `max_dup_db`
- `ListConversations` RPC rate (`RPC_RPM`) — above 35/min signals a polling storm from a sidecar
- `GOMEMLIMIT_LIVE` and launcher injection status (`ok` vs `missing-gomemlimit`)
- `Hooks health` (ensuring no blocking background `cat &` hooks exist in `~/.gemini/config/hooks.json`)

### 2. Gentle Renderer V8 GC (Zero Refresh, Zero Session Loss)
When Electron Renderer memory climbs, trigger native Chromium V8 GC via CDP without reloading any window:

```bash
node --input-type=module -e '
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const pluginRoot = join(homedir(), ".gemini", "config", "plugins", "agy-memory-guard");
const { triggerGentleRendererGc } = await import(pathToFileURL(join(pluginRoot, "lib/cdp-gc.mjs")).href);
const { resolvePaths } = await import(pathToFileURL(join(pluginRoot, "lib/paths.mjs")).href);
const res = await triggerGentleRendererGc({ portFile: resolvePaths().devToolsPortFile });
console.log(JSON.stringify(res, null, 2));
'
```

### 3. Safe Lossless Auto-Heal (Orphans, Idle PNG Floods, Stale CLI DBs, Launcher Guard)
```bash
/usr/bin/python3 ~/.local/bin/agy-memory-guard.py --run
```

### 4. Sidecar Auxiliary Pane UI
The bundled `Memory Guard` sidecar opens as an auxiliary pane in Antigravity where the user can inspect real-time memory/FD sparklines, trigger gentle V8 GC per window, losslessly archive/restore `brain/` PNG floods, safely restart individual leaking third-party sidecars, tune `GOMEMLIMIT`/`GOGC`, and toggle the macOS `LaunchAgent` fallback daemon.
