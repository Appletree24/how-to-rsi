# 基石篇：三大鸿沟、评测生命周期与 Agent 评测设定（Ch 1–2）

> **对应原书**：Part I · Foundations（Chapter 1 *Introduction* & Chapter 2 *LLMs and Evaluation Basics*）  
> **核心命题**：大模型应用开发失败的本质，往往不是“模型不够强”，而是开发团队没能跨越**理解（Comprehension）、规范（Specification）与泛化（Generalization）**这三大鸿沟。评测不是上线前的一次性考试，而是用 **Analyze → Measure → Improve** 闭环持续弥合三大鸿沟的工程操作系统。

---

## 一、为什么没有系统的评测，AI 应用必然翻车？

### 1.1 Air Canada 客服机器人判例：幻觉的法律与商业代价

2022 年末，一位名叫 Jake Moffatt 的乘客因祖母去世在加拿大航空（Air Canada）官网订票，向网站客服聊天机器人询问是否可以申请“丧葬优惠票价（Bereavement Fare）”。聊天机器人给出了看似笃定且贴心的回答：*“可以先按常规价格购票，并在航班起飞后 90 天内追溯申请丧葬折扣退款。”*

然而，Air Canada 的真实政策是**丧葬优惠必须在乘机前申请，起飞后不予追溯**。当 Moffatt 事后申请退款遭拒并诉诸不列颠哥伦比亚民事审裁处（*Moffatt v. Air Canada*, 2024 BCCRT 149）时，Air Canada 甚至辩称“聊天机器人是一个独立的法律实体，公司不对其言论负责”。审裁处直接驳回了这一荒谬辩护，裁定航空公司必须对机器人的虚假承诺承担全部赔偿责任，Air Canada 随后不得不下线该机器人。

这起标志性判例揭示了传统软件测试与 LLM 应用评测的根本断层：
- **无确定性契约（No Formal Spec）**：传统软件的输入输出由确定性代码逻辑约束；而 LLM 面对同一输入在默认采样参数下可能产出不同结果，且没有形式化的“逻辑正确性规范”。
- **“听起来极其专业地胡说八道”**：输出可能语法流畅、态度诚恳、引用了看似存在的“90 天规则”，却在核心业务事实上完全违背公司条款；或者事实完全正确，但语气与场景格格不入（"the vibes are off"）。
- **单点试跑的幸存者偏差**：开发人员本地测了几个正常 Query 一切正常，却没有针对高频高风险政策问答做系统化的边界测试与拦截。

### 1.2 评测（Evaluation）、监控（Monitoring）与护栏（Guardrails）的四重集成角色

原书第 1 章明确区分了评测在工程生命周期中扮演的四类角色，避免团队把“离线评测”与“线上风控”混为一谈：

| 集成形态 | 触发时机与延迟要求 | 核心职责 | 典型工程动作 |
| :--- | :--- | :--- | :--- |
| **Prelaunch Eval（上线前评测）** | 发版前 / CI 门禁（离线，可容忍分钟级） | 在用户接触之前发现系统性缺陷与版本回退 | 在黄金集与合成边界集上跑自动化检查与统计置信区间评估 |
| **Monitoring（线上监控）** | 生产流量旁路异步执行（近实时 / 离线） | 捕获线下未覆盖的真实长尾输入、分布漂移（Data Drift）与性能退化 | 对生产 Trace 抽样运行自动打分器，追踪各失败模式发生率趋势 |
| **Guardrails（同步护栏）** | 请求关键路径内嵌（同步，需极低延迟毫秒–百毫秒级） | 在错误输出到达用户前拦截、重试或触发兜底降级 | 正则/JSON Schema 校验、PII 脱敏、政策合规快速分类器、拒答回退 |
| **Improvement & Migration（反馈改进与模型迁移）** | 迭代研发期 / 模型换代期 | 将失败案例转化为改进资产，或评估新模型替换旧模型的净收益 | 提炼 Few-shot 示例、沉淀微调数据集、驱动架构重构、跨版本回归对比 |

---

