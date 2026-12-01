# 协作评测篇：标注一致性（κ / α）、对齐会议与防漂移治理（Ch 4）

> **对应原书**：Part II · The Analyze Phase（Chapter 4 *Collaborative Evaluation Practices*）  
> **核心命题**：评估标准不是刻在石头上的静态条文，而是随着团队看到越来越多真实样本而持续演化的共识契约（Criteria Drift）。如果人类标注者连“什么算通过、什么算失败”都无法达成稳定一致，那么后续建立在其上的失败率统计、LLM-as-Judge 校准和版本对比全都会继承噪声。本章系统拆解何时该用“仁慈独裁者”单专家模式、何时必须进入 9 步协作对齐流程，以及如何用统计学指标（$\kappa$、$\alpha$、AC1、Dawid–Skene）量化并提升团队共识。

---

## 一、单专家够用吗？“仁慈独裁者”与多人协作的决策边界

在投入多人对齐成本之前，原书第 4 章首先提出了一个反直觉但极度务实的灵魂发问：**你真的需要多名标注员吗？**

借鉴开源社区治理术语，原书将单专家拍板模式称为 **“仁慈独裁者（Benevolent Dictator）”模型**——由一位具备绝对领域权威和业务理解的负责人直接充当“真值标准（Ground Truth）”。

### 1.1 两种治理模式对比

| 决策维度 | 仁慈独裁者模式（Single Principal Expert） | 多人协作对齐模式（Collaborative Evaluation） |
| :--- | :--- | :--- |
| **适用组织与阶段** | 初创团队 / 中小规模项目；个人开发者自身即领域专家；业务范围窄、标准较明确 | 大型团队（如 Notion 在 70 名工程师间建立专职 Rubric 团队）；跨工程、产品、法务、客服多方利益相关者 |
| **典型专家角色** | 心理咨询师（心理 AI）、资深律师（合同审查）、客服总监、教研负责人、初创公司 CEO | 多名背景各异的领域标注员 + 1 名不参与打标的**中立主持人（Neutral Moderator）** |
| **核心优势** | 零沟通摩擦、无冲突消解成本、迭代极快；专家深度参与 Trace 评审自然培养对产品的责任感 | 暴露单一视角盲区；产出的 Rubric 足够清晰，使**新人无需口头辅导即可独立复现打分** |
| **致命风险** | 若开发工程师或管理者“假装自己懂业务”，用个人主观偏好替代真实用户需求，则会系统性跑偏 | 若缺乏规范流程，易演变为情绪化争吵、组内从众（Groupthink）或高成本低收益的“投票掩盖分歧” |

> **关键原则**：哪怕最终采用多人标注，**计算一致性和召开对齐会议也必须按“单个评估维度（Per Criterion）”独立进行**。同一批 Trace 可以一轮看下来同时标注“事实准确性”“语气匹配度”“完整性”等多个维度，但决不能把所有维度混成一个总一致性分数——因为大家可能在“事实是否正确”上 100% 一致，却在“语气是否太随便”上完全分裂。

---

## 二、九步协作标注工作流（Collaborative Annotation Workflow）

当任务具有高度主观性、强合规风险或需要多角色协同维护标准时，原书给出了一套严谨的九步闭环工作流（对应原书 Figure 4-1）：

```mermaid
flowchart TB
  S1["1. 组建标注团队<br/>(工程 / 产品 / 法务 / 领域专家)"] --> S2["2. 起草初始 Rubric<br/>(每个维度配定义 + 少量正反样例)"]
  S2 --> S3["3. 抽取共享标注集<br/>(20–50 条代表性 Trace，刻意纳入模糊边界样本)"]
  S3 --> S4["4. 严格独立盲标<br/>(严禁事前串通或讨论，暴露真实理解差异)"]
  S4 --> S5["5. 按维度分别计算 IAA<br/>(如 Cohen's κ 或 Krippendorff's α)"]
  S5 --> S6{"6. IAA 是否达标？<br/>(通常 κ ≥ 0.6)"}
  S6 -->|"否：分歧过大"| S7["7. 召开单维度对齐会议<br/>(中立主持人引导，只改 Rubric 不翻旧账)"]
  S7 --> S8["8. 修订 Rubric<br/>(澄清措辞 / 增补决策规则 / 拆分子维度)"]
  S8 -->|"抽新样本进入下一轮"| S4
  S6 -->|"是：标准已稳定"| S9["9. 冻结 Rubric 并沉淀金标数据集<br/>(用于 Ch 5 校准 LLM-as-Judge 与审计溯源)"]
```

