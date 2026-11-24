**很像，属于“同一代 Agent Harness 演进方向下的近亲”，但严格来说不是同一个层次的东西。**

如果你说的 `dsh` 是 **DeepSeek Harness (`@deepseek-ai/dsh`)**，那你这个直觉非常准——两者在形态和架构审美上有很多重合点，但定位边界和底层哲学不同。

---

### 一、为什么看下来非常像？（高度趋同的地方）

1. **产品形态趋同：从单机 CLI 走向本地/自托管多会话工作台**
   - `apps/p2`（[README.md](file:///Users/bytedance/pi/apps/p2/README.md)）把 Pi 变成一个常驻服务，提供 Web UI（默认 `127.0.0.1:8788`）和 TUI，管理多会话、子 Agent、项目分组、历史检索。
   - `dsh` 同样提供本地 Web UI（`dsh web`，默认 `127.0.0.1:3080`）以及终端/自动化模式，用来统一管理会话、工具执行过程与上下文状态。
2. **底层都走了“插件微内核 + 热重载”路线**
   - `p2` 架在自研的 **Chord**（[README.md](file:///Users/bytedance/pi/packages/chord/README.md)）上：所有能力拆成独立插件（`sessions`、`history`、`search`、`familiar`、`mcp` 等），支持运行时不停服热替换代码。
   - `dsh` 架在 **Cordis** 微内核上：主打“Everything is a plugin”，模型适配、工具、审批流、会话和界面都是声明式插件，卸载/热重载时自动回滚副作用。
3. **都押注 Append-only 持久化日志 + 崩溃恢复 + Prompt Cache 友好**
   - `p2` 底层用 `pi-durable` 做可恢复对话日志、任务状态机与确定性重放（见 [pi.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi.md#L1-L43)）。
   - `dsh` 同样以结构化 append-only 事件日志和自动 compaction 为核心，避免崩溃或热重载丢失任务状态，同时尽量保住 prompt cache。

---

### 二、它们本质上有哪些不同？

| 维度 | `apps/p2`（Pi 生态） | `dsh`（DeepSeek Harness） |
| :--- | :--- | :--- |
| **层级定位** | **上层实验性应用外壳**（官方标为 Prototype，会被替换）。Pi 的能力拆在 `pi-ai` / `pi-agent-core` / `pi-durable` / `pi-coding-agent` 等独立包里，`p2` 只是 `pi-durable + chord` 之上的工作台 UI | **完整的全栈 Agent Harness 框架本身**。通过不同 profile（`web` / `headless` / `sdk` / `acp`）直接覆盖 CLI、Web、SDK、自动化等全部形态 |
| **内核关注点** | **Chord 偏向“跨进程/跨端对象同步”**：重点解决 Server、Session Worker 子进程、浏览器、沙箱化 TUI 客户端之间的状态同步、多设备鉴权、远程环境与分享隔离 | **Cordis 偏向“单应用内万物皆插件的组合性”**：重点是零硬编码核心、可逆副作用和声明式覆盖，连 Agent Loop 本身都能被插件替换（社区甚至有把 Pi Loop 塞进 `dsh` 壳子跑的桥接插件） |
| **默认哲学** | **极简克制**：工具面小（默认核心 4 工具 + Codemode 编排）、不做内置逐条审批弹窗、靠 `AGENTS.md` + SQLite FTS5 + `Familiar` 显式笔记管理记忆 | **全功能可扩展底座**：开箱自带较完整的工具集、审批流/沙箱抽象和重型长程任务支持，更偏向通用的可定制 Harness 平台 |

---

### 一句话总结

- **像的地方**：两者都代表着 coding agent 从“一次性 CLI 脚本”进化到 **“持久化 + 插件可热重载 + 带 Web 工作台的常驻 Agent 运行时”** 的同一趋势。
- **不像的地方**：`dsh` 是一个**大而全的插件化 Harness 框架本体**；而 `p2` 只是 **Pi 体系里挂在 `pi-durable + chord` 上面的一个实验性多端工作台应用**（更偏重跨进程/多设备/远程协作与极简记忆设计）。
