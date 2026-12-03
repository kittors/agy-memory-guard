# Changelog

All notable changes to **Memory Guard (`agy-memory-guard`)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-03

- feat(tasks): track full Antigravity process tree, alert heavy session tasks, and support safe manual stop (b97e5b4)
- docs: add complete Antigravity install guides and install/uninstall scripts (b65198d)
- fix(ci): expand repository slug in generated release install command (2ea9065)

## [0.1.0] - 2026-12-03

### Added
- **Real-Time Memory & FD Monitoring**: Zero-dependency Node.js sidecar tracking Antigravity total physical memory, Go `language_server` memory slope (MB/h), open file descriptors, `CLOSED` sockets, duplicate SQLite handles, Electron Renderer heaps, GPU/Main process memory, and per-plugin sidecars.
- **Lossless Idle Archiving & One-Click Restore**: Automatically detects high-density PNG frame dumps in idle `brain/` folders (>6h) and stale `antigravity-cli` conversation SQLite databases (>48h), archiving them losslessly into `~/.gemini/archive/` with integrity verification and instant restore.
- **Go Runtime Memory Cap (`GOMEMLIMIT` + `GOGC`)**: Preserves `GOMEMLIMIT` and `GOGC` in the macOS Powertools launcher with preset profiles (Balanced / Compact) and custom tuning.
- **Gentle Renderer V8 GC**: Reclaims idle Chromium V8 JS heap across Antigravity windows via local Electron CDP (`HeapProfiler.collectGarbage`) without reloading pages or interrupting active conversations.
- **Native Antigravity UI Integration**:
  - Titlebar quick-toggle button aligned with Antigravity's native titlebar chrome.
  - Native **Settings -> Memory Guard** menu integration directly below Browser settings.
  - Two-tab auxiliary monitor pane (`Monitor` / `Processes`) with interactive composition bar, dual-series trend chart, and Satin animated geometric loaders.
- **Dual-Layer Guard & Built-in Skill**: Managed macOS `LaunchAgent` fallback daemon sharing `~/.gemini/antigravity/memory-guard/config.json`, plus bundled `memory-guard` Agent Skill.
- **CI/CD & Automated Releases**: Cross-platform GitHub Actions CI (`ubuntu-latest` + `macos-latest`, Node 20/22) and automated semantic release pipeline generating `.tar.gz`, `.zip`, and `SHA256SUMS.txt`.
