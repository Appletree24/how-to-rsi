# 人工评审与 Trace 探索篇：定制 UI、EvalGen/DocWrangler 与聚类分析（Ch 10–11）

> **对应原书**：Part IV · Production and Improvement（Chapter 10 *Interfaces for Human Review* & Chapter 11 *Data Analysis for Traces*）  
> **核心命题**：自动化监测永远无法替代人类对原始 Trace 的定期审视，但把包含嵌套 JSON、RAG 片段与多步工具调用的轨迹硬塞进 Excel 电子表格，只会把 30 秒的评审拖成 5 分钟的酷刑，从而彻底杀死团队看数据的意愿。第 10 章用 HCI 可用性原则教你打造“让你真正愿意天天看数据”的定制评审台（并剖析 **EvalGen** 与 **DocWrangler** 两大研究原型）；第 11 章则跳出逐条阅读，借助 **EDA 分布探测、Embedding 聚类与 AI Coding 助手** 从宏观上批量揪出隐蔽故障，并用严格假设检验防止被“伪聚类模式”欺骗。

---

## 一、Ch 10：为什么必须淘汰电子表格，打造定制评审界面？

### 1.1 电子表格（Spreadsheet）的认知摩擦灾难

原书生动还原了在 Google Sheets 里审一条房产助手 Trace 的痛苦体验：
- A 列 Trace ID，C 列是被截断的 Query，E 列是挤在一个单元格里、必须双击才展开的一整堵无换行邮件长文，F 列是三个评审员用分号拼接的模糊备注 `"ok; seems long; tone issue maybe?"`；
- 最致命的是 G 列——原始工具返回的一长串未经格式化的 JSON 字符串，评审员不得不频繁复制粘贴到外部 JSON 格式化网页里，人眼交叉核对邮件价格与房源预算是否一致。**审一条 Trace 需要做三次大脑上下文重建，耗时 5 分钟，审完 10 条人就崩溃了。**

而在定制界面中（哪怕借助 **Streamlit / Gradio** 或让 AI 编程助手在几分钟内用 **FastAPI + HTML** 搭一版），顶部是清晰 Query，左侧栏展示客户画像与检索房源，中间每个工具调用折叠展示入参/出参，底部把邮件按真实邮件客户端排版并高亮价格/地点关键词——**同样一条 Trace 只需 30 秒，吞吐量提升 10 倍，看数据的意愿和标准一致性同步跃升。**

### 1.2 Jakob Nielsen 十项可用性原则的 LLM 评审界面迁移（原书 Table 10-1）

| Nielsen 可用性原则（1994） | LLM Trace 评审界面工程落点 |
| :--- | :--- |
| **系统状态可见性** | 清晰展示当前进度（第几条 / 剩余多少）、已标统计与保存状态提示 |
| **系统与真实世界匹配** | 直接沿用团队 Rubric 里的术语与标签名称，零翻译负担 |
| **用户控制与自由** | 支持 `Prev / Next` 自由回溯、**随时撤销（Undo）或修改历史标签**、支持 **Defer（暂缓/跳过）** |
| **一致性与标准化** | 跨版本保持统一的卡片布局、色彩编码与快捷键体系 |
| **防错机制（Error Prevention）** | `Pass / Fail` 按钮视觉强区分；点 `Fail` 时可强制弹出标签选择与简要理由框 |
| **识别胜于回忆（Recognition > Recall）** | 将 Ch 3–4 沉淀的 Failure Modes 与判分定义直接平铺为可视化复选框，不必靠脑子硬背 |
| **使用灵活性与效率** | **快捷键（Hotkeys）是提速第一杠杆**：`N`（下一条）、`P`（Pass）、`F`（Fail）、`T`（Tone Mismatch）、`D`（Defer）——熟练后吞吐直接翻 `2–3 倍`！ |
| **极简与美学设计** | 信号优先、噪声折叠（默认折叠冗长中间推理与全量向量原文，按需一键展开） |

### 1.3 两大标杆研究案例：EvalGen 与 DocWrangler

1. **EvalGen（Shankar et al., UIST 2024；已集成至 ChainForge）**：
   - 界面极简：一次专注一条输出，支持自动从 Prompt 抽取候选断言，并重点按 **多种自动化裁判之间意见分歧最大（Disagreement）** 排序推送给人类审阅；
   - **核心学术发现**：真实用户在使用 EvalGen 时普遍出现 **Criteria Drift（标准漂移）**——随着看过的样本增多，人对什么是“好”的定义会不断动态演进，并频频回头修改前面打过的标签。**工程推论：如果评审界面不允许修改历史标签，标准漂移会悄无声息地污染整份数据集！**
