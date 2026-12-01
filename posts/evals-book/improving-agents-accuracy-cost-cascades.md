# 系统化优化篇：准确率三档阶梯、KV 缓存复用与模型级联（Ch 12）

> **对应原书**：Part IV · Production and Improvement（Chapter 12 *Improving LLM Agents*）  
> **核心命题**：完成了错误分析（Ch 3）、标定了自动裁判置信区间（Ch 5）、架好了 CI 安全网（Ch 9）之后，系统改进终于不再是“盲人摸象式玄学调参”，而是**以证据驱动的精确定向优化**。本章系统拆解原书的 **准确率优化三档阶梯（Prompt → 架构 → 微调）**、**五大成本优化杠杆（含 KV Cache 前缀复用与 YAML 瘦身）**，并深入推导 **Model Cascades（模型级联）与 Task Cascades** 的置信度提取、离线校准算法及 Routing 协同架构。

---

## 一、准确率优化阶梯：从低投入到高投入的克制原则

面对评估暴露出的短板，工程师最常犯的冲动就是直接喊着“我们要做 LoRA 微调”。原书第 12 章定下一条铁律：**由低成本到高成本逐级穷尽（Start at the top of Table 12-1 and work down），在没有用完 Prompt 与架构改造的红利前，不要急于背上微调与自建推理集群的运维重担。**

### 1.1 低投入：Prompt 精炼（Low Effort）

- **第一优先：先清零 Specification 规范错误**。原书作者分享了一线经验：**动手写任何自动评测器之前，先扫一眼最差的 10 条 Trace——往往有一半错误只是因为 Prompt 压根没把要求说清楚！** 例如搜房助手返回了公寓和联排别墅，而用户只想要独栋住宅（Single-family house），只需在 Prompt 补一句默认映射规则，一分钟省下数周开发评测器的功夫。
- **补充靶向 Few-shot（甚至动态语义检索 Few-shot）**：挑选 2–3 个源自错误分析的经典反例修复样本（**严禁从 CI 黄金集里抄！**）；若样本库很大，可在运行时按 Embedding 相似度动态检索最贴近当前 Query 的 2–3 个示例，免于撑爆上下文。
- **角色引导与推理控制**：传统模型加 Role 与 CoT 有效；对 **OpenAI o-series / DeepSeek-R1** 等内置思维链模型，应调节平台暴露的 `thinking budget` 参数，而非强加文本级 `"think step by step"`。

### 1.2 中等投入：Agent 架构重构（Medium Effort）

当 Prompt 已写得无懈可击仍频繁出错（纯泛化失败），则必须动架构与信息流：
1. **单步巨无霸拆解为多步聚焦管线**：把“读材料+筛选+撰写报告”拆成抽取约束 → 查库 → 过滤摘要 → 终稿四步，每步可独立评测与定位；
2. **上下文瘦身与预结构化（DoorDash 经典实证）**：DoorDash 骑手支持聊天机器人曾频繁编造退款政策，排查发现是系统把整个配送历史（定位点、状态流、聊天记录等海量原始日志）一股脑全倒进了 Prompt，模型直接信息过载。**方案：未换模型、未做任何微调，仅在前面加一层将履约历史整理成干净结构化摘要的预处理层，在数千条模拟对话测试及随后生产上线中，幻觉率直接暴跌约 90%！**
3. **打磨工具描述与 Schema 契约**：`check_calendar` 一直收到 `"next Saturday"`，通常只需把参数说明从 `date: string` 改为 `date: string in YYYY-MM-DD format (e.g., "2025-03-10")`；
4. **Self-Consistency 与双模型交叉核验（Verification Call）**：高风险决策可同 Prompt `temperature > 0` 采样 3 次少数服从多数；或由第二个轻量检查调用在吐出前核查事实接地；
5. **关键路径同步 Guardrails**：正则脱敏、SQL/Python 语法解析拦截低级事故（参见 Ch 9）。

### 1.3 高投入：模型级干预与自动 Prompt 搜索（High Effort）

- **自动 Prompt 优化（DSPy / TextGrad / OPRO）**：在手工迭代触及天花板且已攒够 `50+` 优质标注样本后，可用编译式/梯度文本优化器把 Ch 5 的自动评测指标直接作为目标函数系统性搜索提示词变体；
- **参数高效微调（LoRA / QLoRA）与偏好对齐（DPO / KTO）**：
  - `50–200+` 条高质量标注即足够让 LoRA/QLoRA（4-bit 量化单张 48GB GPU 即可微调 70B 级模型）在窄而清晰的专有任务上超越通用提示词；
  - 风格、语气、冗长度问题（“答得对但太啰嗦”）比单靠 SFT 更适合用 **DPO（成对偏好）** 或 **KTO（单条好/坏标签即可训练）** 调整；
  - **ROI 账本前置**：微调意味着你必须承担自建/托管推理服务（vLLM / TGI / Together / Fireworks / Modal）的长期基础设施维护费——只有当“小微调模型取代昂贵大模型”的调用量节省明确覆盖运维与标注成本时才值得启动。

