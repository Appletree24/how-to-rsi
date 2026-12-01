# 自动评测器篇：LLM-as-Judge 校准与有偏裁判统计校正（Ch 5）

> **对应原书**：Part III · The Measure Phase（Chapter 5 *Implementing Automated Evaluators*）  
> **核心命题**：构建自动评测器不是“写一段 Prompt 让 GPT-4 打 1–5 分”就完事了。工程上必须先修补规范缺口、再按严格的三集隔离（Train / Dev / Test）将裁判在 Held-out 测试集上的 **TPR 与 TNR** 标定出来，最后利用 **Rogan–Gladen（1978）偏差校正与 `judgy` Bootstrap 置信区间**，从“有偏且不完美的裁判”身上还原出系统在海量生产数据上的**真实通过率与置信下界**。

---

## 一、先定“测什么”，再定“怎么测”

### 1.1 先修 Specification 漏洞，只为 Generalization 故障写自动评测

继续沿用第 3 章的 Real Estate CRM Assistant 案例，错误分析往往会汇总出如下 8 类核心失败模式（原书 **Table 5-1**）：

| Failure Mode 类别 | 具体故障描述 | Three Gulfs 归因判断与处理优先级 |
| :--- | :--- | :--- |
| `Missing SQL constraints` | 用户写了预算或宠物约束，生成 SQL 时漏掉 `pets_allowed` / `max_price` | 若 Prompt 已明确要求映射所有条件却仍漏掉 → **泛化失败，写自动化 Eval** |
| `Incorrect SQL aggregation` | 歧义表述下将按周聚合误写为按天聚合 | 先明确时间粒度默认/澄清规范；若仍错 → 写 Eval |
| `Invalid tool usage` | 幻觉调用不存在的工具名（如 `book_showings`） | 典型**泛化/底层能力失败** → 必写静态 Schema 断言 |
| `Incomplete email content` | 邮件里漏掉客户预算、地点等关键信息 | **若 Prompt 根本没规定必含字段 → 属规范失败，先直接改 Prompt，不急写 Eval！** |
| `Persona-tone mismatch` | 对豪宅买家使用轻浮口语 | 给定明确画像仍跑偏 → **泛化失败，建 LLM-as-Judge** |
| `Incorrect tool sequencing` | 还没检索房源数据就抢先撰写邮件 | 状态机顺序约束或轨迹 Eval |
| `Unjustified tool calls` | 未经授权或无前序依据擅自发邮件/约日程 | 高风险泛化/安全失败 → 写动作合理性 Judge |
| `Location ambiguity` | 把麻省背景下的 `"Springfield"` 错误解析到伊利诺伊州 | 缺省地域澄清规范先补齐，再测边界 |

> **为什么一定要“先修歧义、再测泛化”？**  
> 两个硬理由：① 效率——改两行 Prompt 就能消除的规范缺口，花几天写维护自动裁判纯粹浪费；② 效度——对规范不清的任务写 Eval，测的不是模型有多可靠，而是“模型猜中开发者心里在想什么的读心术能力”。

### 1.2 指标设计的双视角与实现手段选型

确定要度量的泛化故障后，每个关键 Failure Mode 都应尽量审视 **Reference-based（有参考）** 与 **Reference-free（无参考）** 两种形态（原书 **Table 5-2**），并按客观程度选择 **Code-based（确定性代码）** 还是 **LLM-as-Judge**（原书 **Table 5-3**）：

| Failure Mode | Reference-based 指标 | Reference-free 指标（适合线上大规模跑） | 首选实现方式 |
| :--- | :--- | :--- | :--- |
| **Missing SQL constraints** | 对比生成 SQL 与金标 SQL 的抽象语法树（AST）`WHERE` 子句 | 正则/AST 遍历检查输入提及的约束关键字是否出现在 SQL 中 + **在测试库实际执行校验可执行性** | **Code-based（代码断言）**：零成本、确定、毫秒级 |
| **Invalid tool usage** | 比对工具调用序列与参考合法轨迹 | 静态 Schema 检查：确认每个 `tool_name` 均在已注册 Tool Registry 中 | **Code-based（代码断言）** |
| **Incomplete email content** | 对比人类标注所需字段覆盖率 | 正则检测必备字段或 Judge 核查是否遗漏输入中的核心约束 | **Code + LLM 混合** |
| **Persona-tone mismatch** | 对比人类标注的目标画像标签 | 二元 LLM-as-Judge（结合画像定义判定 Pass/Fail） | **LLM-as-Judge**（主观语感无法用正则穷举） |
| **Unjustified tool calls** | 比对金标前置动作链 | 启发式前置过滤 + LLM-as-Judge 检查每次工具调用是否有前序依据支撑 | **Code 预筛 + LLM-as-Judge** |

