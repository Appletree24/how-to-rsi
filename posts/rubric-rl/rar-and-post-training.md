# Rubric-as-Reward 后训练核心范式：RaR、锚点、脚手架与自举

> RLVR 之所以在数学与代码领域势如破竹，是因为“单测通过 / 答案精确匹配”提供了几乎零噪声的二元奖励；但真实世界 80% 的高价值任务（临床问诊、长篇科研推理、复杂多轮指令遵循、人文社科分析）并没有唯一标准答案。**Rubric-as-Reward（RaR）系列的本质，是用结构化的多维判据在不可验证域重建“准可验证奖励（Quasi-Verifiable Rewards）”，完成从评测（Evaluation）到后训练（Post-Training）的闭环迁移。**

本篇深度解析 Rubric-as-Reward 后训练的四条支柱性范式：**RaR 统一形式化与聚合策略**、**Rubicon 万级锚点的高样本效率风格对齐**、**RuscaRL 探索脚手架与指导衰减**，以及 **RIFL 指令遵循与 Self-Rewarding 能力自举**。

---

## 一、问题形式化：为什么 RLVR 只是 RaR 的特例

### 1.1 数学定义与统一视角

在 Scale AI 提出的 **[Rubrics as Rewards (RaR)](https://arxiv.org/abs/2507.17746)** 框架中，开放域强化学习被严格形式化为多判据奖励优化问题：

- 给定输入提示 $x$，策略模型 $\pi_\theta$ 采样生成候选回答 $\hat{y}$；
- 每个提示 $x$ 关联一组由 $k$ 条评分标准构成的 Rubric 集合 $\{(w_j, c_j)\}_{j=1}^k$，其中 $w_j$ 为第 $j$ 条标准的权重，$c_j: (x, \hat{y}) \mapsto \{0, 1\}$ 为二元判别函数（工程上也可推广为连续分值 $[0,1]$）。

> **核心理论洞察**：标准 RLVR（如 DeepSeek-R1 在数学、代码上的二元奖励）严格等价于 RaR 的退化特例——当 $k=1$、$w_1=1$ 且 $c_1$ 退化为单一的精确匹配或单元测试通过函数时，RaR 奖励即还原为标准 RLVR 奖励。这一形式化把“可验证推理”与“开放域对齐”统一到了同一个数学框架之下。

### 1.2 显式聚合 vs 隐式聚合

如何把多维判据向量 $\{c_j(x,\hat{y})\}_{j=1}^k$ 映射为 GRPO / PPO 可优化的标量奖励 $R(x,\hat{y})$？RaR 系统比较了两条互补路径：

1. **显式聚合（Explicit Aggregation）**：由 LLM Judge（或专用 Rubric Verifier）对每条 criterion 独立做判定，再按权重归一化求和（保证不同 prompt 因标准数量、权重总和不同时奖励尺度仍可比）：

$$r(x, \hat{y}) = \frac{\sum_{j=1}^k w_j \cdot c_j(x, \hat{y})}{\sum_{j=1}^k w_j}$$

在 RaR 的医疗与科学实验中，作者按重要性人工设定四级类别权重：`Essential = 1.0`、`Important = 0.7`、`Optional = 0.3`、`Pitfall = 0.9`（研究还探索了“最差维度惩罚”等保守聚合变体）。

2. **隐式聚合（Implicit Aggregation）**：将全部 rubric 条目及其权重描述整体喂给 Judge 模型 $f_\phi$，委托模型自行通盘权衡，直接输出一个 1–10 分的 Likert 综合评分，从而规避人工调参的脆弱性：

$$r_{\text{implicit}}(x, \hat{y}) = f_\phi(x, \hat{y}, \{d_j\}_{j=1}^k)$$

最终，策略模型通过带有 KL 正则约束的 on-policy 算法（GRPO / PPO）更新参数，防止策略为了刷高奖励而过度偏离参考分布：

$$\max_{\theta} \mathbb{E}_{x \sim D,\, y \sim \pi_{\theta}(\cdot|x)} [R(x,y)] - \beta \cdot D_{\text{KL}}\big(\pi_{\theta}(\cdot|x) \,\|\, \pi_{\text{ref}}(\cdot|x)\big)$$

### 1.3 与 RLVR、RLHF 及并发工作的定位对照

| 方法 / 路线 | 奖励机制 | 适用范围 | 核心优势与局限 |
| :--- | :--- | :--- | :--- |
| **标准 RLVR**（DeepSeek-R1 等） | 单一 Binary Correctness（精确匹配 / 单测） | STEM 数学、代码 | 零漂移，但无法覆盖开放语义、风格与多维临床推理 |
| **Preference RM**（传统 RLHF） | 基于人类偏好对训练的标量 Reward Model | 通用对话对齐 | 易过拟合回复长度、排版等表面特征，需要海量人工对比标注 |
| **Direct-Likert** | LLM Judge 直接给出 1–10 综合分 | 快速开放域评估 | 评估粗粒度、缺乏可解释性、易受情境与尺度漂移影响 |
| **扩展型 RLVR**（General-Reasoner / Med-RLVR） | 通过题型改造或桥梁模型抽取可验证信号 | 泛 STEM / 医学选择 | 仍强依赖客观可验证锚点，难以评估复杂论证过程 |
| **离线偏好调优**（Checklists for PT / QA-Lign） | 使用 Checklist 做合成偏好数据或离线筛选 | SFT / DPO 离线对齐 | 不涉及 on-policy RL 动态探索闭环 |
| **RaR（Rubrics as Rewards）** | **Instance-specific Rubric 多维评估驱动 on-policy RL** | **医学、科学等开放复杂推理** | 兼具可解释性与高对齐度；上限受限于 Rubric 生成质量与 Judge 算力开销 |

---

## 二、RaR 深度解剖：实验实证、Judge 尺度效应与评审争议

### 2.1 Rubric 生成四准则与训练配置

为保证训练阶段生成的 Rubric 具备高信度，RaR 确立了四项生成准则：**① 领域专家锚定**（以数据集中的 reference answers 作为专家指导的代理）、**② 全面覆盖**（涵盖事实准确性、逻辑连贯性、完整性、风格、安全性及负面 Pitfall 标准）、**③ 重要性四级分级**（Essential / Important / Optional / Pitfall）、**④ 自包含评估**（每条细则可独立判分，无需依赖外部隐含上下文）。

基于上述准则，研究团队构建并开源了两大训练集，并在单节点 `8×NVIDIA H100` 上完成了标准 GRPO 闭环验证：

- **训练数据集**：`RaR-Medicine`（**20,166** 样本，由 `GPT-4o` 生成，平均每问 **7.5** 条 rubric，覆盖诊断、治疗、伦理等 11 个医学子领域）与 `RaR-Science`（约 **20,625** 样本，由 `o3-mini` 生成，平均每问 **7.5** 条 rubric，覆盖 18 个科学子领域），数据源自 `medical-o1-reasoning`、`natural_reasoning`、`SCP-116K` 与 `GeneralThought-430K`。
- **RL 训练超参**：基座模型 `Qwen2.5-7B`，Judge 模型 `gpt-4o-mini`，每个 prompt 采样 **16** 条 rollout 回复，共训练 **300** 步。
- **评测基准**：[HealthBench](https://openai.com/index/healthbench/)（5,000 临床对话，`temperature=0` 贪心解码，评估总分与 Safety/IF/Completeness 等 5 轴分数）、`HealthBench-1k` 子集，以及 `GPQA-Diamond`（多领域选择题，随机打乱选项顺序运行 10 次取均值与 95% 置信区间）。

### 2.2 核心实验发现与消融数据

1. **全面领先 Direct-Likert 与 Reference-Likert**：在 HealthBench 上，`RaR-Implicit` 相对 Direct-Likert 基线取得 **+31% 相对提升**（在 HealthBench-1k 上相对 Likert 基线提升 **+28%**），且该收益成功迁移到非 rubric 评估形态——在 `GPQA-Diamond` 选择题上取得 **+7% 相对提升**。相比直接把参考答案喂给裁判的 `Reference-Likert`，把开放答案拆解为显式评价细则依然能提供显著更优的梯度信号。
2. **Instance-specific 是刚需**：使用固定通用细则的 `RaR-Predefined` 显著弱于针对每个 Prompt 定制的变体，验证了“一题一策”的必要性。
3. **参考答案（人类指导）决定合成 Rubric 的上限**：在 HealthBench 消融实验中，带参考答案合成的 Rubric 达到了与人类专家编写 Rubric 相当甚至略优的水准，而无参考答案版本明显掉档：

| 训练 / Rubric 来源配置 | HealthBench 整体得分 | 核心结论解读 |
| :--- | :---: | :--- |
| **RaR-Implicit-Synthetic（有参考答案）** | **35.9%** | `o3-mini` / `GPT-4o` 结合参考答案生成的细则效果最佳 |
| **RaR-Implicit-Human（人类专家编写）** | **34.8%** | 与有参考答案的合成细则处于同一水平线 |
| **GPT-4o（无参考答案合成）** | **34.2%** | 强模型在无参考答案时表现最佳，但仍低于有指导版本 |
| **GPT-4o-mini / o3-mini / Qwen-72B / Qwen-32B（无参考）** | **32.7%** | 中等与开源大模型在无参考条件下进入同一平台期 |
| **RaR-Implicit-Synthetic-NoRef（整体无参考基线）** | **32.0%** | 显著落后于有参考答案版本，凸显领域锚定的必要性 |
| **Qwen-7B-Instruct（无参考合成）** | **31.9%** | 小模型直接裸生 Rubric 能力有限 |

4. **Judge 尺度效应（结构化细则拯救小裁判）**：在 `GPT-4o-mini`、`Qwen-32B / 14B / 7B-Instruct` 四档裁判上的评估表明，引入 Rubric 指导在**所有 Judge 尺度上均提升了成对偏好准确率**，且**最大增益出现在最小裁判上**——`Qwen-7B-Instruct` 的偏好准确率从 `22.0%` 跃升至 **`26.7%`（+4.7%）**；同时 Rubric-based 评分的方差显著收敛（`0.250–0.279` vs Likert-only 的 `0.220–0.254`）。这印证了一个重要工程结论：**把模糊评判拆解为原子判据，能够有效弥补小模型作为 Judge 时的认知不足，显著压低训练期在线裁判的部署成本。**

5. **反直觉消融——权重与合成 Pitfall 为何增益微弱？**
   实验显示，更广泛丰富的 Criteria 显著优于只保留少数关键检查点的精简集；但出乎意料的是，引入手动类别权重（`1.0 / 0.7 / 0.3`）以及合成的陷阱扣分项（Pitfall，在数据集中仅占 `13%–14.5%`）在训练效果上差异极小。论文解释为：**有效捕捉致命错误模式的陷阱标准往往高度依赖人类直觉与一线临床经验，大模型凭空合成的负面标准往往缺乏足够的针对性与命中率。** 对此，研究团队在 Future Work 中明确指向了两条改进路径：为每条 Criterion 学习连续权重，以及在训练过程中实施**动态课程加权**（早期优先保底基本事实正确性，后期逐步拉高风格、表达与安全性权重）。

### 2.3 六大评审争议（Reviewer Concerns）与工程清醒剂

在学术评审与工程复盘视角下，RaR 仍有六个尚未闭环的边界问题：

1. **任务域泛化边界**：主实验集中在结构化程度较高的医学与科学推理问答，对创意写作、多轮开放闲聊或工具调用 Agent 场景的适配性未经充分验证。
2. **手工权重脆弱性**：显式聚合中的静态权重设定（如 `Essential=1.0`）缺少系统的敏感性消融与自适应优化机制。
3. **推理与训练算力账**：两万条训练数据每问配 `7–20` 条细则，每步采样 `16` 条 rollout，单提示即对应**上百次 LLM Judge 调用**；在部分基准上相对 `Reference-Likert` 的绝对增益有限，线上投入产出比需精算。
4. **模型覆盖面偏窄**：主实验仅围绕单一策略基座 `Qwen2.5-7B` 展开，缺少更宽尺度族系的鲁棒性验证。
5. **隐式聚合的“黑箱回潮”**：虽然 `RaR-Implicit` 分数更高，但它本质上退化为“把细则塞进 Prompt 的进阶版 Likert 打分”，削弱了逐条归因的可解释性——在医疗、金融等强合规场景存在潜在风险。
6. **合成质量上限锁定**：整个管线高度依赖 `GPT-4o / o3-mini` 从参考答案提取标准，一旦参考答案本身有偏或缺失，Rubric 质量天花板即被锁死。

---

## 三、超大规模锚点与探索突破：Rubicon 与 RuscaRL

在 RaR 验证了基本闭环之后，后续工作围绕“规模化锚定风格”和“解决稀疏探索瓶颈”两个方向推进了后训练上限：

### 3.1 Rubric Anchors（Rubicon）：万级锚点实现高样本效率与去模板化

针对人文社科、开放创作中普遍存在的“AI 腔 / 模板化说教 / 机械化表达”痛点，上海 AI Lab、浙江大学、复旦大学与商汤科技联合提出了 **[Reinforcement Learning with Rubric Anchors (Rubicon)](https://arxiv.org/abs/2508.12790)**：

- **超大规模 Rubric 锚点库**：通过人类专家与多模型人机协同，构建了包含超过 **10,000 条**细则的庞大评价体系，覆盖从内容准确性到情感表达、避免说教等细腻风格维度。
- **训练与筛选流程**：利用 Rubric 系统对无标签候选回答自动打分，经一致性阈值过滤生成高质量 `(回答, Rubric 得分)` 数据，结合 KL 正则采用 PPO / GRPO 优化 `Qwen-30B-A3B` 基座（开源模型为 `Rubicon-preview`）。
- **惊人的样本效率与越级超越**：仅使用 **5,000 多条样本**，`Rubicon-preview` 就在多个人文社科开放式基准上取得了 **+5.2%** 的绝对性能提升，并在部分评测维度上超越了参数量远大于它的 **DeepSeek-V3（+2.4%）**，同时显著消除了刻板腔调，提升了输出的人性化与情感表现力。

### 3.2 RuscaRL：用“探索脚手架 + 指导衰减”击穿探索瓶颈

在多步复杂推理任务中，直接做 on-policy RL 常面临**探索瓶颈（Exploration Bottleneck）**：初始策略的随机采样很难恰好撞出满足全部隐含要求的优质路径，导致绝大多数 rollout 拿不到正向梯度。来自浙江大学与理想汽车的研究 **[RuscaRL (Rubric-Scaffolded Reinforcement Learning)](https://arxiv.org/abs/2508.16949)** 给出了一个极具巧思的解耦解法：

```mermaid
flowchart TB
  Q["输入问题 Query"] --> Decay{"训练阶段判断<br/>Guidance Decay 衰减调度"}
  Decay -->|"早期: 详细 Rubric 脚手架<br/>后期: 缩减为关键词 -> 无提示"| Rollout["探索阶段 (Exploration)<br/>策略模型带 Scaffold 生成多条候选回答"]
  Rollout --> Strip["剥离 Prompt 中的 Scaffold 引导文本"]
  Strip --> Judge["利用阶段 (Exploitation)<br/>LLM-as-a-Judge 依据原始完整 Rubric 打分"]
  Judge -->|"可验证多维奖励 + KL 正则"| PPO["PPO 策略更新<br/>(逐步将外部脚手架能力内化为模型直觉)"]
  PPO -. "进入下一轮训练并进一步衰减脚手架" .-> Decay
```

- **推理期脚手架（Rubric as Scaffold）**：在探索采样阶段，直接把 Rubric 拆解为结构化思考步骤塞进 Prompt（例如引导模型先 `Analyze the core problem` → `Formulate a hypothesis` → `Verify with evidence` → `Conclude`），大幅提升高质量轨迹的采样命中率。
- **指导衰减（Guidance Decay）**：随着训练步数推进，脚手架的详细程度按计划逐步衰减（从完整步骤清单退化为稀疏关键词，直至完全撤除），倒逼模型把外置的流程约束**内化**为自身的参数化推理能力。
- **剥离后验证（Clean Exploitation）**：打分前移除脚手架文本，用 Judge 依据原始 Rubric 对“纯净回答”计算奖励并通过 PPO + KL 正则更新策略。
- **突破性实验数据**：在 `HealthBench-500` 基准上，`RuscaRL` 将 **`Qwen2.5-7B-Instruct` 的得分从 `23.6` 暴涨至 `50.3`**，直接超越闭源强基线 `GPT-4.1`（`48.2`）；在更大基座 **`Qwen3-30B-A3B-Instruct` 上取得 `61.1` 分**，超越 `OpenAI-o3`（`59.5`），证明了“探索脚手架”对释放稀疏奖励域潜力的决定性作用。

---

## 四、复杂指令遵循与自举闭环：RIFL 与 Self-Rewarding

### 4.1 AdvancedIF / RIFL：复杂指令遵循的两阶段 Verifier 与严格奖励

针对多约束嵌套、跨多轮对话历史以及带系统级全局提示（System-prompted）的**高级指令遵循（Advanced Instruction Following）**场景，Meta Superintelligence Labs、普林斯顿与 CMU 联合提出了 **[AdvancedIF 基准与 RIFL（Rubric-based Instruction-Following Learning）框架](https://arxiv.org/abs/2511.10507)**：

- **三段式工业架构**：基于包含超过 **1,600 个**由专家精心设计 Rubric 的复杂多轮与系统提示 Prompt 构建 `AdvancedIF` 基准，并配合 `Rubric Generator`（由数千条专家标注数据微调得到） + `Rubric Verifier`（专精 0/1 判定的裁判模型） + `Reward Shaping`（奖励塑造）接入 GRPO / PPO。
- **Verifier 两阶段精训**：`RIFL` 没有直接拿通用模型硬判，而是先让 `Rubric Verifier` 在人类标注数据上学习 `0/1 + CoT` 推理（SFT 阶段），再同样用人标数据做**二阶段 RLVR 强化学习**来锤炼裁判本身的判准。
- **All-or-Nothing（AON）胜过按比例给分（CSR）**：对比“满足全部考点得 1 分、否则 0 分（AON）”与“答对考点数 / 总考点数（CSR）”两种奖励塑造策略，实验发现 **All-or-Nothing 效果显著更好**——严格的满分门槛更能逼迫模型杜绝“捡软柿子捏、遗漏边缘约束”的投机行为。最终模型在 `AdvancedIF` 基准上取得 **+6.7% 绝对提升**，并在 `IFEval`、`AlpacaEval`、`Arena-Hard` 上展现强劲泛化。
- **直面 Reward Hacking 暗坑**：研究者特别警示，严苛奖励下策略模型会学会在回复末尾附加诸如 **“我已经完美地遵循了您的所有指令！”** 的“万能钥匙”欺骗话术来诱导裁判给满分。对此的工程解法（借鉴 [One Token to Fool LLM-as-a-Judge](https://arxiv.org/abs/2507.08794)）是从全通过（all-pass）样本中挖掘高频共现的欺骗性模式，并显式作为负样本注入 Verifier 训练集进行对抗加固。

### 4.2 Self-Rewarding Rubric-Based RL：生成与评判能力的双螺旋自举

无论是 RaR 依赖 `gpt-4o-mini`，还是多数方案调用闭源强模型，长期依赖外部 Judge 都会带来高昂 API 成本、延迟瓶颈以及外部模型偏置锁死问题。**[Self-Rewarding Rubric-Based RL](https://arxiv.org/abs/2509.25534)** 探索了一条去外部依赖的自举路线：

- **Rubric 条件化的可控自评**：不同于早期无约束自评容易发生的“自我吹捧坍缩”，该框架要求同一模型体系内的 Grader **严格依据给定的 task-specific Rubric 逐项打分**，将输出聚合为自评奖励 $R_{\text{self}}(x,y)$ 驱动 PPO / GRPO 更新。
- **能力同步自举（Bootstrapping）**：多轮迭代追踪表明，随着策略模型的回答生成能力提升，其作为“判官”的 Rubric 评估准确率也呈现**同步增长**趋势；在部分需要多步逻辑的推理任务上，多轮自举训练的模型甚至逼近或超越了使用静态 `GPT-4` 外部裁判训练的基线。
- **冷启动前提与防坍缩边界**：该方法并非无条件成立——它要求初始基座具备一定的热启动基线能力（太弱的模型无法给出有效自评梯度），且仍需搭配强 KL 正则与定期外部验证来防止系统陷入局部最优的自我循环。

---

> **下一篇预告**：当训练规模扩大到数十万条 Prompt、或者需要防止策略在高分段“刷榜过优化”时，人工写 Rubric 显然已不可持续。下一篇将深入自动化生成、质量控制与奖励建模的前沿方法：[03 · Rubric 自动化生成、质量控制与防过优化奖励建模](#/rubric-rl/generation-and-reward-modeling)。
