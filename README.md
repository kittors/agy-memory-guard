<p align="center">
  <img src="./assets/logo.svg" width="80" height="80" alt="Memory Guard logo" />
</p>

<h1 align="center">Memory Guard (<code>agy-memory-guard</code>)</h1>

<p align="center">
  <strong>Real-time memory and file-descriptor leak prevention plugin for Antigravity 2.0 on macOS.</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="./README_ZH.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/kittors/agy-memory-guard/actions/workflows/ci.yml">
    <img src="https://github.com/kittors/agy-memory-guard/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/kittors/agy-memory-guard/releases">
    <img src="https://img.shields.io/github/v/release/kittors/agy-memory-guard?include_prereleases&sort=semver&color=2f75c3" alt="Latest Release" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-3f3f46.svg" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.0.0-2f75c3.svg" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/platform-macOS-0a0a0c.svg" alt="Platform macOS" />
</p>

---

## Why Memory Guard?

Long-running **Antigravity 2.0** sessions on macOS can gradually accumulate swap pressure, balloon past 10+ GB RAM, or hit the macOS 10,240 file-descriptor (FD) ceiling. Memory Guard is not a cosmetic dashboard; it directly targets the four verified root causes behind real Antigravity leaks without interrupting active conversations:

| Root Cause | Observed Failure Mode | How Memory Guard Fixes It |
| :--- | :--- | :--- |
| **Go `language_server` unbounded heap** | Go runtime retains gigabytes of heap and climbs to 10+ GB under long sessions | Injects and preserves `GOMEMLIMIT` (default `3072MiB`) and `GOGC=50` into the macOS launcher so Go aggressively collects and returns pages to macOS |
| **Idle PNG & CLI SQLite FD floods** | Thousands of screenshots in idle `brain/` folders and stale `antigravity-cli/*.db` files exhaust `kqueue` FDs (10,240 limit) | Losslessly compresses idle PNG dumps (>6h idle) and stale CLI DBs (>48h idle) into `~/.gemini/archive/` with integrity verification and one-click restore |
| **Electron Renderer V8 heap retention** | Detached closures and large UI buffers stay resident across open windows | Triggers native Chromium `HeapProfiler.collectGarbage` via local Electron CDP (`DevToolsActivePort`) with zero page reloads and zero session disruption |
| **Leaking third-party sidecars & orphans** | Stray `PPID=1` sidecars or polling loops (`ListConversations` RPC storms) drain RAM and CPU | Automatically reaps stale `PPID=1` orphans, tracks per-sidecar memory and RPC rates, and allows safe isolated single-sidecar restarts |
| **Heavy session-spawned child tasks** | Local AI models (MLX/PyTorch), `go test`, or long-lived `vite` servers under `language_server` push total process-tree RAM past 15+ GB | Recursively attributes the full Antigravity descendant process tree into a dedicated **Session Tasks** breakdown (matching macOS Activity Monitor), alerts by exact culprit, and offers safe two-step manual stop |

## Architecture

Memory Guard integrates directly into Antigravity's native workspace chrome while maintaining strict zero-dependency discipline:

```text
Antigravity Hub (Native Chrome)
 ├── Titlebar Quick Toggle   ──▶ Opens / collapses the Memory Guard aux pane
 ├── Native Settings Menu    ──▶ Settings -> Memory Guard (below Browser)
 └── Auxiliary Monitor Pane  ──▶ Real-time total RAM, composition bar, trend chart, process list
             │
             ▼  (Token-authenticated loopback HTTP + official plugin:// protocol)
Zero-Dependency Node.js Sidecar (pure Node >= 20, zero npm runtime deps)
 ├── Collector   : Zero-intrusion ps / top / lsof / sysctl / log tailing (never runs vmmap)
 ├── Healer      : Lossless tar.gz archiving & restore, launcher GOMEMLIMIT guard, orphan reaper
 ├── CDP GC      : Gentle per-window and global V8 garbage collection via DevToolsActivePort
 └── Shared State: ~/.gemini/antigravity/memory-guard/{config.json, metrics.jsonl}
             ▲
             │  (Shared config & history)
Managed macOS LaunchAgent (Optional System-Level Fallback Daemon)
 └── Low-priority background inspection even when the sidecar UI is closed
```