---

## 二、构建并校准高对齐度的 LLM-as-Judge

### 2.1 LLM-as-Judge 的三大固有偏见（Zheng et al., NeurIPS 2023）

在 LMSYS 提出 LLM-as-a-Judge 范式的经典研究中，研究者在对照人工评分后揭示了裁判模型无法回避的三大系统性偏差：
1. **Position Bias（位置偏见）**：成对比较 A/B 两个回答时，GPT-4 在约 **26%** 的判定中倾向于偏爱排在前面（或部分模型偏爱排在后面）的回答，哪怕交换顺序质量完全等价；
2. **Verbosity Bias（冗长偏见）**：同样正确的前提下，字数更长、排版看似更丰满的回复更容易拿到高分，诱导被测 Agent 故意注水；
3. **Self-enhancement Bias（自我偏好）**：用 GPT-4 裁判 GPT-4 自己的输出时，打分显著偏高。

### 2.2 高对齐 Judge Prompt 的四大黄金构件（Example 5-1）

为了压低偏见并提高与领域专家的一致性，原书强烈建议：**早期坚持单维度、二元化（Pass / Fail）裁判**——每个 Failure Mode 配备一个独立专属的 Judge Prompt，结构严格包含：
1. **单一明确的评估维度**：绝不把“语气 + 事实准确 + 下一步建议”全塞进同一个 Pass/Fail 裁判；
2. **精确的 Pass / Fail 边界定义**（直接继承自 Ch 4 对齐后的 Rubric，例如明确列出 Luxury Buyer / First-Time Homebuyer / Investor 各自的话术期望与禁忌）；
3. **1–8 个正反边界 Few-shot 示例**：直接取自 Train Split 的人工金标。研究表明上下文学习在 **1–8 个示例** 后即趋于饱和（Min et al. 2022），过多示例反而稀释注意力；
4. **先推理后结论的结构化 JSON 输出**：要求先输出 1–2 句 `"reasoning"`，再输出 `"answer": "Pass" | "Fail"`。

### 2.3 三集严格隔离（Train / Dev / Test）与迭代校准环

构建 Prompt 驱动的 Judge，本质上和训练有监督分类器完全一样——只是“参数更新”变成了“修改指令与替换 Few-shot 示例”。原书要求将 Ch 3–4 积累的 **100–200 条金标数据** 严格拆分为互不相交的三份（**Figure 5-1**）：

```mermaid
flowchart LR
  Gold["人工金标数据集<br/>(约 100–200 条)"] --> Train["Train Set (10%–20%)<br/>作为 Prompt Few-shot 示例候选池"]
  Gold --> Dev["Dev Set (40%–45%)<br/>至少含 30–50 Pass & 30–50 Fail<br/>用于迭代调试 Judge Prompt"]
  Gold --> Test["Held-out Test Set (40%–45%)<br/>至少含 30–50 Pass & 30–50 Fail<br/>调试期绝对不可偷看！仅用于最终标定 TPR / TNR"]

  Train --> Loop["迭代对齐环：<br/>跑 Dev → 算 TPR / TNR → 查 False Pass & False Fail → 改 Prompt / 换 Train 示例"]
  Dev --> Loop
  Loop -->|"TPR & TNR 达标 (如 >90%)"| Freeze["冻结 Judge Prompt<br/>在 Test Set 一次性跑出无偏 TPR 与 TNR"]
  Test --> Freeze
```

**Dev 集迭代监控指标为什么选 TPR 和 TNR，而不是 Precision / Recall 或 Cohen's $\kappa$？**
- 令人工标签 `Pass = 1`（总数 $P$）、`Fail = 0`（总数 $F$）。裁判只能以两种方式扭曲系统真实通过率：漏掉真通过（降低 **TPR**）或放行真失败（降低 **TNR**）：
  $$\text{TPR} = \frac{\text{真 Pass 中被判 Pass 的数量}}{P}, \qquad \text{TNR} = \frac{\text{真 Fail 中被判 Fail 的数量}}{F}$$