## 二、LLM 全生命周期中的评测演进：为什么应用层必须自建评测

评价标准高度取决于模型所处的生命周期阶段，没有任何单一的评测框架能够通吃所有阶段：

| 生命周期阶段 | 负责主体 | 核心训练/构建目标 | 评测范式与核心指标 | 应用团队的误区 |
| :--- | :--- | :--- | :--- | :--- |
| **1. Pretraining（预训练）** | 基础模型实验室 | 面向海量语料的 Next-Token Prediction | **内在评测（Intrinsic）**：验证集 Perplexity（困惑度）、Scaling Law 损失曲线 | 困惑度低只说明吸收了语言统计规律，完全不代表能完成具体业务任务 |
| **2. Post-training（后训练）** | 基础模型厂商 / 算法团队 | SFT（格式与指令对齐）、RLHF / DPO（人类偏好对齐）、过程奖励与 **RLVR**（DeepSeek-R1 等长思维链可验证强化学习） | **通用基准测试**：代码、数学、推理、安全与偏见公开榜单（MMLU、GPQA、SWE-bench） | 迷信榜单第一的模型在自己私有业务上也第一；忽略不同后训练范式会带来截然不同的错误倾向（如推理模型过度思考） |
| **3. Application（应用层）** | **业务开发团队与 PM（本书焦点）** | 将已对齐模型嵌入具体工作流（合同审查、医疗摘要、CRM 助手、客服） | **应用中心评测（Application-Centric Eval）**：贴合真实业务分布、定义专属失败模式与可操作指标 | 合同审查与客服合规在公开榜上没有代表性，**定义什么是成功、构建度量与监控的责任只能由应用团队自己承担** |

---

## 三、核心心智模型：LLM 应用开发的“三大鸿沟（Three Gulfs）”

借鉴人机交互大师 Donald Norman（1988）的“执行鸿沟与评估鸿沟”理论，Shankar 等人（2025）在原书第 1 章提出了贯穿全书的诊断核心——**Three Gulfs Model（三大鸿沟模型）**。

```mermaid
flowchart LR
  D["开发者 / 领域专家<br/>(Developer & Intent)"]
  Data["真实生产数据分布<br/>(Real-World Inputs & Outputs)"]
  Agent["LLM Agent 系统<br/>(Prompt + Retrieval + Tools + Loop)"]

  D <-->|"1. 理解鸿沟 (Gulf of Comprehension)<br/>你真的知道真实输入长什么样、系统怎么错的吗？"| Data
  D <-->|"2. 规范鸿沟 (Gulf of Specification)<br/>你以为你写清楚了，但 Prompt/逻辑留了大量歧义"| Agent
  Data <-->|"3. 泛化鸿沟 (Gulf of Generalization)<br/>指令已经非常清晰，但模型在长尾数据上仍会随机翻车"| Agent
```

以书中的**邮件摘要助手**（提取发件人、总结核心诉求、分类邮件）为例，三大鸿沟各自呈现截然不同的故障机制：

### 3.1 理解鸿沟（Gulf of Comprehension：开发者 ↔ 数据）

开发初期，工程师往往只看过几封格式整洁的示例邮件，便对着“想象中的任务”写 Prompt。而真实生产数据充斥着**多层转发引用链（Quoted Threads）、多语言签名档、从 PDF 粘贴的乱码排版**。

不仅输入端存在理解鸿沟，**输出端同样存在**：你无法靠肉眼读完上万条生产响应，但只看几条“看起来不错”的示例又会让你忽略隐蔽的系统性缺陷（例如：正文中出现多名人物时偶尔抓错发件人、长邮件漏掉末尾诉求、把免责声明当成待办事项）。  
**跨越策略**：建立系统化的 Trace 检查与特征刻画机制，用样本分析与聚类在规模化数据上摸清“输入真实分布”和“系统真实行为”。

### 3.2 规范鸿沟（Gulf of Specification：开发者 ↔ LLM Agent）

即便看清了数据，开发者大脑中的“隐含意图”与写进 Prompt/代码中的“自然语言指令”之间依然存在巨大的信息损耗。

