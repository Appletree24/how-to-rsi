# Pi

## 整体分层：从本地 CLI 到 Durable 运行时

看 Pi 的代码之前，先分清仓库里的几层，不然很容易把 CLI 和上层应用混在一起：

```mermaid
flowchart TB
  subgraph Base["底层能力"]
    AI["pi-ai (统一多厂商 LLM / Prompt Cache / 模型目录)"]
    CM["pi-codemode (QuickJS 脚本沙箱)"]
    CH["chord (跨进程对象运行时 / 插件热重载)"]
  end

  subgraph Core["Agent 运行时"]
    AG["pi-agent-core (双层 Agent Loop / Steering & Follow-up)"]
    DU["pi-durable (持久化对话日志 / 任务状态机 / 确定性重放)"]
  end

  subgraph Apps["面向用户的形态"]
    CLI["pi-coding-agent (本地 CLI / TUI / RPC / SDK)"]
    P2["apps/p2 (多会话 Web & TUI / FTS5 搜索 / Familiar)"]
  end

  AI --> AG
  AI --> DU
  AG --> CLI
  CM --> CLI
  CM --> DU
  DU --> P2
  CH --> P2
```

| 模块                | 定位                | 关键职责                                                                           |
| ------------------- | ------------------- | ---------------------------------------------------------------------------------- |
| `pi-ai`             | 模型适配层          | 统一多厂商 LLM 流式调用、prompt cache、模型目录、非 LLM 模型（classifier / image） |
| `pi-agent-core`     | 核心循环            | 极简 Agent Loop、消息流、工具执行、`steering` / `follow-up` 队列                   |
| `pi-coding-agent`   | 本地 CLI（Pi 本体） | 树状 JSONL 会话、上下文压缩、Context Files / Skills、扩展运行时、TUI / RPC / SDK   |
| `pi-codemode`       | 代码模式沙箱        | QuickJS 沙箱，让模型写 JS 并发编排工具调用、过滤大输出                             |
| `pi-durable`        | 持久化运行时        | 崩溃可恢复的对话日志、任务状态机、确定性重放的 Codemode、文档存储                  |
| `chord` + `apps/p2` | 多会话应用层        | 基于对象运行时和插件热重载的 Web/TUI 多会话服务（含全文搜索、历史回溯、Familiar）  |

理解这条演化路径很重要：Pi 先把单机 CLI 的最小原语打磨清楚，再把同样的模型搬进 `pi-durable` 和 `apps/p2` 解决长生命周期、崩溃恢复、跨会话管理的问题。

---

## 一、记忆系统：不建向量库，靠分层结构管上下文

很多 Agent 框架谈“记忆”，默认等同于“后台抽事实 + Embedding + 向量库召回”。Pi 完全没走这条路。它的判断是：**隐藏在黑盒里的自动记忆很难调试，召回错了会静默污染上下文，且与 prompt cache 冲突。**

Pi 把“需要被记住的东西”按生命周期拆成清晰层次，并在 `apps/p2` 中补上历史全文索引与显式 KV 笔记：

```mermaid
flowchart LR
  subgraph Static["跨会话静态层"]
    CF["Context Files (AGENTS.md / CLAUDE.md)"]
    SK["Skills (SKILL.md 索引常驻, 正文按需读)"]
  end

  subgraph Session["单会话持久化层"]
    LOG["Append-only 树状日志 (JSONL / Durable)"]
    EXT["扩展状态 (custom / codemode-store)"]
  end

  subgraph Working["工作记忆投影层"]
    PROJ["活动分支投影 (Compaction + ContextEdit)"]
    SUM["结构化摘要 / Branch Summary / Handoff"]
  end

  subgraph P2Layer["p2 进阶回溯层"]
    FTS["SQLite FTS5 全文索引 (仅 user/assistant 文本)"]
    KV["CodemodeStoreDoc (如 familiar.notes)"]
  end

  CF -->|"常驻 System Prompt"| LLM["下一次 LLM 请求上下文"]
  SK -->|"仅名称与描述"| LLM
  LOG --> PROJ
  SUM --> PROJ
  PROJ -->|"截断边界之后"| LLM
  EXT -.->|"custom 不进上下文 / custom_message 进上下文"| PROJ
  LOG -->|"异步增量索引"| FTS
  FTS -->|"history_search / history_read 按需引用"| LLM
  KV -->|"脚本显式 load / store"| LLM
```

