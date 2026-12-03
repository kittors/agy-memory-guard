<p align="center">
  <img src="./assets/logo.svg" width="80" height="80" alt="Memory Guard 图标" />
</p>

<h1 align="center">Memory Guard (<code>agy-memory-guard</code>)</h1>

<p align="center">
  <strong>面向 macOS 平台 Antigravity 2.0 的实时内存与文件句柄防泄漏原生插件。</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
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

## 为什么需要 Memory Guard？

在 macOS 上长时间运行 **Antigravity 2.0** 时，常见问题是内存一路膨胀至 10 GB 以上、虚拟内存压力飙升，或触发 macOS 单进程 10,240 个文件描述符（FD）上限导致卡死与异常重启。Memory Guard 并非浮于表面的监控装饰，而是直击已定位的四大泄漏根因，在不中断任何运行中会话的前提下实现真正治理：

| 泄漏根因 | 典型症状 | Memory Guard 真实治理手段 |
| :--- | :--- | :--- |
| **Go 核心引擎堆内存无上限增长** | 长时间运行后 `language_server` 内存持续攀升至 10 GB 以上不归还 | 向 macOS 启动器自动注入并守护 `GOMEMLIMIT`（默认 `3072MiB`）与 `GOGC=50`，促使 Go 运行时积极回收并将物理内存归还系统 |
| **空闲 PNG 与 CLI 数据库句柄洪泛** | 空闲 `brain/` 目录残留数千张截图，以及陈旧 `antigravity-cli/*.db` 持续占用 `kqueue` 句柄逼近 10,240 上限 | 自动将空闲超 6 小时的海量 PNG 与超 48 小时的陈旧 CLI 数据库无损打包归档至 `~/.gemini/archive/`，校验完整性后释放句柄，支持随时还原 |
| **Electron 界面窗口 V8 堆内存滞留** | 多窗口切换与长对话后，页面残留闭包与大对象持续占据渲染器内存 | 通过本地 Electron 调试通道（`DevToolsActivePort`）触发原生 `HeapProfiler.collectGarbage`，零刷新、零中断温和释放闲置堆内存 |
| **第三方插件泄漏与孤儿进程滞留** | 残留 `PPID=1` 孤儿服务或高频 `ListConversations` 轮询风暴消耗内存与 CPU | 自动回收滞留孤儿进程，持续追踪各插件内存与后台请求速率，并支持对单个异常后台服务执行安全隔离重启 |
| **会话派生重型子任务失控** | 会话终端启动的本地模型（MLX/PyTorch）、编译测试或常驻前端开发服把整棵进程树顶爆至 15+ GB | 沿 `Antigravity` 与 `language_server` 递归归因全部后代进程，拆分显示「本体」与「会话派生任务」（与系统监控对齐），精准点名预警并支持用户手动二次确认安全停止 |

## 架构设计

Memory Guard 深度融入 Antigravity 原生界面体验，并坚持零第三方运行时依赖的轻量化底线：

```text
Antigravity 主窗口（原生界面集成）
 ├── 对话顶栏常驻图标      ──▶ 一键展开 / 收起右侧 Memory Guard 辅助面板
 ├── 原生「设置」左侧菜单  ──▶ 设置 -> 内存守护（紧邻「浏览器」下方）
 └── 右侧实时监控辅助面板  ──▶ 总内存、四段构成条、历史趋势双曲线、进程与页面堆列表
             │
             ▼  （Token 鉴权本地回环服务 + 官方 plugin:// 协议）
零依赖 Node.js Sidecar（纯 Node >= 20，无第三方 npm 运行时依赖）
 ├── Collector（采集）  ：零侵入 ps / top / lsof / sysctl / 日志采样（严禁运行 vmmap）
 ├── Healer（治理）     ：无损 tar.gz 归档与还原、启动器 GOMEMLIMIT 守护、孤儿进程清理
 ├── CDP GC（堆回收）   ：通过 DevToolsActivePort 对全局或单窗口执行温和 V8 垃圾回收
 └── Shared State       ：~/.gemini/antigravity/memory-guard/{config.json, metrics.jsonl}
             ▲
             │  （共享配置与采样历史）
系统级 macOS LaunchAgent（可选后台兜底守护）
 └── 即使未打开监控面板，也会按低优先级在后台定时巡检防泄漏
```

## 核心能力