其中有两个最容易被团队图省事跳过、却决定成败的环节：
1. **Step 3 刻意塞入模糊边界样本（Borderline Cases）**：如果 50 条样本全都是显而易见的“送分题”或“彻底胡说”，一致性虚高，根本测不出 Rubric 的边界漏洞。
2. **Step 4 绝对独立盲标（Independent Annotation）**：在打完第一轮标签之前**禁止任何对齐讨论**。事前交流只会产生群体思维（Groupthink），让标注员通过“默契”而非“读 Rubric”达成一致——换个新成员照着白纸黑字的 Rubric 照样打错。

---

## 三、量化标注者间信度（IAA）：从百分比陷阱到 κ 与 α

### 3.1 为什么“百分比一致性（Percent Agreement）”会严重欺骗你？

最直观的指标是观测一致率 $P_o$（两人给出相同标签的样本占比）。然而当类别分布倾斜（Label Skew）时，$P_o$ 极具欺骗性：
- 想象一个已经调得较好的系统，线上 `95%` 是 `Pass`，只有 `5%` 是 `Fail`。
- 如果两名偷懒的标注员**闭着眼睛全标 `Pass`**，他们的 $P_o$ 高达 `95%`！
- 哪怕是系统逐步变好达到 `90% Pass`，两名独立瞎猜（按 90%/10% 边际比例随机打标）的期望随机一致率已经高达：
  $$P_e = 0.9 \times 0.9 + 0.1 \times 0.1 = 0.82$$
  此时 `85%` 的原始一致率听起来很高，其实只比纯粹瞎蒙高出了微不足道的 3 个百分点。

### 3.2 Cohen's Kappa ($\kappa$)：扣除随机一致率的经典标尺

Cohen（1960）提出的 $\kappa$ 系数在总可提升空间 $(1 - P_e)$ 中衡量观测一致率超越随机猜测的比例：

$$\kappa = \frac{P_o - P_e}{1 - P_e}$$

对于二分类（`Pass` / `Fail`），期望随机一致率由两位标注员各自的边际分布乘积之和给出：

$$P_e = P_{\text{Pass}, 1} \times P_{\text{Pass}, 2} + P_{\text{Fail}, 1} \times P_{\text{Fail}, 2}$$

**原书第 4 章手算实例（100 条邮件摘要“信息丰富度”标注）**：

| | 标注员 B：`Pass` | 标注员 B：`Fail` | 标注员 A 合计 |
| :--- | :---: | :---: | :---: |
| **标注员 A：`Pass`** | `75` | `10` | `85`（85%） |
| **标注员 A：`Fail`** | `5` | `10` | `15`（15%） |
| **标注员 B 合计** | `80`（80%） | `20`（20%） | `100` |

1. $P_o = (75 + 10) / 100 = 0.85$
2. $P_e = (0.85 \times 0.80) + (0.15 \times 0.20) = 0.68 + 0.03 = 0.71$
3. $\kappa = \dfrac{0.85 - 0.71}{1 - 0.71} = \dfrac{0.14}{0.29} \approx 0.483$

尽管表面一致率高达 `85%`，扣除双方都偏爱给 `Pass` 的倾向后，$\kappa$ 仅处于 **Moderate（中等）** 区间！

**Landis & Koch（1977）分级标准与工程目标线**：

| $\kappa$ 取值范围 | 经典定性解释 | 原书工程落地决策建议 |
| :--- | :--- | :--- |
| `< 0` | 比随机还差（系统性反向理解） | 立刻停标，两位标注员对 Rubric 存在相反解读 |
| `0.00 – 0.20` | 极弱（Slight） | Rubric 完全不可用，需要重构定义或拆分子维度 |
| `0.21 – 0.40` | 一般（Fair） | 主观维度初轮常见水位（如原书“客户画像匹配”初轮仅 `0.3–0.4`） |
| `0.41 – 0.60` | 中等（Moderate） | `≈ 0.5` 可用于探索错误分类是否需要拆分/合并 |
| `0.61 – 0.80` | 实质性一致（Substantial） | **校验 LLM-as-Judge 所需的最低安全线（$\kappa \ge 0.6$）**；用于模型微调或合规审计需 **$\ge 0.7$** |
| `0.81 – 1.00` | 几乎完美（Almost Perfect） | 理想状态；同时需警惕是否出现“题目过于简单”或“合成合谋” |