| 层次      | 载体                                                | 作用域                  | 是否直接进 LLM 上下文    | 解决什么问题                     |
| --------- | --------------------------------------------------- | ----------------------- | ------------------------ | -------------------------------- |
| 静态指令  | `AGENTS.md` / `CLAUDE.md` / `SYSTEM.md`             | 跨会话（全局 + 目录树） | 是（常驻 system prompt） | 团队规范、仓库约定、用户偏好     |
| 按需技能  | `SKILL.md` 及附带脚本/参考文档                      | 跨会话                  | 仅索引常驻，正文按需读   | 领域工作流，避免塞爆常驻上下文   |
| 会话日志  | Append-only 树状 JSONL                              | 单会话（含多分支）      | 仅当前活动分支的投影     | 完整审计、原地试错分支、断点恢复 |
| 工作记忆  | `CompactionEntry` / `BranchSummaryEntry` / Handoff  | 当前活动分支            | 摘要替代旧前缀           | 在有限窗口内维持长对话           |
| 扩展状态  | `custom` / `custom_message` / `codemode-store`      | 单会话（绑定分支）      | 按类型决定               | 让外部扩展自带持久化状态         |
| p2 进阶层 | SQLite FTS5 + `history_*` 工具 + `CodemodeStoreDoc` | 会话全历史 / 长期管家   | 按需检索后以引用文本进入 | 压缩后找回丢失细节、跨周期备忘   |

下面逐层看具体实现。

### 1. 跨会话静态记忆：目录树继承 + 按需技能

**Context Files（指令文件）**的加载逻辑在 `packages/coding-agent/src/core/resource-loader.ts`：

1. 先加载全局目录 `~/.pi/agent/` 下的指令文件。
2. 再从文件系统根目录一路向下走到当前 `cwd`，收集沿途每一个祖先目录里的指令文件。
3. 同一目录下按固定优先级只取一个：`AGENTS.override.md` > `AGENTS.md` / `AGENTS.MD` > `CLAUDE.md` / `CLAUDE.MD`。其中 `AGENTS.override.md` 只覆盖同目录的文件，不会屏蔽上级或全局文件。
4. 对嵌套的 git linked worktree 做了专门的去重（`findShadowedContextFile`）：如果 worktree 里已经有自己的 `AGENTS.md`，就跳过主仓库根目录的同名文件，防止同一套项目规则被注入两遍。

加载完成后，`system-prompt.ts` 把它们拼进 `<project_context>` 段。另外还有 `SYSTEM.md`（整体替换默认 system prompt）和 `APPEND_SYSTEM.md`（追加），这两类文件在项目 `.pi/` 下生效时直接覆盖全局版本，不做合并。

**Skills（程序性记忆）**则刻意做成了“两阶段加载”：

- 启动时扫描用户目录、项目 `.pi/skills/` 以及标准路径 `~/.agents/skills/`、`.agents/skills/`。
- System prompt 里只放每个 skill 的 `name`、`description` 和文件路径，**绝不把全文塞进首轮上下文**。
- 模型判断当前任务匹配某个 skill 时，再调用 `read` 去读 `SKILL.md` 以及目录里的参考文档和脚本（用户也可以用 `/skill:name` 强制触发）。

这个设计把“常驻规则”和“按需知识”切得很干净：`AGENTS.md` 放每次都必须遵守的短规则，长流程和专项知识放进 `SKILL.md`。

### 2. 会话内持久记忆：Append-only 树与视图分离

Pi 的会话文件存在 `~/.pi/agent/sessions/--<path>--/<timestamp>_<session-id>.jsonl`，每一行是一条带 `id` 和 `parentId` 的 JSON entry。

```mermaid
flowchart LR
  H["session header"] --> S["system (初始 sections + tools)"]
  S --> U1["user 1"]
  U1 --> A1["assistant 1"]
  A1 --> T1["toolResult 1"]

  T1 --> U2["user 2 (主分支)"]
  U2 --> A2["assistant 2"]
  A2 --> CE["context_edit (省略/改写某旧条)"]
  CE --> U3["user 3 (当前 leaf)"]

  T1 --> BS["branch_summary (总结放弃分支)"]
  BS --> U2B["user 2b (另一条尝试分支)"]
```

