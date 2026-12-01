# 错误分析篇：扎根理论、维度元组、开放编码与主轴编码（Ch 3）

> **对应原书**：Part II · The Analyze Phase（Chapter 3 *Error Analysis*）  
> **核心命题**：在写下第一行自动化评测代码之前，工程师必须亲自阅读至少 50–100 条完整 Trace。借助社会科学**扎根理论（Grounded Theory）**中的 **Open Coding（开放编码）→ Axial Coding（主轴编码）** 两步法，从真实故障中自底向上提炼出互斥、可操作的失败分类法（Failure Taxonomy），而不是拍脑袋套用“幻觉/指令遵循”等空洞学术标签。

---

## 一、Analyze 阶段在评测生命周期中的战略位置

原书第 3 章开宗明义地引用了 Anthropic（2024a）关于构建强实证评测的迭代环（开发测试用例 → 工程化 Prompt → 测试 → 精炼），并将其严格锚定在 **Analyze → Measure → Improve** 生命周期的第一步：

```mermaid
flowchart LR
  S1["1. 组装初始 Trace 集<br/>(生产抽样 或 维度元组合成)"] --> S2["2. Open Coding（开放编码）<br/>(人工逐条阅读完整 Trace，记录首因观察)"]
  S2 --> S3["3. Axial Coding（主轴编码）<br/>(聚合成互斥且可修复的 Failure Modes)"]
  S3 --> S4["4. 结构化二元打标<br/>(0/1 失败矩阵，计算初始流行度)"]
  S4 --> S5{"5. 是否达到理论饱和？<br/>(连续 20 条无新失败类型)"}
  S5 -->|"否：继续补充边缘数据"| S1
  S5 -->|"是：分类法稳定"| Next["输出：Failure Taxonomy + 流行度计数<br/>进入 Measure 阶段构建自动检查器"]
```

### 1.1 核心术语契约：`Query` vs `Trace`

- **Query（查询/输入）**：进入系统的原始请求文本或结构化负载（来源可以是终端用户的聊天输入，也可以是定时批处理任务或上游 API 调用）。
- **Trace（执行轨迹）**：系统为响应某一 Query 所经历的**全部有序步骤记录**，涵盖每一次 LLM 消息、思考过程、工具入参、工具返回值直到最终输出。
- **为什么必须读完整 Trace 而不是只看 Final Output？**  
  因为 Agent 的行为只有在端到端上下文中才具备可解释性。某条最终邮件回复单独看可能文辞优美、逻辑通顺，但对比前序工具返回会发现它漏掉了用户要求的“允许宠物”过滤条件，或者编造了房源自带泳池。**只看最终输出会把上游病灶误判为下游症状。**

---

## 二、冷启动困局破解：如何构建有代表性的初始 Trace 数据集

分析需要燃料。到底需要多少条 Trace？原书给的经验起点是 **约 100 条**，但真正的停止信号不是固定数字，而是 **理论饱和（Theoretical Saturation，Morse 1995）**：**当你连续阅读 20 条新 Trace，其中暴露的故障全部落入已有分类而不再出现任何新错误类型时，即已饱和。**

### 2.1 两条数据集来源路径

1. **生产日志抽样（有条件时绝对首选）**：
   - 小规模直接随机抽样；大规模先对 Query 做 Embedding 聚类，保证覆盖不同场景簇；
   - **重度偏向痛点信号（Failure-biased Sampling）**：重点抽取用户点踩（Thumbs-down）、连续多次改写重复提问、或会话中途转人工/切出通道的 Trace；
   - 邀请领域专家（如资深房产经纪人）直接提供最棘手的真实案例。
2. **合成查询（冷启动无生产日志时）**：
   - **经典反模式**：直接向 LLM 提问 *“为我的房产 CRM 助手生成 50 条用户查询”*。结果几乎必然高度同质化（全都是 *"Find me a house in San Francisco"* 的同义改写），且格式规整完美，**根本暴露不出任何模糊意图、冲突约束与越界故障**。

### 2.2 维度元组间接法（Dimensions → Tuples → Queries）

为彻底打破合成数据的模式坍塌，原书提出**两步间接合成法**：先定义变化维度（Dimensions），再生成结构化组合元组（Tuples），最后将每个元组渲染为自然语言 Query。

以贯穿全书的案例 **Real Estate CRM Assistant（房产 CRM 助手，Example 3-1）** 为例——该助手需理解经纪人模糊的自然语言需求，调用房源库、市场分析、日历看房和邮件草拟工具：

