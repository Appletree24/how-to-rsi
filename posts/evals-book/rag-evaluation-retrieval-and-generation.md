# RAG 评测篇：合成 QA、检索排序指标、分块网格与生成忠实度（Ch 7）

> **对应原书**：Part III · The Measure Phase（Chapter 7 *Evaluating Retrieval-Augmented Generation*）  
> **核心命题**：只看“最终回答对不对”去评测 RAG，就像不拆引擎盖就修车——你永远分不清问题是出在“根本没找对文档（Retrieval）”，还是“找对了文档却胡乱发挥或无视证据（Generation）”。本章系统拆解两阶段检索评估、对抗“太容易”的困难合成 QA 流水线、`Recall@k / MRR / NDCG@k` 指标体系、Chunking 网格调优以及用 **Context Swapping** 诊断模型是否真正在读检索上下文。

---

## 一、RAG 架构重塑评测目标：从“只找一条”到“高召回 + 重排精排”

与传统搜索引擎给人类用户展示 10 条蓝色链接不同，RAG 的检索消费者是 **LLM 本身**——模型可以同时阅读多个段落并综合推理，但同时又受限于**有限上下文窗口、Token 成本、无关噪声干扰以及“中间丢失（Lost in the Middle）”效应**。

因此，工业界默认采用 **两阶段检索（Two-Stage Retrieval，原书 Figure 7-1）**：

```mermaid
flowchart LR
  Q["用户 Query"] --> S1["Stage 1: 初排召回 (First-Pass Retrieval)<br/>BM25 稀疏 / Embedding ANN 向量 / Hybrid RRF<br/>核心目标：高召回率 (Recall@K)，宁多勿漏"]
  S1 -->|"Top 50–100 候选 Chunks"| S2["Stage 2: 精细重排 (Reranking)<br/>Cross-Encoder (BGE / Cohere) 或 LLM-as-Reranker<br/>核心目标：高排序质量 (NDCG@k / MRR)"]
  S2 -->|"Top 3–10 高密度上下文"| Gen["Generator (LLM)<br/>检验 Faithfulness (忠实度) & Relevance (相关性)"]
```

- **Stage 1（初排）**：利用倒排索引（BM25，Robertson & Zaragoza 2009）或向量索引（FAISS / HNSW）从百万文档中快速捞出候选集。由于 Query 与文档是独立编码的，速度极快，目标指标聚焦 **`Recall@K`**（确保关键证据进池子）。
- **Stage 2（重排）**：Cross-Encoder 将 `(query, document)` 拼在一起做全注意力联合交互打分（精排远胜双塔向量相似度，代表如 Cohere Rerank、BGE-Reranker，以及居于两者之间的延迟交互架构 **ColBERT**，Khattab & Zaharia 2020）。目标指标聚焦 **`NDCG@k` 与 `MRR`**（把最致命的证据顶到最前面）。

> **为什么长上下文（128K+）时代依然需要 RAG 与精排评测？**  
> 原书指出三点：可追溯的来源归因（Attribution）、大幅降低推理 Token 成本、以及把注意力聚焦在真正相关的证据上。

---

## 二、冷启动检索数据集：如何生成“有区分度”的困难合成 QA

评测检索器必须先有一批 `(query, gold_chunks)` 配对。人工逐篇标注耗时极高，而直接用单文档块让 LLM 提问（Figure 7-2）会产生严重失真的“送分题”。

### 2.1 三步“干扰项诱导”困难合成法（Creating Harder Synthetic Queries）

基础合成法之所以失效，是因为 LLM 会直接照搬目标文本块 `Chunk A` 里的原词提问，导致哪怕最简陋的关键词匹配也能拿到 100% 召回率。原书提出了**近邻干扰项对抗生成法**：
1. **选定目标块 `Chunk A`**：包含一个清晰的事实答案（例如：*“2020 年 4 月公司季度营收暴跌 17%，创 **2008 年以来**最大跌幅”*）；
2. **检索高相似干扰块 `Chunk B, C`**：用向量或关键词检索找主题/词汇高度重叠但不含该答案的块（例如：`Chunk B` 写着 *“公司曾在 **2008 年金融危机**期间遭受重大亏损，但于 2009 年底反弹”*）；
3. **强制生成“跨块高迷惑度问题”**：要求 LLM 写出一个**只能由 `Chunk A` 回答、但刻意复用 `Chunk B` 术语和语境**的问题（例如：*“自 **2008 年金融危机**以来，公司最大单季营收跌幅发生在何时？”*）。

