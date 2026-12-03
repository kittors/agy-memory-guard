# agy-memory-guard

专为 **Antigravity 2.0** 打造的原生内存与文件句柄（FD）防泄漏守护插件（macOS）。

## 真实防泄漏能力（而非静态监控面板）

1. **源头消除 FD 句柄爆炸**：自动扫描并无损归档空闲会话（>6 小时）中的海量拆帧 PNG 与陈旧 `antigravity-cli` 数据库（>48 小时）至 `~/.gemini/archive/`，支持面板内一键还原，彻底杜绝 macOS `kqueue` 撞破 10240 句柄上限。
2. **Go 运行时内存软上限守护**：为 macOS 启动入口自动注入并保活 `GOMEMLIMIT=3072MiB` 与 `GOGC=50`，防止 Go `language_server` 无限膨胀至 10 GB+ 拖垮 Swap。
3. **Electron Renderer 温和 V8 GC**：通过本地 CDP `HeapProfiler.collectGarbage` 在不刷新页面、不中断任何对话的前提下释放闲置 V8 堆内存。
4. **插件泄漏捕手与隔离重启**：实时监控内存增长斜率（MB/h）、`CLOSED` socket 泄漏、单 `.db` 重复打开数与 `ListConversations` RPC 速率；自动回收 `PPID=1` 孤儿辅助进程，支持对失控第三方 Sidecar 一键优雅单独重启（绝不碰 `language_server` 或活跃会话）。
5. **双层互补 & 自身零膨胀红线**：插件 Sidecar 纯原生 Node.js 零外部依赖（零 `ListConversations` 调用、零 SQLite 打开、零 `vmmap` 暂停、面板隐藏即停轮询），并与系统级 macOS `LaunchAgent` 共用同一份 `config.json` 与趋势历史。