---

## 二、成本与延迟优化五大实战杠杆

一旦准确率越过及格线，即可用同等严谨的 CI 安全网护航，全力压缩单次请求成本与 P95 延迟：

1. **按子任务难度匹配模型尺寸**：意图路由、字段抽取、简单分类全量下放轻量级小模型，仅把复杂多步推理与高风控生成留给旗舰大模型；
2. **削减无效 Token（YAML 优于 JSON）**：对长文档多次抽取场景，先由廉价模型压缩成统一摘要供后续多次调用复用；结构化输出场景下，要求模型输出 **紧凑 YAML 往往比满屏大括号/引号的 JSON 显著节省输出 Token**（输出 Token 单价通常是输入的 3–5 倍！）；
3. **KV Cache 前缀复用（Cache-Friendly Prompts，Figure 12-1）**：
   - 现代推理引擎会缓存请求前缀中每一个 Token 计算出的 Attention Key/Value 向量。Anthropic（2024b）实测 Prompt Caching 命中后输入 Token 价格骤降 **90%（仅收基础价的 10%）**，长 Prompt 首字延迟降低高达 **85%**；
   - **字节级硬约束**：只要前缀出现 **哪怕一个空格或可变字段（如开头插入 `username` 或当前时间戳）**，该位置之后全部缓存立刻失效！**铁律：所有静态 System 指令、工具定义与 Few-shot 示例必须严格置于最顶部；所有动态用户 Query、会话历史与检索上下文一律沉底。**

```mermaid
flowchart LR
  subgraph Good["Panel A: 缓存友好布局 (90% 成本降幅)"]
    direction LR
    P1["静态 System 指令 + 工具定义 + 示例<br/>(前缀完全一致 → KV Cache 100% 命中!)"] --> D1["动态 User Query<br/>(仅计算尾部少量新 Token)"]
  end
  subgraph Bad["Panel B: 缓存灾难布局 (0% 命中)"]
    direction LR
    D2["动态 User Query / 时间戳放最前<br/>(每条请求首部即变化)"] --> P2["静态 System 指令被迫全量重算!"]
  end
```

4. **异步批处理（Batching）**：对于非实时任务（夜间全量线上 Trace 跑 Judge、批量文档摘要、CI 离线回归），使用 OpenAI Batch API 等异步通道（24 小时内交付）可**直接打对折（50% 折扣）**；
5. **知识蒸馏（Distillation）**：用强 Teacher 模型在海量无标注数据上生成伪标签训练小 Student 模型——**核心风险**：学生会原封不动继承教师的特定幻觉，且在长尾分布外样本上校准极差，上线前必须用独立黄金集严格对比错误画像。

---

## 三、核心算法深潜：Model Cascades（模型级联）与 Routing

在既不想自建微调推理集群、又想在“几乎不掉准确率”的前提下砍掉 60%–80% 大模型账单时，**Model Cascade（模型级联，FrugalGPT, Chen et al. 2023；原书 Figure 12-2）** 是最具性价比的架构杀器。

```mermaid
flowchart LR
  Q["输入 Query / Trace"] --> Proxy["便宜代理模型 Proxy<br/>(输出：二元裁决 + 置信度 Score)"]
  Proxy --> Check{"置信度 ≥ 校准阈值 t ?"}
  Check -->|"是 (约 70%–80% 简单样本)"| OutP["直接采纳 Proxy 结果返回<br/>(极低成本 + 极快响应)"]
  Check -->|"否 (约 20%–30% 疑难样本)"| Oracle["升级调用昂贵 Oracle 大模型<br/>(兜底保证与 Oracle 一致率 ≥ 95%)"]
```

### 3.1 如何可靠地从 Proxy 提取置信度？（两大路径与局限）

原书严厉警示：**千万不要直接把模型自称的“我有 90% 把握”当真！** 经过 RLHF 对齐后的模型普遍存在严重的过度自信倾向（Tian et al. 2023）。级联之所以有效，不靠置信度绝对准确，而靠“Proxy 高分与 Proxy 真的答对 Oracle 一致之间存在单调相关性”，且可通过离线阈值校准兜底：

