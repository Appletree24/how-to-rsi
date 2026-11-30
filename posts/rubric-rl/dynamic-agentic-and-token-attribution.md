# 动态演化、Agentic 上下文验证与 Token 级精细归因

> 早期的 Rubric RL 默认“评价标准在训练开始前就已经写完”，但真实的强化学习是一个持续对抗的动态过程：模型跑过几百步后不仅会让静态 Rubric 快速饱和，还会发明出训练前根本没见过的新作弊手段；与此同时，把整段长回复或整条代码补丁压成一个粗粒度标量分数，会让多约束任务和长程 Agent 陷入“不知道哪几个 Token 或哪一步做错了”的信用分配迷雾。

本篇聚焦 Rubric RL 向**时间维度动态演化**、**Agentic 环境上下文扩展**与**Token 级空间下沉**的三大前沿突破：全面拆解 **Online Rubrics Elicitation**、**DR Tulu（RLER）** 与 **RLCER** 三类动态闭环，剖析面向软件工程补丁的 **Agentic Rubrics** 无执行验证器，并深入 **Rubrics to Tokens（RTT-GRPO）** 如何解决响应级奖励稀疏与长度偏置难题。

---

## 一、为什么静态 Rubric 必然撞墙

将离线固定的 Rubric 直接长期用于 on-policy RL，通常会在训练中后期遭遇三类结构性瓶颈：

1. **奖励信号饱和（Reward Saturation）**：当策略模型逐渐学会满足初始清单里的基础要求后，同一批 Rollout 之间在静态 Rubric 上全部拿高分，组内方差归零，GRPO 失去有效优势梯度。
2. **盲区与动态 Reward Hacking**：静态清单很难穷举模型在探索期涌现的投机行为——例如在搜索增强任务中直接**把检索 Trace 原封不动复制进正文来凑引文数量**，或在多轮对话中机械重复问题填充字数。
3. **长程与环境耦合任务的不可预知性**：在深度研究（Deep Research）和代码仓库修复（SWE）场景下，哪些论据算充分、哪些边界条件必须守住，高度依赖模型在检索或读库过程中实时碰到的上下文证据，无法在离线阶段静态写死。

---

## 二、三大动态演化范式：Online Elicitation、DR Tulu 与 RLCER

为了让评分标准与策略能力共同进化（Co-evolution），近期代表性工作分化出三条架构路径：