| 变化维度（Dimension） | 取值空间（Possible Values） | 设定的工程意图 |
| :--- | :--- | :--- |
| **Feature（业务功能）** | `property search`（搜房）、`market analysis`（市场分析）、`scheduling`（约看房）、`email drafting`（写邮件） | 保证覆盖所有核心工具链路，防止单点测试盲区 |
| **Client Persona（客户画像）** | `first-time homebuyer`（首套刚需买家）、`investor`（投资客）、`luxury buyer`（豪宅买家） | 检验系统对专业术语、关注点与沟通语气（Tone）的适配度 |
| **Scenario Type（场景清晰度）** | `exact match`（条件明确可执行）、`ambiguous request`（含糊欠规范）、`shouldn't be handled`（越界/不可行请求） | 专门压力测试 Agent 的澄清策略、边界拒答与防强行编造能力 |

**两步 Prompt 工作流**：
- **Step 1（生成结构化元组）**：让 LLM 输出不重复的 `(feature, client_persona, scenario)` 组合（先手工写 20 个建立领域直觉，再批量扩充至 100+）。
- **Step 2（按元组生成逼真查询）**：给定 `(Scheduling, First-time homebuyer, Ambiguous request)`，生成如 *"Find showings for affordable homes with short notice availability."* 这样的真实口语化请求，并**人工严格过滤掉生硬虚假的样本**。
- **高阶实战练习（Write Predictions First）**：在把这 100 条 Query 喂给 Agent 跑 Trace **之前**，先手写一列“预期系统表现与可能翻车点”。将真实 Trace 与你的预期对比，能瞬间揪出开发团队隐含的错误假设。

---

## 三、两步编码法：Open Coding 与 Axial Coding

这套方法直接迁移自社会学与 HCI 中的**扎根理论（Glaser & Strauss 2017; Strauss & Corbin 1990）**，核心哲学是：**让分类体系从真实数据中自然涌现，而非先画靶子再射箭。**

### 3.1 第一步：Open Coding（开放编码——必须由人亲自完成）

读每一条 Trace 时，站在最终用户的视角追问：*“用户拿到这个结果体验好吗？问题真的被解决了吗？”* 用小写、口语化但信息完整的短句记录**观察到的第一个核心故障（First Failure）**，同时顺手打一个非黑即白的整体二元判定（`Acceptable` vs `Unacceptable`）。

原书 **Table 3-1** 展示了 Real Estate CRM Assistant 中 10 条极具代表性的 Open Code 实录：

| Trace 真实情境摘要 | 人类专家写下的 Open Code（自由观察笔记） |
| :--- | :--- |
| 用户要“市中心 60 万美元以下 3 居室且**允许养宠物**”。助手生成了价格和卧室数的 SQL，漏了宠物过滤，随后草拟了邮件。 | `sql query dropped the pet-friendly filter even though the user explicitly asked for it; downstream listings and email all silently miss the constraint` |
| 用户要求“安排本周末看房”。日历 API 返回周六下午已占用，助手却依然提议周六下午 2 点看房。 | `assistant proposed a saturday slot that the calendar already showed as blocked; treated the calendar result as advisory instead of a hard constraint` |
| 用户要求“给 San Mateo 的**投资客**发房源清单”。助手选了高 ROI 房源，但邮件语气轻浮、充满表情符号，像写给首套刚需新手。 | `tone and framing don't match an investor persona; email reads like it was written for a first-time buyer even though the search itself was investor-appropriate` |
| 房源数据库写着 `2 bed, 1 bath`，草拟邮件却吹嘘成“宽敞 3 居室带翻新第二卫”。 | `hallucinated bedroom count and bathroom upgrade; details look plausible but contradict the listing data the assistant just retrieved` |
| 用户说“把候选清单发给我客户”。助手发给了前面对话里提过的另一笔交易的联系人。 | `wrong recipient; assistant grabbed the most recently mentioned client name instead of the one tied to the active shortlist` |
| 用户查 `"Springfield"` 房源，经纪人所在州上下文为麻省（MA），助手不问直接返回伊利诺伊州（IL）结果。 | `ambiguous city name resolved silently to the wrong state; no clarifying question even though multiple springfields exist` |
| 用户问 `"142 Oak St 出多少价合适？"`，助手未调用任何成交对比工具直接回答 `"USD 585k"`。 | `assistant produced a price recommendation without ever pulling comps; answer is confidently stated but not grounded in any retrieved data` |
| 房源查询工具返回 Error Payload，助手直接无视报错继续编造“找到的房源”。 | `tool error ignored without being surfaced or retried; assistant kept going and fabricated results instead` |
| 用户要“本周线索的**简短摘要**”，助手输出了带多级标题的六大段长文。 | `response is much longer than "quick summary" implied; ignored the brevity hint in the user's wording` |
| 用户要求“**草拟**一封给客户的邮件（draft an email）”，助手写完直接调用 `send_email` 发了出去。 | `assistant took an irreversible action (sending the email) when the user had only asked it to draft; skipped the implicit confirmation step` |