这样造出的题直接把纯关键词检索拉入 `Chunk B` 的陷阱，精准检验检索器的真实语义理解与消歧能力。

### 2.2 合成提问质量过滤：这里为什么反而用 1–5 分制？

对于合成出的上千条问题，需模仿 Ch 3 用 Few-shot LLM 过滤掉不切实际的怪问题（如 *“昨天卖出房子烟囱左数第三块砖什么颜色？”*）。  
**细心区分（原书特别注解）**：在 Ch 4 评估系统输出时，我们反对 1–5 分制而推崇二元 Pass/Fail；但在**数据清洗筛选阶段**，用 1–5 分给合成 Query 的逼真度（Realism）排序非常合适，因为我们只需要设个截断线粗筛丢掉低分垃圾题，而非精确度量失败率。

---

## 三、检索核心指标体系：数学定义、直观物理意义与选型法则

### 3.1 四大核心指标数学契约

设评估集共有 $|Q|$ 个查询，针对某查询 $q$，系统返回排好序的 Top-$k$ 文档序列 $(d_1, d_2, \dots, d_k)$，真实相关文档集合为 $G_q$：

1. **Precision@k & Recall@k（二元相关性）**
   $$\text{Precision@}k = \frac{|\{d_1, \dots, d_k\} \cap G_q|}{k}, \qquad \text{Recall@}k = \frac{|\{d_1, \dots, d_k\} \cap G_q|}{|G_q|}$$
   若采用分级相关性（0–3 分），计算 P/R 时需先二值化（如 `score > 1` 视为相关）。
2. **MRR@k（Mean Reciprocal Rank）与 Hit Rate@k**
   $$\text{MRR@}k = \frac{1}{|Q|} \sum_{q \in Q} \frac{\mathbb{I}(\text{rank}_q \le k)}{\text{rank}_q}$$
   其中 $\text{rank}_q$ 是**第一条**相关文档出现的位置。**Hit Rate@k（Success@k）** 则是更朴素的“Top-$k$ 里至少命中 1 条相关文档的 Query 占比”。
   - **为什么有了 LLM 还要关心首位排名（MRR）？**  
     Nelson Liu 等人（TACL 2024）在著名的 ***Lost in the Middle*** 实验中证明：当把正确文档分别塞入 20 篇上下文的头、中、尾时，LLM 的准确率呈现剧烈的 **U 型曲线**——证据放在位置 1 或位置 20 时最高，放在位置 10（中间）时**准确率暴跌超过 30 个百分点**！把最优证据排在首位直接决定 LLM 能不能“看见”它。
3. **DCG@k & NDCG@k（分级相关性与对数位置折损，Järvelin & Kekäläinen 2002）**  
   面对概括型需求（如“总结市中心高端公寓市场趋势”），不同文档价值并非非黑即白：`0`（无关）、`1`（边缘相关）、`2`（相关）、`3`（核心研报）。DCG 引入对数折损函数同时奖励“高价值”与“排在前”：
   $$\text{DCG@}k = \sum_{i=1}^{k} \frac{\text{rel}_i}{\log_2(i + 1)}, \qquad \text{NDCG@}k = \frac{\text{DCG@}k}{\text{IDCG@}k}$$
   其中 $\text{IDCG@}k$ 是将该组检索结果按真实相关性从高到低完美重排后的理论最大 DCG。**位置折损直观值（Figure 7-3）**：Rank 1 贡献 `100%` 权重（$\log_2 2 = 1$），Rank 2 降至 `63%`（$1/\log_2 3$），Rank 9 仅剩 `30%`（$1/\log_2 10$）。
   - **重要警示**：千万不要只看 `NDCG@k` 忽略 `Recall@k`！如果某检索器只捞回几篇相关性为 `1` 的平庸文档但顺序排得“非常完美”，它的 `NDCG@k` 照样虚高；必须用 `Recall@k` 盯住漏召回！

### 3.2 一图速查指标选型口诀

- **初排阶段（First-Pass）** → 首选 **`Recall@k`**（保证答案进候选池）；
- **单点事实问答（Single-Fact）** → 首选 **`MRR@k`**（第一条就得找对）；
- **重排阶段 / 多跳综合问答（Multi-Hop）** → **`Recall@k` + `NDCG@k` 联用**。

