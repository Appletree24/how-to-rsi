# AI Agent 架构师面试体系化导读 · 从基础术语到系统设计与工程实战

> [!IMPORTANT]
> 本模块将高频 AI / Agent 架构师与算法工程面试考点系统化整理为 **7 篇实战手册**，涵盖 **124 个核心术语速查** 与 **480+ 高频面试问答/追问**。建议不要死记硬背标准答案，而是用 **"架构定调 → 核心权衡 → 生产反例 → 关键追问"** 四步法作答。

---

## 一、全篇知识地图（7 篇结构）

```mermaid
flowchart TB
    G["01 · AI 核心术语 124 词<br/>(G1–G8 八大板块速查)"] --> F["02 · Agent 基础与系统设计<br/>(双闭环 / 6层架构 / 幂等隔离 / Leader视角)"]
    F --> M["03 · 记忆、规划、工具与工作流<br/>(CoT-ReAct / 三级记忆 / FC-MCP / 状态机)"]
    F --> C["04 · 上下文工程与 RAG<br/>(Context Engineering / 混合检索 / GraphRAG / Rerank)"]
    M --> P["05 · Coding、Multi-Agent 与生态协议<br/>(Harness / SWE-bench / A2A-MCP / 语音全双工)"]
    C --> P
    P --> E["06 · 企业部署、安全合规与底层原理<br/>(vLLM-PagedAttention / 沙箱防注入 / Transformer-LoRA)"]
    E --> S["07 · 系统设计实战与 2026 前沿陷阱<br/>(6大场景端到端设计 / Context-First / 高频踩坑与手撕)"]
```

---

## 二、七篇导航与重点索引

| 序号 | 专题文章 | 覆盖核心内容 | 适用对象 / 面试轮次 |
| :---: | :--- | :--- | :--- |
| **01** | [AI 核心术语 124 词全解](#/interview/ai-glossary-124) | G1–G8 八大领域：模型结构、后训练对齐、推理提示、RAG 检索、Agent 编排、多模态语音、评测基准、推理引擎与并行 | 全员速查 / 一面基础校准 |
| **02** | [Agent 基础、系统设计与 Leader 视角](#/interview/agent-foundations-and-system-design) | ChatBot vs Agent、双闭环、L0–L5 自主谱系、6 层企业架构、Skill 定义、多租户与幂等重试、高并发与容灾、技术选型与团队建设 | 一二面 / 架构设计 / 三面与总监面 |
| **03** | [记忆、规划、工具调用与工作流编排](#/interview/memory-planning-tools-and-workflows) | Planning/Reflection、长短时记忆与向量+图谱存储、Function Calling/Tool Use 健壮性、DAG 与确定性工作流编排 | Agent 核心工程面 |
| **04** | [上下文工程与 RAG 系统深潜](#/interview/context-engineering-and-rag) | 上下文窗口治理（压缩/隔离/路由/缓存）、RAG 全链路（切块、BM25+Vector 混合检索、Rerank、GraphRAG、Lost in the Middle） | RAG 与长上下文架构面 |
| **05** | [Coding、Multi-Agent 与生态协议（含语音多模态）](#/interview/coding-multi-agent-and-protocols) | Coding Agent Harness、Patch 与沙箱验证、Multi-Agent 通信与防死锁、MCP 与 A2A 协议分工、实时语音全双工与打断 | 前沿 Agent / 多智能体专项面 |
| **06** | [企业级工程部署、安全合规与 LLM 底层原理](#/interview/enterprise-serving-security-and-llm-internals) | vLLM / PagedAttention / Continuous Batching / 量化、Prompt Injection 防御与权限沙箱、Transformer / RoPE / KV Cache / LoRA | AI Infra / 安全合规 / 算法融合面 |
| **07** | [系统设计实战、2026 前沿与高频踩坑手撕](#/interview/system-design-cases-2026-frontiers-and-traps) | 客服/代码/深研/数据分析等典型系统设计、2026 前沿范式演进、高发反直觉陷阱与手撕工程题 | 系统设计轮 / 终面压轴 |

---

## 三、架构师回答四步法（通用解题模板）

面对任何开放式架构或工程面试题（如 *"如何设计企业级多租户 Agent 平台？"* 或 *"Agent 死循环怎么治理？"*），按以下 4 步展开可以在 3 分钟内拉开候选人差距：

1. **一句话定调（定义边界与本质）**：先界定问题所在的层级——是模型概率问题、状态管理问题，还是分布式工程问题。例如：*"Agent 的本质不是多轮对话，而是受状态机与预算约束的概率决策闭环。"*
2. **核心权衡（Trade-off Matrix）**：不要只给单一方案，至少给出两个维度的取舍——准确率 vs 延迟（TTFT/TPOT）、灵活性（自由 ReAct）vs 可靠性（确定性 DAG）、效果 vs Token 成本（路由/压缩/缓存）。
3. **生产反例（踩坑与护栏）**：主动点出没有约束时的失效模式——如重试导致重复扣款（需要幂等键 + 二阶段确认）、Prompt-only 记忆漂移（需要外置版本化 State）、跨节点推理死循环（需要最大步数 + 预算熔断 + 因果链去重）。
4. **关键追问预判**：收尾时主动抛出一句可深入的方向（如 *"如果我们聊到多租户隔离，重点在行级 `tenant_id`、向量库 Namespace 与凭证隔离……"*），把面试节奏掌握在自己手里。