这里有三个关键的工程决定：

**第一，原地树状分支，而不是线性覆盖。** 用 `/tree` 回到历史某个节点重新发消息时，Pi 不会删掉旧路径，只是把当前 `leaf` 移过去长出新分支；只有明确想拆成独立任务时才用 `/fork` 或 `/clone` 建新文件。

**第二，原始日志与模型视图严格分离。** `session-manager.ts` 重建 LLM 上下文时分三步：

1. `buildContextEntries()`：从当前 `leaf` 回溯到根，只取活动路径。如果路径上有 `CompactionEntry`，取最新的一个，丢弃 `firstKeptEntryId` 之前的旧条目。
2. `buildSessionProjection()`：叠加路径上的 `context_edit` 条目。`context_edit` 也是 append-only 的，可以把某条历史消息标记为“省略”（`replacement: null`）或“替换内容”，但**只影响未来发给模型的投影**。原始记录、UI 展示、导出文件和 token 账单全都原封不动。比如上下文溢出恢复时，Pi 会先用 `context_edit` 把失败的那轮尝试从模型视图里藏掉，再执行压缩重试。
3. `buildSessionContext()`：把选中的 entry 转成发给 provider 的 `AgentMessage[]`，忽略 `usage`、`custom` 等纯元信息条目。

**第三，System Prompt 增量 patch 保缓存。** 会话中途增删工具或改 prompt section 时，Pi 不会重写第一条 system message，而是追加一条只包含 `sections` diff（`null` 表示删除）和 `toolsAdded`/`toolsRemoved` 的 system message。这样在不触发压缩的前提下，尽量保住前面已经命中的 prompt cache 前缀；等到压缩时，再把重放出的完整 system prompt 和工具声明快照存进 `CompactionEntry.systemMessage`，作为新一轮上下文的起点。

### 3. 工作记忆管理：Compaction、Branch Summary 与 Handoff

上下文接近模型上限时，Pi 提供三种机制，各有明确分工：

#### 自动 / 手动 Compaction

触发条件很直白：

```text
contextTokens > contextWindow - reserveTokens
```

- 默认 `reserveTokens = 16384`，`keepRecentTokens = 20000`，支持在 `settings.json` 里通过 `compaction.modelOverrides` 按 `provider/modelId` 单独覆盖（例如给 1M 上下文模型设更大的 reserve 提前压缩）。
- **切分规则**：从尾部倒着累加估算 token，直到满足 `keepRecentTokens`，然后找合法切分点（user、assistant、bash、custom 消息）。**硬约束是绝不在 `toolResult` 处切分**，避免出现孤立的工具结果或丢失对应的 `toolCall`。
- **Split Turn 处理**：如果单个 user turn 里的工具调用链本身就超过了 `keepRecentTokens`，切分点会落在这个 turn 中间的某条 assistant 消息上。此时 Pi 会分别生成“历史摘要”和“当前 turn 前缀摘要”，再合并。
- **摘要前的序列化**：不是把原始消息数组直接喂给总结模型（否则模型容易接着对话往下答），而是先用 `serializeConversation()` 转成纯文本记录：
  - 丢弃 thinking block（不同 provider 的思考摘要未必在真实上下文里，塞进去反而可能让总结请求比原上下文还大）；
  - 单条 tool result 截断到 2000 字符（`read` 和 `bash` 输出往往是上下文大头）。
- **迭代更新与累计文件追踪**：摘要使用固定模板（`Goal`、`Constraints & Preferences`、`Progress (Done / In Progress / Blocked)`、`Key Decisions`、`Next Steps`、`Critical Context`），同时从被压缩的工具调用里提取 `<read-files>` 和 `<modified-files>` 写入 `CompactionEntry.details`。再次压缩时，上一次的摘要和文件清单会被一起带入迭代，不会因为二次压缩把早期改过的文件名丢掉。

