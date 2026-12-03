# agy-memory-guard

Real-time memory & file-descriptor (FD) leak prevention plugin for **Antigravity 2.0** (macOS).

## Why It Actually Prevents Leaks

- **Lossless FD Flood Elimination**: Detects and losslessly archives high-density PNG frame dumps in idle `brain/` folders (>6h idle) and stale `antigravity-cli/conversations/*.db` files (>48h idle) into `~/.gemini/archive/` with one-click restore—preventing macOS `kqueue` FD exhaustion (10240 limit).
- **Go Runtime Memory Cap (`GOMEMLIMIT` + `GOGC`)**: Safely injects and preserves `GOMEMLIMIT=3072MiB` and `GOGC=50` into the macOS Powertools launcher so Go's `language_server` aggressively collects garbage and returns pages to macOS instead of bloating to 10+ GB.
- **Gentle Renderer V8 GC**: Uses local Electron CDP (`Runtime.getHeapUsage` + `HeapProfiler.collectGarbage`) to reclaim idle JS heap across Antigravity windows without reloading or interrupting active conversations.
- **Per-Plugin Leak Catcher & Isolated Sidecar Restart**: Tracks `language_server` memory slope (MB/h), `CLOSED` socket leaks, duplicate SQLite DB handles, and `ListConversations` RPC rate; cleans `PPID=1` orphan sidecars automatically and allows graceful single-sidecar restarts without touching `language_server`.
- **Dual-Layer Protection**: Pairs an ultra-lightweight zero-dependency sidecar UI (<40 MB RSS, zero `ListConversations` RPC, zero SQLite opens, zero `vmmap`) with a managed macOS `LaunchAgent` sharing `~/.gemini/antigravity/memory-guard/config.json`.

## Testing

```bash
npm test
```