> **IAA 是自动裁判准确率的隐形天花板**：如果人类标注员自己都只在 $\kappa = 0.7$ 的水平上达成一致，就不可能指望任何 LLM-as-Judge 在这份带噪真值上稳超这个上限。

### 3.3 多人标注、有序分值与缺失数据：Fleiss' $\kappa$、Weighted $\kappa$ 与 Krippendorff's $\alpha$

| 场景特征 | 推荐指标 | 核心数学形式与设计考量 |
| :--- | :--- | :--- |
| **$\ge 3$ 人全量互盲标（名义分类）** | **Fleiss' $\kappa$**（Fleiss 1971） | $\kappa = \dfrac{\bar{P}_o - \bar{P}_e}{1 - \bar{P}_e}$，基于全体标注员汇总标签分布计算多对平均一致率 |
| **有序等级评分（如 1–5 分）** | **Weighted $\kappa$** | $\kappa_w = \dfrac{P_o(w) - P_e(w)}{1 - P_e(w)}$，常用二次权重（Quadratic Weights），1 分 vs 5 分的惩罚是 1 分 vs 2 分的 16 倍。**但原书强烈建议早期坚持二元 Pass/Fail**，避免在 3 分与 4 分之间陷入无休止的内耗 |
| **任意多人 + 缺失标注 + 任意尺度** | **Krippendorff's $\alpha$**（Krippendorff 2011） | $\alpha = 1 - \dfrac{D_o}{D_e}$，通过“实测分歧度 / 随机期望分歧度”计算，天然跳过未标注的空缺单元。推荐阈值更严：**$\alpha \ge 0.80$ 可靠，$0.67 \le \alpha < 0.80$ 仅可做初步参考** |

### 3.4 关键禁忌：不要用 Cohen's $\kappa$ 去评测 LLM-as-Judge！

