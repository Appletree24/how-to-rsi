# 轻量专用裁判微调：从 SFT 评语蒸馏到 DPO 自博弈迭代

> **核心命题**：在评测门禁与离线偏好打标场景中，直接调用闭源旗舰模型（如 GPT-4o / Claude）充当 Judge 看似省事，一旦进入工业深水区便会撞上四堵墙：**百万级样本高昂的 API 账单、核心业务数据不出域的合规红线、闭源模型后台静默升级引发的历史评测基线漂移（Judge Drift），以及黑盒接口不开放完整词表 Logits 导致的离散分数扎堆**。用 `7B–14B` 开源基座微调一个专用生成式裁判（Specialized Generative Judge），不仅能把单次评估成本压降 **`15–30×`**、彻底锁死模型版本 Hash，还能在特定垂直规范上超越通用旗舰模型。

本篇承接 [01 · 裁判训练数据工程](#/judge-training/data-synthesis-and-debiasing)，沿着 **第一代 SFT 评语蒸馏（`JudgeLM` / `Prometheus 2`）→ 第二代无人工标注 DPO 自举与对比评语学习（`Self-Taught Evaluators` / `Con-J` / `CLoud`）→ 生产级损失掩码与 Logits 连续分数平滑工程配方** 三层递进，拆解如何把高水平判别能力稳健注入轻量模型。

---

## 一、SFT 评语蒸馏：教会小模型按细则阅读与归因

监督微调（SFT）是训练专用 Judge 的起点：给定输入上下文（指令 $x$、待评回答 $\mathcal{Y}$、可选评分细则 $R$ 与参考答案 $y_{\text{ref}}$），最大化教师模型生成的**结构化评语 $z$ 与最终裁决 $\hat{v}$** 的条件对数似然：

$$\mathcal{L}_{\text{SFT}}(\theta) = -\mathbb{E}_{(x, \mathcal{Y}, R, y_{\text{ref}}, z, \hat{v}) \sim \mathcal{D}} \Big[ \log \pi_\theta(z \mid x, \mathcal{Y}, R, y_{\text{ref}}) + \log \pi_\theta(\hat{v} \mid x, \mathcal{Y}, R, y_{\text{ref}}, z) \Big]$$

注意上式隐含的**自回归因果铁律**：**评语 $z$ 必须严格排在最终分值/胜负标签 $\hat{v}$ 之前生成**。一旦把顺序反过来写成 `Score: 4 \n Reason: ...`，小模型会在第一个 Token 就凭浅层直觉拍出分数，后面的整段 `Reason` 彻底沦为替第一个 Token 圆场的废话，判别准确率平均暴跌 **`8–12` 个百分点**。

### 1.1 `JudgeLM`：破解参考答案过度依赖（Reference Drop）

在数学、专业问答与业务规范评审中，向裁判提供参考答案 $y_{\text{ref}}$ 能大幅弥补 7B 小模型的知识盲区。然而 **[JudgeLM](https://arxiv.org/abs/2310.17631)** 揭示了一个在工业界极易踩坑的训练退化现象——**参考答案盲从偏置（Reference Over-reliance & Knowledge Bias）**：

- **病灶机理**：如果 SFT 训练集 100% 携带参考答案 $y_{\text{ref}}$，小模型会迅速停止理解指令 $x$，退化为一个机械计算“待评回答 $y$ 与 $y_{\text{ref}}$ 表面字面重合度”的文本匹配器：
  1. 当线上评测没有现成参考答案时，模型直接崩溃拒判或胡言乱语；
  2. 当某道开放题存在多种等价正确解法（如不同算法实现同一功能），而候选回答采用了不同于 $y_{\text{ref}}$ 的写法时，模型会粗暴将其错杀为低分。
- **工程解法**：
  - **随机参考丢弃（Reference Drop，推荐丢弃率 `p = 0.3–0.5`）**：同一条样本在训练时按一定概率隐去 $y_{\text{ref}}$（同步切换为无参考评语模板），迫使模型既学会“有参考时对照核验关键事实”，又保留“无参考时回归第一性原理独立审题”的双栖能力；
  - **多等价参考扩展**：对代码与多解推理题，在训练期混入“答案等价但写法迥异却同样拿满分”的样本，打破字面匹配捷径。

### 1.2 `Prometheus 2`：为什么单点打分与成对排序必须“先分训、再融合”？

真实评测平台同时需要两种接口：**直接打分（Direct Assessment，输出 1–5 分制绝对质量，用于监控绝对水位）** 与 **成对排序（Pairwise Ranking，输出 A/B 相对胜负，用于新旧版本 PK 与构造 DPO 数据）**。

KAIST 与 AI2 团队在 **[Prometheus 2](https://arxiv.org/abs/2405.01535)** 中构建了两大定制细则数据集——`Feedback Collection`（10 万条带自定义 1–5 分档描述的单点精细评语）与 `Preference Collection`（20 万条带自定义准则的成对对比评语），并在如何把两项能力装进同一个 `7B` / `8x7B` 模型时发现了一个极具实战价值的反直觉定律：

```mermaid
flowchart LR
  Base["开源基座模型<br/>(Mistral-7B / Qwen-7B 等)"]
  Base -->|"独立 SFT (Feedback 100K)"| ThetaDA["单点打分专家权重 θ_DA<br/>(Direct Assessment 1-5)"]
  Base -->|"独立 SFT (Preference 200K)"| ThetaPW["成对比较专家权重 θ_PW<br/>(Pairwise Ranking A vs B)"]
  ThetaDA & ThetaPW -->|"线性任务算术权重融合<br/>θ_merge = α·θ_DA + (1-α)·θ_PW"| Merged["Prometheus 2 统一裁判<br/>两项任务均反超各自单训与混合多任务联训!"]
```

| 多能力统一训练策略 | 单点打分相关性（Pearson $r$ 均值） | 成对比较准确率（Pairwise Acc 均值） | 核心机理剖析 |
| :--- | :---: | :---: | :--- |
| **仅训单点数据（DA-Only SFT）** | 高 | 低（泛化至成对比较时掉点严重） | 未见过双回答并列对比的注意力交互模式 |
| **仅训成对数据（PW-Only SFT）** | 低（难以校准 1–5 绝对分档边界） | 高 | 只懂比大小，缺乏绝对锚点刻度感 |
| **混合数据联合训练（Joint Multi-Task SFT）** | **低于 DA-Only** | **低于 PW-Only** | **负迁移（Negative Transfer）**：绝对校准梯度与相对差分梯度在共享层互相拉扯干扰 |
| **独立分训 + 线性权重融合（Weight Merging）** | **最高（超越 DA-Only）** | **最高（超越 PW-Only）** | 在各自陷入任务局部过拟合前独立收敛，参数空间线性插值平滑了决策边界并实现正迁移 |

**可直接复用的工程配方**：分别在单点集与成对集上从同一 Instruct 基座微调出 $\theta_{\text{DA}}$ 与 $\theta_{\text{PW}}$，无需任何重训开销，直接通过线性插值（或 Task Arithmetic / SLERP，通常取 $\alpha = 0.5$ 左右在验证集扫描网格）合并权重：

$$\theta_{\text{Prometheus-2}} = \alpha \, \theta_{\text{DA}} + (1 - \alpha) \, \theta_{\text{PW}}$$

---

## 二、跨越 SFT 天花板：零人工标签自博弈与对比评语 DPO

纯 SFT 蒸馏有两个无法靠堆数据解决的硬伤：
1. **曝光偏差与负向边界缺失**：SFT 只告诉模型“好评语长什么样”，从未惩罚过那些**表面引经据典、逻辑貌似通顺、实则抓错重点并得出反结论的“高迷惑性坏评语”**；
2. **强师依赖与标注瓶颈**：当团队本身就在训旗舰模型或深耕私有垂直领域时，根本不存在更强的外部教师模型来批量生产无错评语。

第二代方法引入**直接偏好优化（DPO）与自博弈拒绝采样**，让模型在**同一输入 $(x, y_A, y_B)$ 的正确评语链 $(z^+, v^+)$ 与错误评语链 $(z^-, v^-)$** 之间做对比学习。

### 2.1 `Self-Taught Evaluators`：零人工标注将 `RewardBench` 从 `75.4` 推至 `88.3`

Meta FAIR 提出的 **[Self-Taught Evaluators](https://arxiv.org/abs/2408.02666)** 展示了一条**全程不依赖任何人类偏好标签、也不依赖更强外部教师模型**的自举（Bootstrapping）闭环：

```mermaid
flowchart TB
  Seed["海量无标注野生指令池 {x}"] --> Step1["阶段 1：构造合成对比回答对<br/>1. 原指令 x -> 采样正常优质回答 y_w<br/>2. 篡改生成微降级子指令 x_noisy -> 采样次优回答 y_l"]
  Step1 --> Step2["阶段 2：当前裁判 M_t 多路采样推理链<br/>对 (x, y_w, y_l) 高温采样 N 条 (CoT 评语 z_i, 裁决 v_i)"]
  Step2 --> Step3["阶段 3：按合成真值分流正负评语对<br/>命中 v_i = y_w 的归入胜出评语 z+<br/>错判 v_i = y_l 的归入落败评语 z-"]
  Step3 --> Step4["阶段 4：在评语轨迹上跑迭代 DPO<br/>最大化 log π(z+, v+) - log π(z-, v-) 产出下一代裁判 M_{t+1}"]
  Step4 -. "以 M_{t+1} 替换 M_t 循环迭代 3 轮" .-> Step2
```

这套自举飞轮之所以不会像幼稚自我训练那样发生模型坍缩（Model Collapse），靠的是三个精妙设计：

1. **用“指令降级”天然获得零噪声真值标签**：与其让模型自己猜两个回答谁好，不如逆向构造——先由模型回答原始复杂指令 $x$ 得到 $y_w$；再让 LLM 对原指令做轻微降级修改得到 $x_{\text{noisy}}$（例如删掉一个格式约束、弱化一个推理条件或要求加入一处小瑕疵），回答 $x_{\text{noisy}}$ 得到的 $y_l$ 放回原指令 $x$ 下评估时，**在构造上就 100% 严格劣于 $y_w$**，且两者文风同源、差距微妙，是绝佳的边界训练题！
2. **输入恒定、仅对“推理过程 + 结论”做 DPO**：对于未能达成 100% 一致（即模型当前确实拿不准、既有采样判对也有采样判错）的高信息量样本，配对构造 $(z^+, v^+) \succ (z^-, v^-)$，优化目标为：

$$\mathcal{L}_{\text{Judge-DPO}}(\theta) = -\mathbb{E}_{(x, y_A, y_B, z^+, v^+, z^-, v^-)} \left[ \log \sigma \left( \beta \log \frac{\pi_\theta(z^+, v^+ \mid x, y_A, y_B)}{\pi_{\text{ref}}(z^+, v^+ \mid x, y_A, y_B)} - \beta \log \frac{\pi_\theta(z^-, v^- \mid x, y_A, y_B)}{\pi_{\text{ref}}(z^-, v^- \mid x, y_A, y_B)} \right) \right]$$

3. **逐轮刷新参考与采样池**：基于 `Llama-3-70B-Instruct` 连续迭代 3 轮后，模型在 `RewardBench` 上的总分从零样本基线的 **`75.4` 一路飙升至 `88.3`（配合推理期多数投票达 `88.7`）**，在不看任何一条人类偏好标注的前提下，正面击败了 `GPT-4` 及大批依赖十万级人类标注训练的标量 RM。

### 2.2 `Con-J`、`CLoud` 与 `GenRM`：三种生成与判别的耦合架构对照

如果手头已经有一批真实偏好数据 `(x, y_w, y_l)`（只有胜负标签、没有人工写的评语），该如何把生成评语和精准打分结合起来？同期三项代表性工作探索了三种截然不同的头部耦合架构：

| 方案名称 | 模型头部与前向拓扑 | 训练配方核心机制 | 优势与适用场景 |
| :--- | :--- | :--- | :--- |
| **[Con-J](https://arxiv.org/abs/2410.03742)**<br/>（对比评语生成裁判） | **纯 LM 头**（无额外标量线性头），输出 `评语 + 胜负词` | 用基座自采样一批判对的评语 $z^+$，再通过提示词显式诱导或挑选判反的评语 $z^-$，直接做 DPO 对比训练（辅以少量 SFT 正则项防语言退化） | 彻底摆脱独立标量头的过拟合脆弱性；跨域泛化与抗风格偏置最强，评语忠实反映真实决策 |
| **[CLoud](https://arxiv.org/abs/2408.11791)**<br/>（Critique-out-Loud） | **双头串联**：LM 头先自回归生成单回答自然语言评语 $z$，再把 $(x, y, z)$ 末尾隐藏态送入 **Scalar 价值头** 输出实数分 | 第一阶段 SFT 训练 LM 头学会写客观缺陷评语；第二阶段冻结或微调底座，用标准 Bradley-Terry 成对损失训练价值头 $r_\phi(x, y, z)$ | **兼顾生成式深思与连续标量输出**：彻底绕开离散打分扎堆问题，可直接替换 PPO/GRPO 中的传统标量 RM |
| **[Generative Verifiers (GenRM)](https://arxiv.org/abs/2408.15240)** | **纯 LM 头**，末尾输出验证词 `'Yes'` / `'No'`，取目标词条件概率 $P_\theta(\text{'Yes'} \mid x, y, z)$ 作连续奖励 | **生成与验证多任务同训**：把“自己解数学/代码题”的 SFT 数据与“写 CoT 验算别人答案对错”的数据混合做 Next-Token Prediction | 模型自身的解题能力直接反哺查错能力；在 GSM8K / MATH 等 Best-of-$N$ 搜索中大幅碾压判别式验证器 |

> **选型洞见**：为什么 `GenRM` 强调“把解题数据混进裁判训练集”？因为**一个自己都不会做微积分的模型，单靠看几万条评语模板是学不会批改微积分作业的**。在训练推理密集型轻量裁判时，保留 **`15%–25%` 的高质量原任务解题 CoT 数据**作为联合训练正则项，能显著防止小模型在专精评判格式时遗忘底层领域知识。

---

## 三、手把手训练与推理提取工程手册（避坑实录）

在实际用 `TRL`、`LLaMA-Factory` 或 `Axolotl` 训练 `7B–14B` 专用裁判时，魔鬼全藏在以下四个工程细节里：

### 3.1 严格损失掩码（Loss Masking）与评语权重配比

构造多段式输入 `[System + Rubric] + [User Query x] + [Response A] + [Response B] -> [Critique z] + [Verdict v]` 时：
- **必须 100% Mask 掉输入侧（Prompt、Rubric 与全部待评回答）的交叉熵损失**！如果错误地开启了全序列训练（Full-sequence LM loss），由于坏回答 $y_l$ 占据了大量输入 Token，模型会被迫去模仿并提高低质错误文本的生成概率，直接污染基座表征。
- **防止长评语淹没单 Token 裁决梯度**：一段详细评语 $z$ 通常长 `200–400` Tokens，而最终裁决标签 $\hat{v}$（如 `[[A]]` 或分数 `4`）只有 `1–3` 个 Token。在普通平均 Token 交叉熵下，最关键的最终裁决只占总梯度的 `< 1%`！工程上常对最终裁决槽位施加**局部损失加权（Verdict Token Loss Reweighting，$\lambda_v \in [3.0, 10.0]$）**：

$$\mathcal{L}_{\text{weighted}} = -\frac{1}{|z|} \sum_{t=1}^{|z|} \log \pi_\theta(z_t \mid \dots) - \lambda_v \log \pi_\theta(\hat{v} \mid x, \mathcal{Y}, z)$$

### 3.2 上下文截断暗坑（Silent Right-Truncation Bias）

微调成对裁判最隐蔽的线上事故是**右截断诱导的位置崩盘**：当 `max_seq_length` 设为 `4096` 而待评长文 $y_A, y_B$ 各有 `2500` Tokens 时，常规分词器从右侧截断，导致排在后面的 **`Response B` 下半截直接被腰斩且丢失结尾标记**！模型瞬间学到“B 总是没写完的残次品，无脑选 A 就能躺赢”。
- **硬性防线**：训练预处理阶段必须精确计算拼接后总 Token 数，**凡超长样本一律整条剔除或提升训练上下文窗口至 `8K–16K`（开启 FlashAttention-2 + Sequence Parallelism）**，严禁对候选回答做不对称截断。

### 3.3 告别离散打分扎堆：Token 概率加权期望提取法（Logprob Smoothing）

用轻量单点裁判输出 `1–5` 分档时，若直接贪心解码取字符转整数，线上跑 1,000 条样本往往有 700 条全堆在 `4` 分（同分率极高，无法排序，喂给 GRPO 更会导致组内奖励方差为 0）。

参考 *G-Eval* 与工业界 RM 服务标准做法，推理时让模型先以 `temperature = 0` 确定性生成完前面的评语 $z$ 与引导前缀 `"Overall Score: "`，随后在**分数槽位那个单步解码位置**拦截词表中分值字符集合 $\mathcal{S} = \{\text{'1'}, \text{'2'}, \text{'3'}, \text{'4'}, \text{'5'}\}$ 的原始 Logits $\{\ell_s\}_{s \in \mathcal{S}}$，计算局部归一化概率加权期望：

$$\hat{r}_{\text{cont}}(x, y) = \sum_{s \in \{1,2,3,4,5\}} s \cdot \frac{\exp(\ell_s / \tau)}{\sum_{k \in \{1,2,3,4,5\}} \exp(\ell_k / \tau)}$$

同样地，对于成对比较裁判，可在输出完对比评语后读取 `'A'` 与 `'B'` 两个 Token 的 Logit 差，直接得到连续胜率分数：

$$\hat{p}(A \succ B) = \sigma(\ell_{\text{'A'}} - \ell_{\text{'B'}})$$

```python
import math

def extract_continuous_rubric_score(score_step_logprobs: dict[str, float], tau: float = 1.0) -> float:
    """
    在生成完 Critique 后、输出单字符分值 ('1'~'5') 的解码步提取 Top-20 logprobs，
    计算连续平滑期望分，彻底消除整数分档扎堆与同分死区。
    """
    valid_digits = ["1", "2", "3", "4", "5"]
    # 提取有效分档 Token 的 logit（未出现在 top-k 时赋极小值兜底）
    logits = {d: score_step_logprobs.get(d, -1e9) / tau for d in valid_digits}
    max_l = max(logits.values())
    if max_l < -1e8:
        raise ValueError("分数槽位未命中任何合法分档 Token，请检查输出模板约束！")

    exp_probs = {d: math.exp(l - max_l) for d, l in logits.items()}
    norm_z = sum(exp_probs.values())
    expected_score = sum(int(d) * (p / norm_z) for d, p in exp_probs.items())
    return expected_score
```

这一零额外算力的后处理技巧，能够把粗糙的 5 档阶梯瞬间展开为高分辨率连续实数（例如区分出“略偏向 5 分的 `4.38`”与“勉强够上 4 分的 `3.72`”），实测与人类专家排序的 Spearman 等级相关系数平均提升 **`+0.06 ~ +0.11`**。

### 3.4 轻量专用裁判微调推荐超参速查表

| 训练阶段与方法 | 推荐基座规模 | 学习率（LR） | 训练轮数（Epochs） | 关键控制旋钮与经验阈值 |
| :--- | :---: | :---: | :---: | :--- |
| **单点 / 成对 SFT 蒸馏** | `Qwen3-8B / 14B` | `1e-5 ~ 2e-5`<br/>（Cosine 衰减） | `2 Epochs`<br/>（严禁超过 3 轮防背诵） | 开启 `Reference Drop = 0.4`；单点与成对分开训完后按 `α = 0.5` 做线性权重融合 |
| **对比评语 / 自举 DPO** | SFT 后裁判权重 | `5e-7 ~ 1e-6`<br/>（约为 SFT 的 `1/20`） | `1 Epoch` / 每轮迭代 | KL 系数 $\beta = 0.1$；混入 `0.1` 权重的正向 NLL 损失防止长评语语法退化 |

---

> **下一篇预告**：SFT 与离线 DPO 让轻量裁判学会了按规矩写评语，但一旦遇到需要**亲自在草稿纸上推演十步代数变换、追踪递归函数调用栈、或者在评估中途意识到自己第一眼看错了并推翻重来**的硬核任务，模仿来的评语就会再次露怯。如何用强化学习（GRPO / RLVR）真正唤醒裁判模型的深度思考与推理期算力扩展（Test-Time Scaling）？请继续阅读 [03 · 推理型裁判与 RL 训练：用 GRPO / RLVR 锻造 CoT 生成式奖励模型](#/judge-training/reasoning-judges-and-rl-training)。