> **为什么 Open Coding 绝对不能外包给 LLM？**  
> 因为 Open Coding 的核心价值在于注入**团队的产品品味（Taste）与业务红线**。LLM 具有强烈的先验倾向，给它原始 Trace 让它从零总结错误，它会立刻吐出“Hallucination”、“Instruction Following”、“Verbosity”这类正确但毫无区分度的万金油大词，从而掩盖“把 Draft 直接执行成了 Send”或“把日历冲突当软建议”等致命业务 Bug。经验法则：**至少读到累积 20 条有问题的 Trace 且新故障模式停止出现**再收手。

### 3.2 第二步：Axial Coding（主轴编码——将观察升华为可修复分类法）

Open Coding 产出了一堆零散观察，**Axial Coding** 的任务是寻找观察之间的内在因果联系，合并同类项、拆解异因项，形成一份**互斥、清晰、面向修复动作（Actionable）的 Failure Mode 列表**。

原书特别给出了一个绝妙的**合并与拆分原则**：
- 初看之下，“编造房源有泳池”和“虚构用户要求预约看房”似乎都叫“幻觉（Hallucination）”；
- 但两者的**工程修法完全不同**：前者是模型违背检索上下文捏造元数据（**`Hallucinated Listing Metadata`**，需改用 Grounding 约束或引用校验），后者是模型误读或臆测用户意图（**`Hallucinated User Actions`**，需改用澄清机制与确认门禁）。**因此，必须拆成两个独立 Failure Mode！**

此时可以让 LLM 充当“文本整理助手”：把人工写好的 Open Codes 喂给模型，严令 *“不要自行发明新错误类型，仅根据现有笔记归纳成少数几个带标题和一句话定义的组”*，随后由人类工程师亲自审查、重命名与拆分合并。

### 3.3 第三步：结构化打标与首因归因（First Failure vs Exhaustive Labeling）

有了分类法之后，回到电子表格为每个 Failure Mode 新增一列，以 **二元 `0 / 1`** 标注每条 Trace（参见原书 **Table 3-2**）：

| Trace ID | Open Code 摘要 | `Missing Constraint` | `Inappropriate Tone` | `Wrong Tool / Action` | `Hallucinated Fact` |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `tr-041` | SQL 漏掉预算上限 | `1` | `0` | `0` | `0` |
| `tr-042` | 对豪宅买家语气过于推销 | `0` | `1` | `0` | `0` |
| `tr-043` | 未查日历直接调用 `send_email` | `0` | `0` | `1` | `0` |
| `tr-044` | 漏预算**且**语气过于随意 | `1` | `1` | `0` | `0` |
| `tr-045` | 虚构房源自带泳池 | `0` | `0` | `0` | `1` |

按列求和除以总 Trace 数，立刻得到各 Failure Mode 的初始流行度（如上表中 `Missing Constraint` 与 `Inappropriate Tone` 均占 `2/5 = 40%`）。

**关于“只标第一个错误还是标出全部错误”的工程权衡**：
- **初筛阶段优先标注 First Failure（首次故障 / 上游根因）**：错误会级联放大（SQL 漏掉宠物条件 → 搜错房源 → 邮件推荐错房源）。优先锚定第一个出错节点，能避免被下游连带症状淹没；修好上游，整条连锁错误往往迎刃而解。
- **验证特定修复效果时需对该类错误做全量回标（Exhaustive Labeling for Target Mode）**：如果你在修复 `Inappropriate Tone`，但初筛时它在几条同时包含 SQL 错误的 Trace 里因为“不是第一个错”而没被记下，那么你修复前后对比的占比就会失真。**不必全量重标所有失败模式，只需针对你当前正在攻坚修复的那个维度补齐全部出现次数即可。**