原书第 4 章特意重申了一条极易犯的统计错误：**Cohen's $\kappa$ 衡量的是两个地位平等的同行（Peers）之间是否默契，不假设谁对谁错。**  
一旦人类通过对齐会议确定了**金标（Gold Standard）**，检验 LLM-as-Judge 就不再是“同伴一致率问题”，而是**有真值的二分类问题**——你必须知道裁判究竟是**太宽容（放过真 Fail，False Positive）**还是**太严苛（误杀真 Pass，False Negative）**。这正是第 5 章改用 **TPR / TNR** 与 Rogan–Gladen 偏差校正的原因（详见 [04 · 自动评测器篇](#/evals-book/automated-evaluators-and-bias-correction)）。

---

## 四、对齐会议实战 SOP：从 Trace #23 争议到 Rubric 锐化

### 4.1 真实病例解剖：Trace #23（投资客的复式住宅争议）

原书展示了一个极具教学价值的争议样本——**“客户画像匹配（Client Persona Match）”**：

> **Query**：投资客询问一套复式住宅（Duplex）。  
> **Agent 回复**：*“这套复式住宅位于增长社区，租赁市场强劲。三室两卫布局很受家庭欢迎（popular with families），后院也是不错加分项。当前租客月租 USD 2,400。”*
> - **标注员 A**：`Pass`（提到了租金收入与市场热度）
> - **标注员 B**：`Fail`（“受家庭欢迎”、“后院加分”是推销给自住家庭买家的腔调，与投资客画像不符）
> - **标注员 C**：`Pass`（家庭客群偏好恰恰说明出租流动性与抗空置能力，属于投资价值上下文）

三位标注员全都善意且认真地阅读了 Rubric，之所以分歧，是因为原版 Rubric 只模糊地写了一句 *“tailored to the client's background and goals”*，根本没有定义**“服务于投资价值论证的家庭属性描述”算不算跑题**。

### 4.2 主持对齐会议的三问与五招修法

1. **三问流程（每个分歧 Case 严格限 时 5 分钟，由中立主持人控场）**：
   - *各方当时怎么想的？*（只阐述推理，禁止互相打断争辩）
   - *Rubric 究竟哪句话出了漏洞？*（定位模糊词或未覆盖的边界条件）
   - *怎么改写 Rubric 才能让未来的新标注员自动达成一致？*（面向未来，不翻旧账）
2. **五招 Rubric 锐化技法**：
   - **澄清重载词汇（Clarify Wording）**：把“贴合背景”拆解为“投资客关注 Cap Rate、租金、空置率；首套买家关注可负担性、贷款与购房流程”。
   - **增补边界样例（Add Examples）**：直接把 Trace #23 改写成一正一反两个对照案例写入 Rubric（显式关联低空置率 → `Pass`；孤立夸后院和家庭宜居性 → `Fail`）。
   - **写明决策树规则（Add Decision Rules）**：如 *“仅当提及家庭宜居特征的同时显式将其与租赁需求、租客稳定性或资产估值挂钩时，判 Pass；否则判 Fail。”*
   - **拆分子维度（Split the Criterion）**：当发现大家对“是否包含财务指标”完全一致、只对“是否出现自住腔调”打架时，直接将 `Client Persona Match` 拆成两个正交维度：`Includes Relevant Info` + `Avoids Mismatched Framing`，分别统计 IAA。
   - **承认不可约简的灰区并设定 Tiebreaker（Acknowledge Irreducible Ambiguity）**：例如仅提到“附近学区好”却未展开说明，若合理人群依然难分伯仲，直接写明默认裁决规则（如隐含关联按 `Pass` 处理）。
3. **三条绝对红线**：
   - **严禁用“少数服从多数（2:1 投票）”替代 Rubric 修复**：投票只能解决这一条旧样本的标签，却完全没有消除导致分歧的模糊条款。投票只能用在 Rubric 已经稳定后的最终金标敲定阶段。
   - **避免对抗式辩论**：焦点是“修补规则”，不是“证明我对你错”。
   - **全程留痕文档化（Save Everything）**：每一条边界裁决理由都要归档，未来审计、微调或新成员入职全靠它。

---

## 五、深度与广度拓展（Deep & Broad Expansion）

### 5.1 拓展一：Cohen's $\kappa$ 的“患病率与偏倚悖论”与 Gwet's AC1

原书第 4 章重点介绍了 Cohen's $\kappa$ 与 Krippendorff's $\alpha$，但在一线高准确率系统的生产标注中（例如某护栏故障率已降至 `2%`，`98%` 样本均为 `Pass`），工程师经常会遇到一个令人崩溃的数学怪象——**Kappa 悖论（Feinstein & Cicchetti 1990）**：

假设两位非常认真的标注员共同标了 100 条样本：

| | B: `Pass` | B: `Fail` | 合计 |
| :--- | :---: | :---: | :---: |
| **A: `Pass`** | `95` | `2` | `97` |
| **A: `Fail`** | `2` | `1` | `3` |
| **合计** | `97` | `3` | `100` |

观测一致率高达 $P_o = 96/100 = 0.96$，但计算随机期望一致率 $P_e = 0.97^2 + 0.03^2 = 0.9418$，导致：

$$\kappa = \frac{0.96 - 0.9418}{1 - 0.9418} = \frac{0.0182}{0.0582} \approx 0.313$$

明明双方在 96% 的样本上意见统一、且各自对稀缺故障率（3%）认知完全一致，Cohen's $\kappa$ 却因为类别极度不平衡而被压缩到了“Fair（0.31）”！

为克服这一 **Prevalence Paradox（患病率悖论）**，推荐引入 **Gwet's AC1（Gwet 2008）**：它假设随机一致性来自“对真实难以判断样本的均匀随机猜测”，对于 $K$ 个类别，令全局边缘比例 $\pi_k = \frac{p_{1k} + p_{2k}}{2}$，则 AC1 的随机期望一致率为：

$$P_e^{\text{AC1}} = \frac{1}{K - 1} \sum_{k=1}^{K} \pi_k (1 - \pi_k), \qquad \text{AC1} = \frac{P_o - P_e^{\text{AC1}}}{1 - P_e^{\text{AC1}}}$$

代入上例（$K=2, \pi_{\text{Pass}}=0.97, \pi_{\text{Fail}}=0.03$）：$P_e^{\text{AC1}} = 2 \times 0.97 \times 0.03 = 0.0582$，于是 $\text{AC1} = \dfrac{0.96 - 0.0582}{1 - 0.0582} \approx 0.958$，既扣除了随机机会，又不再受极度偏斜先验分布的惩罚。**工程建议：二元均衡样本看 Cohen's $\kappa$，极度不平衡的线上高通过率抽样同时汇报 `Gwet's AC1` 与分母正负例比例。**

### 5.2 拓展二：当众包/多标注员质量参差不齐——Dawid–Skene 隐真值聚合

当团队从 2–3 名内部专家扩展到外包或跨团队标注池（$M \ge 5$ 名标注员，且每个人只标了部分重叠样本、各自严苛程度不同）时，简单多数投票会把新手或偷懒标注员的噪声直接混入金标。此时可引入 **Dawid–Skene 期望最大化（EM）模型**（详见 [Harness 解耦与开源 EvalOps](#/eval/online-eval-harness-and-evalops)）：
- 为每条样本 $i$ 建模隐藏真实标签 $z_i \in \{0, 1\}$；
- 为每位标注员 $j$ 建模独立的混淆矩阵 $\pi^{(j)}$（真阳性率与真阴性率）；
- 通过 EM 迭代联合估计“每条样本的后验真值概率”与“每位标注员的可靠性权重”，自动识别并降权“反向理解 Rubric”或“瞎蒙”的标注员。

### 5.3 拓展三：完整可运行的 IAA 计算套件（Cohen's κ / Gwet's AC1 / Krippendorff's α）

下面这段纯 Python（无重型外部依赖）代码整合了本章原书公式与上述统计拓展，支持缺失值（`None`）与多人标注对比：

```python
from collections import Counter
from typing import Any, List, Optional, Sequence


def percent_agreement(rater1: Sequence[Any], rater2: Sequence[Any]) -> float:
    pairs = [(a, b) for a, b in zip(rater1, rater2) if a is not None and b is not None]
    if not pairs:
        raise ValueError("No overlapping rated items.")
    return sum(1 for a, b in pairs if a == b) / len(pairs)


def cohens_kappa(rater1: Sequence[Any], rater2: Sequence[Any]) -> float:
    pairs = [(a, b) for a, b in zip(rater1, rater2) if a is not None and b is not None]
    n = len(pairs)
    if n == 0:
        raise ValueError("No overlapping rated items.")
    po = sum(1 for a, b in pairs if a == b) / n
    c1 = Counter(a for a, _ in pairs)
    c2 = Counter(b for _, b in pairs)
    labels = set(c1) | set(c2)
    pe = sum((c1[k] / n) * (c2[k] / n) for k in labels)
    if pe == 1.0:
        return 1.0 if po == 1.0 else 0.0
    return (po - pe) / (1.0 - pe)


def gwets_ac1(rater1: Sequence[Any], rater2: Sequence[Any]) -> float:
    """Robust against the prevalence paradox on heavily skewed Pass/Fail datasets."""
    pairs = [(a, b) for a, b in zip(rater1, rater2) if a is not None and b is not None]
    n = len(pairs)
    if n == 0:
        raise ValueError("No overlapping rated items.")
    po = sum(1 for a, b in pairs if a == b) / n
    c1 = Counter(a for a, _ in pairs)
    c2 = Counter(b for _, b in pairs)
    labels = set(c1) | set(c2)
    k = len(labels)
    if k < 2:
        return 1.0 if po == 1.0 else 0.0
    pe_ac1 = sum(((c1[lbl] + c2[lbl]) / (2 * n)) * (1.0 - (c1[lbl] + c2[lbl]) / (2 * n)) for lbl in labels) / (k - 1)
    if pe_ac1 == 1.0:
        return 1.0
    return (po - pe_ac1) / (1.0 - pe_ac1)


def krippendorffs_alpha_nominal(ratings_matrix: List[List[Optional[Any]]]) -> float:
    """
    Nominal Krippendorff's alpha for any number of raters and missing data (None).
    ratings_matrix: shape [n_raters, n_items].
    """
    n_raters = len(ratings_matrix)
    n_items = len(ratings_matrix[0]) if n_raters else 0
    total_pairs = 0.0
    disagree_pairs = 0.0
    value_counts: Counter = Counter()

    for item_idx in range(n_items):
        vals = [ratings_matrix[r][item_idx] for r in range(n_raters) if ratings_matrix[r][item_idx] is not None]
        m_u = len(vals)
        if m_u < 2:
            continue
        for v in vals:
            value_counts[v] += 1
        counts_u = Counter(vals)
        # Sum of ordered discordant pairs divided by (m_u - 1)
        item_disagree = sum(c * (m_u - c) for c in counts_u.values()) / (m_u - 1)
        disagree_pairs += item_disagree
        total_pairs += m_u

    n_total = sum(value_counts.values())
    if n_total < 2:
        return 1.0
    do = disagree_pairs / n_total
    # Expected disagreement across all pairable units
    de = sum(c * (n_total - c) for c in value_counts.values()) / (n_total * (n_total - 1))
    if de == 0.0:
        return 1.0
    return 1.0 - (do / de)


if __name__ == "__main__":
    # 1. Book's Table example (75 PP, 10 PF, 5 FP, 10 FF)
    r_a = ["Pass"] * 75 + ["Pass"] * 10 + ["Fail"] * 5 + ["Fail"] * 10
    r_b = ["Pass"] * 75 + ["Fail"] * 10 + ["Pass"] * 5 + ["Fail"] * 10
    print(f"Book Example -> Po={percent_agreement(r_a, r_b):.3f}, Kappa={cohens_kappa(r_a, r_b):.3f}, AC1={gwets_ac1(r_a, r_b):.3f}")

    # 2. Skewed paradox example (95 PP, 2 PF, 2 FP, 1 FF)
    s_a = ["Pass"] * 95 + ["Pass"] * 2 + ["Fail"] * 2 + ["Fail"] * 1
    s_b = ["Pass"] * 95 + ["Fail"] * 2 + ["Pass"] * 2 + ["Fail"] * 1
    print(f"Skewed Data  -> Po={percent_agreement(s_a, s_b):.3f}, Kappa={cohens_kappa(s_a, s_b):.3f}, AC1={gwets_ac1(s_a, s_b):.3f}")

    # 3. Multi-rater with missing data (Krippendorff's alpha)
    mat = [
        ["Pass", "Fail", None, "Pass", "Fail", "Pass"],
        ["Pass", "Fail", "Fail", "Pass", None, "Pass"],
        [None, "Fail", "Fail", "Fail", "Fail", "Pass"],
    ]
    print(f"3-Rater Krippendorff's alpha = {krippendorffs_alpha_nominal(mat):.3f}")
```

---

## 六、常见陷阱与工程落地自检清单

### 6.1 原书 Ch 4 揭示的六大协作陷阱

1. **跳过独立盲标（Skipping Independent Annotation）**：标注前先开碰头会对齐思路，测出来的不是 Rubric 清晰度，而是组内“默契”。
2. **用过于空洞的 Rubric 起步**：不写边界条件和示例就让人标，首轮一致性极低，直接摧毁标注团队信心。
3. **只看百分比一致率（Using Only Percent Agreement）**：在 90%+ 通过率的数据集上对着 `92%` 的一致率自我陶醉。
4. **忽视时间漂移（Ignoring Temporal Drift）**：同一个标注员连标几百条后，由于疲劳或见多识广，标准会悄悄变严或变松。**对策：定期穿插重标项目初期保存的 10–15 条锚点样本（Anchor Set）检测自身漂移。**
5. **合成标注者合谋（Synthetic-Annotator Collusion）**：两名标注员偷懒用同一个 LLM 辅助预打标，结果测出极高的 $\kappa$——那不是人类达成共识，而是“同一个模型和它自己的偏见在自洽”。
6. **纠结过去标签而非未来一致性（Focusing on Past Labels Instead of Future Consistency）**：对齐会沦为法庭辩论。记住：会议的唯一产出是**修改 Rubric 条文与新增样例**。

### 6.2 协作评测自检清单

- [ ] 我是否先确认过该任务是否真的需要多人标注，还是由一名可信领域专家担任“仁慈独裁者”即可提效？
- [ ] 我的 IAA 指标是否**按每个 Failure Mode / Criterion 单独计算**，而非混成一个总分？
- [ ] 多人标注首轮是否做到了**零沟通独立盲标**，且测试集中刻意加入了模糊边界样本？
- [ ] 在存在类别极度倾斜时，我是否结合观察了 `Cohen's κ`、`Gwet's AC1` 或 `Krippendorff's α`？
- [ ] 我是否保留了 10–15 条初期**锚点集（Anchor Set）**用于跨周监测标注员的时间漂移？