2. **DocWrangler（Shankar et al., 2025）**：
   - 面向复杂文档处理流水线的交互式工作台：将**原始文档、当前 Prompt 与生成结果三栏并排**，鼓励评审员随手做轻量级 **Open Coding**（例如写下 `"missed the date field"`、`"ignored second table"`）；
   - 当批注积累到一定数量，点击 **Prompt Improvement** 按钮，系统自动综合全部人类笔记建议新版 Prompt 并给出**左右 Diff 对照视图**，把“看错 → 改 Prompt”的闭环压缩在同一个界面里。

### 1.4 生产抽样策略：该把哪 1% 的 Trace 推给人看？

面对每天成千上万条生产日志，原书给出三种抽样策略的**黄金配比起点（`50% + 30% + 20%`）**：

| 抽样策略 | 机制与优势 | 固有盲区 | 配比调整法则 |
| :--- | :--- | :--- | :--- |
| **1. Failure-Driven（失败驱动 · 50%）** | 优先推入点踩、护栏拦截、工具报错或重复追问的 Trace，最快定位已知故障根因 | **高精确、低召回**：所有现有护栏和 Judge 都没抓到的漏网之鱼永远不会进队列 | 当系统整体失败率还很高（`> 20%`）时进一步调高此比例 |
| **2. Uncertainty（不确定性抽样 · 30%）** | 推送不同裁判（如规则 vs Judge，或两套不同 Prompt 的 Judge）结论冲突、或同 Judge 多次采样结果翻转的边缘案例 | 若池子里的多个 Judge 提示词高度相似，它们会同时看错同一批样本。**必须至少混入一个确定性规则校验器增加视角正交性** | 重点用来打磨和锐化模糊 Rubric 边界 |
| **3. Random（纯随机抽样 · 20%）** | **绝对不可省略！** 这是唯一能无偏估算整体真实质量、发现 **Unknown Unknowns**（系统自以为通过但其实错了）的通道 | 当失败率已低于 5% 时，纯随机看 20 条可能 19 条都是好的 | 当已知故障率很低（`< 5%`）时，提高随机与不确定性抽样比例 |

### 1.5 评审界面三阶段演进实战（房产邮件助手）

- **Stage 1（电子表格）**：初期救急，但 JSON 与长文本导致极高心智摩擦；
- **Stage 2（轻量自定义 UI，Figure 10-2）**：Streamlit/FastAPI 单屏展示 Query、画像、邮件及 `Good / Bad` 按钮；
- **Stage 3（高级群组 + 单条深潜 UI，Figures 10-3 ~ 10-5）**：支持按画像或向量聚类视图批量审查与 **Bulk Tagging（批量打标）**、实体价格/地点自动高亮、结构化 Failure Tags、快捷键，以及**运营信号面板**（工具调用次数、检索命中排名、单 Trace Token 成本与分步耗时——一眼揪出“答对了但死循环多花 10 倍钱”的隐性病灶）。

---

## 二、Ch 11：宏观 Trace 数据分析（EDA）与防“伪发现”守则

如果说 Ch 10 是用显微镜高效看单条 Trace，Ch 11 则是借用统计学家 **John Tukey** 的 **探索性数据分析（EDA）** 思想，用宏观分布与聚类从几千条 Trace 里**生成可验证的假设（Hypothesis Generation）**。

### 2.1 Embedding 聚类：选对“嵌入对象”才能浮现故障模式

原书在房产助手案例中踩过一个极其真实的坑：
- 一开始团队对 **用户 Query** 做 Embedding 聚类，结果聚出来的全是大家早就知道的业务模块（买房查询、约看房、写邮件），对找 Bug 毫无帮助；
- 后来团队改对 **Agent 生成的最终邮件正文** 做聚类，立刻独立聚出一小簇异常样本——**全都在列出任何房源之前先写了一大段啰嗦的道歉开场白！** 这正是前期单条抽读漏掉的系统性 Tone Bug。

### 2.2 超越聚类的五大 EDA 动作

1. **画关键指标分布直方图 / 箱线图**：观察每会话轮数、延迟、Token 数、工具调用次数的分布形态。若出现**双峰分布（Bimodal）**，往往暗藏两类截然不同的用户群或两种运行模式，必须拆开单独抽读；
2. **元数据交叉表（Cross-tabulation）**：将点踩率按客户画像、版本、时段或对话轮数切片对比；
3. **指标相关性散点分析**：比如工具调用次数越多点踩率是否飙升；
4. **切片集中连读（Batch Reading）**：过滤出某一高疑切片（如超过 5 轮且调用某工具的 Trace），一口气连读 20 条——人脑在连续阅读同类样本时模式识别效率远超零散随机抽读；
5. **异常值狩猎（Outlier Hunting）**：由于 Trace 耗时与 Token 呈严重右偏长尾分布，均值极易被少数极端 Trace 拉歪，原书推荐两种稳健异常捕获法：
   - **IQR 法**：令 $Q_1, Q_3$ 为 25% 与 75% 分位数，$\text{IQR} = Q_3 - Q_1$，标记所有低于 $Q_1 - 1.5\times\text{IQR}$ 或高于 $Q_3 + 1.5\times\text{IQR}$ 的长尾样本；
   - **极端分位点法**：直接截取 Top 1% 与 Bottom 1% 人工细读。