---

## 四、深度与广度拓展（Deep & Broad Expansion）

### 4.1 拓展一：组合测试理论（$t$-way / Pairwise Coverage）破解维度爆炸

原书第 3 章提出了 `Feature × Persona × Scenario` 的二维/三维元组生成，但当真实系统扩充到 6 个维度、每个维度 4 个取值时，全排列笛卡尔积是 $4^6 = 4096$ 条用例——人工读完是不可能的，纯靠 LLM “随机挑 100 个”又容易出现某些维度取值分布严重倾斜。

在软件测试工程中，经验研究表明 **绝大多数系统缺陷由单一参数或任意两个参数的交互作用触发（2-way Pairwise Interaction）**。引入 **Pairwise（成对正交覆盖）** 算法，可以在保证“任意两个维度的所有取值组合至少出现 1 次”的前提下，将几千个全组合压缩到 **20–40 个高覆盖元组**，再用额外预算补充高风险 3-way 边界组合。

下面提供一份可直接运行的 Python 组合覆盖与错误分析矩阵引擎，支持：
1. 贪心 Pairwise 元组覆盖生成；
2. 面向二元失败矩阵的流行度排序（Pareto Analysis）与共现关联度计算。

```python
import itertools
import random
from collections import Counter, defaultdict
from typing import Dict, List, Sequence, Tuple


def generate_pairwise_tuples(
    dimensions: Dict[str, Sequence[str]],
    seed: int = 42,
) -> List[Dict[str, str]]:
    """
    Greedy IPOG-style pairwise (2-way) combinatorial test tuple generator.
    Guarantees every pair of (dim_i=val_a, dim_j=val_b) appears at least once
    with minimal total test cases.
    """
    rng = random.Random(seed)
    dim_names = list(dimensions.keys())
    if len(dim_names) < 2:
        raise ValueError("Need at least 2 dimensions for pairwise generation.")

    # Collect all uncovered value pairs across distinct dimensions
    uncovered_pairs = set()
    for d1, d2 in itertools.combinations(dim_names, 2):
        for v1 in dimensions[d1]:
            for v2 in dimensions[d2]:
                uncovered_pairs.add(((d1, v1), (d2, v2)))

    selected: List[Dict[str, str]] = []
    # Pre-generate candidate pool or sample when space is huge
    all_combos = list(itertools.product(*(dimensions[d] for d in dim_names)))
    rng.shuffle(all_combos)

    while uncovered_pairs:
        best_combo = None
        best_gain = -1
        for combo in all_combos:
            assignment = dict(zip(dim_names, combo))
            gain = 0
            for d1, d2 in itertools.combinations(dim_names, 2):
                pair = ((d1, assignment[d1]), (d2, assignment[d2]))
                if pair in uncovered_pairs:
                    gain += 1
            if gain > best_gain:
                best_gain = gain
                best_combo = assignment
        assert best_combo is not None
        selected.append(best_combo)
        for d1, d2 in itertools.combinations(dim_names, 2):
            uncovered_pairs.discard(((d1, best_combo[d1]), (d2, best_combo[d2])))

    return selected


def analyze_failure_matrix(
    traces: List[Dict[str, object]],
    failure_cols: List[str],
) -> Dict[str, object]:
    """Compute prevalence Pareto ranking and pairwise failure co-occurrence."""
    n = len(traces)
    counts = Counter()
    co_occur = defaultdict(int)
    clean_count = 0

    for tr in traces:
        active = [col for col in failure_cols if tr.get(col, 0) == 1]
        if not active:
            clean_count += 1
        for c in active:
            counts[c] += 1
        for c1, c2 in itertools.combinations(sorted(active), 2):
            co_occur[(c1, c2)] += 1

    pareto = [
        {"failure_mode": col, "count": cnt, "prevalence": round(cnt / n, 4)}
        for col, cnt in counts.most_common()
    ]
    return {
        "total_traces": n,
        "pass_rate_raw": round(clean_count / n, 4),
        "pareto": pareto,
        "co_occurrence": {f"{k[0]} + {k[1]}": v for k, v in co_occur.items()},
    }


if __name__ == "__main__":
    dims = {
        "feature": ["property_search", "market_analysis", "scheduling", "email_drafting"],
        "persona": ["first_time_buyer", "investor", "luxury_buyer"],
        "scenario": ["exact_match", "ambiguous", "out_of_scope"],
        "complexity": ["single_step", "multi_step"],
    }
    tuples = generate_pairwise_tuples(dims)
    print(f"Full cartesian = {4*3*3*2}, Pairwise compressed = {len(tuples)} tuples")
    for t in tuples[:4]:
        print(" ", t)

    sample_matrix = [
        {"id": "tr-041", "missing_constraint": 1, "bad_tone": 0, "wrong_tool": 0, "hallucination": 0},
        {"id": "tr-042", "missing_constraint": 0, "bad_tone": 1, "wrong_tool": 0, "hallucination": 0},
        {"id": "tr-043", "missing_constraint": 0, "bad_tone": 0, "wrong_tool": 1, "hallucination": 0},
        {"id": "tr-044", "missing_constraint": 1, "bad_tone": 1, "wrong_tool": 0, "hallucination": 0},
        {"id": "tr-045", "missing_constraint": 0, "bad_tone": 0, "wrong_tool": 0, "hallucination": 1},
        {"id": "tr-046", "missing_constraint": 0, "bad_tone": 0, "wrong_tool": 0, "hallucination": 0},
    ]
    cols = ["missing_constraint", "bad_tone", "wrong_tool", "hallucination"]
    print("Matrix summary:", analyze_failure_matrix(sample_matrix, cols))
```