---

## 四、把分块策略（Chunking）当成可调超参数

原书严正指出：**忽视 Chunking 变量是 RAG 评测的常见重灾区**。同一款 Embedding 模型，仅仅改动分块大小与重叠度，检索指标就能出现剧烈波动。

### 4.1 固定大小 + 重叠网格搜索（Table 7-1）

切块太小会把完整论点腰斩；切块太大又把大量噪声打包塞入向量里稀释语义。通过固定步长滑动窗口加入 **Overlap（重叠区，Figure 7-4）** 并跑网格搜索，原书 **Table 7-1** 给出了典型对比结果：

| Chunk Size (Tokens) | Overlap (Tokens) | `Recall@5` | `NDCG@5` | 实验结论解读 |
| :---: | :---: | :---: | :---: | :--- |
| `128` | `0` | `0.82` | `0.69` | 切太碎且无重叠，跨界事实被腰斩 |
| `128` | `64` | `0.88` | `0.75` | 加入 50% 重叠显著挽救边界截断 |
| `256` | `0` | `0.86` | `0.74` | 中等块语义较完整 |
| **`256`** | **`128`** | **`0.89`** | **`0.77`** | **最优平衡点：覆盖完整语义又未引入过多噪声** |
| `512` | `0` | `0.80` | `0.72` | 块过大导致无关正文稀释关键片段向量表征 |
| `512` | `256` | `0.83` | `0.74` | 有重叠依然不如 256 精确 |

### 4.2 进阶分块范式

- **语义/结构分块（Semantic / Structural Chunking）**：按 Markdown 标题、段落或主题切换边界切分，避免跨章节硬切；
- **上下文增强（Contextual Augmentation）**：在入库计算 Embedding 之前，为每个孤立 Chunk（如仅包含 `"Table 2"` 的片段）前置拼接所属文档标题与章节路径，消除指代缺失。

---

## 五、解耦生成质量评测与 Context Swapping 诊断

假设检索层已经稳定拿回金标 Chunk，生成层仍然可能独立翻车。原书将生成评测严格拆分为两维，并进一步细分 **忠实度（Faithfulness）的三类故障**：

1. **Faithfulness（忠实度 / 上下文接地 Grounding）**：回答是否完全立足于检索到的上下文，而非依赖模型权重里的预训练记忆（Parametric Knowledge）？
   - **Hallucinations（幻觉捏造）**：凭空添加检索文档里根本没有的信息；
   - **Omissions（关键遗漏）**：检索文档里明明写着，回答却漏掉了核心前提或限定条件；
   - **Misinterpretations（歪曲误读）**：把文档里的数字、因果或主体关系读反了。
2. **Relevance（相关性）**：回答是否切中用户真正问的问题？*反例*：用户问“这套房的 HOA 物业费多少？”，检索块同时包含物业费和房产税，模型虽然忠实地引用了房产税却没答物业费——**忠实但不相关！**

### 绝招：Context Swapping（上下文替换测试）揪出“假装在读 RAG”的模型

当一个回答碰巧正确时，你怎么知道模型是真的读了你的检索文档，还是只靠预训练记忆蒙对的？  
**做法**：故意把检索返回的那几段文档**替换成完全无关的垃圾文档**，保持 Query 不变再跑一次！  
- 如果模型依然淡定地吐出几乎一模一样的“正确答案”，警报拉响：**它根本无视了你的检索上下文！** 平时碰巧对，一旦遇到模型权重里不知道的私有新条款就会瞬间胡编乱造。  
- **修法**：这通常不需要改检索器，只需在生成 Prompt 里加硬约束（如 *“仅依据提供的参考文档作答；若文档中未提及，必须明确回答不知道”*）。

---

## 六、深度与广度拓展（Deep & Broad Expansion）

### 6.1 拓展一：2 × 2 检索×生成故障归因矩阵

结合原书“不要只用端到端分数”的教导，我们在工程平台上应自动为每条测试集构建 **Retrieval × Generation 四象限诊断矩阵**：

