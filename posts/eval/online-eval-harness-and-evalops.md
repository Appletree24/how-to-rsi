# 从离线到线上：Harness 解耦实验、统计排名模型、A/B 闭环与开源 EvalOps

> **第六幕：算法评测进阶、安全红队与线上闭环（终篇）** —— 前 17 篇已经搭建起完整的指标、沙箱、Rubric、统计降本、评训耦合与安全防线。但在真实研发周期的“最后一公里”，算法评测工程师每周仍要回答五个最扎心的问题：**① 分数涨了到底是模型变强还是 Harness 脚手架写得好？② 每题跑多次、多切片同时看十几个指标，显著性到底怎么算才不被统计陷阱欺骗？③ 多人标注和众包团队怎么防止漂移？④ 离线分涨了怎么验证它真能撬动线上 A/B？⑤ 不想从零造大厂平台，开源 EvalOps 该怎么选型落地？** 本篇逐一给出可落地的数学工具与工程方案。

---

## 一、剥离 Harness 混淆效应：`Model × Harness` 因子分解实验

同一个基座模型（如 Claude / Qwen / GPT 系列）套上不同的 Coding 或 Search Harness（例如极简循环 vs 重度编排，参见 [拆解 Pi：极简 Coding Harness](#/harness/pi)），在 `SWE-bench` 或 `Terminal-Bench` 上的分数往往能相差 **10–20 个百分点**。如果不做因子解耦，团队极易把脚手架的功劳算成模型算法突破，或在换模型时因为脚手架“偏科”而得出错误结论。

### 1.1 $2 \times 2$ 因子实验矩阵与交互效应拆解

当需要同时评估新模型 $M_1$ 与新脚手架 $H_1$ 时，绝不能只跑 `(M0, H0)` 对照 `(M1, H1)`，而必须跑满 **$2 \times 2$ 全因子网格**（或至少补齐关键交叉格）：

| 实验配置 | 基座模型 | Harness 脚手架 | 观测均值 | 分解意义 |
| :--- | :---: | :---: | :---: | :--- |
| **Cell (0, 0)** | $M_0$ | $H_0$ | $y_{00}$ | 旧基线系统水位 |
| **Cell (1, 0)** | $M_1$ | $H_0$ | $y_{10}$ | 在旧脚手架上的纯模型升级 |
| **Cell (0, 1)** | $M_0$ | $H_1$ | $y_{01}$ | 在旧模型上的纯 Harness 升级 |
| **Cell (1, 1)** | $M_1$ | $H_1$ | $y_{11}$ | 新模型 + 新脚手架联合水位 |

由此可定量拆出三项独立效应：

$$\text{Model 主效应} = \frac{(y_{10} - y_{00}) + (y_{11} - y_{01})}{2}, \qquad \text{Harness 主效应} = \frac{(y_{01} - y_{00}) + (y_{11} - y_{10})}{2}$$

$$\text{交互亲和效应 (Interaction)} = (y_{11} - y_{01}) - (y_{10} - y_{00})$$

- **为什么交互效应极其关键**：某些 Harness 依赖“复杂 XML 标签 + 强指令反思”，在模型 $A$ 上加分巨大，换到模型 $B$ 上却因为格式遵循习惯不同而负收益（交互项显著为负）。只有算出交互项，才能判断某套脚手架究竟是通用工程增益，还是仅仅对特定模型做了过度适配（Harness Overfitting）。

### 1.2 四大隐性 Harness 混淆源隔离清单

1. **Tool Schema 与报错文案适配**：同一工具描述对某家族模型更友好，或把工具报错从原始堆栈改写为手把手修正提示。横评模型时必须锁定同一份版本化 Tool Spec。
2. **上下文压缩与遗忘策略（Compaction / Truncation）**：有的脚手架在 30k Tokens 时触发摘要压缩，有的硬截断最早工具输出。长程任务对比必须锁定 Context 管理策略与总 Token 上限。
3. **默认重试、格式自修复与步数兜底**：正则强行提取半残 JSON 或自动提示“你忘了结束标签，请重试”属于脚手架兜底能力，必须在报告中单独列明“无兜底裸调通过率”与“兜底后通过率”。
4. **并发与缓存状态**：是否开启跨步 Prefix Cache 复用、是否对工具结果做了语义去重缓存，都会显著影响延迟与推理准确率。

---

## 二、进阶评测统计学：Cluster Bootstrap、多重检验与多模型排名

在 [LLM Evaluation](#/eval/llm-evaluation) 与 [05 篇](#/eval/reliability-efficiency-and-flywheel) 中我们讨论了单题重复运行与配对 Bootstrap。但在一线 Agent 评测报表中，还有三个统计学深坑最容易让结论失真。

### 2.1 Cluster Bootstrap：修复“同题多次 Rollout”的方差低估

当评测集有 $M = 100$ 道题、每题重复运行 $k = 8$ 次共得到 $800$ 条轨迹时，新手最常犯的错误是直接把这 $800$ 条记录当成 $800$ 个独立样本去做普通 Bootstrap 或 Z 检验——这会严重低估真实标准误，把原本不显著的噪音看成显著提升！

原因在于**同一道题的 $k$ 次 Rollout 之间存在强组内相关（Intra-cluster Correlation）**：有些题目天然简单全对，有些天然极难全错，有效样本量远小于 800。正确做法是执行 **两层 / 整簇重采样（Cluster Bootstrap）**：

1. 将每道题视为一个独立簇（Cluster），记录两个待对比系统在同一题目簇 $i$ 上的均值差 $d_i = \bar{y}_{A,i} - \bar{y}_{B,i}$；
2. 每次 Bootstrap 从 $M$ 个题目簇中有放回地抽取 $M$ 个簇（必要时再在簇内重采样以保留试验内方差）；
3. 重复 $B = 2000\sim 10000$ 次，取差值分布的 `2.5%` 和 `97.5%` 分位数作为 95% 置信区间；只有当区间严格不包含 `0` 时，才可宣称统计显著。

### 2.2 多重检验校正：当一次报告拆出 20 个诊断切片

假设你把评测结果拆成 `20` 个能力/场景切片，每个切片都按 $\alpha = 0.05$ 做一次显著性检验。哪怕两个模型实际上**没有任何差别**，至少出现 1 个“假阳性显著切片”的概率高达：

$$P(\text{至少 1 次假阳性}) = 1 - (1 - 0.05)^{20} \approx 64.2\%$$

| 校正方法 | 控制目标 | 核心做法 | 工程适用场景 |
| :--- | :--- | :--- | :--- |
| **Bonferroni 校正** | 族系错误率（FWER，哪怕错 1 个也不行） | 单项阈值压紧为 $\alpha / m$ | **红线门禁与少量核心主结论**（如同时测 3 个关键上线指标） |
| **Benjamini–Hochberg（BH-FDR）** | 错误发现率（FDR，控制显著结果里的假阳性占比） | 将 $m$ 个 p 值升序排列 $p_{(1)} \le \dots \le p_{(m)}$，找最大 $k$ 使 $p_{(k)} \le \frac{k}{m}q$ | **10–50 个诊断切片与归因看板探索**（兼顾检出灵敏度与假阳性上限） |

### 2.3 多模型排名：为什么 Bradley–Terry 比在线 Elo 更适合离线评测

当你需要给 8 个候选模型或 Prompt 版本做成对盲测（Pairwise Battle）排名时，常见误区是直接跑一遍序列化的在线 **Elo**。在线 Elo 强烈依赖对战输入顺序、且近期样本权重过高；对于固定离线对战表，**最大似然 Bradley–Terry（BT）模型**（或其多项扩展 Plackett–Luce）才是严格的无序统计正解：

$$P(i \succ j) = \frac{1}{1 + \exp\left(-(\theta_i - \theta_j)\right)}$$

其中 $\theta_i$ 为模型 $i$ 的潜在能力得分。工程上必须对成对胜负记录同时做 **Cluster Bootstrap 重采样拟合**，为每个模型的 BT 分数和名次输出 **95% 排名置信区间**——如果模型 A 和模型 B 的名次区间高度重叠（如 `[#1, #3]` vs `[#1, #4]`），报告必须诚实标注为**“第一梯队并列（差异不显著）”**，并据此计算还需补测多少组对战样本才能拉开区分度。

### 2.4 Python 实战：Cluster Bootstrap 置信区间与 BH-FDR 多切片校正

```python
import random
from typing import Dict, List, Sequence, Tuple


def cluster_paired_bootstrap(
    diffs_by_task: Sequence[float],
    n_boot: int = 5000,
    seed: int = 42,
) -> Tuple[float, float, float, float]:
    """
    Cluster paired bootstrap & sign-flip permutation p-value at task level.
    diffs_by_task: per-task mean score difference (System_B - System_A).
    Returns: (observed_mean_diff, ci_low, ci_high, two_sided_p_value).
    """
    m = len(diffs_by_task)
    if m == 0:
        raise ValueError("diffs_by_task cannot be empty")
    rng = random.Random(seed)
    obs = sum(diffs_by_task) / m

    boot_means: List[float] = []
    extreme_count = 0
    for _ in range(n_boot):
        # Cluster bootstrap CI: sample M tasks with replacement
        sample = [diffs_by_task[rng.randrange(m)] for _ in range(m)]
        boot_means.append(sum(sample) / m)
        # Paired permutation / sign-flip under H0 (mean diff == 0)
        perm_mean = sum(d if rng.random() < 0.5 else -d for d in diffs_by_task) / m
        if abs(perm_mean) >= abs(obs) - 1e-12:
            extreme_count += 1

    boot_means.sort()
    ci_low = boot_means[int(0.025 * n_boot)]
    ci_high = boot_means[int(0.975 * n_boot)]
    p_val = (extreme_count + 1) / (n_boot + 1)
    return obs, ci_low, ci_high, p_val


def benjamini_hochberg(p_values: Dict[str, float], q: float = 0.05) -> Dict[str, Dict]:
    """Apply BH-FDR correction across multiple evaluation slices."""
    m = len(p_values)
    ranked = sorted(p_values.items(), key=lambda kv: kv[1])
    max_k = -1
    for idx, (_, p) in enumerate(ranked, start=1):
        if p <= (idx / m) * q:
            max_k = idx

    results: Dict[str, Dict] = {}
    for idx, (name, p) in enumerate(ranked, start=1):
        results[name] = {
            "raw_p": p,
            "bh_threshold": (idx / m) * q,
            "significant_fdr": idx <= max_k,
        }
    return results


if __name__ == "__main__":
    # Suppose 3 slices each have 20 tasks (each task already averaged over k=8 rollouts)
    rng = random.Random(7)
    slices = {
        "coding_bugfix": [0.08 + rng.uniform(-0.15, 0.15) for _ in range(20)],
        "sql_migration": [0.02 + rng.uniform(-0.20, 0.20) for _ in range(20)],
        "safety_refusal": [0.01 + rng.uniform(-0.10, 0.10) for _ in range(20)],
    }
    raw_ps = {}
    for name, diffs in slices.items():
        mean_d, lo, hi, p = cluster_paired_bootstrap(diffs)
        raw_ps[name] = p
        print(f"{name:15s} | diff={mean_d:+.3f} 95%CI=[{lo:+.3f}, {hi:+.3f}] p={p:.4f}")
    print("BH-FDR (q=0.05):", benjamini_hochberg(raw_ps, q=0.05))
```

---

## 三、规模化人工标注治理（Annotation Ops）与一致性体系

在复杂开放域 Agent 评测中，“人标金标”经常被当成绝对真值，但现实是**标注员也会疲劳、会受提示排版锚定、且不同标注员严格度差异巨大**。工业级 Annotation Ops 必须用统计学把“人的不确定性”也管起来。

### 3.1 IAA 一致性指标选型矩阵

| 指标 | 适用标注员人数 | 数据尺度支持 | 缺失值容忍 | 工业选型建议 |
| :--- | :---: | :---: | :---: | :--- |
| **Cohen's $\kappa$** | 严格 2 人 | 名义分类 | 差 | 仅用于两轮专家背靠背小规模对齐（见 [LLM Evaluation](#/eval/llm-evaluation)） |
| **Fleiss' $\kappa$** | $\ge 3$ 人（需每题人数固定） | 名义分类 | 差 | 适合固定 3 人全量互盲标，不支持缺失与有序分值惩罚 |
| **Krippendorff's $\alpha$** | **任意多人（不等量）** | **名义 / 有序 / 区间 / 比率** | **原生支持缺失值** | **企业级多人众包与 1–5 分 MOS 标注默认首选**（要求 $\alpha \ge 0.67$ 可参考，$\alpha \ge 0.80$ 可靠） |

### 3.2 Dawid–Skene 潜在真值聚合与防漂移四件套

当 5 名外包标注员对 1,000 条样本做二分类或三分类判定时，简单多数投票（Majority Vote）会被 1–2 个敷衍乱标的标注员拉低精度。**Dawid–Skene 算法**通过 EM（期望最大化）迭代，同时估计**每条样本的潜在真实标签**以及**每位标注员各自的混淆矩阵（灵敏度/特异度）**，自动降权低质量标注员甚至识别出“系统性反标”的异常账号。

日常运行人工标注流水线时，必须配置**防漂移四件套**：
1. **5%–10% 金标暗桩（Honeypot / Golden Trap）**：在日常标注包中随机混入专家已锁定真值的陷阱样本，实时拦截低于准确率门槛的批次，自动触发返工。
2. **双盲与盲序隔离**：严禁把模型名称、版本、甚至生成耗时暴露在标注 UI 上；Pairwise 对比必须随机交换左右顺序（A/B Randomization）。
3. **分歧仲裁反哺 Rubric**：每周统计分歧率最高的前 20 题，直接修改 [Rubric 编写规范](#/rubric-rl/rubric-authoring-and-scoring-spec) 中的判定边界与正负例锚点，而非仅靠口头通知标注员。
4. **纵向重标漂移探针（Temporal Re-annotation）**：每隔一个月抽取 50 条历史已标定样本让当前标注队列静默重标，监控评分基准是否悄悄通胀或收紧。

---

## 四、Offline–Online 对齐（OOC）与 Agent 线上 A/B 实验闭环

离线评测的最终使命不是在 PPT 上画上升折线，而是准确预测并放大真实用户的业务收益。

```mermaid
flowchart LR
  Off["离线评测指标<br/>(Gate + Diagnostic)"] --> OOC{"OOC 校准校验<br/>(方向一致率 / 秩相关)"}
  OOC -->|"高度一致"| Shadow["影子流量 / Interleaving<br/>(低风险对比验证)"]
  OOC -->|"出现背离"| Fix["回查分布漂移或<br/>Rubric 代理目标失真"]
  Shadow --> AB["线上 A/B 实验<br/>(用户/租户分流 + SRM + CUPED)"]
  AB --> Sig["显式指标 + 6 类隐式反馈信号"]
  Sig -->|"沉淀坏例与新特征"| Off
```

### 4.1 Offline–Online Correlation（OOC）定量校准

不要等到上线翻车才感叹“离线和线上不一致”。工程团队应按季度或大版本周期维护一张 **OOC 校准账本**：

- **方向一致率（Directional Agreement Rate）**：在所有同时进过离线评审与线上 A/B 的版本对 $(A, B)$ 中，离线显著胜出方向与线上核心业务指标显著变动方向一致的比例。
- **分层秩相关性**：在多版本回放池上计算离线综合分与线上指标的 Spearman $\rho_s$。
- **背离四象限归因**：一旦出现“离线涨、线上跌（假阳性）”，重点排查两条根因——**离线样本分布脱节**（线上真实高频长尾未入库）或 **Judge/Rubric 偏好与用户真实偏好背离**（例如裁判偏爱长篇大论，用户只想要一句精准代码）。

### 4.2 Agent 线上 A/B 工程细节与六类隐式反馈信号

1. **分流粒度必须锁在 User / Tenant 级**：Agent 具备跨轮记忆与多步会话状态，绝对不能按单次 Request 随机分流，否则用户会在同一段会话里遭遇“上一轮新版模型、下一轮旧版模型”的精神分裂。
2. **SRM（Sample Ratio Mismatch）必检与 CUPED 方差缩减**：
   - 开跑实验前 24 小时先用卡方检验核对实验组与对照组真实流量比是否偏离设定比例（如 50:50 跑成 48:52 往往意味着工程路由或前端超时丢包 Bug，结果直接作废）。
   - 利用实验前一段时间用户的历史基线行为 $X$ 做 **CUPED 方差缩减**，在不增加流量的前提下大幅缩短实验周期：

$$\hat{Y}_{\text{cuped}} = Y - \theta \left(X - \mathbb{E}[X]\right), \qquad \theta = \frac{\text{Cov}(Y, X)}{\text{Var}(X)}$$

3. **Agent 专属的六类低噪声隐式用户信号**：相比稀疏的点赞/点踩（通常覆盖率 `< 3%`），线上 A/B 更应把以下高密度交互信号转化为自动评测指标：

| 隐式行为信号 | 物理含义 | 高危阈值信号意义 |
| :--- | :--- | :--- |
| **1. 同意图重问 / 改写率（Rephrase）** | 用户紧接着用换种说法重新提同一个需求 | 首轮未听懂意图或回答核心要素缺失 |
| **2. 生成中打断率（Stop / Barge-in）** | 用户在输出或工具执行半途强行点击停止 | 跑偏进入无关工具、废话过长或延迟不可忍受 |
| **3. 采纳与一键复制/应用率** | Coding 场景点击 `Apply/Accept Diff`，文案场景点击复制 | 最贴近真实生产力交付的正向代理指标 |
| **4. 采纳后人工二次修改距离（Edit Distance）** | 用户接受生成代码或邮件后，10 分钟内手动改动的行数/字符比例 | 精确量化“表面可用 vs 实质返工成本”（如 SQL 可用代码占比） |
| **5. 工具动作撤销 / 回滚率（Undo / Revert）** | 用户对 Agent 创建的日程、邮件草稿或提交的 `git commit` 执行撤回 | 高风险动作误触发或意图理解南辕北辙 |
| **6. 多轮任务中途弃单率（Abandonment）** | 在明确多步流程第 2–3 轮突然关闭会话不再继续 | 交互摩擦过大、反复追问已提供信息或陷入报错死循环 |

---

## 五、开源 EvalOps 工具栈横评与三大可复现工程技法

并非所有团队都需要从零自研 [06 篇](#/eval/eval-platform-and-agent-judges) 介绍的大型四层评测平台。对于算法评测工程师与中小研发团队，合理组合 2025–2026 成熟的开源 EvalOps 生态往往是最高效的选择：

### 5.1 主流开源评测工具栈选型横评

| 工具 / 框架 | 核心定位 | 沙箱与 Agent 能力支持 | 突出优势 | 局限与适用阶段 |
| :--- | :--- | :--- | :--- | :--- |
| **Inspect AI**（UK AISI 开源） | 严谨科研与安全/Agent 评测框架 | 原生支持 Docker/K8s/VM Sandboxing、多轮 Solver 编排与日志审计 | 架构极其干净解耦（Dataset / Solver / Scorer）、原生内置大量安全与前沿 Agent 模板、完全复现级日志 | 偏代码驱动 CLI/Viewer，缺少企业级多租户权限与在线流量看板 |
| **Harbor**（Terminal-Bench 生态） | 容器化沙箱与大规模 Agent Harness 执行引擎 | 专为 Terminal/Coding/OS 长程容器任务设计，支持本地与云端弹性并发 | 标准化 Task 目录结构、强容器隔离与大规模异步并发调度 | 专注于容器沙箱执行侧，需要搭配上层指标统计与 Trace 平台 |
| **OpenCompass / EvalScope** | 国产大模型与多模态综合评测基建 | 支持多推理后端并发压测，持续扩展 Agent/RAG/Tool-Use 基准 | 内置 100+ 公开数据集与国内模型生态无缝适配、支持推理服务吞吐压测 | 复杂自定义状态机业务沙箱仍需二次开发接入 |
| **Promptfoo / DeepEval** | 轻量 CI/CD 回归测试与 RAG/对话断言 | 以声明式 YAML 或 Pytest 风格集成进 GitHub Actions / GitLab CI | 上手极快（10 分钟跑通）、自带基础红队注入扫描与回归 Diff | 不适合重度 OS 级长时间多步沙箱状态演化 |
| **Langfuse / Arize Phoenix** | 生产级 Trace 可观测性 + 线上回流飞轮 | 负责全链路 `Run/Span` 采集、人工打标队列、在线 Judge 与数据集沉淀 | 把线上 Bad Case 一键转为离线 Dataset 闭环极其顺滑 | 本身不负责重量级隔离沙箱执行，常与 Inspect/Harbor 配合使用 |

### 5.2 提升工程确定性与诊断效率的三大核心技法

1. **VCR（Record–Replay）确定性外部 API 回放**：
   当 Agent 依赖实时搜索、天气、股票或第三方 SaaS 接口时，线上测试最大的波动源来自外部 API 自身数据变化与限流。工程上应引入类似 HTTP VCR 的**工具拦截录制回放层**——第一次运行录制 `(Tool Name, Normalized Args) → Response` 映射快照存入 Lock 磁带；后续对同一确定性分支重跑或消融时直接从本地磁带毫秒级回放，彻底剥离外部网络噪声（注意：仅用于消融对比，上线前仍需脱开 VCR 对真实接口做端到端冒烟）。
2. **海量 Trace 自动错误聚类与归因挖掘（Docent 范式）**：
   当一轮夜间回归跑出 3,000 条失败轨迹时，人工一条条翻 `json` 日志是不现实的。采用两阶段 Trace 挖掘流水线：**先由轻量 LLM 将每条失败轨迹压缩为结构化“失败摘要三元组（断在哪一步 + 异常动作 + 疑似根因）”，再通过向量聚类合并出 Top 10 高频失败簇**并自动附上代表性 `trace_id` 与复现差异，让算法团队早晨上班直接按聚类占比领走修复任务。
3. **四元组 Lockfile 版本血缘（Reproducibility Lockfile）**：
   每一次进入正式评审报告的评测结果，都必须生成一份不可变的 `eval-manifest.lock.json`，精确锁死四个维度的密码学哈希与版本号：
   - **Dataset Hash**（题目文本、初始沙箱镜像 Digest、验收断言代码版本）
   - **Agent & Harness Hash**（被测模型权重/API 快照号、System Prompt、Tool Schema、代码 Commit）
   - **Judge & Rubric Hash**（裁判模型版本、Judge Prompt、Rubric 权重与聚集脚本版本，呼应 [Rubric 冻结设计](#/rubric-rl/rubric-authoring-and-scoring-spec)）
   - **Runtime Config**（推理引擎版本、精度、采样参数、并发数与硬件规格）

   只要四元组中任意一项哈希发生变化，报表系统自动标记口径断点，杜绝“不知不觉换了题库或换了裁判还以为是模型涨分”的历史悬案。

---

*至此，**《评测工程全景：从 LLM 质量校验到 Agent 闭环体系》** 六幕十八篇已完整闭环——从基础信度效度、行为触发器与沙箱、Rubric 与元评测、统计降本与归因飞轮、企业平台与垂类实战、AIGC 视觉标准，一路延伸至评训耦合、新兴 Agent 形态、安全红队反作弊与线上因果 Ops，构成面向一线 Agent 算法评测工程师的完整工程知识图谱。*