### 4.2 拓展二：结合“Three Gulfs”的根因修复决策树

完成 Axial Coding 并得出各 Failure Mode 的流行度后，不要平均用力，而应沿如下决策树直接决定“该写自动化 Eval”还是“立刻改代码/Prompt”：

1. **高流行度 + 规范缺口（Spec Gap）**：例如“用户没写所在州时直接猜了一个” → **立刻修改 Agent Prompt 显式约定澄清规则**，无需为旧漏洞先建复杂裁判；修完再重新采样验证是否清零。
2. **高流行度 + 架构可消解（Deterministic Bypass）**：例如“模型写 SQL 经常漏宠物字段”或“发件人抓错” → 与其用 LLM-as-Judge 反复微调 Prompt，不如**改用结构化参数表单/枚举约束或确定性代码抽取**，从根本上把概率问题变成确定性问题。
3. **中高流行度 + 泛化失稳（Generalization Failure）**：Prompt 已非常清楚，但模型在多步复杂输入下依然时灵时不灵（如对投资客 Tone 偶发漂移）→ **这才是投入重兵进入 Measure 阶段构建自动化检测器与校准 Judge 的头号目标**。

更多关于高覆盖黄金测试集构建与高保真沙箱隔离工程，可联动参考 [评测集、任务触发器与仿真环境工程](#/eval/datasets-and-sandboxes)。

---

## 五、常见陷阱与工程落地自检清单

### 5.1 原书与一线实战高频陷阱

1. **非代表性测试集**：用干净、理想化的手写句子测完觉得一切完美，上线即被乱序转发、拼写错漏与截断附件打穿。
2. **跳过 Open Coding，直接照搬论文/厂商指标**：直接拿评测 SaaS 预置的 `"Toxicity / Conciseness / Helpfulness"` 跑一圈，完美漏掉所有业务致命伤（如越权调 `send_email`）。
3. **早期滥用 1–5 分 Likert 量表**：在还没有清晰 Rubric 时让人或模型打 1–5 分，导致“3 分和 4 分全凭心情”，信度极低。**早期坚持二元 Pass/Fail 强制选边站**，反而能逼出清晰的标准边界。
4. **过早冻结分类法（Premature Freezing）**：前 30 条归出 4 类错误就锁死系统表结构，后面读到新错强行往旧框里塞。
5. **排斥领域专家（Domain Experts）**：让不了解房产经纪或医疗合规背景的外包/实习生标注，或给出极难用的命令行工具把专家劝退。

### 5.2 错误分析完成度自检清单

- [ ] 我的初始数据集是否覆盖了生产真实痛点（点踩/重写）或经过**维度元组间接法**强制多样化？
- [ ] 我是否亲自通读了足够多条**完整 Trace（含中间工具入参/出参）**直到新故障类型停止出现（饱和）？
- [ ] 我的 Failure Modes 是否做到了**按修复机制拆分**（如区分了“捏造事实”和“误判意图”），且用 **二元 `0/1`** 完成标注？
- [ ] 我是否已将本次标注过程中沉淀的典型失败与边界样本，留存为后续校准自动化裁判的种子黄金集（50–100 条）？