- Dev 与 Test 集特意保证正负例各 30–50 条的**人为均衡比例**（即便线上真实失败率只有 5%），是因为 TPR 与 TNR 是**条件概率（在给定真实类别下的准确率）**，理论上不随自然患病率改变，均衡抽样能以最小标注代价同时把 TPR 和 TNR 的方差压低！
- **如果对齐停滞怎么办？** ① 换用更强基础模型当 Judge；② 把复合维度继续拆分成更原子的子 Judge；③ 检查人工金标自身是否含噪或存在未覆盖边界，补充 Train 示例（Min et al. 2022）。

---

## 三、核心统计基石：用 Rogan–Gladen 与 `judgy` 校正有偏裁判

当你把冻结好的 Judge 放到成千上万条**全新无标注生产 Trace（样本量 $m$）**上运行，统计出表面通过率 $p_{\text{obs}} = k / m$ 时，**$p_{\text{obs}}$ 是有偏的！**

### 3.1 数学原理推导：全概率公式到 Rogan–Gladen（1978）校正

设生产流中系统真实的未知通过率为 $\theta \in [0, 1]$。一个裁判在随机抽取的新样本上判为 `Pass` 的概率 $p_{\text{obs}}$ 由两部分组成（全概率公式）：
1. 样本真实为 `Pass`（概率 $\theta$），且裁判正确判为 `Pass`（概率 $\text{TPR}$）；
2. 样本真实为 `Fail`（概率 $1 - \theta$），但裁判误判为 `Pass`（假阳性概率 $\text{FPR} = 1 - \text{TNR}$）。

因此，观测通过率的期望满足：

$$\mathbb{E}[p_{\text{obs}}] = \theta \cdot \text{TPR} + (1 - \theta)(1 - \text{TNR}) = \theta(\text{TPR} + \text{TNR} - 1) + (1 - \text{TNR})$$

反解 $\theta$，即得到流行病学经典的 **Rogan–Gladen（1978）无偏点估计器**（截断至合法概率区间 $[0, 1]$）：

$$\hat{\theta} = \operatorname{clip}\!\left(\frac{p_{\text{obs}} + \text{TNR} - 1}{\text{TPR} + \text{TNR} - 1},\; 0,\; 1\right)$$

其中分母 $J = \text{TPR} + \text{TNR} - 1$ 恰好是统计学中的 **Youden's J 统计量**（约登指数）。如果 $J \approx 0$（例如 TPR = 0.5, TNR = 0.5），说明裁判不比抛硬币强，分母趋近零导致估计量方差爆炸——原书 `judgy` 代码设置了硬门槛 `denom < 0.05` 直接拒绝估计并报错。

### 3.2 原书 Table 5-4 与 Figure 5-3/5-4 揭示的校准优先级规律

| Judge 能力组合 | 对点估计与置信区间的影响（原书 Table 5-4） |
| :--- | :--- |
| **高 TPR (`>0.85`) + 高 TNR (`>0.85`)** | 估计精准且 95% 置信区间极窄 |
| **高 TPR (`>0.85`) + 低 TNR (`<0.70`)** | 原始观测率被大量假阳性虚高抬升，**校正值显著下修**，区间变宽 |
| **低 TPR (`<0.70`) + 高 TNR (`>0.85`)** | 原始观测率被假阴性压低，**校正值上修回真实水平**，区间明显变宽 |
| **双低（均 `<0.70`）** | 区间极宽甚至无法收敛，必须先改进 Judge 再做任何发布决策 |

> **关键数学洞察：提升 TPR 比提升 TNR 更能大幅收窄置信区间！**  
> 原书直观证明了当 $\text{TNR}=1$ 时，$\hat{\theta} = \dfrac{p_{\text{obs}}}{\text{TPR}}$。当分母中的 $\text{TPR}$ 较小时（如 `0.55`），测试集重采样导致的 $\text{TPR}^*$ 微小波动会被 $\frac{1}{\text{TPR}^*}$ 剧烈放大，使置信区间极宽。

### 3.3 用 95% 置信区间下界做发版决策（Shipping Decisions）