### 2.3 从“簇猜想”到“确认结论”的三步验证协议

**原书第 11 章最高警戒线：千万别把“聚类簇名称”直接当成“Failure Mode 真理”！**  
人类大脑极易产生“聚类幻想（Apophenia）”——把杂乱簇里的几个巧合当成重大发现。确认一个簇是否真的对应系统性故障，必须走轻量化验证协议：
1. 从候选簇中抽取 **20 条 Trace** 逐条细读；
2. 提炼一条可明确判定的假设标准（例如：*“Agent 把街区名误当成城市名”*）；
3. 检验该簇中是否有 **70%–80%** 以上样本严格命中此标准——命中才升级为正式 Failure Mode 并写入分类法；否则说明该簇混杂了多种不相关问题，应打散重组。

### 2.4 用语义检索扩张孤例 + AI Coding 助手（Claude Code / Codex）的正确打开方式

- **语义相似扩张孤例**：发现 1 条极隐蔽的新 Bug（例如“未询问擅自给投资建议”），既可以“以 Trace 搜 Trace（邻近向量检索）”，也可以直接用自然语言描述搜同类。**高阶技巧**：原始长 Trace 的向量空间常被“主题词（如都在聊看房）”主导从而掩盖“具体错误动作”；可先让 LLM 提取结构化行为特征摘要（如 `booked_tour`, `gave_unsolicited_advice`），再对特征文本做 Embedding 检索！
- **与 Claude Code / Codex 协作的防幻觉边界**：把 JSONL Trace 与应用代码放进工作区，让 AI 助手帮你**写脚本、画十张分维图表、统计分布或检索特定文本模式**（当 Trace 总量装得进上下文窗口时甚至可直接免索引搜查）；**但绝对不要让 AI 助手直接给你“归因解释为什么错”——任何 AI 给出的因果论断都必须视为待测假设，直到你改动单一变量并在黄金集上观测到失败率显著下跌！**

---

## 三、深度与广度拓展（Deep & Broad Expansion）

### 3.1 拓展一：用统计学“富集分析（Fisher 精确检验 + BH-FDR）”消除聚类幻觉

原书提出了“每簇读 20 条看是否占 70%–80%”的经验法。当系统沉淀了数百个切片或几十个 Embedding 簇时，我们可以从生物信息学（基因富集分析）引入严谨的统计检验：**某个特定聚类簇 / 元数据切片的失败率，究竟是显著高于全局基线，还是纯粹随机抽样波动？**

对于每个候选簇 $c$（总样本 $n_c$ 条，其中失败 $k_c$ 条），相对全局（总样本 $N$ 条，总失败 $K$ 条），构造 $2\times 2$ 列联表执行单侧 **Fisher's Exact Test（或超几何检验）**，并对所有 $M$ 个待检验簇做 **Benjamini–Hochberg FDR 多重检验校正**（详见 [Harness 解耦与统计排名模型](#/eval/online-eval-harness-and-evalops)）。只有 `FDR q-value < 0.05` 且失败富集倍数（Lift）显著的簇，才值得工程师优先投入调研精力！

### 3.2 拓展二：控制混杂变量（Confounder Stratification）

原书 Ch 11 犀利地指出一个常见因果陷阱：统计发现 *“工具调用超过 5 次的 Trace 失败率高达 60%，而 1–2 次的只有 10%”*，于是得出“多调工具会搞坏模型”的错误结论——**真实混杂因子（Confounder）往往是“Query 本身极其复杂”，既需要更多工具调用，又天然更容易失败！**  
正确做法是先按 Query 难度/长度/意图层级分层（Stratify），在**同一复杂度层内**比较不同工具调用次数或版本之间的失败率差异。

### 3.3 拓展三：可运行的“聚类失败富集检验 + IQR 异常检测”Python 工具链