## Key Capabilities

- **Native Dual-Surface UX**:
  - **Auxiliary Monitor Pane (`Monitor` / `Processes`)**: Real-time total memory with animated number transitions, interactive 4-segment breakdown bar (hover linkage and click-to-highlight), dual-series memory/FD trend sparkline, and a strictly aligned process and page heap table with humanized names and stripped protocol tokens.
  - **Native `Settings -> Memory Guard` View**: Mounted directly inside Antigravity's Settings modal with Balanced / Compact presets, `GOMEMLIMIT` and `GOGC` segmented controls, alert thresholds, automatic protection toggles, LaunchAgent management, and hotspot archive/restore controls.
  - **Automatic Host Theme Sync**: Inherits Antigravity's light and dark theme CSS variables automatically with zero manual theme toggles.
- **Lossless Archiving & Instant Restore**: Archives are created atomically with archive verification before removing scattered source files. Every archived session can be restored cleanly from Settings.
- **Zero-Refresh Gentle V8 GC**: Reclaim idle JS heap globally or per open window/panel without losing scroll position, unsent drafts, or running agent tasks.
- **Built-in Agent Skill (`skills/memory-guard`)**: Enables Antigravity agents to diagnose memory/FD trends, verify `GOMEMLIMIT`, archive idle hotspots, or trigger gentle V8 GC directly via natural language.

## Non-Negotiable Safety Boundaries

Memory Guard is engineered around four hard invariants:

1. **Never interrupts active sessions**: Never kills `Antigravity` main process, `language_server`, Electron Renderers, or running task subprocesses.
2. **Never runs `vmmap` against `language_server`**: Avoids macOS process-suspension watchdog restarts under swap pressure by relying solely on zero-intrusion system inspection (`ps`, `top -l 1`, `lsof`, `sysctl`).
3. **Never deletes user history destructively**: Idle media and stale CLI databases are always losslessly archived to `~/.gemini/archive/` with verification and one-click restore.
4. **Zero self-bloat**: Pure Node.js with zero third-party runtime dependencies, zero `ListConversations` RPC calls, zero SQLite opens, and automatic polling pause when the panel is hidden.

## Installation (Antigravity 2.0)

### Requirements

- **OS**: macOS (Apple Silicon or Intel)
- **Runtime**: Node.js `>= 20.0.0`
- **Host**: Antigravity 2.0 (installed and launched at least once)

### Option 1: Send to Antigravity Agent for Automatic Install (Recommended)

Paste the following prompt directly into an **Antigravity** conversation:

> Please install Memory Guard (`agy-memory-guard`) from https://github.com/kittors/agy-memory-guard . Download the latest GitHub Release archive, verify its SHA-256 checksum, install it into `~/.gemini/config/plugins/agy-memory-guard`, and validate it with `agy plugin validate ~/.gemini/config/plugins/agy-memory-guard --strict`. Preserve all existing plugins, settings, and conversations, do not force-quit Antigravity, and share the `[Memory Guard](customization://agy-memory-guard)` management link once done.

### Option 2: Install via Official `agy` CLI or `install.sh`