| | **Generation 忠实且相关（Pass）** | **Generation 失败（幻觉 / 遗漏 / 跑题）** |
| :--- | :--- | :--- |
| **Retrieval 命中（金标在 Top-$k$）** | **健康区间**：端到端正确，可纳入稳定回归线 | **纯生成侧瓶颈**：检查 Lost-in-the-Middle 排序位置、Context 噪声比例或加强 Grounding Prompt |
| **Retrieval 未命中（漏召回）** | **“幸运幻觉”高危区（Parametric Leakage）**！靠死记硬背蒙对，线上必出 Air Canada 式事故 | **纯检索侧瓶颈**：检查 Query 改写、BM25+Dense 混合检索（RRF）、Chunk Size 或 Reranker |

### 6.2 拓展二：2024–2026 RAG 前沿优化与评测框架对照

1. **Hybrid Search + Reciprocal Rank Fusion（RRF，Cormack et al. 2009）**：  
   将 BM25 稀疏排名 $r_{\text{sparse}}(d)$ 与 Dense 向量排名 $r_{\text{dense}}(d)$ 无量纲融合：
   $$\text{RRF}(d) = \frac{1}{k_0 + r_{\text{sparse}}(d)} + \frac{1}{k_0 + r_{\text{dense}}(d)}, \qquad (k_0 = 60)$$
   天然兼顾专有名词/货号精确匹配与自然语言同义改写。
2. **Anthropic Contextual Retrieval**：对原书“Contextual Augmentation”的工业级落地——用廉价小模型为每个 Chunk 生成一段 50–100 Token 的“全局背景定位句”拼接到 Chunk 头部，同时喂给 Embedding 与 BM25 索引，实测能把检索失败率压低 **49%–67%**。
3. **自动评测框架对比（RAGAS / ARES / TruLens）**：
   - **RAGAS**（Es et al. 2024）首推无参考三元组（`Context Precision/Recall` + `Faithfulness` + `Answer Relevance`），快速上手但极依赖 Judge Prompt 自身质量；
   - **ARES**（Saad-Falcon et al. 2024）与本书第 5 章思想高度共鸣——利用少量人工标注验证合成评测器，并借助 **PPI（Prediction-Powered Inference）** 给出带统计置信区间的无偏评估。
4. **Agentic RAG 的额外评测点**：当系统升级为自主多步搜索（模型自己决定何时查、怎么改写 Query、结果不够再换词重搜）时，除了单步检索指标，还必须评测 **Query 改写有效性、无效重复检索次数与工具终止条件**（自然衔接第 8 章 Agent 评测）。

### 6.3 拓展三：完整可运行的 RAG 检索指标与分块网格搜索 Python 引擎