看这句看似具体的指令：
> *"Extract the sender's name and summarize the key requests in this email."*

它至少遗漏了四个关键设计决策：
1. 摘要应该是整段文字还是项目符号列表（Bullet Points）？
2. 发件人只需显示名（Display Name）、完整邮箱地址，还是两者都要？
3. 隐含诉求（如暗含的时间紧迫性）要不要提取，还是只提显式请求？
4. 摘要需要多精炼（限制 3 条还是不限）？

LLM 不会替你做正确的产品决策——**凡是你没显式规定的地方，模型就会去“猜”**，且不同样本、不同批次猜得还不一样。规范鸿沟正是导致“同一份 Prompt 两次输出格式和详略完全不一致”的头号元凶。

### 3.3 泛化鸿沟（Gulf of Generalization：数据 ↔ LLM Agent）

假设你已经彻底摸清了数据分布，也把 Prompt 规范写得滴水不漏（例如明确写明：*“必须从邮件 Header 的 `From` 字段提取发件人姓名，严禁从正文提取”*）。在 95% 的邮件上它都能精准执行，但偶尔当正文里提到某位知名公众人物时，模型受预训练先验或注意力竞争影响，依然把正文里的人名当成了发件人。

这就是**泛化鸿沟**：无论模型多先进，只要面临无限开放的真实世界输入，模型就会在“清楚写明的规则”上出现随机性违背。**泛化鸿沟无法通过“再看一眼 Prompt”彻底消灭，必须依赖自动化评测去精确量化其发生率，再决定用 Few-shot、工程改写还是微调去压低。**

### 3.4 跨领域应用与风险 stakes 评估

原书给出了不同业务场景下的 Three Gulfs 映射以及一个极关键的产品洞察——**用户能替你分担多少鸿沟？**

| 场景 | 理解鸿沟典型表现 | 规范鸿沟典型表现 | 泛化鸿沟典型表现 | 用户分担鸿沟的能力（User Agency） |
| :--- | :--- | :--- | :--- | :--- |
| **客服聊天机器人** | 多语种、拼写错误、多意图混杂的客户提问 | 何时该道歉、何时该直接转人工缺乏硬边界 | 账单问题很准，但冷门产品条款频繁编造 | **极低**：用户无从核实政策真伪，必须依靠系统强护栏与严格评测 |
| **编程助手（Coding）** | 开发者描述模糊、缺上下文、引用未建文档的内部 API | 错误处理范式、代码风格与输出 diff 格式未定义 | Python 写得极好，但冷门语言或多文件重构频繁崩坏 | **较高**：程序员能读懂代码、自己补需求并跑单元测试验证结果 |
| **AI 私人穿搭顾问** | 用户不知如何描述身形、预算与场合约束 | 未规定气候与正式程度校验流程 | 冬季日常穿搭很好，一到冬季婚礼就彻底跑偏 | **低**：用户既不懂如何写好 Spec，也很难在消费前察觉隐蔽的泛化失误 |

> **团队协作词典的价值**：Three Gulfs 为工程师与 PM 提供了一套精确的排障词汇。遇到 Bad Case 时，不再笼统抱怨“模型太蠢”，而是直接定性：**“这是 Specification Failure（Prompt 没写清，改指令即可）”**还是**“Generalization Failure（写清了依然错，必须上自动化 Eval 测频次并考虑架构/样本干预）”**。

---

## 四、用 Analyze–Measure–Improve 生命周期跨越三大鸿沟

为将 Three Gulfs 转化为可执行的工程闭环，原书提出 **Analyze → Measure → Improve** 三阶段迭代生命周期：

