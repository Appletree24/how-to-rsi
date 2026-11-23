# 阶跃星辰（StepFun）Agent 面经 × Pi 源码对照拆解

刷大模型与 Agent 开发岗面经时，**基座模型厂商**（如阶跃星辰 StepFun）和普通业务公司问的侧重点差异很大：

* 业务公司往往偏重 RAG 调优、业务工作流编排和 Prompt 工程；
* 阶跃星辰这类同时做基座模型（Step 系列）、Coding Agent（Step Code）、GUI Agent（Step-GUI / GUI-MCP）和深度研究（Step-DeepResearch）的团队，面试明显更硬核——**直接把 LangChain 套壳项目筛掉，重点拷打沙箱内外架构边界、Agent Loop 与 Rollout 容错、长上下文下的工具调用依赖、受限采样底层原理、评测防作弊，以及“模型和 Harness 为什么要协同演进”。**

这篇笔记把牛客、知乎、脉脉上高频出现的**阶跃星辰 Agent / 大模型应用开发面经真题**整理成 8 个核心问题，逐一对照 [Pi](https://github.com/earendil-works/pi) 的真实源码设计（覆盖单机 CLI `pi-coding-agent`、沙箱 `pi-codemode`、评测 `packages/evals` 与持久化运行时 `pi-durable` + `apps/p2`），帮你把“面经八股”升级成有代码细节、有工程取舍的回答。

---

## 1. 沙箱与隔离边界：模型 API、工具执行、代码沙箱分别在容器内还是容器外？

> **阶跃高频真题**：在涉及代码解释器或 Coding Agent 的系统里，沙箱是怎么设计的？**模型 API（及凭据）、Agent 进程、工具执行环境、代码沙箱分别放在容器内还是容器外？为什么这么划分（安全性、无状态、防 Hack、快速启停）？**

### 为什么阶跃爱问这题

一旦 Agent 跑在服务端、或者用于大规模评测与 RL Rollout，最怕两件事：一是沙箱里被 Prompt Injection 诱导执行命令，把宿主机环境变量里的 API Key 偷走；二是 Agent 在评测容器里“作弊”，直接翻硬盘读测试集答案或改评测脚本。

靠“正则拦截 `rm -rf`”或“前端弹确认框”挡不住 `python -c`、`base64 | sh`，在基座厂面试官眼里不算安全边界。

### Pi 的源码解法

Pi 在 `packages/coding-agent/docs/security.md`、`docs/containerization.md` 和 `packages/evals` 里给出了非常清晰的四层隔离选型，把 **Agent 进程、工具执行、凭据、评测脚本** 拆得明明白白：

```mermaid
flowchart LR
  subgraph Host["宿主机 (受信任边界)"]
    KEY["真实 Provider API Key / OAuth Token"]
    PROXY["凭据替换 Proxy / Inference Gateway"]
    PI_HOST["方案 B: Pi 主进程留宿主机 (Gondolin 模式)"]
  end

  subgraph Iso["隔离边界 (Docker Sandbox / OpenShell / Micro-VM)"]
    PI_IN["方案 A: 完整 Pi 进程 + 扩展 (仅拿占位符 Token)"]
    TOOLS["Bash / 文件读写 / 测试命令 (仅挂载工作区)"]
    QJS["pi-codemode: QuickJS 沙箱 (无 FS / 无网络 / 无 Node API)"]
    EVAL["Eval 防作弊: 用例与评分脚本归 root 不可读, 运行前永久降权 UID"]
  end

  KEY --> PROXY
  PI_IN -->|"带占位符发请求"| PROXY
  PI_HOST -->|"仅路由内置工具与 ! 命令"| TOOLS
  PI_IN --> TOOLS
  PI_IN --> QJS
  QJS -->|"只能经宿主桥接调用授权工具"| TOOLS
```

具体对比四种落地方案：

| 方案 | Pi 进程位置 | 工具与扩展位置 | 凭据放哪 | 工程取舍 |
|---|---|---|---|---|
| **Plain Docker** | 容器内 | 容器内 | 环境变量传入容器 | 简单直接，但容器内恶意命令可读到 API Key |
| **Docker Sandboxes** | 沙箱内 | 沙箱内 | **宿主机 Proxy 替换占位符** | 强隔离且真凭据永不进容器，生产推荐 |
| **OpenShell** | 本地/远程沙箱 | 沙箱内 | **Gateway 推理路由托管** | 文件/进程/网络/凭据全策略管控，适合远端无状态集群 |
| **Gondolin Micro-VM** | 宿主机 | 内置工具进微虚拟机 | 文件凭据留宿主机 | 保留宿主机交互体验；但非内置扩展仍在宿主机，需注意环境变量泄露 |

再补两个 Pi 里非常加分的工程细节：
1. **启动期 Project Trust（防进目录即中招）**：加载仓库 `.pi/extensions`、`.pi/mcp.json`、`.pi/skills` 前要求显式信任（存 `~/.pi/agent/trust.json`），防止 `cd` 进陌生仓库刚启动就被恶意扩展执行代码。
2. **评测容器防 Hack（`packages/evals`）**：每个 eval arm 启全新容器、独立 home 和 workspace；评测定义、fixture 和 Vitest 配置归 `root` 所有且不可读，Harness 启动后永久降权到普通 UID，防止 Agent 偷看答案或篡改评分逻辑。

### 面试答题要点

回答“放容器内还是容器外”时，直接拆成三条原则：
* **凭据与模型调用网关放容器外（宿主机/Proxy）**，沙箱只拿占位符或无鉴权内网出口，杜绝密钥泄露；
* **不可信代码与 Shell 工具放无状态容器 / Micro-VM 内**，用快照/预热池保快速启停，只挂最小工作目录并限网络；
* **评测与 RL Rollout 场景下，评分器与测试集放容器外（或 root 只读隔离）**，防 Reward Hacking。

---

## 2. Agent Loop 与多轮容错：参数报错、截断输出、并发写冲突、中途插话怎么办？

> **阶跃高频真题**：详细讲讲你读过或写过的 Agent Loop（类似 Codex / Harness 风格）。多轮工具调用中，工具报错、参数不合法、输出被截断或者运行中途需要纠偏，框架层怎么做容错与 Self-Correction？

### 面经常见盲区

大部分人只答 `while` 循环 + `max_steps` + Pydantic 报错回喂 LLM。但真正写过 Coding Harness 才会撞到下面几个隐蔽坑：
* 同轮返回多个 `edit`，并发改同一个文件互相覆盖；
* 模型撞到 `max_tokens`（`stopReason === "length"`），流式 JSON 容错解析器强行补了右括号，导致参数**看似合法实则内容被截断**，直接落盘会写坏代码；
* 中途 Abort 后，历史里残留没有配对 `toolResult` 的 `toolCall`，下一轮直接触发 API 协议报错；
* 跑长任务时用户想中途纠偏，或者想排队下发下一步指令。

### Pi 的源码解法

在 `packages/agent/src/agent-loop.ts` 与 `packages/coding-agent/src/core/tools/file-mutation-queue.ts` 中，Pi 把 Loop 做成了一个极简但边界严密的双层结构：

```mermaid
flowchart TB
  IN["新 Prompt 进入"] --> OUTER["外层循环 (处理 Follow-up 排队消息)"]
  OUTER --> INNER["内层循环 (处理 Tool Calls + Steering 中途纠偏)"]
  INNER --> PREP["prepareNextTurn (检查压缩) + declareToolChanges"]
  PREP --> LLM["transformContext -> convertToLlm -> 流式请求 LLM"]
  LLM --> STOP{"stopReason?"}

  STOP -->|"error / aborted"| RECOV["结束本轮, 交给上层决定重试或溢出恢复"]
  STOP -->|"length 且含 toolCall"| FAIL_LEN["全部拒执行! 合成截断错误 toolResult 让模型重发"]
  STOP -->|"正常且含 toolCall"| EXEC["并行执行工具 (同文件写按 realpath 串行排队)"]
  STOP -->|"纯文本结束"| STEER{"轮询 Steering 插话?"}

  FAIL_LEN --> STEER
  EXEC --> STEER
  STEER -->|"有插话或工具结果"| INNER
  STEER -->|"无"| FOLLOW{"轮询 Follow-up 队列?"}
  FOLLOW -->|"有"| OUTER
  FOLLOW -->|"无"| DONE["agent_end"]
```

核心工程细节：
1. **Steering vs Follow-up 双队列**：内层每轮工具结束就检查 `getSteeringMessages()`，允许用户中途纠偏立即生效；外层等 Agent 准备停下来时再取 `getFollowUpMessages()` 续跑下一任务。
2. **`length` 截断拒执行**：`failToolCallsFromTruncatedMessage()` 宁可全部返回错误提示模型重发，也绝不执行可能半截的工具调用。
3. **默认并行 + `realpath()` 文件写锁**：一轮里的多工具默认 `Promise.all` 并行（除非声明 `executionMode: "sequential"`）；文件修改统一经过 `withFileMutationQueue(path, fn)`，先 `realpath()` 归一化软链接——不同文件并行写，同一文件严格串行。
4. **参数校验自愈与中断完整性**：`validateToolArguments` 报错或 `beforeToolCall` 拦截都转成 `isError: true` 的 `toolResult` 回喂模型自修正；任何 `AbortSignal` 都会为已发出的 `toolCall` 补齐 `"Operation aborted"` 的 `toolResult`，确保消息序列永远合法。
5. **长链路崩溃续跑（`pi-durable`）**：如果像 Codemode 那样在一个工具里并发编排几十上百个子调用，中途进程崩了怎么办？`packages/durable/src/codemode/codemode.ts` 采用**确定性重放（Deterministic Replay）**：先落盘 `Start` 快照（时间戳、随机种子、沙箱指纹、初始 `store`），每收到一个子调用结果先记入有序 `Journal`；崩溃重启后按原快照重拉 QuickJS VM，把历史结果按原顺序重放进去，已创建的嵌套任务按 key `c1/c2` 重新挂载不重跑，检测到脚本路径分歧（divergence）立刻安全报错终止。

---

## 3. 长上下文压缩与记忆：如何压缩才能不丢 `tool_call_id` 依赖与早期细节？

> **阶跃高频真题**：Agent 跑了几十轮、调用十几次工具后上下文超长（超过 32k / 128k），怎么做历史压缩才能**不破坏工具调用依赖（`tool_call_id` 与下游参数引用）**？长周期任务里，哪些该进长期记忆、哪些该清空？

### 为什么这题很挑水平

普通滑动窗口一刀切下去，最容易出现两种事故：一是把 `assistant(toolCall)` 切掉了却留着 `toolResult`（直接 400 报错）；二是把早期读到的关键路径、变量名、报错行号在二次压缩中彻底磨没，导致 Agent 失忆循环踩坑。

### Pi 的源码解法

Pi 不做黑盒的自动向量记忆，而是把记忆拆成 **静态分层文件 + 按需 Skills + 树状日志 + 结构化压缩 + FTS5 精确回溯**：

```mermaid
flowchart TB
  subgraph Raw["Append-only 树状日志 (不删原始记录)"]
    direction LR
    P1["早期对话 u1..t1"] --> P2["保留前缀 u2..t3 (自 firstKeptEntryId 起)"]
    P2 --> CMP["CompactionEntry (summary + firstKeptEntryId + systemMessage + fileOps)"]
  end

  subgraph Rules["压缩硬约束 (compaction.ts)"]
    R1["切分点严禁落在 toolResult 上"]
    R2["单 turn 超预算 -> Split Turn 拆双摘要合并"]
    R3["serializeConversation: 去 thinking, toolResult 截断 2000 字符"]
    R4["跨轮继承前次 summary 与 read/modified 文件清单"]
  end

  subgraph Recall["压缩后找回细节 (apps/p2 plugins/history)"]
    direction LR
    HS["history_search: SQLite FTS5 (默认仅搜边界前)"] --> HR["history_read: 剥离 toolResult, 限 50KB, 引用块包裹防注入"]
  end

  P1 --> Rules
  Rules --> CMP
  Raw -.->|"异步增量索引 user/assistant 文本"| HS
```

核心工程细节：
1. **保协议合法的切分规则**：从尾部倒推 `keepRecentTokens`（默认 20k），只允许切在 user / assistant / bash / custom 消息边界，**绝不拆散 `toolCall` 与 `toolResult`**；单个 user turn 自己就超预算时走 **Split Turn**（历史摘要 + 当前 turn 前缀摘要合并）；`pi-durable` 的 `orderToolResults()` 还会按调用顺序重排并补齐缺失结果。
2. **防实体失忆的迭代摘要**：总结前用 `serializeConversation()` 转纯文本（丢弃 thinking block，toolResult 截断到 2000 字符），用固定模板（Goal / Constraints / Progress / Key Decisions / Next Steps / Critical Context）叠加前次摘要迭代生成，并把 `<read-files>` 和 `<modified-files>` 累计持久化进 `CompactionEntry.details`。
3. **视图与日志分离 + 溢出恢复**：遇到 provider 溢出时，先 append 一条 `context_edit` 将失败尝试从模型投影中隐藏（不删原始日志和计费），再压缩重试。
4. **“记什么、清什么”的清晰划分**：
   * 跨会话常驻规则放分层 `AGENTS.md`（含 git worktree 去重）；
   * 领域流程放 `SKILL.md`（首轮只露标题和描述，按需读正文）；
   * 分支探索用 `/tree` + `BranchSummaryEntry` 只带结论回主干，阶段切换用 `handoff` 开启干净上下文；
   * **压缩后丢了细节不靠猜、也不用向量库**：`apps/p2` 用服务端 SQLite FTS5 索引历史 user/assistant 文本，提供 `history_search`（默认只搜当前边界前）与 `history_read`（不返 toolResult、限 50KB、引用块防注入）按需翻账；长期管家 `Familiar` 把持久事实显式写成精简 JSON 存在 `CodemodeStoreDoc`（`familiar.notes`）里，且强约束“问实时状态必须调工具查，不许凭记忆答”。

---

## 4. Prompt Cache 与 Token 效率：长轨迹下怎么保缓存、算清成本账？

> **阶跃高频关注点**：Step Code / Step 5 等基座级 Coding Agent 非常强调长程任务的 Token 效率和低延迟。多轮交互里哪些操作会把 Prompt Cache 打穿？怎么把缓存和压缩配合起来？

### Pi 的源码解法

Pi 在缓存上的做法比“静态放前、动态放后”深两层：

```mermaid
flowchart LR
  subgraph S1["运行中保前缀"]
    A1["中途增删工具 / 改 Prompt Section"] --> A2["不改第 0 条 system, 尾部追加增量 system diff"]
  end
  subgraph S2["空闲期经济学续热 (cache-warmer.ts)"]
    B1["TTL 到期前检查期望净收益"] --> B2{"warmCost < missCost * P(继续) ?"}
    B2 -->|"是 且未超 30m 上限 / 未错截止线"| B3["发 max_tokens=1 续热"]
    B2 -->|"否"| B4["停止续热 (防变全价 cache write)"]
  end
  subgraph S3["冷缓存再压缩 (p2 Familiar)"]
    C1["缓存热时维持前缀"] --> C2["缓存自然过期 + 上下文大 -> 主动压缩"]
  end
```

1. **增量 System Message Patch**：运行中途工具集或 prompt section 变化（例如后台连上 MCP Server），不修改首条 system message，而是在尾部追加一条携带 `sections` diff 和 `toolsAdded`/`toolsRemoved` 的 system message，尽量保住前面已命中的前缀缓存；等真正压缩时再合并成完整的 `systemMessage` checkpoint。
2. **带经济学模型的 `CacheWarmer`**：在缓存过期前发 `max_tokens=1` 请求续热，但不是无脑保活——计算 `warmCost`、`missCost` 和 `continuationProbability`，收益低于阈值就停；设 30 分钟空闲上限与 1 小时总上限；定时器因休眠晚点超过 `refreshDeadlineAt` 直接放弃，防止把便宜的续热变成昂贵的全价 cache write。
3. **顺着缓存温度做压缩**：在 `p2` 的 `Familiar` 中，缓存热时不随便压缩破坏前缀，等空闲到缓存自然冷却且上下文较大时再主动压缩。

---

## 5. 从 GUI-MCP 到多 MCP Server：工具爆炸、大输出与副作用重试怎么治理？

> **阶跃特色考点**：阶跃推出了 **GUI-MCP**（把点击、滑动、输入、截图等 GUI 动作标准化为 MCP 工具，同时处理动态弹窗、弱网、主动追问与回滚）。面试常追问：接了大量 MCP 工具后，上下文爆炸、工具选错、单次返回过大以及接口超时重试怎么处理？

### Pi 的源码解法

Pi 在 `docs/mcp.md`、`docs/codemode.md` 和 `truncate.ts` 里的设计，正好能回答 MCP 规模化落地的四个核心问题：

```mermaid
flowchart LR
  LLM["模型"] -->|"默认仅 4 个内置工具"| B["read / bash / edit / write"]
  LLM -->|"exposure=direct"| D["少量高频 MCP 工具"]
  LLM -->|"exposure=deferred"| TS["tool_search 按需加载 (写入分支)"]
  LLM -->|"exposure=codemode (默认)"| CM["codemode (QuickJS 脚本编排)"]

  CM -->|"searchTools (BM25) / describeNamespace"| ALL["全部 MCP 工具 (不改首轮声明)"]
  ALL -->|"并发调用 + 脚本内过滤聚合"| CM
  CM -->|"精简结果返回 (默认 <= 10k tokens)"| LLM
```

1. **四级工具暴露 + 通配符细粒度覆写**：MCP 工具支持 `codemode`（默认，不占首轮声明）、`deferred`（配合 `tool_search` 按需加载并随分支保留）、`direct`（直接声明）、`hidden` 四级，支持 `toolExposure` 按通配符单独覆盖（如 `search_code: direct`、`get_*: codemode`、`delete_*: hidden`）。
2. **Codemode 下沉编排与清洗**：需要连续调多个接口再筛选时，模型写一段 JS 在 QuickJS 里 `Promise.all` 并发执行并过滤大 JSON，只把最终提炼的结果返回主上下文，既省多轮延迟又省 token。
3. **差异化截断 + 完整结果落盘**：`read` 用头截断（`truncateHead`），`bash` 用尾截断（`truncateTail`，保末尾报错栈），MCP 超 20KB 文本去中间留头尾；均按行和 UTF-8/UTF-16 字符边界安全切分，完整输出一律落盘临时文件并回传路径。
4. **严格的读写重试边界与工具注解**：MCP 只读操作（`list_mcp_resources` / `read_mcp_resource`）遇 HTTP 408/429/5xx 自动重试；普通 tool call **绝不盲目重试**（避免网络超时但服务端已执行的重复副作用）。针对类似 GUI-MCP 的高风险动作（支付、删除），可利用 MCP 协议的 `readOnlyHint`、`destructiveHint`、`idempotentHint` 注解，在 `tool_call` 钩子里触发人工确认或拦截。

---

## 6. 结构化输出与受限采样（Constrained Sampling）：底层怎么保证格式不出错？

> **阶跃底层原理真题**：结构化输出（Structured Outputs / JSON Mode）底层是如何强制模型遵循 Schema 的？除了 JSON 之外，在 Agent / Coding 场景还有什么玩法？

### 底层原理（必背清晰链路）

大模型的结构化输出**不是靠 Prompt 祈祷，也不是生成完再正则修补**，而是在 Decode 阶段做 **Grammar-Constrained Decoding（语法受限解码）**：

1. 把目标 JSON Schema 或 EBNF / Lark 语法预先编译成有限状态机（FSM）或下推自动机（CFG）；
2. 每生成一个 token 前，根据当前已生成前缀所处的语法状态，查出下一步所有**合法 token 集合**；
3. 构造 **Logit Mask**，把词表里所有非法 token 的 logit 置为 $-\infty$（概率归零），再做 softmax 和采样（推理引擎如 vLLM / SGLang 配合 xgrammar / llguidance 会做前缀掩码缓存和异步预计算，把额外延迟压到极低）。

### Pi 的进阶实战玩法（`packages/codemode/src/source.ts`）

一般人只知道用它约束 JSON，但 Pi 在 `codemode` 里给出了一个很聪明的实战用法：
* 如果让模型通过普通 JSON 工具参数传一大段 JavaScript 代码，字符串里满屏都是 `\"`、`\n`、`\\`，极易转义出错且白白消耗 token；
* Pi 直接给 `codemode` 挂了 Lark Grammar 受限采样：
  `constrainedSampling: { type: "grammar", variants: { openai_lark: CODEMODE_SOURCE_GRAMMAR } }`
* 这个极简 Lark 语法只约束结构形态（可选首行 `// @options: ...` + 换行 + 原始代码正文），让支持的模型直接吐**零 JSON 转义的纯 JS 源码**；到了宿主侧再用 `parseCodemodeSource()` 做严格的 JSON 选项和位置校验。

把“FSM/CFG Logit Mask 底层原理 + Pi 用 Lark Grammar 让模型直出未转义代码 + 宿主二次校验”讲完，这题直接满分。

---

## 7. 开放杀手题：基模这么强了，为什么厂商还要自己做 Harness？评测与数据飞轮怎么建？

> **阶跃高频开放题 + 评测真题**：
> 1. “大模型本身能力已经这么强了，开源的 Claude Code / Aider / Pi 也很多，为什么模型厂商还要自己做 Coding Agent 和 Harness？应用层还有什么好研究的？”
> 2. “非确定性的 Agent 怎么搭评测集和 Judge？怎么把执行链路反哺给模型训练？”

### 核心破题思路（结合 StepFun 公开架构与 Pi 实践）

模型和 Harness 不是“谁取代谁”，而是 **Co-design（协同演进）**：

```mermaid
flowchart LR
  M["基座模型 (Step 5 / 原子动作规划)"] --> H["官方 Harness (工具粒度 / 压缩 / 沙箱 / 容错)"]
  H --> OBS["全链路可观测 (Pi Telemetry / 阶跃内核级 eBPF 穿透沙箱)"]
  OBS --> EVAL["隔离配对评测 (确定性单测 + Checklist Judge + 防作弊容器)"]
  EVAL -->|"精准归因 Bad Case"| H
  OBS -->|"高质量成功与负样本轨迹 + Reward Signal"| RL["Agentic Mid-training / SFT / RL (GRPO 等)"]
  RL --> M
```

面试里可以从三个硬理由展开：
1. **模型与 Harness 强耦合**：同一套模型，换一套工具粒度（比如直接 4 工具 + Codemode vs 塞 50 个零碎工具）、换一套压缩切分边界和截断方式，SWE-bench / Terminal-Bench 分数和 Token 消耗能差出一大截。基模越强，越需要 Harness 把不必要的约束做减法，同时把底层工程边界（缓存、并发锁、崩溃重放）做扎实。
2. **高质量轨迹飞轮（Data Flywheel）**：做 Agentic RL（像 Step-DeepResearch、Step Code）最稀缺的不是静态 QA，而是**带真实环境反馈的长轨迹（包含试错、报错自愈、高质量负样本）**。只有掌握自己的 Harness 和沙箱，才能用无侵入可观测（例如阶跃用 eBPF 穿透容器串联 LLM 请求、意图与系统调用，Pi 通过 `packages/telemetry` 和 `pi-share-hf` 沉淀真实会话树）拿到干净的结构化 Reward Signal。
3. **可信的隔离评测体系（对照 `packages/evals`）**：
   * **分层判分**：能用代码/单测/Schema 断言判的绝不用 LLM Judge；开放式长任务（如研究报告）拆成 **Checklist-style Judge** 并用人工金标校准（算 Cohen's kappa / Spearman 相关）；
   * **防偏差与防作弊**：像 Pi `packages/evals` 那样跑配对 A/B（`without_docs` vs `with_docs`），重复跑交替顺序消顺序偏差，容器内评分脚本 `root` 只读并永久降权；任何异常/缺失 arm 阻塞整对统计，不拿残缺数据报虚高 lift。

---

## 8. 阶跃跨界高频补充：低温复读机、死循环与“少拆多 Agent”

牛客的阶跃面经里，还经常顺带追问三个偏实战的问题，用 Harness + 模型双视角回答最稳：

1. **低温下模型出现“复读机”或工具死循环怎么办？**
   * **解码/模型层**：除了调 `temperature`，可加 `repetition_penalty` / `frequency_penalty` / `presence_penalty`、n-gram 阻断，或在后训练阶段通过负样本与长度/重复惩罚治理；
   * **Harness 层**：记录工具调用签名历史，检测到连续重复无效动作时注入显式纠偏反馈（或通过 Steering 介入），同时给单任务设步数、token 预算和超时上限，避免无限空转。
2. **多 Agent 拆分为什么经常越拆越差？**
   * 核心原因是**有损交接（Lossy Handoff）**与上下文割裂导致重复探索、错误级联放大。
   * 借用 Pi 的四级克制阶梯：**固定流程先做 `SKILL.md` → 批量检索编排用 `codemode` → 需要隔离脏上下文再启无状态 `one-shot agent` → 真正跨目录长周期并行任务才拆独立 Session（如 `p2` 的 `Familiar` 调度）。**
3. **Agent 相比传统 Workflow 的本质区别？**
   * Workflow 的控制流由人写死（DAG/状态机），适合确定性强、路径收敛的链路；Agent 把**下一原子动作的决策权**交给模型，用环境 Observation 动态驱动循环。生产上最好的形态往往是**外层确定性骨架（沙箱、任务状态机、预算/安全护栏、确定性重放）包住内层非确定性决策循环**——这正是 `pi-durable` 的核心设计思想。

---

## 附：阶跃星辰 Agent 面试速查表

| 阶跃高频考点 | 面试官想听到的深度 | 可直接引用的 Pi 工程样本 |
|---|---|---|
| 沙箱内外边界 | 凭据不进容器、工具无状态隔离、防评测作弊 | Docker Sandboxes Proxy / OpenShell / Gondolin micro-VM / `evals` root 只读降权 |
| Agent Loop 与容错 | `length` 截断风险、并发写文件锁、中断补齐、中途插话 | `agent-loop.ts` 双层循环、`failToolCallsFromTruncatedMessage`、`withFileMutationQueue` |
| 长上下文压缩 | 不拆散 `toolCall/toolResult`、单 turn 超预算、实体防失忆 | 禁切 `toolResult`、Split Turn、去 thinking + 2000 字符截断、累计文件清单、`p2` FTS5 回读 |
| Prompt Cache | 中途改工具不打穿缓存、续热算账、冷热分离 | 尾部 system diff、`CacheWarmer` 期望收益与截止线、`Familiar` 冷缓存再压缩 |
| MCP / GUI-MCP | 大量工具不爆上下文、读写重试边界、风险注解 | 四级 `exposure` + `codemode` 沙箱过滤、头/尾差异截断落盘、只读重试/写不盲目重试 |
| 受限采样 | FSM/CFG 编译与 Decode Logit Mask 原理 + 非 JSON 实战 | `CODEMODE_SOURCE_GRAMMAR`（Lark 语法直出零转义 JS）+ 宿主二次校验 |
| 崩溃恢复与幂等 | 嵌套编排中途崩溃怎么不重跑副作用 | `pi-durable` Task checkpoint + Codemode `Start/Journal` 确定性重放与分歧检测 |
| Harness 与评测飞轮 | 模型与 Harness 协同、轨迹反哺 RL、防作弊对照评测 | `packages/evals` 配对容器评测 + `packages/telemetry`（对照阶跃 eBPF 全链路 Trace） |

> **面经实操补充**：阶跃星辰面试通常会深挖简历上 **1–2 个最核心项目**的 Bad Case、消融实验和 Trade-off，手撕环节除常规中等/困难算法题（滑窗、树、链表、DP）外，偏算法/模型侧岗位还可能考手写评测指标或损失函数伪代码（如 **BLEU、AUC、GRPO Loss**），工程侧岗位可能现场一起读开源 Harness/Rollout 源码聊设计。