- **原生双界面协同**：
  - **右侧辅助监控面板（`监控` / `进程`）**：展示实时应用总内存（带平滑滚变与释放减量微标）、可悬停联动且支持点击定位进程的冰蓝四段构成条、内存与文件打开数双曲线趋势图，以及严格四列对齐的进程与页面内存列表（自动清洗 `plugin://` Token、底层协议与技术黑话）。
  - **原生「设置 -> 内存守护」页面**：无缝融入 Antigravity 设置弹窗，提供「平衡守护 / 紧缩省内存」双模式卡片、核心引擎上限与回收积极度胶囊分段控件、预警阈值、自动防护开关、macOS 后台定时守护开关，以及会话热点无损归档与一键还原。
  - **100% 自动跟随宿主主题**：实时同步 Antigravity 浅色与深色模式 CSS 变量，无需额外主题切换按钮。
- **无损归档与随时还原**：所有空闲 PNG 与陈旧数据库均先原子打包至 `~/.gemini/archive/` 并验证压缩包完整性后再移除零散原文件，随时可在设置页一键还原。
- **零刷新温和 V8 回收**：支持全局或针对单个打开页面执行 V8 堆回收，不刷新页面、不丢失未发送草稿、不打断正在进行的对话。
- **内置 Agent Skill（`skills/memory-guard`）**：可直接通过自然语言让 Antigravity 诊断内存与句柄趋势、校验 `GOMEMLIMIT` 状态、归档缓存热点或执行温和页面内存回收。

## 不可逾越的安全红线

1. **绝不中断活跃会话**：严禁强杀 `Antigravity` 主进程、`language_server` 核心引擎、Electron 界面窗口或运行中的任务子进程。
2. **绝不对核心引擎执行 `vmmap`**：规避 macOS 在内存压力下暂停进程引发看门狗重启的风险，所有指标均来自零侵入采集命令。
3. **绝不破坏性删除历史记录**：所有清理均为无损归档加完整性校验，并保留一键还原入口。
4. **插件自身零膨胀**：纯原生 Node.js 零外部依赖，零 `ListConversations` RPC 调用、零 SQLite 文件打开、面板隐藏即自动暂停轮询。

## 安装到 Antigravity 2.0

### 运行环境要求

- **系统**：macOS（Apple Silicon 或 Intel）
- **运行时**：Node.js `>= 20.0.0`
- **宿主**：已安装并至少启动过一次 Antigravity 2.0

### 方式一：发给 Antigravity 对话自动安装（最推荐）

把下面这段话直接发给 **Antigravity** 任意会话即可自动完成下载、校验与安装：

> 请帮我安装 Memory Guard 插件：https://github.com/kittors/agy-memory-guard 。从 GitHub Releases 下载最新版本压缩包并校验 SHA-256，安装到 `~/.gemini/config/plugins/agy-memory-guard`，运行 `agy plugin validate ~/.gemini/config/plugins/agy-memory-guard --strict` 确认通过。保留其他插件、配置与聊天记录，不要强制退出当前客户端，完成后给我插件管理入口并提醒我何时重启生效。

### 方式二：使用官方 `agy plugin` CLI 或 `install.sh` 安装