```mermaid
flowchart TB
  A["1. Analyze（分析阶段）<br/>直面 Gulf of Comprehension<br/>• 收集代表性 Trace<br/>• Open Coding 自由记录首因失败<br/>• Axial Coding 聚类为互斥 Failure Modes<br/>• 区分规范缺口 vs 泛化失稳"]
  B["2. Measure（度量阶段）<br/>量化 Gulf of Generalization<br/>• 针对高优先级 Failure Mode 构建检查器<br/>• 确定性代码规则 + 校准后的 LLM-as-Judge<br/>• 计算经 TPR/TNR 校正的真实失败率与 95% CI"]
  C["3. Improve（改进阶段）<br/>消除 Specification & Generalization 故障<br/>• 规范类错误 → 改写 Prompt / 状态机约束<br/>• 泛化类错误 → Few-shot / 改用确定性工具 / RAG 优化 / 微调与级联"]

  A -->|"输出：结构化 Failure Taxonomy + 初始频次"| B
  B -->|"输出：各指标量化基线 + 95% 置信区间"| C
  C -->|"新版本发布 / 新流量进入，暴露长尾分布"| A
```

1. **Analyze（分析）**：先看真实输入输出和完整 Trace，不急着定指标。在这个阶段，你往往会同时发现理解盲区、规范漏洞和泛化失误。明显属于“Prompt 没交代清楚”的规范问题，直接修正即可，无需大费周章先写复杂裁判；真正需要规模化度量的是“写了规则依然反复出错”的泛化问题。
2. **Measure（度量）**：告别“我觉得改好了”或“我看那 5 个 case 都过了”的错觉，用代码断言或校准过的 LLM-as-Judge 对成百上千条 Trace 打标，把“把签名档写进摘要”的故障率精确量化到 `8% ± 1.5%`，判断它是偶发毛刺还是阻断上线的系统性故障。
3. **Improve（改进）**：依据归因结果精准施治。例如原书中，“漏掉核心请求”若是因为未要求条数和粒度，只需修改 Prompt 补充 `three concise bullet points`；而“依然抓取正文名人姓名替代发件人”则是典型的泛化失败，最优雅的治本之策甚至不是反复调 Prompt，而是**把发件人提取改为直接解析邮件元数据 Header（工程架构降维打击）**。

---

## 五、Ch 2 解构：LLM Agent 的五大基石组件与 Prompt 工程模板

在能评价系统之前，必须先把待测对象（System Under Test）的边界和内部构造拆解清楚。原书第 2 章以“企业内部邮件摘要助手”为主线，由简入繁梳理了 Agent 的五层演进形态。

### 5.1 Agent 的自主性谱系（Spectrum of Agency）与五大组件

原书对 **Agent** 采用广义定义：**只要包含由 LLM 驱动的决策、工具调用或输出生成模块，从单次调用到多步自治循环，统称为 Agent**。随着组件累加，系统能力增强，但**行为空间呈指数级膨胀，评测难度也同步跃升**：

1. **Single LLM Call（单次调用）**：`System + User` 一次性输入输出，无记忆、无检索、无循环。哪怕在此最简形态下，只要 `temperature > 0` 就存在非确定性，评测必须固定 `temperature=0` 或做多次采样估计置信区间。
2. **Conversations（多轮对话）**：将历史 `user / assistant` 消息交替追加至 `messages` 列表。主要排障点在于角色交替错位（Mismatched Roles）、上下文窗口截断策略以及跨轮次一致性。
3. **Retrieval（检索增强 / RAG）**：当知识不在当前输入中时（如关联历史工单），通过 **关键词检索（BM25，Robertson & Zaragoza 2009）** 或 **向量语义检索（Embedding + Cosine Similarity）** 拉取上下文注入 Prompt。评测维度立刻分裂为“检索是否召回对”与“模型是否用对”。
4. **Tools（工具调用与 MCP）**：把精确计算、数据库查询、格式标准化（如通过 `phonenumbers` 库将电话转为 E.164 标准格式）交给确定性软件函数。现代 API 通过 `assistant` 产出 `tool_calls`、执行端以 `role: "tool"` 回传 `tool_call_id` 闭环。
   - **MCP（Model Context Protocol）带来的新评测挑战**：工具目录不再是写死的 JSON Schema，外部 MCP Server 随时可能增删改接口签名；当 Server 暴露 50 个工具而 Agent 仅被授权使用其中 3 个时，必须显式评测**权限边界（Permission Scoping）与 Schema 漂移鲁棒性**。
