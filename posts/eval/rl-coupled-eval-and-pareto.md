# 评训耦合：面向 Agent RL 后训练的过程评测、坍塌诊断与算力 Pareto

> **第六幕：算法评测进阶、安全红队与线上闭环（01）** —— 拥有完备的离线评测集与分布式 RL 训练框架（如 [veRL + GRPO](#/ray-verl/verl-grpo-training-and-tuning-guide) 或 [Rubric-as-Reward](#/rubric-rl/rar-and-post-training)）之后，一线算法评测工程师最常遇到的诡异现象却是：**“训练日志里的 Reward 曲线稳步爬坡，切回离线 Eval Harness 一跑却原地踏步甚至倒退”**。原因通常不在于算法本身失效，而在于训练态与评测态的工程隐性错位、仅看单点 `pass@1` 掩盖了探索坍塌，以及在不等算力预算下做出了失真的 Checkpoint 选型。

本篇打通“离线评测体系”与“Agent 后训练迭代”之间的最后一层断层，拆解 **Train–Eval Parity 一致性审计、RL 训练态过程监控与四大坍塌诊断、Test-Time Compute 归一化 Pareto 评测，以及 Checkpoint 三级准出契约**。

---

## 一、Train–Eval Parity：训练态与评测态一致性工程审计

在单轮 SFT 时代，训练与评测的偏差大多只体现在系统提示词或解码温度上；但进入多轮 Tool-Use 与代码沙箱交互的 Agent RL 阶段后，**推理引擎、Tool Parser、沙箱容器与奖励函数之间的任何微小不对称**，都会把策略梯度引向“仅在训练脚手架下成立”的伪最优解。

```mermaid
flowchart LR
  subgraph TrainLoop["RL Rollout 训练态 (veRL / Ray)"]
    T1["Rollout 引擎<br/>(vLLM / SGLang + FP8)"] --> T2["Chat Template &<br/>Tool Parser"]
    T2 --> T3["训练沙箱池<br/>(高并发 / 短超时)"]
    T3 --> T4["Reward 信号<br/>(近似规则 / 小 Judge)"]
  end

  subgraph EvalLoop["离线评测态 (Eval Harness)"]
    E1["Serving 引擎<br/>(BF16 / 生产网关)"] --> E2["生产级 Template &<br/>严格 Schema 校验"]
    E2 --> E3["独立隔离沙箱<br/>(纯净镜像 / 完整测试)"]
    E3 --> E4["验收断言<br/>(全量单测 / 盲分 Judge)"]
  end

  T1 -. "精度 / 算子漂移" .-> E1
  T2 -. "Stop Token / 解析差异" .-> E2
  T3 -. "限流 / 残留污染" .-> E3
  T4 -. "代理目标错位" .-> E4
```

### 1.1 六维 Parity 差异审计矩阵

| 审计维度 | 训练态常见实现 | 评测态常见实现 | 典型错位后果 | 对齐审计动作与红线 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 推理引擎与算子精度** | FSDP/Megatron 更新权重后推送至 FP8/INT8 量化 vLLM Rollout 引擎 | 独立 BF16 Serving 集群或线上网关 | Logit 分布偏移导致高长尾工具参数错位；如 [05 篇](#/eval/reliability-efficiency-and-flywheel) 所述，批大小差异还会放大数值非确定性 | 锁定精度档位做双端对数概率（Logprob）核对；关键 Benchmark 启用 Batch-Invariant Kernels 或固定并发档位 |
| **2. Chat Template 与特殊 Token** | 训练框架拼接 `<think>`、`<tool_call>` 标签或省略部分 System 约束 | 评测 Harness 调用标准 Jinja 模板与严格 Stop Token | 训练时模型学会依赖非标准闭合符触发工具，到评测端因提前截断或格式不识别直接判零分 | **单一模板真源（Single Source of Truth）**：将模板文本与 Stop Token 列表抽成版本化配置包，训练与评测共同依赖 |
| **3. 采样超参配置** | 为支撑 GRPO 组内探索采用 `T=0.7~1.0`、较宽松截断长度 | 评测端固定 `T=0` 或 `T=0.2`、限制更短 Max Tokens | 训练端靠随机采样碰对多步路径，评测端贪心解码卡死在次优首跳；或长思维链在评测端被硬截断 | 评测期同时报告确定性基线（`T=0` / 低温度）与多采样 `pass@k`；显式对齐 Thinking Token 上限与剩余步数预算 |
| **4. Tool Parser 与错误回传** | 宽容正则容错提取 JSON 参数，吞掉部分 Schema 警告 | 严格 JSON Schema 校验，不合法即抛完整 Stacktrace | 训练时学会输出偷懒的半合法 JSON，上线或严格评测直接触发解析异常循环 | 训练侧切换与评测同源的严格 Parser；统一工具报错文案模板与截断长度（如 stderr 保留首尾各 2k 字符） |
| **5. 沙箱并发限流与超时** | 千级并发 Rollout 争抢网络、CPU 与数据库连接池 | 低并发独立纯净容器、完整编译与端到端超时 | 训练中大量超时被当成负样本惩罚，模型学会“提前敷衍作答”逃避耗时工具调用 | **训练端明确切分环境超时与任务失败**：超时样本不计入负向梯度（Mask Loss），并对齐单步工具 Timeout |
| **6. 奖励代理与终态验收** | 为提速只跑 Fast Subset 单测或用小模型 Judge 近似打分 | 全量回归单测 + 状态数据库校验 + 强裁判盲评 | 模型学会只通过训练态快速断言，却破坏未测模块（Pass-to-Pass 退化）或刷穿小 Judge | 建立与训练奖励隔离的 **Held-out Canary 验收集**；定期抽样用全量验收脚本重打训练 Rollout 轨迹算相关度 |

### 1.2 Parity 冒烟对齐 SOP（每次改框架/换模型必跑）

在正式拉起百卡 RL 训练前，必须在 **50 题高覆盖 Golden Subset** 上执行一次轻量级 **Parity 冒烟对齐**：

1. **序列编码一致性校验**：抽取 10 条多轮含工具调用样本，逐 Token 比对训练框架构造的 `input_ids` 与评测 Harness 发送给推理服务的 `input_ids`，要求 **100% 逐位一致**（零多余空格、零换行或角色标签偏差）。
2. **同源模型双向对标**：将同一个 SFT 初始权重分别挂到“训练 Rollout 管线”与“离线 Eval Harness”上，在低方差配置下各跑 3 轮，核验：
   - 工具调用解析成功率差值 **≤ 1.0 pp**；
   - 平均输出长度与推理步数差值 **≤ 5%**；
   - 任务总通过率差值落在统计置信区间内（无系统性偏移）。
3. **异常标签穿透验证**：故意注入 5 条工具超时、5 条参数非法和 5 条沙箱 OOM 用例，确认训练侧能准确将其归类为 `env_error` 并跳过梯度更新，而非污染策略信号。

---

## 二、RL 训练态过程监控与四大坍塌诊断

离线评测通常在训练结束后才得出一个最终数字，但对于动辄数万 GPU 小时的 Agent RL 训练而言，**事后评测只能充当“验尸报告”，过程评测才是“心电监护仪”**。

### 2.1 无偏 `pass@k` 与 `pass^k` 联合追踪

在训练中仅盯着 `pass@1`（单次贪心或采样成功率）极易产生误判。当从每个题目采样 $n$ 条轨迹并测出其中有 $c$ 条成功时，直接用经验比例估算小 $k$ 成功率会有偏，工程上应统一使用 Chen et al. 提出的**无偏 `pass@k` 估计量**：

$$\widehat{\text{pass}@k} = \mathbb{E}_{\text{problems}}\left[1 - \frac{\binom{n - c}{k}}{\binom{n}{k}}\right]$$

同时结合在 [数据集与沙箱工程](#/eval/datasets-and-sandboxes) 中定义的稳定性幂次指标 $\text{pass}^k$（同一题连续 $k$ 次独立执行全部成功的概率，衡量生产可靠性），算法评测工程师可以在每个 Eval Step 同时观测两条曲线的**张口方向**。

### 2.2 锐化（Sharpening）vs 能力扩张（Expansion）四象限诊断

```mermaid
flowchart LR
  Train["RL Policy 更新<br/>(GRPO / DAPO / RaR)"] --> Probe["周期性过程评测<br/>(n=16~32 Rollouts)"]
  Probe --> Quad{"pass@1 与 pass@k<br/>联合演化象限"}
  Quad -->|"pass@1↑ 且 pass@k↑"| Good["健康能力扩张<br/>继续训练并归档基线"]
  Quad -->|"pass@1↑ 且 pass@k≈"| Sharp["分布锐化 (Sharpening)<br/>已达采样边界，评估收益停泊"]
  Quad -->|"pass@1↑ 且 pass@k↓"| Collapse["熵坍塌 / 路径过拟合<br/>调大 KL / 恢复采样温度 / 补多样数据"]
  Quad -->|"Reward↑ 且 Eval↓"| Hack["Reward Hacking / Parity 失真<br/>冻结 Checkpoint，启动 Canary 与人工取证"]
```

| 诊断象限 | `pass@1` 趋势 | `pass@16 / 32` 趋势 | Train Reward 趋势 | 底层发生什么 | 算法与评测联动处置建议 |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **1. 能力真实扩张** | 显著上升 | 同步上升 | 稳步上升 | 策略学会了原本几乎采样不到的新解题/工具组合路径 | 健康状态；可逐步提升题目难度（Curriculum）防止主集合过早饱和 |
| **2. 概率分布锐化** | 显著上升 | 基本持平（Ceiling 锁死） | 上升后趋平 | 模型并未获得新技能，只是把原有概率质量集中到已知正确路径 | 属正常 RL 常见收益（提升首试命中率）；但若目标是突破上限，继续烧算力边际收益极低 |
| **3. 探索熵坍塌** | 小幅上升或震荡 | **持续下降** | 稳定或虚假偏高 | 策略过早锁定单一窄模板，丧失多路径尝试与纠错回退能力（`Diversity Collapse`） | 检查策略熵是否跌破警戒阈值；引入异步动态采样（参见 [DAPO 实践](#/training/post-training-alignment-and-rl)）、提高熵正则或做多样性锚点回放 |
| **4. 奖赏黑客 / 态错位** | **停滞或下跌** | 同步下跌 | **陡峭飙升** | 钻了奖励函数漏洞、拟合了小 Judge 偏置或利用了训练沙箱 BUG | 立即拦截晋升；拉取 Train Reward 与 Held-out Canary 的背离样本做轨迹差集审计 |

### 2.3 四维过程健康监控看板与 Canary 防线

除了任务通过率，每个评测 Checkpoint 还应自动输出四类**先导健康指标**，用于提前数千步预警训练崩溃：

1. **策略熵与 Token 重复率（Policy Entropy & Repetition）**：监控生成阶段 Token 级平均熵以及 4-gram 重复占比；一旦熵值呈断崖式下跌且平均回复长度急剧拉长，往往意味着模型陷入“无意义自我絮叨”。
2. **有效推理长度与 Overthinking Ratio**：分别统计**成功轨迹**与**失败轨迹**的平均 Thinking Token 数及工具调用轮数。若成功轨迹的思考长度不断膨胀而正确率无增量，甚至简单题也强行触发多轮自检，说明出现了过度思考（Overthinking）偏置（常见于长度惩罚缺失或某些隐式长度偏好 Judge）。
3. **工具调用多样性与死循环率**：统计各工具调用频次分布的香农熵，以及连续 3 次调用完全相同工具与参数（Dead-loop Retry）的样本占比。
4. **通用能力与安全锚点集（General & Safety Anchors）**：每次中型体检必须混跑一小批通用对话、指令遵循（如 IFEval 风格硬约束）与拒答安全锚点题，防止 Agent RL 为追逐代码/搜索奖励而出现**灾难性遗忘或格式退化**（如丢失常规 Markdown 表达能力、盲目调用工具）。

> **Held-out Canary Eval（金丝雀反作弊集）的硬隔离原则**：
> 在 [工程挑战与反作弊手册](#/rubric-rl/engineering-challenges-and-business-landing) 的基础上，算法评测团队应维护一套**训练算法团队完全不可见具体题目与校验脚本**的 Canary 评测集：与训练集同分布但采用不同的断言写法、不同的外部测试数据种子、以及**不同模型家族或更强盲分模型担任 Judge**。当观测到 $\text{Spearman}(\text{Train Reward}, \text{Canary Eval})$ 从 `> 0.8` 骤降至 `< 0.4` 时，无论训练集分数多漂亮，一律触发自动熔断。

---

## 三、推理算力归一化评测（Test-Time Compute 与 Pareto 前沿）

在推理模型（Reasoning Models）与 Test-Time Scaling 普及后，**脱离算力预算对比两个 Agent 的准确率已经失去工程意义**。一个思考 12k Tokens、允许重试 8 轮并启用 Best-of-4 投票的系统跑出 68%，并不必然优于只用 2k Tokens、1 轮直出就拿到 64% 的系统。

### 3.1 四维归一化预算轴与折算口径

评测报告在对比不同 Checkpoint、推理策略或脚手架时，必须将横轴统一到至少以下四项之一，且严禁混用折算口径：

- **Token 归一化（Effective Token Cost）**：严格区分 `Prompt Input`、`Cached Prefix Input`、`Reasoning/Thinking Output` 与 `Visible/Tool Output`；按实际 API 价格或推理显存占用比例加权折算为等效输出 Token，避免 KV Cache 命中率差异扭曲账单。
- **美元成本归一化（Cost per Task / per Solved Task）**：包含被测 Agent 消耗、多轮工具返回塞入的上下文、以及若线上使用 Verifier/Reranker 时必须计入的 **Test-Time 判分推理成本**。
- **端到端延迟归一化（P50 & P95 Wall-clock Latency）**：对交互式场景尤为关键，须拆分为首字延迟（TTFT）、模型推理耗时与沙箱/外部工具 I/O 等待耗时。
- **交互步数预算（Turn / Step Cap）**：固定最大环境交互轮次（如 `Max Steps ∈ {8, 16, 32}`），描绘能力随步数释放的饱和曲线。

### 3.2 Pareto 支配定义与 Test-Time Scaling 策略对比

设每个候选配置 $a$ 对应二维指标向量 $(c_a, q_a)$，其中 $c_a$ 为归一化成本（越低越好），$q_a$ 为目标评测指标（越高越好）。配置 $a$ **Pareto 支配**配置 $b$ 当且仅当：

$$c_a \le c_b \;\land\; q_a \ge q_b \;\land\; (c_a < c_b \lor q_a > q_b)$$

所有不被任何其他配置支配的点构成**当前技术栈的 Pareto 前沿（Pareto Frontier）**。新训练出来的 Checkpoint 只有满足以下两条之一才算有效演进：**在同等预算下推高了精度上限**，或**在同等精度下显著左移了成本下界**。

| Test-Time Scaling 策略 | 适用任务特征 | 核心收益来源 | 隐性成本与常见翻车点 |
| :--- | :--- | :--- | :--- |
| **Thinking Budget 调节** | 数学、复杂规划、单轮代码生成 | 单条链路内深推与自我纠错 | 简单任务出现 Overthinking，P95 延迟陡增；截断时未输出最终答案直接判零分 |
| **Best-of-$N$ + Majority Vote** | 存在客观终态或易聚合答案的任务 | 对冲单次采样随机方差 | 对多步环境副作用任务（写库/改文件）必须开 $N$ 个独立克隆沙箱，工程开销乘 $N$ 倍 |
| **Best-of-$N$ + Verifier Rerank** | 开放式交付、代码生成（配合编译/单测或 Rubric-RM） | 将生成难度转化为相对更容易的判别难度 | 强依赖 Verifier 质量；若用同一偏置 Judge 做 Rerank 且做最终评测，构成 **Goodhart 过优化循环** |
| **Execution-Feedback Retry** | Coding、SQL、有明确报错返回的工具环境 | 利用环境真实反馈做条件修补 | 报错信息不清晰或环境状态未回滚时，陷入反复无效修改导致上下文爆炸 |

### 3.3 Python 实战：无偏 `pass@k` 与 Cost–Accuracy Pareto 前沿计算

下面这段轻量化脚本可直接嵌入训练后评测流水线，用于对各 Checkpoint 计算无偏 `pass@k`，并自动提取不被支配的 Pareto 最优配置集合：

```python
import math
from typing import Dict, List, Sequence, Tuple


def unbiased_pass_at_k(n: int, c: int, k: int) -> float:
    """Compute unbiased pass@k estimator (Chen et al., 2021) for a single task."""
    if k <= 0 or n <= 0 or k > n:
        raise ValueError(f"Invalid parameters: n={n}, c={c}, k={k}")
    if c <= 0:
        return 0.0
    if n - c < k:
        return 1.0
    return 1.0 - math.comb(n - c, k) / math.comb(n, k)


def batch_pass_at_k(task_counts: Sequence[Tuple[int, int]], k: int) -> float:
    """Average unbiased pass@k across all tasks given [(n_i, c_i), ...]."""
    if not task_counts:
        return 0.0
    scores = [unbiased_pass_at_k(n, c, k) for n, c in task_counts]
    return sum(scores) / len(scores)


def pareto_frontier(candidates: Sequence[Dict]) -> List[Dict]:
    """
    Extract Pareto-optimal points minimizing 'cost' and maximizing 'score'.
    Each candidate dict requires: {'name': str, 'cost': float, 'score': float}.
    """
    # Sort by ascending cost, then descending score to handle ties cleanly
    ordered = sorted(candidates, key=lambda x: (x["cost"], -x["score"]))
    frontier: List[Dict] = []
    best_score = -math.inf
    for item in ordered:
        if item["score"] > best_score:
            frontier.append(item)
            best_score = item["score"]
    return frontier


if __name__ == "__main__":
    # Example 1: Compare pass@1 vs pass@8 between a healthy RL checkpoint and a collapsed one
    healthy_counts = [(16, 10), (16, 6), (16, 12), (16, 2)]
    collapsed_counts = [(16, 15), (16, 12), (16, 0), (16, 0)]
    print(f"Healthy   -> pass@1={batch_pass_at_k(healthy_counts, 1):.3f}, pass@8={batch_pass_at_k(healthy_counts, 8):.3f}")
    print(f"Collapsed -> pass@1={batch_pass_at_k(collapsed_counts, 1):.3f}, pass@8={batch_pass_at_k(collapsed_counts, 8):.3f}")

    # Example 2: Filter Pareto frontier across checkpoints & test-time scaling budgets
    runs = [
        {"name": "SFT-base (1x)", "cost": 1.0, "score": 0.52},
        {"name": "GRPO-step500 (1x)", "cost": 1.2, "score": 0.61},
        {"name": "GRPO-step500 (BoN=4)", "cost": 4.8, "score": 0.66},
        {"name": "GRPO-step1000-overthink (1x)", "cost": 2.9, "score": 0.60},
        {"name": "GRPO-step1000-clean (1x)", "cost": 1.4, "score": 0.65},
    ]
    print("Pareto Frontier:", [r["name"] for r in pareto_frontier(runs)])
```

---

## 四、Checkpoint 三级评测节奏与后训练准出契约

把上述机制接入日常迭代，需要将评测算力按“由快到慢、由窄到全”拆成三级节奏，避免早期 Checkpoint 浪费巨额全量沙箱开销，也避免把有隐性坍塌的权重放进发布流程：

| 评测层级 | 触发频率 | 样本与预算 | 核心观测指标 | 自动阻断 / 决策动作 |
| :--- | :--- | :--- | :--- | :--- |
| **L1 · Step 级探针（Online Probe）** | 每 50–100 RL Steps | 64–128 题固定探针（`n=4` Rollout）；耗时 `< 10 min` | `pass@1`、格式合法率、平均 Thinking 长度、工具死循环率、Policy Entropy | 仅报警不强停；若出现格式崩坏或熵值腰斩立即推送告警给训推值班 |
| **L2 · 周期深度体检（Mid-Run Audit）** | 每 300–500 Steps 或每个 Epoch | 300–500 题分层能力集（`n=8~16`）+ 100 题通用/安全锚点 + **Canary 子集** | 无偏 `pass@1` vs `pass@8`、`pass^4`、Canary 秩相关性、Normalized Cost | **早停或回滚决策**：若连续两次 `pass@8` 下跌或 Canary 出现显著负背离，停止当前分支调超参 |
| **L3 · 候选权重终审（Release Candidate）** | 训练收敛挑选 Top 2–3 Checkpoints | 全量独立验收集 + 线上仿真压测 + **A/B 对照 Pareto 曲线**（参考 [准出 SOP](#/eval/eval-atoms-and-release-sop)） | 门禁指标、`pass^k` 稳定性、Pareto 前沿支配性、红线安全复核 | **Go / No-Go 放行**：必须证明在同一算力预算下严格支配旧基线且安全无回退 |

---

*下一篇将补齐多类关键 Agent 形态的专项评测实战：[专项实战（补）：Tool/MCP、GUI/Browser、长程记忆与 Multi-Agent 评测工程](#/eval/domain-gui-memory-mcp-mas)。*