| 任务类型 | 置信度提取方案 | 原理与工程细节 | 关键注意项 |
| :--- | :--- | :--- | :--- |
| **二元/多分类任务**（如 LLM-as-Judge `Pass/Fail`） | **Approach 1：Token Logprobs**（Figure 12-3） | 请求 API 返回生成位置的 `top_logprobs`（如 Top 5–20 候选 Token 的自然对数概率），取 `"true"` 与 `"false"` 各自 $\exp(\text{logprob})$ 并归一化：$p_{\text{norm}} = \frac{e^{\ell_1}}{e^{\ell_1} + e^{\ell_0}}$，取较大者作置信度 | **级联的最佳甜蜜点**，零额外输出开销且校准信号干净 |
| **开放式生成任务**（摘要/长文本回答） | **Approach 2：Verbalized Confidence**（Example 12-1） | 无法用单 Token 概率代表整段话。利用 Structured Outputs JSON Schema 强制同时返回 `"answer"` 与 `"confidence"`（0–10 整数） | **慎用！** 开放域自报置信度往往噪声较大；离线校准时还需用一个信任的裁判或人类判断 Proxy 答案与 Oracle 是否语义等价 |

### 3.2 离线级联阈值校准算法（Offline Cascade Calibration）

在发布级联前，在 Held-out 验证集（样本数 $N$）上执行如下 6 步离线校准，给定目标一致率（如 $r = 0.95$）：
1. 在全部 $N$ 条样本上分别跑完 Proxy（记录答案与置信度）和 Oracle（记录答案作为基准）；
2. 逐条标记 Proxy 答案是否与 Oracle 一致（`match ∈ {0, 1}`）；
3. **按 Proxy 置信度从高到低降序排列**；
4. 从第 $1$ 名向下累加扫描，计算前缀子集 $[1 \dots i]$ 内的平均一致率；
5. 找到**满足前缀一致率 $\ge r$ 的最后一个位置 $i^*$**，取该位置的置信度作为生产阈值 $t$；
6. **天然安全回退性质**：如果 Proxy 的置信度毫无区分度（哪怕排在最前的一致率都达不到 $r$），校准器找不到合法阈值（令 $t > \max$），运行时将自动把 100% 流量安全发往 Oracle——**一分钱没省但绝对不会搞砸准确率！**

### 3.3 进阶形态：Task Cascades 与 Routing 对比

- **Task Cascades（Shankar et al., SIGMOD 2026）**：不仅切换模型大小，还同步改变每阶段的任务复杂度——例如便宜模型只负责极简粗筛或摘要提取，只有处理不了的棘手文档才连同完整复杂指令升级给大模型。
- **Model Cascades vs Routing（路由）**：
  - **Cascade**：所有请求先试便宜 Proxy，不自信再升级（有升级请求的“双跳延迟惩罚”，但容错率极高）；
  - **Router**（如开源的 **RouteLLM**，Ong et al. 2024 在 MT-Bench 上实现降本 `85%` 同时保留 `95%` GPT-4 水准；以及 Microsoft Foundry Model Router、Martian）：前置分类器直接看一眼 Query 决定发给谁，无二跳延迟，但一旦分错没有补救机会。**最佳实践往往是“Router 处理头尾显而易见的简单/极难请求 + Cascade 兜底中间模糊地带”。**

---

## 四、全书最终决策框架（原书 Table 12-1）

| 优化策略 | 工程投入 | 所需数据门槛 | 最适用的故障类型 |
| :--- | :---: | :--- | :--- |
| **1. Prompt 精炼** | 低 | 少量失败样例 | **规范失败（Spec Failures）**、格式偏移、漏掉明确约束 |
| **2. 架构改造（拆分/检索/工具/摘要）** | 中 | 清晰的故障模式分布认知 | 多步推理失误、上下文过载、检索缺失、复杂工作流 |
| **3. 自动 Prompt 优化（DSPy / TextGrad）** | 中 | `50+` 条标注样例 + 可靠评测函数 | 手工调 Prompt 到达瓶颈后的系统性提效 |
| **4. 参数高效微调（LoRA / QLoRA）** | 高 | `50–200+` 条精标样本 | 窄领域清晰任务上的顽固泛化失误 |
| **5. 全参微调 / 偏好对齐（DPO / KTO）** | 高 | `500+` 条标注或偏好对 | 跨多任务的整体风格、语气、篇幅对齐 |
| **6. 蒸馏 + 模型级联（Distillation + Cascade）** | 高 | 大规模标注/Oracle 生成集 | **准确率已达标后的规模化降本增效** |