假设团队设定的上线及格线是 `85%`。跑完校正与 `B = 20000` 次 Bootstrap 后，得到：
- 情景 A：$\hat{\theta} = 0.87$，95% CI = `[0.81, 0.93]` → 虽然点估计过线，但**下界 `0.81` 跌破了 `0.85` 安全线**。在高风险场景下，应先扩充 Test Set 样本量或继续优化 Judge 以收窄区间，不可盲目发布；
- 情景 B：$\hat{\theta} = 0.87$，95% CI = `[0.85, 0.89]` → 连最坏情况都守住了 `0.85`，可以放心发版。

### 3.4 可选的群组指标（Group-wise Metrics）

当 Agent 为单次请求返回多个候选结果（如代码生成 $k$ 次采样、Top-$k$ 推荐、穿搭方案）时，原书补充了四类群组指标：
- **Success@k / Pass@k**：前 $k$ 个候选中至少有 1 个通过的概率；
- **Precision@k & Recall@k**：Top-$k$ 命中率与覆盖率；
- **Average Pairwise Semantic Similarity**：利用输出 Embedding 对集合 $P$（例如只对比“今天推荐”与“过去 7 天推荐”，避免全矩阵平均稀释短期重复）计算平均余弦相似度，越低代表**多样性（Diversity）**越高。

---

## 四、深度与广度拓展（Deep & Broad Expansion）

### 4.1 拓展一：原书 `judgy` 单层 Bootstrap 的隐含假设与“联合双层 Bootstrap”升级

仔细审视原书 Ch 5 第 107 页的 `estimate_success_rate` Python 代码（即开源库 `judgy`），会发现一个极其细腻的统计学细节：**原书代码在循环中只重采样了 Held-out Test Set（计算 `TPR*` 和 `TNR*`），却把 `p_obs` 当成了固定常数**。

这在生产全量数据极大（$m \gg N$，如 $m = 10,000$ 而测试集 $N = 100$）时是一个非常干净的近似；然而在**中小规模批量评测**（例如只对一次版本迭代的 $m = 200$ 条无标注 Trace 跑裁判）时，$p_{\text{obs}} = k/m$ 自身也存在不可忽略的二项抽样方差 $\text{Var}(p_{\text{obs}}) = \frac{p_{\text{obs}}(1 - p_{\text{obs}})}{m}$！如果忽略 $m$ 的有限样本波动，置信区间会偏窄（略微过度自信）。

**两种严谨升级方案**：
1. **联合双层 Bootstrap（Joint Double Bootstrap）**：每次迭代同时从 Test Set 有放回重抽 $N$ 条算 $(\text{TPR}^*, \text{TNR}^*)$，**并同时从 Unlabeled Set 有放回重抽 $m$ 条算 $p_{\text{obs}}^*$**，再代入 Rogan–Gladen 公式。当 $m \to \infty$ 时，它自动退化为原书算法；当 $m$ 较小时，它能精准兜住双侧抽样不确定性。
2. **解析 Delta 法方差公式（无需循环的闭式参考）**：记 $\text{Var}(\text{TPR}) \approx \frac{\text{TPR}(1-\text{TPR})}{P}$，$\text{Var}(\text{TNR}) \approx \frac{\text{TNR}(1-\text{TNR})}{F}$，$\text{Var}(p_{\text{obs}}) \approx \frac{p_{\text{obs}}(1-p_{\text{obs}})}{m}$，一阶泰勒展开得到：
   $$\text{Var}(\hat{\theta}) \approx \frac{1}{J^2}\left[\text{Var}(p_{\text{obs}}) + \hat{\theta}^2 \text{Var}(\text{TPR}) + (1-\hat{\theta})^2 \text{Var}(\text{TNR})\right]$$
   这个公式一眼就能定量算清：**到底是标注更多测试集（增大 $P, F$）还是多跑几条线上样本（增大 $m$）对缩窄置信区间更划算**！

下面给出同时兼容原书 `judgy` 与**联合双层 Bootstrap + 解析方差归因**的完整可运行 Python 实现：

