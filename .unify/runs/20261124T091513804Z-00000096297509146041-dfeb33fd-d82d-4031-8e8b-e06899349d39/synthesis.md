## 共识与依据

- `apps/p2` **不是 `how-to-rsi` 仓库自己的目录**，而是 **Pi 仓库根目录下的子应用**；文章里写 `apps/p2` 时，是相对于 Pi 仓库根路径。Codex（第2段）gemini-4-neon-medium（第1段）
- 它是 Pi 的**自托管多会话 Agent 工作台**，提供 Web 和 TUI 两种客户端，用来创建、切换多个 Agent 会话，查看任务进度，搜索历史对话。Codex（第1段）gemini-4-neon-medium（第1段）gemini-4-neon-medium（第6段）
- 架构上：`pi-durable` 负责会话/任务持久化与崩溃恢复，`chord` 提供插件运行时，`p2` 是上层工作台。Codex（第1段）gemini-4-neon-medium（第3段）
- 项目 README 明确标为 **EXPERIMENTAL 原型**，数据格式和 API 可能变动，后续会被替换。Codex（第2段）gemini-4-neon-medium（第4段）
- 本机源码在 `~/pi/apps/p2`，即 `/Users/bytedance/pi/apps/p2`。Codex（第2段）gemini-4-neon-medium（第1段）
- 回答2补充了具体形态：服务端在 `src/hosts/server.ts`，默认监听 `127.0.0.1:8788`；TUI 在 `src/hosts/tui.ts`；插件包括 `sessions`、`subagents`、`conversations`、`tree`、`sharing`、`search`、`history`、`familiar`、`codemode`、`terminals`、`envs`、`mcp`、`discord` 等。gemini-4-neon-medium（第6段）gemini-4-neon-medium（第7段）
- 在 `how-to-rsi` 的文章语境里，它主要用来说明 Pi 从单机 CLI 演进到持久化多会话服务，以及其“SQLite FTS5 + 受限历史工具 + Familiar 显式笔记”的记忆设计。gemini-4-neon-medium（第9段）

无实质分歧；回答2是回答1的细化。上述具体文件、端口和插件列表来自回答者对本地 `README.md`、`package.json`、`server.ts`、`tui.ts` 等的读取转述，我本轮未重新执行命令逐行复核。

## 最终答案

`apps/p2` 是 **Pi 仓库里的一个实验性、自托管的多会话 Agent 工作台**，不是 `how-to-rsi` 仓库自己的目录。你在 `how-to-rsi` 文章里看到 `apps/p2`，它指的是相对于 **Pi 仓库根目录**的路径；本机对应源码在 `/Users/bytedance/pi/apps/p2`，也就是 `~/pi/apps/p2`。Codex（第2段）gemini-4-neon-medium（第1段）

它的作用可以概括为：把多个 Agent 会话放到一个工作台里管理——通过浏览器 Web 界面或终端 TUI 创建、切换会话，查看任务进度，搜索以前的对话。底层由 `pi-durable` 保存会话和任务状态，`chord` 提供插件运行时，`p2` 本身是上层界面和工作台。Codex（第1段）gemini-4-neon-medium（第3段）gemini-4-neon-medium（第6段） 具体能力包括多会话、子 Agent、对话树、分享、SQLite FTS5 全文检索、历史回溯、跨会话调度的 `familiar`，以及终端、远程环境、MCP、Discord 等集成。gemini-4-neon-medium（第7段）

需要注意：它的 README 明确标为 **EXPERIMENTAL 原型**，数据格式和 API 随时可能变化，后续会被替换，所以更适合当作 Pi 的探索性组件，而不是稳定产品。Codex（第2段）gemini-4-neon-medium（第4段） 在 `how-to-rsi` 的文章里，它主要被用来说明 Pi 如何从单机 CLI 演进到持久化多会话服务，以及其记忆设计。gemini-4-neon-medium（第9段）
