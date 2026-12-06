# Judge 与生成式奖励模型训练全景：从黑箱标量打分到 RL 推理裁判

> **核心命题**：在现代大模型研发栈中，Judge Model（裁判模型 / 生成式奖励模型）已经从离线打榜的“辅助量尺”，演变为决定策略模型（Policy Model）能力上限的**核心梯度源与推理期搜索导航仪**。当评测与后训练进入深水区，单纯靠 Prompt 调教闭源旗舰 API 既受制于高昂的 Token 账单、版本静默漂移与数据合规红线，也无法塞进十万步级的在线强化学习（GRPO / PPO）循环；而传统 Bradley-Terry 标量奖励模型（Scalar RM）又极易沦为长度、Markdown 排版与奉承话术的“表面特征拟合器”。**如何从零构建去偏数据集，并通过 SFT 蒸馏、DPO 自博弈与 RLVR（可验证奖励强化学习）训出既懂深度逻辑验算、又能抗住策略刷分的专用 Judge Model**，已成为连接评测工程与后训练对齐的关键枢纽。

本专题与站内三大相邻模块紧密咬合、互不重叠：
- 在 [评测工程全景（#eval）](#/eval/overview) 与 [EvalWays 科学性篇](#/evalways/evaluation-science-and-judge) 回答 **“如何科学使用与统计校准现成 Judge”** 的基础上，本专题下潜一层，回答 **“如何亲手训练与迭代那个 Judge 模型本身”**；
- 在 [Rubric RL 专题（#rubric-rl）](#/rubric-rl/overview) 聚焦 **“评价细则（Rubric）如何自动化生成并充当奖励规格”** 的基础上，本专题聚焦 **“承载判分逻辑的模型参数如何通过 SFT / DPO / GRPO 优化”**；
- 在 [大模型训练（#training）](#/training/overview) 与 [Ray 与 veRL 基建（#ray-verl）](#/ray-verl/overview) 剖析 **Policy 模型后训练与分布式执行** 的基础上，本专题补齐 **Reward / Critic / Verifier 侧的模型训练与在线协同服务拼图**。

```mermaid
flowchart TB
  Eval["评测专题 (#eval / #evalways)<br/>Prompt 裁判 · 统计校准 · 元评测指标"] -. "沉淀黄金验证集与偏差诊断" .-> J1
  Rubric["Rubric RL 专题 (#rubric-rl)<br/>细则生成 · 权重白化 · 奖励规格"] -. "提供结构化评价准则锚点" .-> J2

  subgraph Series["Judge 训练四篇核心脉络 (#judge-training)"]
    J1["01 · 数据合成与去偏配方<br/>(SynPref/HelpSteer3 · OffsetBias 六大偏置 · Swap 对称损失 · 难负例挖掘)"]
    J2["02 · SFT / DPO 专用小裁判蒸馏<br/>(JudgeLM · Prometheus 2 权重融合 · Self-Taught Evaluator 零人工自举 · Con-J)"]
    J3["03 · 推理型裁判与 RL 训练<br/>(DeepSeek-GRM/SPCT · J1 位置一致 GRPO · RM-R1 细则链 · JudgeLRM)"]
    J4["04 · 架构选型、元评测与生产部署<br/>(Scalar vs GenRM · RewardBench 2/RM-Bench/JudgeBench · veRL 在线蒸馏与缓存)"]
  end

  J1 --> J2
  J1 --> J3
  J2 --> J3
  J2 --> J4
  J3 --> J4
  J4 -. "输出高信度防刷分奖励流" .-> Train["Policy 后训练与 veRL 基建 (#training / #ray-verl)"]
```

---

## 一、裁判与奖励模型的技术演进四代谱系

围绕“模型架构如何表征偏好、训练目标如何驱动判别力、推理期能否通过算力换准确率（Test-Time Scaling）”三个核心维度，Judge 与 Reward Model 的训练范式经历了四代清晰跃迁：

| 代际与范式 | 输入输出形态 | 核心训练目标 | 代表工作 | 核心优势 | 致命短板与能力边界 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 判别式标量 RM**<br/>（Scalar / Multi-Obj RM） | `(x, y) → r ∈ ℝ`<br/>（末尾 Token 接线性头或 MoE 门控头） | Bradley-Terry 成对排序损失 / 多维回归损失 | `Skywork-Reward-V2`、`ArmoRM`、`Nemotron-RM` | 单次前向传播即可出分，吞吐极高，天然适配大规模在线 RL | 黑箱无解释；算力固定无法做推理期扩展；面对数学/代码隐蔽逻辑错误易退化为排版与长度打分器 |
| **2. SFT 评语蒸馏裁判**<br/>（Distilled Critique Judge） | `(x, y, [rubric/ref]) → critique + score/verdict` | 教师评语与裁决的交叉熵（Next-Token Prediction） | `JudgeLM`、`Prometheus 2`、`Auto-J`、`TIGERScore` | 7B–8B 即可本地低成本替代闭源 API；支持按需传入自定义 Rubric，可解释性强 | 受限于教师模型上限与分布内记忆；易习得“先下直觉结论、再编顺滑理由”的事后合理化（Post-hoc Rationalization） |
| **3. DPO / 自博弈对比裁判**<br/>（Contrastive & Self-Taught Judge） | `(x, y_A, y_B) → CoT + verdict` | 正负评语轨迹的 DPO / 迭代拒绝采样优化 | `Self-Taught Evaluators`、`Con-J`、`CLoud`、`GenRM` | 无需昂贵人工评语标注；通过对同一候选对的正误推理链做对比学习，大幅压低表面偏置 | 缺乏长程自我纠错与深度验算能力；在需要亲自推演多步公式或追踪复杂状态的硬核推理题上仍易翻车 |
| **4. RLVR 推理型裁判**<br/>（Reasoning Judge / ReasRM） | `(x, y) → <think> 自定原则+验算+反思 </think> + score` | 冷启动蒸馏（RFT） + 基于可验证裁决结果的在线 RL（GRPO） | `DeepSeek-GRM (SPCT)`、`J1`、`RM-R1`、`JudgeLRM` | 涌现动态原则生成、独立解题核对与自我推翻行为；支持并行采样 + `MetaRM` 投票实现 **Test-Time Scaling** | 生成数百至上千思考 Token 带来较高推理延迟，接入高频在线 RL 时需配合前缀缓存、长度惩罚或在线蒸馏 |

---

## 二、四篇内容路线图

| 篇目 | 核心定位与涵盖的重点内容 |
| :--- | :--- |
| [01 · 裁判训练数据工程：偏好与 Critique 合成、六大偏置根除与难负例挖掘](#/judge-training/data-synthesis-and-debiasing) | 原始偏好数据训练 Judge 必翻车的根因剖析；`HelpSteer3`、`Skywork-SynPref-40M` 人机协同清洗与对比式 Critique 合成；`OffsetBias / EvalBiasBench` 六大评估偏置（长度、具象化、空参考、续写、嵌套指令、熟悉知识）靶向构造反偏负例；位置交换对称损失、长度正交去偏与单步微篡改（Subtle Bug Injection）难负例工厂 |
| [02 · 轻量专用裁判微调：从 SFT 评语蒸馏到 DPO 自博弈迭代](#/judge-training/sft-dpo-judge-distillation) | 为什么企业必须自训 7B–14B 专用裁判；`JudgeLM` 参考答案随机丢弃（Reference Drop）防盲从；`Prometheus 2` 为什么“点对点 + 成对比较联合训练会互相拖累”，以及如何用**线性权重融合（Weight Merging）**同时刷新两类任务 SOTA；`Self-Taught Evaluators` 零人工标注自举闭环（`RewardBench 75.4 → 88.3`）；`Con-J` 对比评语 DPO、`CLoud` 双头架构，以及离散打分 Token 概率加权平滑（$\hat{r} = \sum s \cdot p(s)$）工程配方 |
| [03 · 推理型裁判与 RL 训练：用 GRPO / RLVR 锻造 CoT 生成式奖励模型](#/judge-training/reasoning-judges-and-rl-training) | SFT 评语“事后编理由”病灶诊断；把偏好判别转化为可验证奖励强化学习（RLVR）的统一数学形式；深度拆解四大标杆：**`DeepSeek-GRM` 的 SPCT（RFT 提示剥离冷启动 + 在线 GRPO + `MetaRM` 32 路投票扩展）**、**`J1` 合成可验证偏好对与 GRPO 组内双向位置一致性奖励**、**`RM-R1` 的 Chain-of-Rubrics（`<type>` 任务路由）** 与 **`JudgeLRM` 关系/裕度复合奖励**；专治 Judge RL 的槽位投机、过度思考（Overthinking）与单点/成对复杂度权衡 |
| [04 · 架构选型、元评测基准与生产级部署：从 RewardBench 2 到在线 RL 协同](#/judge-training/architecture-benchmarks-and-serving) | `Scalar RM` vs `Fast GenRM` vs `Reasoning Judge` vs `Agentic Judge` 四维选型决策矩阵；为什么 `RewardBench v1` 已饱和失真——详解 **`RewardBench 2`（Best-of-4 严苛协议）**、**`RM-Bench`（$3\times 3$ 风格×内容正交压力矩阵）** 与 **`JudgeBench`（客观硬核推理判别）**；生产推理加速（SGLang/vLLM 共享前缀 KV Cache、GenRM→Scalar RM 在线蒸馏）及 `veRL` 接入防梯度死区与金丝雀防刷分监控 |

---

## 三、按角色阅读指南

| 你的角色 | 建议优先阅读顺序 | 重点关注 |
| :--- | :--- | :--- |
| **评测平台 / 质量基建工程师** | `01 → 02 → 04` | `OffsetBias` 反偏负例构造、`Prometheus 2` 权重融合微调小裁判、Token 概率连续分提取、`RM-Bench` 与 `JudgeBench` 门禁验收 |
| **大模型后训练 / RL 算法研发** | `03 → 01 → 04` | `DeepSeek-GRM (SPCT)` 与 `J1` 的 GRPO 奖励函数设计、双向位置一致性防刷分、高奖励尾部区分度，以及 `veRL` 中异步 GenRM 服务与蒸馏提速 |
| **数据合成 / 自改进（RSI）研究者** | `02 → 03 → 01` | `Self-Taught Evaluators` 零人工标签迭代自举、`MetaRM` 推理期算力扩展（Test-Time Scaling）、单步微扰难负例自动生成管线 |

---

## 四、术语与符号约定

为保持四篇连载中数学推导与工程术语严格一致，统一采用以下符号约定：

- **输入与候选集**：记用户指令（含上下文）为 $x$；单点评估（Pointwise / Direct Assessment）输入单个候选回答 $y$，成对比较（Pairwise Ranking）输入有序候选对 $(y_A, y_B)$，其中真实人类或客观验证器偏好的胜出项记为 $y_w$（chosen），落败项记为 $y_l$（rejected）。
- **判别式标量奖励模型（Scalar RM）**：记为 $r_\phi(x, y) \in \mathbb{R}$，在 Backbone 最后一个有效 Token 的隐藏状态上通过线性映射层（或如 `ArmoRM` 的多目标向量 $\mathbf{r} \in \mathbb{R}^K$ 乘上下文门控权重 $\mathbf{g}(x)$）直接输出连续实数标量。
- **生成式裁判 / 生成式奖励模型（GenRM / Generative Judge）**：记为策略分布 $\pi_\theta(z, \hat{v} \mid x, \mathcal{Y})$，其中 $\mathcal{Y}$ 为单回答 $\{y\}$ 或双回答 $(y_A, y_B)$，$z$ 为中间生成的评价原则、评分细则或思维链评语（Principle / Rubric / Critique / `<think>`），$\hat{v}$ 为最终结构化裁决（离散分档 $s \in \{1,\dots,10\}$ 或胜负标签 $\{A, B, \text{Tie}\}$）。
- **位置一致性（Position Consistency）**：对成对裁判，记正向输入 $(x, y_1, y_2)$ 的预测胜者为 $f(x, y_1, y_2) \in \{1, 2\}$，交换槽位后的输入 $(x, y_2, y_1)$ 预测胜者为 $f(x, y_2, y_1)$。只有当两次调用指向**同一个实体回答**且与真值一致时，才计入严格交换准确率（Strict Swap-Consistent Accuracy）。

---

## 五、核心论文与开源工作索引

下表汇总本专题深度拆解与对照引用的 17 项代表性研究，所有论文编号与实验指标均已逐一核验：

| 论文 / 工作 | 机构与年份 | 方向分类 | 一句话核心贡献 | 对应章节 |
| :--- | :--- | :--- | :--- | :--- |
| [JudgeLM](https://arxiv.org/abs/2310.17631) | BAAI 等 (ICLR 2024) | SFT 专用裁判 | 系统提出位置交换增广、参考答案引入与随机丢弃（Reference Drop），奠定开源微调裁判范式 | [第 02 篇](#/judge-training/sft-dpo-judge-distillation) |
| [Prometheus 2](https://arxiv.org/abs/2405.01535) | KAIST / AI2 等 (EMNLP 2024) | SFT + 权重融合 | 构建 `Feedback/Preference Collection`，发现分开微调单点与成对裁判再做**线性权重融合**全面胜过联合训练 | [第 02 篇](#/judge-training/sft-dpo-judge-distillation) |
| [ArmoRM](https://arxiv.org/abs/2406.12845) | UCSD / RLHFlow (2024) | 多目标标量 RM | 将黑箱标量拆解为 19 维可解释绝对评分头 + MoE 上下文动态门控聚合，并显式做长度去相关修正 | [第 01 篇](#/judge-training/data-synthesis-and-debiasing) & [第 04 篇](#/judge-training/architecture-benchmarks-and-serving) |
| [OffsetBias & EvalBiasBench](https://arxiv.org/abs/2407.06551) | NCSoft (EMNLP 2024) | 数据去偏工程 | 诊断裁判六大表层偏置，通过强弱模型错位构造“表面光鲜但实质错误”的反偏负例集 | [第 01 篇](#/judge-training/data-synthesis-and-debiasing) |
| [Self-Taught Evaluators](https://arxiv.org/abs/2408.02666) | Meta FAIR (2024) | 零人工迭代 DPO | 靠指令降级合成对比回答 + 多轮评语采样迭代 DPO，零人工标注将 `Llama-3-70B` 在 RewardBench 从 `75.4` 推至 `88.3` | [第 02 篇](#/judge-training/sft-dpo-judge-distillation) |
| [Critique-out-Loud (CLoud)](https://arxiv.org/abs/2408.11791) | MosaicAI / MIT 等 (2024) | 评语增强标量 RM | 融合 LM 生成头与标量价值头：先自回归写出显式自然语言评语，再条件于评语预测标量奖励 | [第 02 篇](#/judge-training/sft-dpo-judge-distillation) |
| [Generative Verifiers (GenRM)](https://arxiv.org/abs/2408.15240) | Google DeepMind (ICLR 2025) | 生成式验证器 | 将奖励建模重构为 Next-Token Prediction，联合训练解题生成与 CoT 验证并结合多数投票扩展算力 | [第 02 篇](#/judge-training/sft-dpo-judge-distillation) |
| [Con-J](https://arxiv.org/abs/2410.03742) | 上海交大 / 腾讯等 (ICLR 2025) | 对比评语 DPO | 在同一偏好对上采样正误相反的对比评语并用 DPO 训练纯生成式裁判，消除独立价值头的表面特征过拟合 | [第 02 篇](#/judge-training/sft-dpo-judge-distillation) |
| [JudgeBench](https://arxiv.org/abs/2410.12784) | UC Berkeley 等 (ICLR 2025) | 客观推理元评测 | 聚焦知识、数学、代码与逻辑硬核客观真值对，揭露非推理裁判在困难辨析上逼近随机猜测的短板 | [第 04 篇](#/judge-training/architecture-benchmarks-and-serving) |
| [RM-Bench](https://arxiv.org/abs/2410.16184) | 清华 KEG 等 (ICLR 2025) | 细微差异与风格基准 | 构建简洁/纯文本详尽/Markdown 详尽 $3\times 3$ 风格正交矩阵，量化裁判抗排版干扰的真实内功 | [第 01 篇](#/judge-training/data-synthesis-and-debiasing) & [第 04 篇](#/judge-training/architecture-benchmarks-and-serving) |
| [Skywork-Reward](https://arxiv.org/abs/2410.18451) & [V2](https://arxiv.org/abs/2507.01352) | 昆仑万维 Skywork (2024–2025) | 数据治理与标量 RM | 从 8 万精品去偏配比演进至 `SynPref-40M` 人机协同两阶段清洗管线，树立 `0.6B–8B` 标量 RM 标杆 | [第 01 篇](#/judge-training/data-synthesis-and-debiasing) & [第 04 篇](#/judge-training/architecture-benchmarks-and-serving) |
| [JudgeLRM](https://arxiv.org/abs/2504.00050) | 斯坦福 / 复旦等 (2025) | 推理型裁判 RL | 用包含格式、关系顺序与分数裕度的结果驱动奖励做强化学习，证明推理密集型判分任务上 RL 显著超越 SFT | [第 03 篇](#/judge-training/reasoning-judges-and-rl-training) |
| [DeepSeek-GRM (SPCT)](https://arxiv.org/abs/2504.02495) | DeepSeek / 清华 (2025) | 推理期扩展 GenRM | 提出自我原则评语调优（RFT + 在线 GRPO），输出 `Principle → Critique → Score`，配合 `MetaRM` 过滤投票达 `90.4` | [第 03 篇](#/judge-training/reasoning-judges-and-rl-training) |
| [RM-R1](https://arxiv.org/abs/2505.02387) | UIUC / UCSD 等 (2025) | 细则链推理 RM | 提出 Chain-of-Rubrics（CoR），按任务类型路由“先自己做题核对”或“自拟聊天细则逐条评估”，两阶段蒸馏 + RLVR | [第 03 篇](#/judge-training/reasoning-judges-and-rl-training) |
| [J1](https://arxiv.org/abs/2505.10320) | Meta FAIR (2025) | 思考型 Judge RL | 将可验证与不可验证任务统一转为合成偏好对，系统消融单点/成对输出头并在 GRPO 中内建双向位置一致性约束 | [第 03 篇](#/judge-training/reasoning-judges-and-rl-training) |
| [HelpSteer3](https://arxiv.org/abs/2505.11475) | NVIDIA (2025) | 多域偏好与反馈集 | 覆盖 STEM、代码与多语言的高质量人工偏好、自然语言反馈（Feedback）与编辑修订（Edit）三合一训练底座 | [第 01 篇](#/judge-training/data-synthesis-and-debiasing) |
| [RewardBench 2](https://arxiv.org/abs/2506.01937) | Allen AI (2025) | 第二代 RM 元评测 | 采用全新人类未见 Prompt 与 `1 正 + 3 负` 四选一严苛协议，显著提升与下游 Best-of-$N$ 及 PPO/GRPO 训练收益的相关性 | [第 04 篇](#/judge-training/architecture-benchmarks-and-serving) |