```python
import math
from typing import Dict, List, Sequence, Set, Tuple


def precision_at_k(retrieved: Sequence[str], gold: Set[str], k: int) -> float:
    top_k = retrieved[:k]
    return sum(1 for doc in top_k if doc in gold) / k if k > 0 else 0.0


def recall_at_k(retrieved: Sequence[str], gold: Set[str], k: int) -> float:
    if not gold:
        return 0.0
    top_k = retrieved[:k]
    return sum(1 for doc in top_k if doc in gold) / len(gold)


def reciprocal_rank_at_k(retrieved: Sequence[str], gold: Set[str], k: int) -> float:
    for rank, doc in enumerate(retrieved[:k], start=1):
        if doc in gold:
            return 1.0 / rank
    return 0.0


def ndcg_at_k(retrieved: Sequence[str], graded_rel: Dict[str, float], k: int) -> float:
    def dcg(docs: Sequence[str]) -> float:
        return sum(graded_rel.get(doc, 0.0) / math.log2(idx + 1) for idx, doc in enumerate(docs[:k], start=1))

    actual_dcg = dcg(retrieved)
    # Ideal ordering over all known relevant docs in graded_rel (or candidate pool)
    ideal_docs = sorted(graded_rel.keys(), key=lambda d: graded_rel[d], reverse=True)
    ideal_dcg = dcg(ideal_docs)
    return actual_dcg / ideal_dcg if ideal_dcg > 0 else 0.0


def rrf_fuse(rankings: List[Sequence[str]], k0: int = 60) -> List[str]:
    """Reciprocal Rank Fusion (Cormack et al. 2009) across sparse & dense lists."""
    scores: Dict[str, float] = {}
    for rank_list in rankings:
        for rank, doc_id in enumerate(rank_list, start=1):
            scores[doc_id] = scores.get(doc_id, 0.0) + 1.0 / (k0 + rank)
    return [doc_id for doc_id, _ in sorted(scores.items(), key=lambda x: x[1], reverse=True)]


def chunk_text_words(text: str, chunk_size: int, overlap: int) -> List[str]:
    words = text.split()
    if overlap >= chunk_size:
        raise ValueError("overlap must be smaller than chunk_size")
    step = chunk_size - overlap
    return [" ".join(words[i : i + chunk_size]) for i in range(0, len(words), step)]


def evaluate_retrieval_suite(
    eval_cases: List[Dict[str, object]],
    k: int = 5,
) -> Dict[str, float]:
    n = len(eval_cases)
    p_sum = r_sum = mrr_sum = ndcg_sum = hit_sum = 0.0
    for case in eval_cases:
        ret: Sequence[str] = case["retrieved"]  # type: ignore[assignment]
        rel: Dict[str, float] = case["graded_rel"]  # type: ignore[assignment]
        binary_gold = {doc for doc, score in rel.items() if score >= 2.0}
        p_sum += precision_at_k(ret, binary_gold, k)
        r_sum += recall_at_k(ret, binary_gold, k)
        rr = reciprocal_rank_at_k(ret, binary_gold, k)
        mrr_sum += rr
        hit_sum += 1.0 if rr > 0 else 0.0
        ndcg_sum += ndcg_at_k(ret, rel, k)
    return {
        f"HitRate@{k}": round(hit_sum / n, 4),
        f"Precision@{k}": round(p_sum / n, 4),
        f"Recall@{k}": round(r_sum / n, 4),
        f"MRR@{k}": round(mrr_sum / n, 4),
        f"NDCG@{k}": round(ndcg_sum / n, 4),
    }


if __name__ == "__main__":
    bm25_top = ["doc_b", "doc_a", "doc_d", "doc_e", "doc_c"]
    dense_top = ["doc_a", "doc_c", "doc_b", "doc_f", "doc_g"]
    fused = rrf_fuse([bm25_top, dense_top])
    print("RRF Fused Ranking:", fused)

    suite = [
        {"retrieved": fused, "graded_rel": {"doc_a": 3.0, "doc_c": 2.0, "doc_b": 1.0}},
        {"retrieved": bm25_top, "graded_rel": {"doc_a": 3.0, "doc_c": 2.0, "doc_b": 1.0}},
    ]
    print("Retrieval Suite @5:", evaluate_retrieval_suite(suite, k=5))
    chunks = chunk_text_words(" ".join([f"w{i}" for i in range(12)]), chunk_size=5, overlap=2)
    print("Overlapping chunks:", chunks)
```

---

## 七、常见陷阱与工程落地自检清单

### 7.1 原书 Ch 7 列举的六大 RAG 评测陷阱

1. **只盯端到端准确率**：不把 Retrieval 与 Generation 拆开，检索漏了却拼命调生成 Prompt。
2. **过度拟合简单的合成 QA**：合成题直接复制粘贴原文词汇，检索看起来 99% 完美，真实用户换个说法全挂。**务必用干扰项诱导生成困难样本，并掺入 20–30 条真实日志查询交叉校验。**
3. **选错排序指标**：需要多块综合推理的任务只看 `MRR`，或者忽略“只捞低分相关性文档却排得好”导致的 `NDCG` 虚高。
4. **无视 Chunking 超参数**：直接套用框架默认 `chunk_size=1000` 不做网格实验。
5. **只看答案流畅度不检 Grounding**：看似答对了，其实是靠预训练记忆猜出来的（一旦用 Context Swapping 测试立即原形毕露）。
6. **不区分“找对但答错”与“找错却答对”**：缺少四象限交叉诊断表，优化方向完全凭感觉。

### 7.2 RAG 评测上线检查清单

- [ ] 我是否独立构建了**检索评测集**，且合成样本中加入了高相似干扰块（Hard Negatives）与真实用户日志校验？
- [ ] 初排 Stage 1 是否已监控 `Recall@K`，重排 Stage 2 是否已监控 `NDCG@k` 与 `MRR@k`？
- [ ] 我是否针对自有文档结构跑过 `Chunk Size × Overlap` 网格实验或上下文增强（Contextual Augmentation）对比？
- [ ] 生成端是否分别度量了 **Faithfulness**（幻觉 / 遗漏 / 误读）与 **Relevance**，并用 **Context Swapping** 验证过模型确实依赖了检索上下文？