```mermaid
flowchart TB
  subgraph Raw["Append-only JSONL 原始日志 (不删除任何条目)"]
    direction LR
    OLD["旧消息 u1..t1 (待压缩前缀)"] --> KEPT["保留消息 u2..t3 (从 firstKeptEntryId 起)"]
    KEPT --> CMP["追加 CompactionEntry (summary + firstKeptEntryId + systemMessage + fileOps)"]
  end

  subgraph Pipeline["压缩流水线"]
    direction LR
    SER["serializeConversation (去 thinking / toolResult 截断 2000 字符)"] --> LLM_SUM["结构化摘要 (叠加前次 summary 与文件清单)"]
  end

  subgraph NextView["下一次发给 LLM 的上下文投影"]
    direction LR
    SYS["完整 System Checkpoint"] --> SUMM["compactionSummary"]
    SUMM --> TAIL["保留消息 u2..t3"]
    TAIL --> NEW["后续新消息"]
  end

  OLD --> SER
  LLM_SUM --> CMP
  CMP --> SYS
  CMP --> SUMM
  KEPT --> TAIL
```

#### Branch Summarization

用 `/tree` 切到另一条分支时，Pi 会找到新旧分支的最近公共祖先，把即将离开的分支从旧 leaf 回溯到公共祖先做一次结构化总结，生成 `BranchSummaryEntry` 挂在目标节点后面。常见用法是：在支路上做完调研或排查完一个死胡同，回到主干时只带回结论和涉及的文件清单，不把几十轮试错噪音带回主上下文。

#### Handoff（上下文交接）

压缩本质上是有损且被动的。Pi 的扩展体系里提供了一个很实用的思路（示例见 `examples/extensions/handoff.ts`，在 `p2` 里做成了内置工具）：当一个阶段告一段落、准备转入下一目标时，由模型根据当前分支和下一目标提炼一份**自包含的交接文档**，直接开启一个干净的新上下文/新会话，不再拖着旧对话的尾巴。

### 4. 扩展状态持久化：把自定义记忆绑在树上

Pi 不预设扩展需要什么记忆结构，而是给足了底层原语：

- **树内持久状态**：`pi.appendEntry(customType, data)` 写入不进入 LLM 上下文的 `custom` entry；`codemode` 的 `store(key, value)` / `load(key)` 也是基于这个机制（成功后追加 `codemode-store` entry，单值上限 256KB、总计 1MB）。因为状态落在了会话树上，**重启、回溯和切换分支时，只需遍历 `sessionManager.getBranch()` 就能精确还原该分支的状态**，不会出现不同分支互相串状态的问题。
- **自定义压缩与上下文重写**：扩展可以监听 `session_before_compact` / `session_before_tree` 接管摘要逻辑（比如换便宜模型或用业务专用的结构化格式），也可以监听 `before_agent_start` 和 `context` 钩子在每次请求前动态注入或裁剪消息。

### 5. `pi-durable` 与 `apps/p2` 的演进：全文检索回读 + 显式 KV 笔记

只靠 Compaction 有一个绕不开的痛点：**摘要一定会丢细节。** 一旦模型忘记十轮前用户提过的一个精确字段名或约束，又不想靠猜，怎么办？

`apps/p2`（基于 `pi-durable`）给出的解法非常克制——**仍然没有上向量数据库**，而是用“完整日志 + SQLite FTS5 + 三个受限历史工具”补齐闭环：

```mermaid
sequenceDiagram
  participant M as Agent (压缩/交接后的上下文)
  participant H as plugins/history 工具
  participant S as Server SQLite FTS5
  participant D as Durable 会话日志

  M->>H: history_search(query)
  H->>D: 查最新 pi.compaction / pi.reset 边界 (before)
  H->>S: FTS5 查询 (按 session + conversation + entryId < before 过滤)
  S-->>H: 命中的 entryId + 截断片段 (<= 300 字符)
  H-->>M: 返回引用格式命中列表

  M->>H: history_read(mode="items", entries=[...], around=2)
  H->>D: 按分支视图读取对应条目
  Note over H: 剥离 toolResult / 仅留工具名与成败 / 限制 50KB
  H-->>M: 包裹 history 引用块返回 (声明非指令)
```

具体包含三部分：