5. **Agent Loops（自治循环）**：模型在循环中持续经历 **推理 → 决定行动（检索/调工具/回答）→ 观察结果 → 下一步决策**（即 **ReAct** 范式，Yao et al. 2023）。
   - **关键工程纪律**：Agent Loop 理论上可能死循环，生产与评测代码**必须强制设置最大步数上限（如 `for step in range(10):`）与超时熔断**；同时必须在 Prompt 中显式规定**模糊意图处理策略**：究竟是 `(a)` 保守型——*“遇歧义先反问澄清”*，还是 `(b)` 自主型——*“推断最可能意图并继续执行”*，否则根本无法判断其行为是对是错。

### 5.2 结构化 Prompt 模板的七大要素

为了避免把补充规则胡乱塞成一坨难以维护的“Prompt 泥球”，原书给出了标准化的七要素模板架构，使每一次基于错误分析的修改都能精准落位：

```markdown
### Role（角色锚定）
定义模型身份与领域视角（如：内部支持团队邮件分析助手）。

### Objective（目标声明）
一句话明确核心任务与成功的终态标准。

### Instructions（正负面硬性约束）
列出明确的可执行条目（Do's and Don'ts）：如“最多 3 条要点”、“严禁包含历史引用邮件与签名档”、“保持克制专业的语调”。

### Context（运行时上下文）
通过显式占位符（如 `{{EMAIL_TEXT}}`）注入检索结果、原始文档或对话状态。

### Reasoning（推理策略——注意模型代际差异！）
对传统指令模型可要求“分步思考”；但对原生推理模型（如 OpenAI o-series、DeepSeek-R1），外部强加 `"think step by step"` 反而会干扰其内部原生 CoT 过程并损伤表现。

### Output format（下游可消费契约）
明确定义 Markdown 列表、YAML 或严格 JSON Schema。

### Examples & Delimiters（示例与分隔符）
用 `###`、XML 标签或代码围栏严格隔离“指令区 / 数据区 / 示例区”，附带 1–2 个精炼的 Input-Output 对锚定格式与颗粒度。
```

> **版本可追溯铁律**：Prompt 模板必须作为独立配置或文件纳入 Git 版本控制，并对每次修改打 Tag 或计算 Hash。**每条生产与评测 Trace 都必须同时记录 `input`、`model_version` 与 `prompt_version`**——否则分数波动时，你永远分不清是 Prompt 改坏了、模型悄悄升级了，还是线上数据漂移了。

### 5.3 评测设定二分法：绝对评测 vs 对比评测

所有五花八门的评测方法，在决策层面都可以归结为两个问题：

| 评测范式 | 核心回答的问题 | 子分类与适用条件 | 原书战略定位与注意事项 |
| :--- | :--- | :--- | :--- |
| **Absolute Evaluation（绝对评测）** | **“这套系统现在够格上线吗？”** | **1. Reference-based（有参考答案）**：对比人工编写的金标（Exact Match / 语义相似度）。仅适合**单一标准答案**（如字段抽取、分类）；面对摘要等“一题多解”任务会误杀同样优秀的等价表达。<br>**2. Reference-free（无参考答案）**：不依赖标准输出，而是依据**显式质量维度清单**（是否包含 `Sender:`、是否无幻觉、是否不超过 3 条），用规则或 Judge 逐项检验。 | **本书前期绝对主力**：初创团队往往没有现成金标，Reference-free 配合 Ch 3 错误分析过程中顺手标出的 **50–100 条黄金集**，即可形成强有力的验证底座。但当 Agent 进入长程多步复杂工作流时，可确定性验证的 Reference-based 基准（如 SWE-bench / LiveCodeBench）价值会重新上升。 |
| **Comparative Evaluation（对比评测）** | **“方案 A 和方案 B 谁更好？”** | **1. Pairwise Comparison（成对比较）**：同一输入由 A/B 各跑一次，裁判选优。<br>**2. Ranking / Leaderboard（多路排序）**：3 个以上候选系统同台排序聚合（如 LMArena）。 | **不要过早沉迷对比评测**：多数团队的第一瓶颈不是在 85 分和 87 分之间二选一，而是**单系统本身在大量基本场景下根本跑不通**。只有在基线已稳定可用后，才用 Pairwise 快速筛选 Prompt/检索方案，并在上线前交由统计显著的线上 A/B 测试裁决。 |

---

## 六、深度与广度拓展（Deep & Broad Expansion）

在原书 Part I 的基础上，结合 2025–2026 一线工程实践，我们将该框架进一步向以下三个维度深化：

### 6.1 拓展一：Spec Engineering（规范工程）与“评测即 Executable PRD”

原书提出的“规范鸿沟”揭示了一个范式转移：**在 AI 原生产品中，静态的自然语言 PRD 已经无法承担需求契约的角色，取而代之的是“可执行的评测集（Evals as Executable PRDs）”**（参见 [Agent 评测范式与决策体系](#/eval/agent-eval-paradigm)）。

将自然语言需求下沉为 **Spec Engineering** 时，建议强制拆解为三层契约：
1. **Behavioral Spec（行为规范）**：面对模糊、冲突或越界输入时，Agent 应选择澄清、执行还是拒答（如 Ch 2 中的 `(a)/(b)` 分支显式声明）；
2. **Contract / Schema Spec（结构与工具契约）**：入参校验、工具调用前置条件（Pre-conditions）与不可逆写操作的确认协议（HITL）；
3. **Quality Rubric Spec（质量细则契约）**：每项失败模式的精确 Pass/Fail 边界与至少 2 个正反边界样本（参见 [Rubric 编写规范与平台契约](#/rubric-rl/rubric-authoring-and-scoring-spec)）。

### 6.2 拓展二：为什么公开基准（MMLU / GPQA）会系统性误导应用选型？

原书序言警告不要仅凭公开榜选模型，我们可以从评测工程机理上给出三个根本原因：
- **数据污染（Contamination）与过拟合**：静态公开题库广泛混入预训练或后训练语料中，榜单高分可能仅反映记忆而非真实泛化；
- **任务分布失配（Domain & Format Shift）**：公开多选题测的是封闭知识，而企业应用往往面对脏乱格式、私有内部术语、多表联查与严格业务规则；
- **系统脚手架耦合（Harness Confounding）**：同一个模型在不同系统提示词、工具报错文案与上下文压缩策略（Harness）下得分可相差 10–20 个百分点，公开榜分数无法隔离模型能力与脚手架红利（详见 [Harness 解耦实验与 EvalOps](#/eval/online-eval-harness-and-evalops)）。

### 6.3 拓展三：最小可观测 Trace Schema 与 EDD（Eval-Driven Development）启动模板

原书建议“从第一天起记录完整 Trace 与版本标签”。下面是一个可直接嵌入任意 Python Agent 的轻量级结构化 Trace 记录器与初始基准框架，确保你在 Day 1 就跨越“无日志可看”的理解鸿沟：

```python
import hashlib
import json
import time
import uuid
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional


def hash_text(text: str) -> str:
    """Generate short deterministic version hash for prompt templates or tool schemas."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


@dataclass
class SpanRecord:
    span_id: str
    kind: str  # "llm" | "retrieval" | "tool" | "guardrail"
    name: str
    input_payload: Any
    output_payload: Any
    latency_ms: float
    error: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class TraceRecord:
    trace_id: str
    query: str
    model_version: str
    prompt_version: str
    tool_schema_version: str
    spans: List[SpanRecord] = field(default_factory=list)
    final_output: Optional[str] = None
    total_latency_ms: float = 0.0
    temperature: float = 0.0
    tags: Dict[str, Any] = field(default_factory=dict)


class TraceLogger:
    """Minimal JSONL trace logger binding query, model, prompt, and tool versions."""

    def __init__(self, model_version: str, prompt_template: str, tool_specs: Any):
        self.model_version = model_version
        self.prompt_version = hash_text(prompt_template)
        self.tool_schema_version = hash_text(json.dumps(tool_specs, sort_keys=True))

    def start_trace(self, query: str, temperature: float = 0.0, **tags: Any) -> TraceRecord:
        return TraceRecord(
            trace_id=f"tr-{uuid.uuid4().hex[:10]}",
            query=query,
            model_version=self.model_version,
            prompt_version=self.prompt_version,
            tool_schema_version=self.tool_schema_version,
            temperature=temperature,
            tags=tags,
        )

    def add_span(
        self,
        trace: TraceRecord,
        kind: str,
        name: str,
        input_payload: Any,
        output_payload: Any,
        t_start: float,
        error: Optional[str] = None,
        **metadata: Any,
    ) -> None:
        latency_ms = round((time.perf_counter() - t_start) * 1000, 2)
        trace.spans.append(
            SpanRecord(
                span_id=f"sp-{len(trace.spans) + 1:02d}",
                kind=kind,
                name=name,
                input_payload=input_payload,
                output_payload=output_payload,
                latency_ms=latency_ms,
                error=error,
                metadata=metadata,
            )
        )
        trace.total_latency_ms = round(sum(s.latency_ms for s in trace.spans), 2)

    @staticmethod
    def to_jsonl(trace: TraceRecord) -> str:
        return json.dumps(asdict(trace), ensure_ascii=False)


if __name__ == "__main__":
    prompt_tpl = "### Role\nSupport summarizer\n### Instructions\nMax 3 bullets."
    tools_cfg = [{"name": "normalize_phone", "params": ["number"]}]
    logger = TraceLogger("gpt-4o-2024-08-06", prompt_tpl, tools_cfg)

    tr = logger.start_trace("Reset password and call (415) 555-9021", temperature=0.0, env="dev")
    t0 = time.perf_counter()
    logger.add_span(tr, "tool", "normalize_phone", {"number": "(415) 555-9021"}, "+14155559021", t0)
    tr.final_output = "- Sender: Unknown\n- Requests:\n  - Reset password\n- Phone: +14155559021"
    print(logger.to_jsonl(tr))
```

---

## 七、常见陷阱与工程落地自检清单

### 7.1 本阶段最易踩的五大反模式

1. **只测快乐路径（Happy Path）**：在自己手写的 5 个干净示例上调通就宣布上线，完全没有触碰转发嵌套、多语种、缺失字段与歧义请求（跌入理解鸿沟）。
2. **用通用推理提示词“反伤”推理模型**：在 `o1/o3`、`DeepSeek-R1` 或带原生思考开关的模型上硬塞旧版 `"Think step by step"`，导致推理冗余甚至准确率倒退。
3. **模糊的自主性边界**：既没告诉 Agent 遇到歧义时该反问还是自动推断，又指望评测器判定它的行为“合理”。
4. **滥用单参考答案（Reference-based）评测开放文本**：用单一参考摘要的 ROUGE/BLEU 或语义余弦相似度卡掉同样正确但措辞不同的高质量回复。
5. **不记录版本指纹**：修改 Prompt 或升级模型后直接覆盖配置，发生性能倒退时无法复现历史 Trace。

### 7.2 Day-1 落地自检清单

- [ ] 我是否已经明确区分了哪些需求需要**离线 CI 评测**，哪些需要**同步低延迟 Guardrail**，哪些需要**线上异步监控**？
- [ ] 我的 Agent Prompt 是否已按 **7 要素结构化模板**拆分，并纳入 Git 版本与 Hash 追踪？
- [ ] 我是否已显式定义了 Agent 遇到**信息模糊或工具报错**时的标准行为契约（澄清 vs 自主推断 vs 报错终止）？
- [ ] 我的 Agent 循环是否强制设置了 `max_steps` 与超时上限，且每条 Trace 都完整记录了所有中间 `Span`？
- [ ] 我是否准备好了进入下一阶段（[02 · 错误分析篇](#/evals-book/error-analysis-open-axial-coding)）的 50–100 条真实或高多样性合成输入？
