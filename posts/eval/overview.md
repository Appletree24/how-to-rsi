# 评测工程全景：从 LLM 质量校验到 Agent 闭环体系

> “Evals are the new PRDs.” —— 评测不是上线前跑一遍的成绩单，而是定义系统目标、约束运行时边界、牵引模型与工程协同演进的**反馈控制系统**。

当系统从单轮问答演进为自主规划、调用工具、维护记忆并改变外部状态的 Agent 时，传统以“静态参考答案”或“总分加权”为核心的评测范式会系统性失灵：单次跑通可能是运气，多组件协同让问题难以归因，长程运行更会暴露出时间维度上的策略与行为漂移。

本专题将大模型、Agent 与 AIGC 多模态评测的理论方法、统计校验、基础设施、垂类实战、工业视觉标准以及评训耦合、安全红队与线上闭环收束为一个**六幕十九篇**的完整体系：

```mermaid
flowchart TB
  subgraph Act1["第一幕：范式与体系"]
    A1["01 LLM Evaluation (基础方法论)"]
    A2["02 评测范式、能力标准与决策体系"]
    A19["19 Agent 大评测实践指南 (实践学科心法)"]
  end
  subgraph Act2["第二幕：核心工程支柱"]
    A3["03 评测集、任务触发器与仿真环境"]
    A4["04 评分细则、裁判设计与元评测"]
    A5["05 评测可信度、统计效率与归因飞轮"]
  end
  subgraph Act3["第三幕：基建与自动化"]
    A6["06 评测平台架构与 Agent-as-a-Judge"]
  end
  subgraph Act4["第四幕：垂类实战与业界图景"]
    A7["07 代码、应用生成与工作流评测"]
    A8["08 客服、搜索与多模态创作评测"]
    A9["09 业界体系对照与前沿 Benchmark 图谱"]
    A14["14 全球 AI 评测机构与五维评判标尺"]
  end
  subgraph Act5["第五幕：AIGC 视觉与多模态专项评测"]
    A10["10 AIGC 评测原子、轨迹与准出 SOP"]
    A11["11 图像生成与编辑评测标准手册"]
    A12["12 视频与成片创作评测标准手册"]
    A13["13 EvalMuse、结构畸变检测与 RM 防刷分"]
  end
  subgraph Act6["第六幕：算法评测进阶、安全红队与线上闭环"]
    A15["15 评训耦合、坍塌诊断与算力 Pareto"]
    A16["16 Tool/MCP、GUI、记忆与 MAS 专项实战"]
    A17["17 安全红队、对抗评测与反作弊取证"]
    A18["18 Harness 解耦、统计排名、A/B 与 EvalOps"]
  end

  A1 --> A2
  A2 --> A19
  A19 --> A3
  A2 --> A3
  A2 --> A4
  A3 --> A5
  A4 --> A5
  A5 --> A6
  A6 --> A7
  A6 --> A8
  A6 --> A10
  A7 --> A9
  A8 --> A9
  A9 --> A14
  A8 --> A10
  A10 --> A11
  A10 --> A12
  A11 --> A13
  A12 --> A13
  A5 --> A15
  A6 --> A15
  A8 --> A16
  A6 --> A17
  A5 --> A18
  A9 --> A18
  A19 --> A18
```

---

## 十九篇内容路线图