Clone the repository (or unzip a package from [Releases](https://github.com/kittors/agy-memory-guard/releases)) and install into Antigravity:

```bash
git clone https://github.com/kittors/agy-memory-guard.git
cd agy-memory-guard

# Recommended: install via Antigravity's official CLI
agy plugin install .

# Or run the bundled zero-dependency installer (copies into ~/.gemini/config/plugins/agy-memory-guard)
sh ./install.sh
```

For plugin contributors who want live edits from their checkout, symlink instead of copying:

```bash
sh ./install.sh --link
```

### Option 3: One-Line Install from GitHub Release (No Git Required)

```bash
PLUGIN_DIR="$HOME/.gemini/config/plugins/agy-memory-guard"
mkdir -p "$PLUGIN_DIR"

LATEST_TAG=$(curl -fsSL https://api.github.com/repos/kittors/agy-memory-guard/releases/latest \
  | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.tag_name);')

curl -fsSL "https://github.com/kittors/agy-memory-guard/releases/download/${LATEST_TAG}/agy-memory-guard-${LATEST_TAG}.tar.gz" \
  | tar -xz -C "$PLUGIN_DIR" --strip-components=1

agy plugin validate "$PLUGIN_DIR" --strict
```

### Enabling & Opening in Antigravity

1. **Verify discovery**: Open **Customizations** in the left sidebar of Antigravity (or run `agy plugin list`) and confirm **Memory Guard** (`agy-memory-guard`) is enabled.
2. **Load the Sidecar**: After finishing your active task, restart Antigravity once so the `memory-guard` sidecar starts automatically.
3. **Where to use it**:
   - **Titlebar quick toggle**: Click the chip-pulse icon to the left of `⋮` in the conversation titlebar to open or collapse the right-hand **Memory Guard** pane.
   - **Native Settings menu**: Open Antigravity **Settings -> Memory Guard** (directly below **Browser**), or click the gear icon inside the right-hand pane.
   - **Agent Skill**: Ask Antigravity directly in chat (for example, *"Check Antigravity memory and FD health"* or *"Run gentle Renderer V8 GC"*).

> **Note on CDP Debugging Port**: Core memory/FD telemetry, lossless idle archiving & restore, `GOMEMLIMIT` launcher protection, orphan cleanup, and the auxiliary sidecar pane work out of the box. Per-window gentle V8 GC, the native titlebar button, and native **Settings -> Memory Guard** menu integration additionally connect to Antigravity's local Electron CDP port (`DevToolsActivePort`), which is automatically enabled when launching via Powertools or with `--remote-debugging-port`.

### Upgrading & Uninstalling

- **Upgrade**: Re-run Option 1 or Option 3 (or `git pull` when symlinked). All settings (`~/.gemini/antigravity/memory-guard/config.json`) and lossless archives (`~/.gemini/archive/`) are stored outside the plugin directory and are always preserved.
- **Uninstall**: Remove **Memory Guard** from Antigravity **Customizations** (or run `agy plugin uninstall agy-memory-guard` / `sh ./uninstall.sh --keep-config`). Uninstalling never touches your conversations, archives, or other plugins.

## Configuration

All settings are stored atomically in `~/.gemini/antigravity/memory-guard/config.json` and shared between the sidecar UI and the macOS `LaunchAgent`:

| Key | Default | Description |
| :--- | :--- | :--- |
| `default_gomemlimit` | `"3072MiB"` | Go runtime soft memory limit injected into the launcher (`2048MiB` / `2560MiB` / `3072MiB` / `4096MiB`) |
| `default_gogc` | `"50"` | Go garbage collector target percentage (`35` / `50` / `75` / `100`) |
| `ls_mem_warn_mb` | `3200` | Core engine memory warning threshold (MB) |
| `ls_mem_crit_mb` | `4500` | Core engine critical memory threshold (MB) |
| `task_mem_warn_mb` / `task_mem_crit_mb` | `2500` / `6000` | Session-spawned child task group warning and critical memory thresholds (MB) |
| `ls_fds_warn` / `ls_fds_crit` | `3000` / `4500` | Core engine open file-descriptor warning and critical thresholds |
| `brain_idle_hours` | `6` | Minimum idle duration (hours) before a session's PNG dump becomes eligible for lossless archiving |
| `brain_png_archive_threshold` | `250` | Minimum PNG file count in an idle session folder to trigger lossless archiving |
| `cli_db_keep_newest` | `20` | Number of newest `antigravity-cli` conversation SQLite databases always preserved unarchived |
| `cli_db_min_age_hours` | `48` | Minimum idle age (hours) before older CLI databases are losslessly archived |
| `auto_archive_idle_brain_pngs` | `true` | Automatically archive high-density PNG dumps in idle sessions |
| `auto_archive_stale_cli_dbs` | `true` | Automatically archive stale CLI conversation databases |
| `auto_cleanup_orphan_sidecars` | `true` | Automatically terminate orphaned `PPID=1` sidecar processes |
| `auto_heal_launcher_mem_limit` | `true` | Automatically restore `GOMEMLIMIT` / `GOGC` after launcher updates |
| `enable_notifications` | `true` | Emit macOS notifications on critical memory or FD pressure |

## Development, CI/CD & Automated Releases

### Local Commands

```bash
npm test            # Run full Node.js test suite (node --test)
npm run verify      # Validate manifest versions, syntax, and zero hardcoded local paths
npm run pack:plugin # Build distributable .tar.gz, .zip, and SHA256SUMS.txt into dist/
npm run release:dry # Preview a patch version bump without modifying git state
```

### Continuous Integration (`.github/workflows/ci.yml`)

Every push to `main` and pull request automatically runs:

1. **Cross-platform verification matrix** (`ubuntu-latest` + `macos-latest`, Node.js `20` & `22`): runs `npm run verify` and `npm test`.
2. **Distributable packaging verification**: builds `.tar.gz`, `.zip`, and `SHA256SUMS.txt` and verifies archive integrity and manifest completeness.

### Automated Releases (`.github/workflows/release.yml`)

Two ways to cut a new release automatically:

1. **One-click GitHub Actions Release (`workflow_dispatch`)**:
   - Open **Actions -> Release -> Run workflow**.
   - Pick bump level (`patch`, `minor`, or `major`) or an explicit semver version.
   - CI automatically updates `package.json`, `plugin.json`, and `sidecars/memory-guard/sidecar.json`, commits and pushes the version bump to `main`, creates tag `vX.Y.Z`, verifies tests, builds `.tar.gz` + `.zip` + `SHA256SUMS.txt`, and publishes a GitHub Release with generated changelog notes.
2. **Tag-driven Release from CLI**:
   ```bash
   npm run release:patch   # Updates all manifests, commits, and creates vX.Y.Z tag
   git push origin main --follow-tags
   ```

## Project Structure

```text
agy-memory-guard/
├── .github/workflows/
│   ├── ci.yml                     # Cross-platform CI matrix & packaging verification
│   └── release.yml                # Automated version bump, packaging & GitHub Release
├── assets/
│   └── logo.svg                   # Pure vector monochrome/brand icon
├── lib/
│   ├── cdp-gc.mjs                 # Electron CDP heap inspection & gentle V8 GC
│   ├── collector.mjs              # Zero-intrusion process, FD, swap & RPC collector
│   ├── config.mjs                 # Atomic config persistence & bounds validation
│   ├── guard-service.mjs          # Orchestrator & periodic state/auto-heal loop
│   ├── healer.mjs                 # Lossless archiving/restore, launcher guard & orphan reaper
│   ├── launchd.mjs                # macOS LaunchAgent status, toggle & manual trigger
│   ├── panel-ui.mjs               # Token-protected HTTP server & auxiliary monitor UI
│   ├── paths.mjs                  # Cross-platform Antigravity path resolution
│   ├── settings-view.mjs          # Native Antigravity Settings -> Memory Guard view
│   ├── titlebar-bridge.mjs        # Titlebar quick toggle & Settings menu bridge
│   └── ui-foundation.mjs          # Shared design tokens, Solar icons & Satin loaders
├── scripts/
│   ├── pack-plugin.mjs            # Builds dist/*.tar.gz, dist/*.zip & SHA256SUMS.txt
│   ├── release.mjs                # Semver bump helper syncing all 3 manifest files
│   └── verify-release.mjs         # Manifest consistency, syntax & privacy verifier
├── sidecars/memory-guard/
│   ├── main.mjs                   # Sidecar entrypoint
│   └── sidecar.json               # Antigravity sidecar manifest
├── skills/memory-guard/
│   └── SKILL.md                   # Bundled Antigravity Agent Skill
├── test/                          # Unit & integration tests (node:test)
├── CHANGELOG.md
├── LICENSE
├── install.sh                     # Zero-dependency macOS installer (--copy / --link)
├── uninstall.sh                   # Clean uninstaller (--keep-config supported)
├── package.json
└── plugin.json
```

## License

[MIT](./LICENSE) © 2026 kittors