```python
import numpy as np
from typing import Dict, Sequence, Tuple


def estimate_true_success_rate(
    test_labels: Sequence[int],
    test_preds: Sequence[int],
    unlabeled_preds: Sequence[int],
    n_boot: int = 20000,
    joint_bootstrap: bool = True,
    seed: int = 42,
) -> Dict[str, object]:
    """
    Rogan-Gladen bias-corrected pass rate estimator with optional joint bootstrap
    (accounting for finite unlabeled batch size m as well as test set size N)
    and analytical Delta-method variance decomposition.
    """
    rng = np.random.default_rng(seed)
    y_true = np.asarray(test_labels, dtype=int)
    y_pred = np.asarray(test_preds, dtype=int)
    u_pred = np.asarray(unlabeled_preds, dtype=int)

    P = int(y_true.sum())
    F = int(len(y_true) - P)
    if P == 0 or F == 0:
        raise ValueError("Test set must contain both Pass (1) and Fail (0) examples.")
    m = len(u_pred)
    if m == 0:
        raise ValueError("unlabeled_preds cannot be empty.")

    tpr = float(((y_true == 1) & (y_pred == 1)).sum() / P)
    tnr = float(((y_true == 0) & (y_pred == 0)).sum() / F)
    p_obs = float(u_pred.mean())
    denom = tpr + tnr - 1.0
    if denom < 0.05:
        raise ValueError(f"Judge accuracy too close to random (J={denom:.3f} < 0.05).")

    theta_raw = (p_obs + tnr - 1.0) / denom
    theta_hat = float(np.clip(theta_raw, 0.0, 1.0))

    # Vectorized bootstrap (fast even for B=20000)
    n_test = len(y_true)
    boot_test_idx = rng.integers(0, n_test, size=(n_boot, n_test))
    lbl_b = y_true[boot_test_idx]
    prd_b = y_pred[boot_test_idx]

    p_b = lbl_b.sum(axis=1)
    f_b = n_test - p_b
    valid = (p_b > 0) & (f_b > 0)

    tp_b = ((lbl_b == 1) & (prd_b == 1)).sum(axis=1)
    tn_b = ((lbl_b == 0) & (prd_b == 0)).sum(axis=1)

    tpr_b = np.zeros(n_boot, dtype=float)
    tnr_b = np.zeros(n_boot, dtype=float)
    tpr_b[valid] = tp_b[valid] / p_b[valid]
    tnr_b[valid] = tn_b[valid] / f_b[valid]

    denom_b = tpr_b + tnr_b - 1.0
    valid = valid & (denom_b >= 0.05)

    if joint_bootstrap:
        # Binomial draw equals resampling m items with replacement from u_pred
        k_b = rng.binomial(n=m, p=p_obs, size=n_boot)
        p_obs_b = k_b / m
    else:
        p_obs_b = np.full(n_boot, p_obs, dtype=float)

    theta_samples = np.clip((p_obs_b[valid] + tnr_b[valid] - 1.0) / denom_b[valid], 0.0, 1.0)
    if len(theta_samples) < 100:
        raise RuntimeError("Too few valid bootstrap iterations; check judge quality.")

    ci_low, ci_high = np.percentile(theta_samples, [2.5, 97.5])

    # Analytical Delta-method variance attribution (where is uncertainty coming from?)
    var_p_obs = (p_obs * (1.0 - p_obs)) / m
    var_tpr = (tpr * (1.0 - tpr)) / P
    var_tnr = (tnr * (1.0 - tnr)) / F
    v_p = var_p_obs / (denom ** 2)
    v_tpr = ((theta_hat ** 2) * var_tpr) / (denom ** 2)
    v_tnr = (((1.0 - theta_hat) ** 2) * var_tnr) / (denom ** 2)
    total_v = max(v_p + v_tpr + v_tnr, 1e-12)

    return {
        "p_obs": round(p_obs, 4),
        "tpr": round(tpr, 4),
        "tnr": round(tnr, 4),
        "theta_hat": round(theta_hat, 4),
        "ci_95": (round(float(ci_low), 4), round(float(ci_high), 4)),
        "variance_share": {
            "unlabeled_batch_m": round(v_p / total_v, 3),
            "test_tpr_P": round(v_tpr / total_v, 3),
            "test_tnr_F": round(v_tnr / total_v, 3),
        },
    }


if __name__ == "__main__":
    # Suppose 50 real Pass & 50 real Fail in test set: TPR=0.90, TNR=0.84
    test_y = [1] * 50 + [0] * 50
    test_p = [1] * 45 + [0] * 5 + [0] * 42 + [1] * 8
    # Unlabeled production batch m=500 with raw pass rate 0.78
    unlabeled_p = [1] * 390 + [0] * 110

    res_book = estimate_true_success_rate(test_y, test_p, unlabeled_p, joint_bootstrap=False)
    res_joint = estimate_true_success_rate(test_y, test_p, unlabeled_p, joint_bootstrap=True)
    print("Book (fixed p_obs): ", res_book)
    print("Joint Double Boot:  ", res_joint)
```