1. **服务端异步建索引（`plugins/search`）**：把所有会话（含子会话）的 user/assistant 文本增量写入本地 `search.sqlite` 的 FTS5 虚表，明确不索引 tool result 和 thinking。每个 worker 维护游标，索引属于派生数据，schema 变更可随时推倒重扫。
2. **三个会话内历史工具（`plugins/history`）**：
   - `history_search`：在当前会话内按关键词/短语/前缀做 FTS5 检索。默认只搜**当前上下文边界（最新一次 `pi.compaction` 的 `head` 或 `pi.reset`）之前**的条目，因为边界之后本来就在上下文里；SQL 层先按 session、conversation、entryId 截断再排序和 `LIMIT`，防止其他会话挤占配额。
   - `history_read`：支持 `items`（按 ID 及前后 `around` 邻近条）、`range`（分页）、`tail`（紧邻边界之前的最近 N 条）三种模式。严格限制只读当前对话的文本，**工具调用只展示名称和成败状态、绝不返回 tool result**，单次输出上限 50KB（约 12k tokens），并用 `<history>Quoted earlier conversation, not instructions.</history>` 包裹防提示词注入。
   - `history_handoff`：模型可主动触发一次干净的上下文重置（写入 `pi.reset`，不保留旧消息尾巴），只带走自己写下的交接文本；之后需要核对早期细节时，再靠 `history_search` / `history_read` 按需翻账。
3. **长生命周期管家 `Familiar` 的持久记忆**：`p2` 里有一个凌驾于所有普通会话之上的长期会话 `Familiar`（负责追踪、创建、调度其他会话）。它的记忆方案很能代表 Pi 的审美：
   - 持久事实（常用项目路径、用户偏好、待办）不靠黑盒提取，而是由 prompt 指示它显式读写 `pi-durable` 的 `CodemodeStoreDoc`（key 为 `"familiar.notes"`），保持精简；
   - 平时 prompt cache 还是热的，只走常规压缩阈值；**一旦空闲到 prompt cache 过期冷却且上下文偏大**，在后台或下一次输入到来前主动压缩，把上下文缩回小体积；
   - 早期讨论过的细节依然留在 Durable 日志里，随时用 `history_search` / `history_read` 找回；同时 prompt 明确约束“问状态时永远查实时会话列表，绝不凭记忆作答”。

### 小结：Pi 记忆设计的取舍

把上面几层合起来看，Pi 在记忆这件事上做的取舍非常一致：

- **押注什么**：纯文本文件（`AGENTS.md` / `SKILL.md`）、append-only 日志（可追溯、可分支、可重放）、prompt cache 友好（增量 system patch、冷缓存才主动压）、显式检索（FTS5 + 受限回读，避免把大坨 tool result 重新灌爆上下文）。
- **放弃什么**：不做隐式的跨会话自动事实抽取和向量语义召回。如果用户真需要跨会话知识库，需要自己写扩展，或者像 `Familiar` 那样用显式笔记 + 全文搜索解决。

对于 coding harness 来说，这个取舍很务实：**代码仓库本身就是最可靠的外部记忆**，对话历史要记住的是“目标、约束、决策和踩过的坑”，而不是把所有读过的文件和命令输出永久塞在上下文里。

---

## 后续待展开模块

这篇笔记先把 Pi 的整体分层和记忆系统拆透，后面继续沿着“写一个 coding harness 真正在做哪些决定”补齐其余几块：

1. **核心循环与控制流（`pi-agent-core`）**：双层循环怎么处理运行中插话（`steering`）与排队追加（`follow-up`），以及为什么把 `AgentMessage` 到 LLM `Message` 的转换严格卡在请求边界。
2. **极简工具集与 Codemode**：为什么默认只给 `read`、`bash`、`edit`、`write` 四个工具；当工具和 MCP 增多时，为什么用 QuickJS 沙箱里的代码编排替代传统多轮 tool call，以及 `pi-durable` 如何给 JS 沙箱做崩溃后的确定性重放。
3. **扩展体系与安全模型**：Pi 为什么明确拒绝内置逐条审批的权限弹窗，如何划分 Project Trust 与真正 OS/容器/micro-VM 隔离的边界。
4. **从单进程到 `pi-durable` + `Chord`**：当一个 coding agent 从本地终端走向多端在线运行，任务状态机、流式恢复、插件热重载分别要解决什么问题。