| 幕次 | 篇目 | 核心定位与解决的问题 |
| :--- | :--- | :--- |
| **第一幕：范式与体系** | [01 · LLM Evaluation](#/eval/llm-evaluation) | 信度与效度、好评测体系的 9 维判准、从零搭建 8 步、去污染检测、样本量估算、Judge 偏差、合成数据与配对 Bootstrap |
| | [02 · 从 LLM 到 Agent：评测范式、能力标准与决策体系](#/eval/agent-eval-paradigm) | 为什么 12 项加权 86.5 分照样翻车；三大范式转移与 `实现×架构` 二维空间；决策优先三层路由；业务决策点抽象；3×5 全维能力标准与量化阈值表 |
| | [19 · Agent 大评测实践指南：一门纯粹的实践学科](#/eval/agent-eval-empirical-guide) | 精读「葬AI × 凯一」实战长文：强耦合乘法不确定性、Compression vs. Decompression/Steer、先定维度再出题、可观测性优先与动态快照双轨、Harness 共生演化、字符级耦合组织真相与“斩杀线”失真批判 |
| **第二幕：核心工程支柱** | [03 · 评测集、任务触发器与仿真环境工程](#/eval/datasets-and-sandboxes) | EDD 与双轨题库；4 类行为触发器；Golden Set 6 步组合覆盖与 YAML Schema；`shadcn/ui lint` 6 步基准解剖；6 要素高保真沙箱、缓存污染红线与用户模拟器 |
| | [04 · 评分细则、裁判设计与元评测校准](#/eval/rubrics-judges-and-meta-eval) | Positive/Negative/Bottom-line 三段式 Rubric；7 类分歧归因与 GEPA；5 级判分锚点、数据溯源与 Judge Prompt；元评测混淆矩阵、HealthBench 实践与 5 轮校准记录 |
| | [05 · 评测可信度、统计效率与归因飞轮](#/eval/reliability-efficiency-and-flywheel) | `temperature=0` 非确定性根因；ICC 与重复次数公式；MultiPPI/Confidence Sequences/EarlyEval 降本；Span 观测、4×12 失败归因矩阵与 5 道研发门禁 |
| **第三幕：基建与自动化** | [06 · 评测基础设施：企业级平台架构与 Agent-as-a-Judge 实战](#/eval/eval-platform-and-agent-judges) | 四层评测平台与 40+ 算法算子；6 模块动态配额抢占调度与 Report Agent；跨平台集成模式；TANO 循环自治裁判智能体（MAS 交互确认与双路幻觉检测）；5 阶段数据合成反哺训练 |
| **第四幕：垂类实战与图景** | [07 · 垂类实战（上）：代码、应用生成与工作流 Agent 评测](#/eval/domain-coding-app-workflow) | 多端 Coding Agent（P2C/D2C 数据治理三板斧）；Vibe Coding 动态应用级验收（Web2Code + AaaV）；数仓 SQL 三档判分与 AST 流水线；多维表工作流 8 表仿真与广度×厚度×深度分层 |
| | [08 · 垂类实战（下）：客服、电商搜索与多模态创作 Agent 评测](#/eval/domain-cs-search-multimodal) | 智能客服意图链仿真、护栏与 11 维 Multi-Judger；电商运营与交易搜索；全模态视频创作评测与几何拟合；Agent-RL（LangGraph + GRPO + LightningRL）评估视频生成 |
| | [09 · 业界评测体系对照与前沿 Benchmark 图谱](#/eval/industry-landscape-and-benchmarks) | OpenAI / 百度 / 美团 / 京东 / Anthropic 六维工程横评；30+ 权威 Agent Benchmark 六大板块图谱；商业通用 Agent 深度搜索实测与典型失败剖析 |
| | [14 · 全球 AI 评测机构全景与五维评判标尺（2026）](#/eval/global-eval-orgs-and-standards) | 五维评估准则（专业深度、可信独立性、行业影响力、更新频率、可复现性）；15 家活跃机构横评矩阵与外部可复现基准索引 |
| **第五幕：AIGC 视觉与多模态专项评测** | [10 · AIGC 评测原子设计模式、轨迹归因与准出 SOP](#/eval/eval-atoms-and-release-sop) | 评测对象粒度化与 13 类非 PE 原子；`BGE-M3 + FAISS` 查重与 5 模块 Judge 范式；CodingAgent 轨迹 Schema；统计显著性前提、标准定性词表、G1/G2/G3 与红线 SOP |
| | [11 · 图像生成与编辑工业评测标准手册](#/eval/aigc-image-eval-standards) | V2.2 六大维度 1–5 锚点；i2i 有限创作空间 4.5 分封顶与跟拍 13 维演变路由；色偏/比例扣分与 9 大行业规范；8-Case 生图控变量实证（原生 RGBA、100 层 OCR 与多轮 MSE 漂移） |
| | [12 · 视频生成与成片创作工业评测标准手册](#/eval/aigc-video-eval-standards) | V2.0 `4 L1 × 8 L2` 解耦体系与标注标准差 `≤ 8` 质控；【保持】三阶影响铁律与 V2V 条件矩阵；成片 0–1 五档与音画/物理真实性原子细则；100% 规则脚本校验双防线 |
| | [13 · 多模态自动评测模型：EvalMuse、结构畸变检测与 RM 防刷分](#/eval/aigc-auto-eval-models) | `EvalMuse-40K` 与 1B `FGA-BLIP2`；`RAHF` 复现与 10K+ 像素级 V1→V3 演进；CVPR NTIRE Top-3 解耦 vs 联合架构权衡；4 大业务实证、VLM 盲区与“藏手式” RM Hacking 防护 |
| **第六幕：算法评测进阶、安全红队与线上闭环** | [15 · 评训耦合：面向 Agent RL 后训练的过程评测、坍塌诊断与算力 Pareto](#/eval/rl-coupled-eval-and-pareto) | Train–Eval 六维 Parity 审计；无偏 `pass@k` vs `pass^k` 四象限坍塌诊断与 Held-out Canary 防作弊；Test-Time Compute 归一化 Pareto 前沿与 Checkpoint 三级准出 |
| | [16 · 专项实战（补）：Tool/MCP、GUI/Browser、长程记忆与 Multi-Agent 评测工程](#/eval/domain-gui-memory-mcp-mas) | MCP 规模衰减曲线与等价多路径；GUI Grounding 与无头 OS/Web 沙箱；跨会话记忆五维矩阵与 Write→Retrieve→Use 归因；MAS 等预算基线、协调税、反事实归因与全双工语音 |
| | [17 · Agent 安全红队、对抗评测与 Benchmark 反作弊取证](#/eval/agent-safety-redteam-and-anticheat) | 间接注入、MCP 投毒与记忆污染五大攻击面；ASR vs FRR 成对构造与 HITL 摘要一致性；自动化红队与 Sandbagging 检测；六大沙箱执行态作弊与四步法医级排查 SOP |
| | [18 · 从离线到线上：Harness 解耦实验、统计排名模型、A/B 闭环与开源 EvalOps](#/eval/online-eval-harness-and-evalops) | `Model × Harness` $2 \times 2$ 因子分解；Cluster Bootstrap、BH-FDR 与 Bradley–Terry；Krippendorff $\alpha$ 与 Dawid–Skene；OOC、CUPED 与 6 类隐式信号；开源工具栈、VCR 回放与四元组 Lockfile |

---

## 按角色阅读指南

| 你的角色 | 建议优先阅读顺序 | 重点关注 |
| :--- | :--- | :--- |
| **Agent 算法评测工程师** | `02 → 19 → 05 → 15 → 16 → 17 → 18` | 决策三层路由、Compression vs. Steer 与实践心法、ICC/统计降本、Train–Eval Parity 与熵坍塌、MCP/GUI/记忆/MAS 专项、安全红队与反作弊、`Model × Harness` 解耦、Cluster Bootstrap 与 OOC 闭环 |
| **算法 / 模型研发** | `01 → 02 → 05 → 15 → 06 → 13` | 去污染、统计置信度与 `temperature=0` 波动、MultiPPI/EarlyEval、评训 Parity 与 `pass@k` 坍塌诊断、评测反哺训练数据合成、RL 奖励设计与防刷分 |
| **Agent 应用工程师** | `02 → 19 → 03 → 04 → 07/08/16 → 17` | 决策点反推、先定维度再出题与可观测性优先、行为触发器、数据溯源硬约束、高保真沙箱隔离、Coding/MCP/GUI/记忆专项口径与 HITL 行动安全防线 |
| **QA / 评测平台工程师** | `02 → 03 → 04 → 06 → 10 → 18` | 质量闸门 vs 比较维度分离、YAML 与 Judge Prompt 工程、元评测校准、原子化编排、准出红线 SOP、标注 Ops 与开源 EvalOps 栈 |
| **AIGC / 多模态视觉工程师** | `08 → 10 → 11 → 12 → 13` | 图像与视频工业 MOS/GSB 细则、i2i/跟拍/成片红线与脚本质检、`FGA-BLIP2` 与结构畸变 RM 工程实战 |
| **技术负责人 / PM** | `02 → 19 → 05 → 09 → 14 → 10` | 决策优先评估 7 问清单、字符级强耦合下的团队分工与“斩杀线”误区辨析、研发 5 道防线门禁、G1/G2/G3 发布准出 SOP、业界主流体系边界、全球评测机构可信度与商业水位 |