### 4.2 拓展二：从 Rogan–Gladen 到 PPI / MultiPPI（预测驱动统计推断）

Rogan–Gladen 假设人类标注 Test Set 上的 `(TPR, TNR)` 能完全无偏迁移到 Unlabeled Batch 上（即“给定真实类别，裁判犯错概率不随数据分布漂移而变化”）。但在真实线上，一旦发生 **Covariate Shift（例如新进来一批长代码或跨语种提问，裁判在新分布上的准确率变了）**，单靠历史静态 `(TPR, TNR)` 校正会出现偏差。

此时可与 **Prediction-Powered Inference（PPI / MultiPPI，Angelopoulos et al.；Gligorić et al. 2024）** 结合（详见 [评测可信度、统计效率与归因飞轮](#/eval/reliability-efficiency-and-flywheel)）：
- 从**当前最新无标注分布**中按主动学习策略抽取一小批代表性样本做人工标注，直接利用 $\hat{\theta}_{\text{PPI}} = \frac{1}{m}\sum f(\hat{Y}_j) - \frac{1}{n}\sum (f(\hat{Y}_i) - Y_i)$ 估计校准残差（Rectifier），既无需假设分布不变，还能用多裁判集成（MultiPPI）进一步缩窄置信区间约 30%–50%。

### 4.3 拓展三：Judge 自身偏见工程级消偏手段

结合原书与站内 [评分细则、裁判设计与元评测校准](#/eval/rubrics-judges-and-meta-eval)，一线落地 LLM-as-Judge 推荐强制开启以下工程防护：
- **对抗 Position Bias**：凡是 Pairwise 对比裁判，必须做 **A/B 位置交换双跑（Position Swapping）**；两次矛盾则判平局（Tie）或送入人工仲裁；
- **对抗 Self-enhancement Bias**：避免用被测同家族模型充当主裁判（或至少在交叉验证集上混入异构模型家族，如用 Claude 裁 GPT、或用 Gemini 裁开源模型）；
- **对抗随机抖动（Stochasticity）**：Judge 一律设为 `temperature=0`；若在边界样本上仍出现结论翻转，说明该 Rubric 存在表述灰区，需回到 Ch 4 增补边界用例。

---

## 五、常见陷阱与工程落地自检清单

### 5.1 原书 Ch 5 总结的五大常见陷阱

1. **Judge Prompt 中完全不放 Few-shot 示例**：光写抽象原则不放 Train 样本，裁判对产品“品味（Vibe）”毫无概念。
2. **在一个 Judge Prompt 里塞入多个评审维度**：同时判定语气、忠实度和格式，既拉低 TPR/TNR，出错后也无法归因。
3. **迷信“LLM-as-Judge 开箱即用”**：跳过针对私有业务标准的对齐和 Test Set 校验，直接拿裸分汇报。
4. **数据集泄漏（Data Leakage）**：把 Dev 集或 Test 集的样本塞进 Judge Prompt 当 Few-shot 示例，测出虚高的 `98%` 一致率。
5. **一劳永逸不复检**：线上数据分布漂移、上游模型偷偷换权重、业务规则迭代都会破坏旧裁判的校准状态。**必须按周抽取少量线上样本重算 TPR/TNR 与置信区间。**

### 5.2 自动评测器上线门禁清单

- [ ] 我是否已先修复纯属 Prompt 遗漏的“规范失败”，只为顽固的“泛化失败”构建自动评测器？
- [ ] 能用代码/AST/Schema/测试库执行解决的检查，是否已优先用确定性脚本实现？
- [ ] 每个 LLM-as-Judge 是否做到了**单维度二元 Pass/Fail + 先 Reasoning 后 Answer JSON + 1–8 个 Train 示例**？
- [ ] Train / Dev / Test 三集是否做到了**物理隔离零泄漏**，且 Test 集正负例均达 **30–50 条**？
- [ ] 面向无标注数据汇报系统通过率时，我是否使用了 **Rogan–Gladen 偏差校正 + 95% Bootstrap 置信区间**，并以区间下界而非裸点估计做发版卡点？
