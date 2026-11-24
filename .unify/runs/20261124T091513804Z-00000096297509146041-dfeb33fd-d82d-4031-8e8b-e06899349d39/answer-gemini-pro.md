`apps/p2` 并不是当前 `how-to-rsi` 仓库里的目录，而是 **Pi 仓库**中的一个**自托管多会话 Agent 工作台（Web & TUI）**。你本机对应的源码目录在 [apps/p2](file:///Users/bytedance/pi/apps/p2)。

### 1. 基本定位
- **架构底座**：基于 `pi-durable`（负责持久化对话日志、任务状态机与崩溃恢复）和 `chord`（插件运行时）构建，见 [README.md](file:///Users/bytedance/pi/apps/p2/README.md#L8-L10) 和 [package.json](file:///Users/bytedance/pi/apps/p2/package.json#L21-L34)。
- **当前状态**：[README.md](file:///Users/bytedance/pi/apps/p2/README.md#L3-L6) 明确标为 **EXPERIMENTAL 原型**，数据格式和 API 随时可能变动，后续会被替换。

### 2. 主要形态与能力
- **服务端 + Web / TUI 客户端**：
  - 本地自托管服务（[server.ts](file:///Users/bytedance/pi/apps/p2/src/hosts/server.ts)，默认监听 `127.0.0.1:8788`），通过浏览器访问；
  - 终端客户端（[tui.ts](file:///Users/bytedance/pi/apps/p2/src/hosts/tui.ts)），支持本地直连、反向代理远程访问或通过 Radius 中继连接。
- **Chord 插件化功能**（位于 [plugins](file:///Users/bytedance/pi/apps/p2/plugins)）：
  - **多会话与子 Agent**：`sessions`、`subagents`、`conversations`、`tree`、`sharing`
  - **历史回溯与全文检索**：`search`（SQLite FTS5 索引）、`history`（`history_search` / `history_read` / `history_handoff`）
  - **长期管家**：`familiar`（跨会话调度，配合显式持久化笔记）
  - **执行与集成**：`codemode`、`terminals`、`envs`（远程 SSH 环境）、`mcp`、`discord` 等

### 3. 在本仓库（`how-to-rsi`）中的上下文
当前仓库的 [pi.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi.md#L22-L43) 和 [pi-interview.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi-interview.md#L144-L162) 里提到的 `apps/p2`，指的就是这个相对 Pi 仓库根目录的路径，主要用来说明 Pi 如何从单机 CLI（`pi-coding-agent`）演进到持久化多会话服务，以及它“不用向量库、靠 SQLite FTS5 + 受限历史工具 + Familiar 显式笔记”的记忆设计（见 [pi.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi.md#L208-L243)）。

---

你这次带了 `/plan`，如果接下来打算围绕 `apps/p2` 做具体任务（例如深入分析某个插件、补充到 `how-to-rsi` 文章里，或者在本地运行/修改它），告诉我你的目标，我再帮你起草详细方案。