克隆本仓库（或从 [Releases](https://github.com/kittors/agy-memory-guard/releases) 下载 ZIP 解压）后在目录中执行：

```bash
git clone https://github.com/kittors/agy-memory-guard.git
cd agy-memory-guard

# 推荐：使用 Antigravity 官方插件 CLI 安装
agy plugin install .

# 或运行仓库自带的零依赖安装脚本（复制到 ~/.gemini/config/plugins/agy-memory-guard）
sh ./install.sh
```

如果你需要修改源码并本地热调试，可使用软链模式安装：

```bash
sh ./install.sh --link
```

### 方式三：终端单行命令从 GitHub Release 安装（无需 Git）

```bash
PLUGIN_DIR="$HOME/.gemini/config/plugins/agy-memory-guard"
mkdir -p "$PLUGIN_DIR"

LATEST_TAG=$(curl -fsSL https://api.github.com/repos/kittors/agy-memory-guard/releases/latest \
  | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.tag_name);')

curl -fsSL "https://github.com/kittors/agy-memory-guard/releases/download/${LATEST_TAG}/agy-memory-guard-${LATEST_TAG}.tar.gz" \
  | tar -xz -C "$PLUGIN_DIR" --strip-components=1

agy plugin validate "$PLUGIN_DIR" --strict
```

### 启用与在 Antigravity 中打开

1. **确认已识别并启用**：打开 Antigravity 左侧 **自定义（Customizations）**（或终端运行 `agy plugin list`），确认 **Memory Guard**（`agy-memory-guard`）处于开启状态。
2. **拉起后台守护**：完成当前对话任务后重启一次 Antigravity，`memory-guard` Sidecar 会随客户端自动启动。
3. **三种使用入口**：
   - **对话顶栏快捷图标**：点击对话窗口右上角 `⋮` 左侧的芯片脉冲图标，随时展开或收起右侧 **Memory Guard** 实时监控面板。
   - **原生设置菜单**：打开 Antigravity **设置 -> 内存守护**（位于左侧「浏览器」正下方），或点击右侧面板右上角齿轮图标直达。
   - **自然语言 Skill**：直接在对话里说「检查当前 Antigravity 内存和句柄健康」或「帮我温和释放页面内存」，会自动调用内置 `memory-guard` 技能。

> **关于本机调试端口（CDP）的说明**：实时内存与句柄采集、空闲会话无损归档与还原、`GOMEMLIMIT` 启动器守护、孤儿进程清理及右侧辅助监控面板开箱即用；「按窗口温和 V8 内存释放」「对话顶栏快捷图标」以及「原生设置 -> 内存守护菜单集成」需 Antigravity 开启本机 CDP 调试端口（`DevToolsActivePort`，使用 Powertools 启动器或带 `--remote-debugging-port` 启动会自动具备）。

### 升级与卸载

- **升级**：重新执行方式一或方式三覆盖插件目录（软链安装直接 `git pull` 即可）。所有个人策略（`~/.gemini/antigravity/memory-guard/config.json`）与无损归档（`~/.gemini/archive/`）均独立存放于插件目录之外，升级不会丢失任何配置或数据。
- **卸载**：在 Antigravity **自定义 -> Memory Guard** 中直接卸载，或执行 `agy plugin uninstall agy-memory-guard` / `sh ./uninstall.sh --keep-config`（加 `--keep-config` 可保留个人策略）。卸载绝不影响原有聊天记录、归档文件和其他插件。

## 配置项参考

所有策略持久化在 `~/.gemini/antigravity/memory-guard/config.json`，由插件 Sidecar 与系统级 macOS `LaunchAgent` 共同读写：

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `default_gomemlimit` | `"3072MiB"` | 写入启动器的 Go 内存软上限（可选 `2048MiB` / `2560MiB` / `3072MiB` / `4096MiB`） |
| `default_gogc` | `"50"` | Go 垃圾回收积极度（数值越小回收越早，可选 `35` / `50` / `75` / `100`） |
| `ls_mem_warn_mb` | `3200` | 核心引擎内存预警阈值（MB） |
| `ls_mem_crit_mb` | `4500` | 核心引擎高危内存阈值（MB） |
| `task_mem_warn_mb` / `task_mem_crit_mb` | `2500` / `6000` | 会话派生任务组内存预警与高危阈值（MB） |
| `ls_fds_warn` / `ls_fds_crit` | `3000` / `4500` | 核心引擎打开文件数预警与高危阈值 |
| `brain_idle_hours` | `6` | 会话目录进入空闲归档资格的最小闲置小时数 |
| `brain_png_archive_threshold` | `250` | 触发空闲会话图片无损归档的最小 PNG 数量 |
| `cli_db_keep_newest` | `20` | 始终保留不归档的最新 `antigravity-cli` 会话数据库数量 |
| `cli_db_min_age_hours` | `48` | 陈旧 CLI 会话数据库触发无损归档的最小闲置小时数 |
| `auto_archive_idle_brain_pngs` | `true` | 是否自动无损归档空闲会话的高密度图片缓存 |
| `auto_archive_stale_cli_dbs` | `true` | 是否自动无损归档陈旧命令行会话数据库 |
| `auto_cleanup_orphan_sidecars` | `true` | 是否自动回收脱离主程序的 `PPID=1` 残留辅助进程 |
| `auto_heal_launcher_mem_limit` | `true` | 启动器更新后是否自动补回 `GOMEMLIMIT` / `GOGC` 守护参数 |
| `enable_notifications` | `true` | 高风险内存膨胀或句柄逼近上限时是否弹出 macOS 桌面提醒 |

## 开发、CI/CD 与自动发版

### 本地常用命令

```bash
npm test            # 运行全套 Node.js 单元测试
npm run verify      # 校验三处清单版本号一致、全部脚本语法及零本地隐私路径泄漏
npm run pack:plugin # 在 dist/ 下构建标准插件安装包（.tar.gz、.zip 与 SHA256SUMS.txt）
npm run release:dry # 演练补丁号升版流程（不改动文件与 Git 状态）
```

### 持续集成（`.github/workflows/ci.yml`）

每次推送 `main` 分支或提交 Pull Request 时自动执行：

1. **跨平台矩阵测试**（`ubuntu-latest` 与 `macos-latest`，Node.js `20` & `22`）：运行 `npm run verify` 与 `npm test`。
2. **插件打包完整性校验**：执行 `npm run pack:plugin` 生成 `.tar.gz`、`.zip` 与 `SHA256SUMS.txt`，并验证压缩包解压结构与 `plugin.json`。

### 自动发版推送（`.github/workflows/release.yml`）

支持两种全自动发版方式：

1. **GitHub Actions 页面一键发版（`workflow_dispatch`）**：
   - 打开仓库 **Actions -> Release -> Run workflow**。
   - 选择升级类型（`patch` / `minor` / `major`）或直接指定语义化版本号。
   - 流水线自动同步升级 `package.json`、`plugin.json`、`sidecars/memory-guard/sidecar.json` 版本号，提交并推送回 `main`，自动打上 `vX.Y.Z` 标签、跑完校验测试、构建 `.tar.gz` / `.zip` / `SHA256SUMS.txt` 并发布正式 GitHub Release 与更新日志。
2. **本地命令行打标签自动发版**：
   ```bash
   npm run release:patch   # 自动同步三处清单版本、提交并创建 vX.Y.Z 标签
   git push origin main --follow-tags
   ```

## 目录结构

```text
agy-memory-guard/
├── .github/workflows/
│   ├── ci.yml                     # 跨平台 CI 矩阵测试与打包校验
│   └── release.yml                # 自动升版、打包与 GitHub Release 发布流水线
├── assets/
│   └── logo.svg                   # 纯色对称矢量插件图标
├── lib/
│   ├── cdp-gc.mjs                 # Electron CDP 页面堆检测与温和 V8 回收
│   ├── collector.mjs              # 零侵入进程、句柄、虚拟内存与请求速率采集
│   ├── config.mjs                 # 原子配置读写与边界参数校验
│   ├── guard-service.mjs          # 核心守护编排与定时自愈循环
│   ├── healer.mjs                 # 无损归档与还原、启动器守护、孤儿进程清理
│   ├── launchd.mjs                # macOS LaunchAgent 状态读取、开关与手动巡检
│   ├── panel-ui.mjs               # Token 鉴权本地服务与右侧实时监控辅助面板
│   ├── paths.mjs                  # 跨平台 Antigravity 目录路径解析
│   ├── settings-view.mjs          # Antigravity 原生「设置 -> 内存守护」页面
│   ├── titlebar-bridge.mjs        # 对话顶栏常驻图标与原生设置菜单桥接
│   └── ui-foundation.mjs          # 共享原生设置设计令牌、Solar 图标与 Satin 加载器
├── scripts/
│   ├── pack-plugin.mjs            # 构建 dist/*.tar.gz、dist/*.zip 与 SHA256SUMS.txt
│   ├── release.mjs                # 语义化发版脚本（同步三处清单版本号与打标签）
│   └── verify-release.mjs         # 发布前版本一致性、语法与隐私路径自检
├── sidecars/memory-guard/
│   ├── main.mjs                   # Sidecar 启动入口
│   └── sidecar.json               # Antigravity Sidecar 清单
├── skills/memory-guard/
│   └── SKILL.md                   # 内置 Antigravity Agent Skill
├── test/                          # 单元与集成测试（node:test）
├── CHANGELOG.md
├── LICENSE
├── install.sh                     # 零依赖安装脚本（支持 --copy / --link）
├── uninstall.sh                   # 安全卸载脚本（支持 --keep-config）
├── package.json
└── plugin.json
```

## 开源协议

基于 [MIT](./LICENSE) 协议开源 © 2026 kittors