```python
import math
from typing import Dict, List


def hypergeom_upper_tail_p(N: int, K: int, n: int, k: int) -> float:
    """
    Exact one-sided Fisher/hypergeometric p-value: P(X >= k)
    where X ~ Hypergeometric(N=total, K=total_fails, n=cluster_size).
    """
    max_x = min(n, K)
    denom = math.comb(N, n)
    p = 0.0
    for x in range(k, max_x + 1):
        if N - K >= n - x:
            p += (math.comb(K, x) * math.comb(N - K, n - x)) / denom
    return min(1.0, p)


def benjamini_hochberg_fdr(raw_ps: Dict[str, float], q: float = 0.05) -> Dict[str, Dict[str, object]]:
    m = len(raw_ps)
    ranked = sorted(raw_ps.items(), key=lambda kv: kv[1])
    max_k = -1
    for i, (_, p) in enumerate(ranked, start=1):
        if p <= (i / m) * q:
            max_k = i
    return {
        name: {"p_value": round(p, 5), "bh_cutoff": round((i / m) * q, 5), "significant": i <= max_k}
        for i, (name, p) in enumerate(ranked, start=1)
    }


def iqr_outliers(values: List[float]) -> Dict[str, object]:
    """Robust IQR outlier detection for right-skewed latency / token metrics."""
    s = sorted(values)
    n = len(s)
    q1 = s[int(0.25 * (n - 1))]
    q3 = s[int(0.75 * (n - 1))]
    iqr = q3 - q1
    upper = q3 + 1.5 * iqr
    lower = q1 - 1.5 * iqr
    outliers = [v for v in values if v > upper or v < lower]
    return {"q1": q1, "q3": q3, "iqr": iqr, "upper_fence": upper, "outlier_count": len(outliers), "outliers": outliers}


def analyze_cluster_enrichment(
    clusters: Dict[str, Dict[str, int]],
) -> List[Dict[str, object]]:
    """
    clusters: {cluster_name: {"total": n_c, "fails": k_c}}
    Returns statistical enrichment lift & BH-FDR significance per cluster.
    """
    N = sum(v["total"] for v in clusters.values())
    K = sum(v["fails"] for v in clusters.values())
    base_rate = K / N if N else 0.0
    raw_ps = {
        name: hypergeom_upper_tail_p(N, K, v["total"], v["fails"])
        for name, v in clusters.items()
    }
    fdr = benjamini_hochberg_fdr(raw_ps, q=0.05)
    out = []
    for name, v in clusters.items():
        rate = v["fails"] / v["total"] if v["total"] else 0.0
        lift = round(rate / base_rate, 2) if base_rate > 0 else 0.0
        out.append({
            "cluster": name,
            "n": v["total"],
            "fails": v["fails"],
            "fail_rate": round(rate, 3),
            "lift_vs_global": lift,
            **fdr[name],
        })
    return sorted(out, key=lambda x: x["p_value"])


if __name__ == "__main__":
    # Suppose 300 total traces, 45 failures overall (15% base fail rate)
    cluster_stats = {
        "apologetic_email_openers": {"total": 35, "fails": 19},  # 54.3% fail!
        "investor_roi_queries": {"total": 80, "fails": 10},
        "condo_school_district": {"total": 65, "fails": 11},
        "routine_scheduling": {"total": 120, "fails": 5},
    }
    for row in analyze_cluster_enrichment(cluster_stats):
        print(row)

    latencies = [120, 140, 135, 150, 160, 145, 155, 170, 130, 980, 1450]
    print("Latency Outliers:", iqr_outliers(latencies))
```

---

## 四、常见陷阱与工程落地自检清单

### 4.1 原书 Ch 10–11 警示的高频陷阱

1. **看太少 Trace 就下结论**：只在每次改版后瞄 3–5 条例子；许多致命故障（如错发给其他客户）发生率 `< 1%`，必须靠制度化的定期采样审阅才抓得住。
2. **评审工具与数据流脱节**：看了半天标注出一堆问题，却无法一键将 Bad Case 加入 CI 黄金集或直接定位到对应 Prompt 版本，导致审阅成果迅速流失。
3. **不确定性采样池子同质化**：只拿几个相似的 LLM-as-Judge 互相比较分歧，会系统性漏掉所有模型共同犯的错（务必掺入规则校验器与 20% 纯随机基线样本）。
4. **混淆相关性与因果性 + 轻信 AI 编程助手的归因脑补**：忽视 Query 难度等混杂因子，或把 Claude Code 编得头头是道的“故障原因”直接当成事实去改架构，而不做单变量对照实验。

### 4.2 人工评审与 Trace EDA 自检清单

- [ ] 我的定制 Trace 评审台是否已集成 **快捷键、折叠中间步骤、关键词高亮、历史标签可回改** 与 **Defer 按钮**？
- [ ] 我的每周人工抽样队列是否按 **Failure-driven + Uncertainty（含规则与 Judge 异构分歧）+ 至少 20% Random** 科学配比？
- [ ] 做 Embedding 聚类没发现问题时，我是否尝试过从“聚用户 Query”切换为**“聚 Agent 最终输出或行为特征摘要”**？
- [ ] 对于聚类或相关性发现的异常切片，我是否已通过 **抽读 20 条验证（70–80% 命中）或统计富集检验** 及混杂分层，确认它不是伪模式？