---

## 五、深度与广度拓展（Deep & Broad Expansion）

### 5.1 拓展一：Model Cascade 期望成本、期望延迟解析模型与离线校准引擎

对于一个二阶段级联系统，设 Proxy 单次成本与延迟为 $(c_p, \ell_p)$，Oracle 为 $(c_o, \ell_o)$（通常 $c_p \ll c_o$），在阈值 $t$ 下 Proxy 直接拦截放行的覆盖率为 $\alpha(t) \in [0, 1]$，则系统级期望指标为：

$$\mathbb{E}[\text{Cost}(t)] = c_p + (1 - \alpha(t))\, c_o, \qquad \mathbb{E}[\text{Latency}(t)] = \ell_p + (1 - \alpha(t))\, \ell_o$$

从中立刻得出两个极清晰的工程边界条件：
1. **成本盈亏平衡点**：只有当放行率满足 $\alpha(t) > \dfrac{c_p}{c_o}$ 时，级联才真正省钱（比如 Proxy 价格是 Oracle 的 $1/10$，只要放行超过 10% 即回本，放行 75% 则总账单立省 **65%**）；
2. **平均延迟改善条件**：虽然升级请求耗时 $\ell_p + \ell_o$ 略长，但只要 $\alpha(t) > \dfrac{\ell_p}{\ell_o}$，**全局平均延迟反而低于直连 Oracle**（如原书所言通常需放行 `70%–80%`）。

下面给出完整可运行的 **Offline Cascade Calibration & Pareto Frontier（成本–一致率前沿扫描）** Python 实现，包含 Logprobs 转换与最优阈值搜索：

```python
import math
from typing import Dict, List, Optional, Tuple


def binary_logprobs_to_confidence(logprob_a: float, logprob_b: float) -> float:
    """Convert top-2 binary class logprobs into normalized confidence in [0.5, 1.0]."""
    pa = math.exp(logprob_a)
    pb = math.exp(logprob_b)
    total = pa + pb
    if total == 0:
        return 0.5
    return max(pa, pb) / total


def calibrate_cascade_threshold(
    records: List[Dict[str, object]],
    target_agreement: float = 0.95,
    min_coverage: int = 10,
) -> Tuple[Optional[float], List[Dict[str, float]]]:
    """
    Implements Ch 12 Offline Cascade Calibration + sweeps Pareto frontier.
    Each record: {"confidence": float, "matches_oracle": bool}.
    Returns (selected_threshold_or_None, pareto_points).
    """
    ordered = sorted(records, key=lambda r: float(r["confidence"]), reverse=True)
    n = len(ordered)
    if n == 0:
        raise ValueError("Calibration set cannot be empty.")

    cum_matches = 0
    best_threshold: Optional[float] = None
    pareto: List[Dict[str, float]] = []

    for i, rec in enumerate(ordered, start=1):
        if bool(rec["matches_oracle"]):
            cum_matches += 1
        prefix_agree = cum_matches / i
        coverage = i / n
        conf_val = float(rec["confidence"])

        # Overall cascade agreement with oracle assuming escalated (n - i) match oracle 100%
        overall_agree = (cum_matches + (n - i)) / n
        pareto.append({
            "threshold": round(conf_val, 4),
            "proxy_coverage": round(coverage, 4),
            "prefix_agreement": round(prefix_agree, 4),
            "overall_oracle_agreement": round(overall_agree, 4),
        })
        if i >= min_coverage and prefix_agree >= target_agreement:
            best_threshold = conf_val

    return best_threshold, pareto


def expected_cascade_economics(
    proxy_coverage: float,
    cost_proxy: float,
    cost_oracle: float,
    lat_proxy_ms: float,
    lat_oracle_ms: float,
) -> Dict[str, float]:
    e_cost = cost_proxy + (1.0 - proxy_coverage) * cost_oracle
    e_lat = lat_proxy_ms + (1.0 - proxy_coverage) * lat_oracle_ms
    return {
        "expected_cost": round(e_cost, 6),
        "cost_saving_pct": round((1.0 - e_cost / cost_oracle) * 100, 2),
        "expected_latency_ms": round(e_lat, 1),
    }


if __name__ == "__main__":
    print("Logprobs(-0.10, -2.30) -> conf:", round(binary_logprobs_to_confidence(-0.10, -2.30), 4))

    # Synthetic calibration records: high confidence correlates with matching oracle
    import random
    rng = random.Random(42)
    cal_data = []
    for _ in range(200):
        conf = rng.uniform(0.50, 0.99)
        match_prob = 0.65 + 0.345 * (((conf - 0.50) / 0.49) ** 0.7)
        cal_data.append({"confidence": conf, "matches_oracle": rng.random() < match_prob})

    t, curve = calibrate_cascade_threshold(cal_data, target_agreement=0.95)
    print(f"Calibrated threshold for >=95% proxy agreement: {t:.4f}" if t else "Fallback 100% to Oracle")
    if t is not None:
        chosen = next(pt for pt in reversed(curve) if pt["threshold"] >= round(t, 4))
        print("Chosen operating point:", chosen)
        print("Economics (proxy USD 0.002 vs oracle USD 0.020):",
              expected_cascade_economics(chosen["proxy_coverage"], 0.002, 0.020, 350, 1400))
```