| 框架名称 | 演化触发源 | 核心机制 | 解决的核心痛点 |
| :--- | :--- | :--- | :--- |
| **[Online Rubrics Elicitation](https://arxiv.org/abs/2510.07284)**（Scale AI） | $\pi_{\text{current}}$ vs $\pi_{\text{ref}}$ 成对 Rollout 差异 | 裁判模型实时从新旧策略对比中引出解释偏好的新细则，去重后并入动态 Rubric 库 | 捕获训练中后期新出现的风格退化（如冗长、语气生硬）与投机捷径，库本身成为行为审计日志 |
| **[DR Tulu / RLER](https://arxiv.org/abs/2511.19399)**（AI2 等） | Query + 检索 Trace + 候选 Rollouts | 先依托搜索证据生成初始 `rubric_0`，再对 Rollout 双向追加 **Positive / Negative Evolving Rubrics** | 解决长文本 Deep Research 奖励饱和，既鼓励探索新有效证据，又精准惩罚“抄 Trace 凑引文”等作弊 |
| **[RLCER](https://arxiv.org/abs/2602.10885)**（ByteDance Seed） | 策略自生成 CoT + 结果真值一致性 | 合并策略模型与 Rubric 生成器，以“与答案一致且有区分度”定义有效 Rubric 比例来奖励生成器 | 打破外部强模型生成细则的闭源依赖，实现策略推理（$R_{\text{outcome}} + R_{\text{cot}}$）与细则生成联合自演化 |

```mermaid
flowchart TB
  subgraph Loop1["Online Elicitation (成对对比驱动)"]
    O1["采样 π_current vs π_ref 回答对"] --> O2["Judge 对比差异引出新细则"]
    O2 --> O3["去重并入 Dynamic Rubric Bank"]
    O3 --> O4["用最新细则库为新 Rollout 打分"]
  end

  subgraph Loop2["DR Tulu / RLER (证据与正负演化)"]
    D1["Query + Search Trace 生成初始 rubric_0"] --> D2["学生策略生成多条 Rollout"]
    D2 --> D3["Grubric 剖析优劣输出 Evolving Rubrics"]
    D3 -->|"Positive: 奖励新有效证据<br/>Negative: 惩罚凑引文等 Hacking"| D4["更新 Rubric Buffer 并优化下一轮 Policy"]
  end

  subgraph Loop3["RLCER (策略与生成器合体联合优化)"]
    R1["联合模型一次输出 N 条 CoT + 每条 K 个 Rubrics"] --> R2["独立 Verifier 打分"]
    R2 --> R3{"筛选有效 Rubric<br/>(与答案真值一致 + 具区分度)"}
    R3 -->|"有效 Rubric 比例"| R4["奖励 Rubric Generator 能力"]
    R3 -->|"R_cot + R_outcome"| R5["优化策略模型 CoT 推理"]
  end
```

### 2.1 Online Rubrics Elicitation：随策略演化的活体审计日志

Scale AI 提出的 **[Online Rubrics Elicitation](https://arxiv.org/abs/2510.07284)** 把原本离线的 Rubric 抽提直接嵌入 RL 主循环：

- 在每个训练迭代中，分别从当前策略 $\pi_{\text{current}}$ 与参考策略 $\pi_{\text{ref}}$（例如上一轮快照或略弱基线）为同一提示采样回答对 $(y_1, y_2)$；
- 强 LLM 判官对比两者差异，引出一组专门解释“为什么一个回答更胜一筹”的细粒度新标准，重点捕获细微的表达或逻辑差距；
- 新标准经过语义去重与增补后汇入 **Dynamic Rubric Bank**，随后用于评估当前策略的新一轮采样并输入 PPO / GRPO 更新。

在 `AlpacaEval` 与 `Arena-Hard` 上，在线演化方法一致超越了静态 Rubric 基线；更重要的是，**动态增长的 Rubric 库本身就是一份可审计的模型行为演化日志**，研究者可以清晰看见模型在第几步开始倾向“过度冗长”或“重复用户提问充字数”，以及系统是如何自动追加新细则将其扼杀在萌芽期的。

### 2.2 DR Tulu / RLER：面向深度研究的双向演化细则

针对需要多步检索、跨文档整合与严格引文支撑的长程 Deep Research 任务，**[DR Tulu（RLER, Reinforcement Learning with Evolving Rubrics）](https://arxiv.org/abs/2511.19399)** 构建了完整的数据、模型与 **MCP-based Agent 训练基础设施**，其核心是 `Grubric` 驱动的双向演化循环：

1. **检索冷启动生成**：`Grubric` 基于 `Query + Search Trace` 生成一套锚定外部真实检索证据的初始评分标准 `rubric_0`；
2. **Rollout 暴露探索与投机**：正在受训的学生 Agent 基于 Query 自主检索并生成多版本长报告；
3. **双目标生成 Evolving Rubrics**：`Grubric` 联合审视 `Query + rubric_0 + Rollouts`，产出两类演化细则：
   - **正向演化细则（Positive Rubrics）**：当某条 Rollout 探索出此前未预设但确实有价值的新知识点或论证路径时，提炼为新的正面标准予以激励，引导策略持续深入探索；
   - **负向演化细则（Negative Rubrics）**：当某条 Rollout 钻空子（例如直接复制粘贴 Search Trace 原文片段来伪造高引文数量）时，立刻生成一条负面标准专门扣分抑制。

这种正负双向的在线演化机制，精准破解了长文本科研生成中“静态标准覆盖不了新证据、也防不住新花招”的两难。

### 2.3 RLCER：合并策略与生成器，实现思维链自演化

在 **[Reinforcing Chain-of-Thought Reasoning with Self-Evolving Rubrics (RLCER)](https://arxiv.org/abs/2602.10885)** 中，研究者进一步省去了外部闭源 Rubric 生成器：

- **架构精简与耦合**：将**策略模型与 `Rubric-Generator` 合并为同一个模型**，仅保持 `Rubric-Verifier` 独立。单次前向阶段，联合模型针对输入问题 $Q$ 生成 $N$ 条带思维链（CoT）的回答及最终答案 $\hat{A}$，同时为其自身每条 CoT 生成 $K$ 条专属的自我评分细则。
- **有效 Rubric（Valid Rubric）筛选**：并非生成越多越好。系统用独立 Verifier 评估这些自生成 Rubric 后，只保留同时满足**“判分结果与真实答案对错（RLVR outcome）一致”**且**“在多条 Rollout 间真正具备区分度”**的条目作为有效 Rubric。
- **协同奖励分配**：将**有效 Rubric 的比例**直接作为生成器角色的奖励（迫使模型学会生成高质量、有判别力的自我评估标准），同时将**有效 Rubric 带来的思维链过程分 $R_{\text{cot}}$ 与最终结果分 $R_{\text{outcome}}$** 结合，共同优化策略主干。

---

## 三、Agentic 上下文验证器：SWE Agent 的无执行 Rubric

当场景从开放式问答进一步推进到**软件工程智能体（SWE Agent）**，评测与奖励设计面临一个极其现实的工程矛盾：跑一遍完整的仓库级单元测试（Docker 沙箱重建、依赖编译、测试套件运行）慢且算力昂贵；而不跑测试直接用黑盒分类器给代码 Diff 打分，又缺少仓库上下文，容易误判接口兼容性和隐蔽逻辑回归。

**[Agentic Rubrics as Contextual Verifiers for SWE Agents](https://arxiv.org/abs/2601.04171)** 给出了一条优雅的中间路线——**上下文感知的无执行验证（Execution-Free Verification）**：

1. **代码库上下文采集（Context Gathering）**：先派驻一个专家 `Rubric Agent` 像高级工程师一样阅读仓库结构、Issue 需求、PR 上下文、关联源文件与已有测试线索，为其生成一份结构化的代码库专属清单 **`rubric.yaml`**。
2. **无执行逐项验证（Execution-Free Patch Scoring）**：当 SWE Agent 输出候选补丁 `response.diff` 后，验证器无需每次启动完整单测沙箱，而是对照 `rubric.yaml` 从 **Bug 修复精确性、外部接口兼容性、边界条件处理与代码风格规范** 等维度逐条判定打分。
3. **Test-Time Scaling 与 RL 潜力**：在并行采样多份候选 Patch 的推理期扩展（Test-Time Scaling）场景下，Agentic Rubrics 提供了远比黑盒分类器更可靠、可解释的排序重排（Reranking）信号，在 `SWE-Bench Verified` 上显著超越强基线，并与真实单测结果保持高度一致——同时为后续 SWE Agent 的在线 RL 训练开辟了低成本中间奖励通道。

---

## 四、突破响应级粗粒度：Rubrics to Tokens（RTT-GRPO）

前述绝大多数工作都停留在 **Response-level（整段回答级）** 奖励：哪怕某条 Rubric 已经拆解得很细，最终聚合后依然只是给整条回答一个标量分数，再由 GRPO 原封不动地复制到回答中的每一个 Token 上。

上交大、阿里巴巴、浙大、上海创智学院与 GAIR 联合发表的 **[Rubrics to Tokens (RTT)](https://arxiv.org/abs/2604.02795)**（[开源工程与 Prompt 流程](https://github.com/TURLEing/Rubrics-To-Tokens)，注：开源了训练数据生成流程与 Prompt，未公开 Discriminator 权重与数据集）首次直击这一结构性缺陷，将 Rubric 奖励精细下沉到了 **Token 级别**。

### 4.1 Response-level Rubric RL 的三大症结

1. **奖励稀疏（Reward Sparsity）**：在 `RIFL` 等采用的 All-or-Nothing（AON）策略下，只有全部约束都满足才给 `1` 分。面对多约束复杂指令，初始模型几乎采样不出全对回答，全组零奖励导致梯度消失。
2. **奖励歧义（Reward Ambiguity）**：改用约束满足率（CSR）虽能给部分分，但“满足约束 1、2 而漏掉 3”与“满足约束 2、3 而漏掉 1”拿到完全一样的标量分，模型搞不清具体哪里做错了。
3. **Token 级信用错配**：GRPO 把整段回答的总优势值一视同仁地复制到全部 Token 上，导致大量与某条约束完全无关的词元也被强行加减权，极易引发训练震荡。

### 4.2 RTT-GRPO 核心架构与数学机制

```mermaid
flowchart LR
  Q["多约束指令 q"] --> Roll["策略采样 G 条 Rollout"]
  Roll --> RespEval["Response-level 评估<br/>规则验证器 (Hard) + LLM Judge (Soft)"]
  Roll --> Disc["Token-Level 相关性判别器 D_φ<br/>预测每个 token 对每条约束的相关概率 p_t"]
  RespEval -->|"单条约束成败信号"| Proj["奖励投射<br/>约束得分 × token 相关性概率"]
  Disc --> Proj
  Proj --> Norm["Intra-sample Token 组归一化<br/>(在单条回答内按约束标准化，消除长度偏差)"]
  RespEval -->|"标准组内归一化"| ResAdv["Response-level 优势 A_res"]
  Norm --> TokAdv["Token-level 优势 A_tok"]
  ResAdv --> Combine["优势聚合：A_sum = α·A_res + β·A_tok<br/>(默认 α=1, β=0.5)"]
  TokAdv --> Combine
  Combine --> GRPO["RTT-GRPO 策略更新 (含 Clipping & KL)"]
```

#### （1）Token-Level Relevance Discriminator（$D_\phi$）

给定一条原子约束 $c_i$ 和策略生成的回答序列 $y = (y_1, y_2, \dots, y_T)$，判别器 $D_\phi$ 为每个 Token 位置预测一个相关性概率 $p_t \in [0, 1]$，量化该 Token 对满足或违反 $c_i$ 的实际贡献度。为了训练这个判别器，团队设计了两条巧妙的数据合成策略（由强 LLM 标注相关性片段并映射到 Token 索引）：

- **最小修改（Minimal Modification）**：提示强模型对原本满足约束的回答做**尽可能小的局部改写**，使其刚好违反该约束——这逼迫判别器精确锁定真正承担约束职责的那几个关键 Token；
- **约束遗漏（Constraint Omission）**：生成阶段故意隐去某条约束条件，制造自然的反面对比样本。

判别器采用标准的 Token 级二元交叉熵损失进行训练：

$$\mathcal{L}_{\text{BCE}}(\phi) = -\frac{1}{|V|} \sum_{t \in V} \big[ l_t \log(p_t) + (1-l_t)\log(1-p_t) \big]$$

#### （2）Group Partitioning Problem 与样本内 Token 组归一化

把奖励空间从传统 GRPO 的一维（`sample` 轴）推进到三维（`sample × token × criteria`）后，团队首次发现了一个全新的归一化陷阱——**Group Partitioning Problem**：如果沿用跨样本（Inter-sample）把所有 Rollout 的 Token 混在一起算均值和方差，**较长的回答会贡献远多于短回答的 Token 数量，直接主导统计量估计，注入严重的长度偏差（Length Bias）**。

RTT 的解法是**样本内 Token 组归一化（Intra-sample Token Group Normalization）**：先在**单条回答内部**针对每条约束 $c_k$ 独立做标准化（彻底消除跨样本长度差异，也解耦了 token-level 与 response-level 信号），再对所有约束求平均得到最终 Token 级优势：

$$\hat{A}^{(i,t)}_{\text{tok}} = \frac{1}{|C|} \sum_{c_k \in C} A^{(i,t)}_{c_k}$$

#### （3）双层优势聚合与极低额外开销

最终 `RTT-GRPO` 将全局对比优势与局部精确优势线性融合：

$$\hat{A}^{(i,t)}_{\text{sum}} = \alpha \hat{A}^{(i,t)}_{\text{res}} + \beta \hat{A}^{(i,t)}_{\text{tok}}$$

论文默认取 **$\alpha=1, \beta=0.5$**（消融验证过大的 $\beta$ 会让局部 Token 信号压倒全局质量，导致整体语言流畅度下降）。

### 4.3 实验实证：更稳的收敛、更高的上限、仅 `+8.5%` 算力代价

在聚合了 `MulDimIF`、`VerIF`、`IFTrain` 与 `Chatbot Arena` 的 `HiR-16K` 训练集上，跨 `Qwen3-4B-Instruct`、`Qwen2.5-7B-Instruct` 与 `Llama3.2-3B-Instruct` 三大基座的评测表明：

- **指令遵循一致性 SOTA**：在 `IFEval`、`IFBench`、`MulDimIF` 与 `AdvancedIF` 四大基准上，`RTT-CSR` 与 `RTT-AON` 双双取得最高分，相对最强响应级基线（`RL-AON` / `RL-CSR`）平均提升 **instruction-level 准确率 `+2.50%`**、**rubric-level 准确率 `+1.64%`**。
- **通用推理能力保持**：在 `GPQA` 上小幅上升、`MATH-500` 上呈现略有波动的正向保持、`MMLU-Pro` 基本持平或微幅波动，未出现以牺牲通用能力换取指令遵循的现象。
- **彻底化解小模型训练崩塌**：在 `Llama3.2-3B-Instruct` 上，传统 `RL-CSR` 出现了严重的 rollout accuracy 跌落以及 entropy / KL / clip fraction 异常飙升；而引入样本内 Token 归一化后，`RTT-CSR` 全程保持平滑稳定收敛。
- **极低工程开销**：新增的 Discriminator 前向推理仅占总 GPU 训练耗时的 **`7.8%`**，相对于标准响应级 RL 基线总体仅增加 **`+8.5%`** 算力开销，兼具高性价比与高工业可行性。

---

> **下一篇预告**：把学术论文里的炫酷机制搬进真实业务产线时，模型自主生成 Rubric 只有 `58%` 准确率怎么破？如何拦截“万能钥匙话术”与“抄 Trace 凑引文”？搜索整页 SERP 重排和客服 Agent 又该如何分阶段落地？请看系列收官篇：[05 · 工程挑战、反作弊治理与搜索/Agent 业务落地指南](#/rubric-rl/engineering-challenges-and-business-landing)。