### 5.2 拓展二：自动化 Prompt 优化（DSPy / MIPROv2 / GEPA）与后训练闭环衔接

原书提到的自动 Prompt 优化与微调，如今已与本站在 `#rubric-rl` 与 `#training` 专题中探讨的范式无缝衔接：
1. **Prompt 编译层（DSPy / GEPA）**：使用 **GEPA（Reflective Prompt Evolution）** 或 DSPy 的 MIPROv2，把 Ch 3–4 的错误案例与 Ch 5 的校准 Rubric 转化为反思信号，自动探索指令组合与 Few-shot 搭配（同时务必保持 Held-out Test 隔离防过拟合，参见 [评分细则与元评测校准](#/eval/rubrics-judges-and-meta-eval)）；
2. **评测飞轮直接反哺后训练（SFT → DPO / RLVR / Rubric-as-Reward）**：
   - Ch 4 沉淀的高一致金标 + Ch 9 收集的线上偏好编辑自然构成 **SFT 与 DPO 数据底座**（参见 [后训练工程实践（上）](#/training/post-training-sft-and-data-art)）；
   - Ch 5 拆解出的二元可检验 Rubric（例如工具 Schema、事实接地、画像匹配），在开放域强化学习中正是 **Rubric-as-Reward（RaR）** 的直接奖励信号（参见 [Rubric RL 后训练核心范式](#/rubric-rl/rar-and-post-training)）；
   - 切记做好 **Train–Eval Parity 审计** 与 **Held-out Canary 监控**，严防策略模型对着固定评测裁判刷分（Reward Hacking / 评训耦合坍塌，参见 [评训耦合与算力 Pareto](#/eval/rl-coupled-eval-and-pareto)）。

---

## 六、常见陷阱与全书生命周期总结自检清单

### 6.1 准确率与降本优化阶段五大反模式

1. **跳过低成本修复，盲目上微调**：还没修清 Prompt 规范漏洞、还没给 RAG 加摘要清洗层，就投入几周训 LoRA。
2. **用 CI 黄金集当 Few-shot 或微调训练集**：把考题写进教材，测出虚假的 100% 满分后在线上瞬间现形。
3. **动态字段放在 Prompt 顶部毁掉 KV Cache**：因为开头加了一句 `Current time: ...` 或 `User: Alice`，白白放弃 90% 的缓存输入降本与首字延迟红利。
4. **不经校准直接信任模型自报的 `confidence: 9`**：开放域自报置信度普遍虚高，不跑离线阈值校准就直接切级联必掉准确率。
5. **降本后不回测分布边界**：学生蒸馏模型或级联阈值在均值指标上看似达标，却在某一个高价值少数客群（如豪宅客户）切片上偷偷失守。

### 6.2 全书 Analyze–Measure–Improve 闭环终极自检清单

- [ ] **Analyze**：我是否先看了足够多的真实完整 Trace（Open + Axial Coding），而不是盲目套用通用指标？
- [ ] **Align**：我是否明确了单专家还是多人对齐，并在关键主观维度上测过 `Cohen's κ / Gwet's AC1 / Krippendorff's α`？
- [ ] **Measure**：每个自动化 Judge 是否严守 Train/Dev/Test 三集隔离，并应用 **Rogan–Gladen + Bootstrap** 输出带 95% 置信区间的真实通过率？
- [ ] **Architecture**：多轮会话（Session → Prefix Replay）、RAG（Recall/NDCG/Chunking/Context Swap）、工具调用（四阶段 + 转移热力图）是否均已做组件级归因？
- [ ] **CI/CD & Improve**：模型版本是否已锁死、防泄漏已入 CI、同步护栏 FPR < 1%、Prompt 已做 KV Cache 友好的前缀静态化，并按 Table 12-1 阶梯理性投入改进资源？
