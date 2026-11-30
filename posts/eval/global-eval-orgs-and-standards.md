# 全球 AI 评测机构全景与五维评判标尺（2026）

> **核心结论**：当公开题库普遍饱和与被污染、而智能体长程任务能力正以数月一倍的速度跃迁时，“谁来测、怎么测、测得是否可信”已从技术细节演变为行业基础设施。本篇紧接 [09 · 业界评测体系对照与前沿 Benchmark 图谱](#/eval/industry-landscape-and-benchmarks)，先用**五个可判定维度**建立评测机构的工程评估标尺，再系统横评 **全球 15 家**（美国 9、英国 2、中国 4）真实活跃的代表机构及值得关注的公共/开源基建生态。（信息截至 2026-10-12 公开多源核实；已被收购失去独立性或已停更项目仅作参照说明，不计入 15 家主表。）

---

## 一、判断标准：什么样的 AI 评测机构算做得好

2025–2026 年，欧美监管与企业大额采购均要求“可被第三方信任”的评测结论。衡量一家评测机构的专业水位，必须抛弃“全面、专业、领先”等空话，从以下**五个可判定维度**落到具体可观察指标：

### 1.1 Benchmark 设计能力

**考察目标**：能否构造一组有代表性、有区分度、有可靠 Ground Truth 的任务集合，横切模型在真实能力维度上的差异，而非只看单一总分。

- **数据集科学、多指标**：不止报 `accuracy`，同时报校准度、鲁棒性、公平性、偏见、毒性、效率等并显式暴露 Trade-off（如 HELM 的“多场景 × 多指标”矩阵）。
- **覆盖度与难度梯度**：从知识问答、推理、多模态一直覆盖到长程智能体任务，并用可量化口径分级难度（如 METR 以“人类完成需 $X$ 分钟、模型有 `50%` 概率独立做完”的时间跨度分级）。
- **抗污染 / 防泄漏**：采用动态题库、定期换题、私密 Holdout；主动剔除已被 SOTA 刷满的数据集，明文禁止识别 Benchmark 特征后针对性刷榜。
- **Ground Truth 质量**：领域专家多人交叉标注并报告标注一致性（IAA / Cohen's kappa）；医疗、法律等高风险场景强制双盲评审。
- **报告置信区间与显著性**：给出样本量、方差与置信区间而非单点分数；先进机构已引入 Bayesian 模型量化“评测器本身的可靠性”。
- **场景持续更新**：随能力迭代补充新题，一旦题目饱和即退役。

> **常见陷阱**：把“在公开榜单分数高”等同于“能力强”——高分可能只是训练语料见过答案（Contamination），或对静态题库过拟合，与真实生产能力无关。

### 1.2 评测环境构建能力

**考察目标**：能否让模型在**受控、仿真、可重复**的环境里执行真实任务（代码执行、工具调用、浏览器操作、网络攻防），而非仅在静态问答里打分。

- **沙箱隔离**：代码执行、网络、文件系统全量隔离，防止被测模型越权污染评测设施或外泄数据（如被多家机构采纳的 `Inspect Sandboxing Toolkit`）。
- **真实仿真与“反觉察”设计**：环境贴近真实生产部署，同时降低模型意识到“正在被测（Evaluation Awareness）”而切换测试模式的风险。
- **智能体工具调用环境**：提供真实或高保真的 API、Shell、浏览器、数据库与企业工具链，支撑“修 Bug 并提交 PR”这类多步长程任务。
- **可复现的硬件与推理环境**：锁定模型版本、温度、上下文长度、硬件与推理框架；系统类基准要求白盒软件披露，结果可被第三方独立重跑。
- **判分器可靠性**：使用 `LLM-as-a-Judge` 时必须做一致性校验、人工抽检与人类标注对照，绝不把 Judge 分数直接等同于 Ground Truth。
- **攻防 / 长程任务靶场**：在含漏洞的模拟网络中跑长程多步攻击，而非孤立 CTF 小题。

> **常见陷阱**：在“玩具环境”里跑分漂亮，一接企业真实系统就崩溃——环境过度简化导致结论无法外推至生产。

### 1.3 RL 与后训练能力

**考察目标**：评测方能否**反向参与模型进化**——产出可用于后训练的高质量信号（可验证奖励、偏好数据、Bad Case），而不只是出成绩单。

- **RLVR 可验证奖励生产**：能为数学、代码、形式化验证、SQL、工具调用生成可程序化验证的 Reward（编译/单测/断言通过），而非只靠 LLM Judge 给软标签。
- **RLHF / 偏好数据管线**：具备与被评领域（医疗、法律、金融）背景匹配的专家标注团队，持续产出 Pairwise / Ranking 偏好数据。
- **对齐与“暗中做坏事”评测**：测模型在无监督条件下是否会出现破坏、欺骗等不安全行为（如 `research sabotage / scheming` 评测）。
- **后训练数据闭环**：评测暴露的 Bad Case 沉淀为新训练与评测样本，形成“评测 → 反馈 → 再训练 → 再评测”的数据飞轮。
- **奖励黑客防护**：设计与主任务正交的 Held-out 验证集，分辨模型是“真学会能力”还是“钻判分器空子”。
- **人对齐与价值维度**：覆盖偏见、有毒生成、隐私泄漏、拒答合理性，并配备可复现的红队流程。

> **常见陷阱**：把“打分准”等同于“能帮模型变强”——评测只需要测量，而后训练数据生产需要深刻理解 Reward Design 与数据飞轮，这也是多数纯评测机构的短板。

### 1.4 第三方可信度

**考察目标**：评测结论是否**独立、透明、可被监管与采购方采信**，避免“既当运动员又当裁判员”。

- **结构独立**：股权、客户与收入结构不被单一模型厂商控制（非营利组织、政府研究所、股权分散的独立公司在结构上更可信）。
- **利益冲突披露**：公开资助方、受测客户与付费关系；接受实验室委托做预发布评测须明示。
- **资质与认证**：方法学对齐 `NIST AI RMF`、`ISO/IEC 42001`，或被 UK AISI、美国 CAISI、欧盟 AI Office 等列为合作评测方。
- **透明与可复现**：公开数据集、Prompt、判分代码与原始输出，经同行评审与第三方审计，严禁只报 Cherry-picked 数字。
- **监管与行业采信**：结论被政府报告、采购招标、合规申报直接引用（例如 METR 的时间跨度已被当作前沿能力增速基线）。
- **结论独立发布**：预发布合作评测的结论须由评测方独立发布，不由被测厂商审稿。

> **常见陷阱**：披着“第三方”外衣、实则由某家模型厂商深度资助或控股的背书式评测。

### 1.5 工程与交付能力

**考察目标**：能否把评测做成**规模化、SLA 化、可审计**的企业基础设施，而非一次性 PDF 报告。

- **规模化并发执行**：并发运行“模型版本 × 任务套件 × 样本”矩阵，无缝嵌入 CI/CD 发布前自动卡点。
- **标注与专家网络质控**：具备标准 SOP、IAA 指标、分层专家库（通用 / 行业 / 顶级红队）与定期校准。
- **API 与平台化**：开放 REST/SDK、Web 控制台与私有化部署，支持上传自有数据集、自定义判分器与内网模型接入。
- **交付速度与企业 SLA**：新模型发布数天内出报告，可在预发布窗口期签字放行；支持 NDA、数据不出域与明确事故 SLA。
- **完整可审计**：每次评测的 Prompt、模型版本、温度、原始输出、判分过程与人工复核全量留痕追溯。

> **常见陷阱**：Demo 跑得漂亮，真到企业 7×24 运行、内网隔离与监管审计时就掉链子——工程化是最易被低估、最难短期补齐的护城河。

---

## 二、全球 15 家代表 AI 评测公司 / 机构全景

下表收录 15 家 2025–2026 年仍活跃、且在评测价值链上各具代表性的机构，覆盖**商业评测与数据服务**（6 家）、**独立非营利 / 公共平台 / 行业联盟 / 高校**（5 家）与**中国机构**（4 家）；地域分布为美国 9 家、英国 2 家、中国 4 家。

> **五维评级图例（B · E · R · T · D）**：依次对应 **B**=Benchmark 设计、**E**=评测环境、**R**=RL 与后训练、**T**=第三方可信度、**D**=工程与交付。**强** = 具明确优势或行业标杆；**中** = 具能力但有侧重/局限；**待** = 待观察（通常因主业不在此，如纯评测机构不做 RL 数据供给）。

| # | 公司 / 机构 | 地区 | 成立 | 定位与背景 | 旗舰评测产品 / Benchmark | 五维 B·E·R·T·D | 代表性客户 / 采信方 | 官网 |
| :---: | :--- | :--- | :---: | :--- | :--- | :---: | :--- | :--- |
| **1** | **Scale AI** | 美国·旧金山 | 2016 | 独立第三方（VC）；评测+数据+国防龙头 | SEAL 榜矩阵（MultiChallenge、RLI、SciPredict、SWE-Bench Pro）；Data Foundry / Forge | 强·强·强·中·强 | 美国国防部 CDAO（2026-05 合同上限扩至 5 亿美元）、陆军；OpenAI、Meta、Anthropic（历史合作） | [官网](https://scale.com) |
| **2** | **Surge AI** | 美国·旧金山 | 2020 | 独立第三方（自举盈利）；专家 RLHF/评测供应商 | 定制化人类评测与 RL 环境构建服务（不做公开榜单）；RLHF 偏好平台 | 中·强·强·中·强 | Anthropic、OpenAI、Meta、Google；2024 年收入超 10 亿美元 | [官网](https://www.surgehq.ai) |
| **3** | **Patronus AI** | 美国·旧金山 | 2023 | 独立第三方（前 Meta 负责任 AI 研究员创办） | FinanceBench；Glider / Lynx 开源小模型 Judge；Percival；Generative Simulators | 强·强·待·强·中 | AWS 创业生态；金融与医疗受监管企业；累计融资 7000 万美元 | [官网](https://www.patronus.ai) |
| **4** | **Vals AI** | 美国·旧金山 | 2023 | 独立第三方（Stanford NLP 衍生） | Vals Index（按美国 GDP 加权专业 Agentic 指数）；20+ 私有行业榜；开源 Valkyrie | 强·中·待·强·中 | 基础模型实验室、大型金融与医院系统；美国联邦机构（机密评测） | [官网](https://www.vals.ai) |
| **5** | **Arthur AI** | 美国·纽约 | 2018 | 独立第三方（VC）；ML 监控延伸至 GenAI/Agent | Arthur Platform；开源 Arthur Engine；Agent Development Toolkit | 中·中·待·中·强 | Humana、Bloomberg、Truebill、美国空军；上架 AWS Marketplace | [官网](https://www.arthur.ai) |
| **6** | **Holistic AI** | 英国·伦敦 | 2020 | 学术衍生（UCL spinout）；AI 治理 + 红队 | AI Governance Platform（40+ 测试）；红队框架；LLM Decision Hub；Guardian Agents | 中·中·待·强·中 | Michelin、Unilever、Mapfre、Wikimedia；OpenAI GPT-OSS 红队合作方 | [官网](https://www.holisticai.com) |
| **7** | **METR** | 美国·伯克利 | 2023 | 独立非营利研究所（501(c)(3)，从 ARC 分拆） | Task-Completion Time Horizons（HCAST 自主任务时间跨度） | 强·强·待·强·中 | OpenAI、Anthropic 部署前评测；独立复测 DeepSeek/Qwen；各国政策圈 | [官网](https://metr.org/) |
| **8** | **LMArena（Arena）** | 美国（UCB 源自） | 2023 | 大学项目公司化（Arena Intelligence Inc.） | Chatbot Arena 人类盲选 Elo 榜；WebDev、Search、Red-teaming Arena | 中·中·待·中·强 | 各模型厂商发布背书、企业选型；月活超 500 万 | [官网](https://lmarena.ai/) |
| **9** | **MLCommons** | 美国（行业联盟） | 2020 | 非营利行业联盟（125+ 成员） | MLPerf Training / Inference / HPC / Tiny / Client；AI Risk & Reliability | 中·强·待·强·强 | NVIDIA、Intel、AMD、云厂商、苹果；ISO/IEEE 协作；系统研究基线 | [官网](https://mlcommons.org/) |
| **10** | **Stanford CRFM / HELM** | 美国·斯坦福 | 2021 | 大学实验室（斯坦福 HAI 基础模型中心） | HELM Capabilities / Safety / Long Context；VHELM、AHELM、临床 HELM | 强·强·中·强·中 | 学术界、Stanford AI Index、主流厂商 System Card 引用 | [官网](https://crfm.stanford.edu/helm/) |
| **11** | **Apollo Research** | 英国·伦敦 | 2023 | 独立 AI 安全评测机构（2026-01 转为 PBC） | Scheming / Deception 评估套件；Deliberative Alignment 压力测试 | 强·强·中·强·中 | Anthropic（Claude Opus 4 部署前审计）、OpenAI（anti-scheming 联合研究） | [官网](https://www.apolloresearch.ai/) |
| **12** | **OpenCompass 司南** | 中国·上海 | 2023 | 新型研发机构（上海人工智能实验室） | OpenCompass 框架（CompassKit/Hub/Rank）；MMBench、MMStar、MedBench、SFE | 强·强·强·强·强 | Meta、阿里、腾讯、百度、商汤等 30+ 机构；参与制定国标；WAIC 官方体系 | [官网](https://opencompass.org.cn/) |
| **13** | **信通院“方升”** | 中国·北京 | 2024 | 国家级科研机构 / 行业标准制定者（CAICT） | “方升”大模型基准 3.0（语言/多模态/Code/智能体/Token 安全）；鲸智平台 | 中·中·待·强·强 | 工信部、商务部报告引用、ITU-T、AIIA；百度、阿里、DeepSeek 等送测 | [官网](https://aihub.caict.ac.cn/) |
| **14** | **SuperCLUE** | 中国·北京 | 2023 | 独立第三方 / 开源社区（联合西湖大学等） | SuperCLUE 主榜（OPEN/OPT/琅琊榜）；Agent、Safety、Multimodal、世界模型子榜 | 强·中·待·中·强 | 字节豆包、阿里通义、DeepSeek、智谱、华为等送测；券商研报与媒体 | [官网](https://www.superclueai.com/) |
| **15** | **FlagEval 天秤** | 中国·北京 | 2023 | 政府背景非营利机构（智源研究院 BAAI） | FlagEval 三维体系（600+ 指标）；Arena、Debate、Robo（仿真+真机） | 强·中·中·强·强 | DeepSeek、OpenAI、xAI、Anthropic、腾讯、百度纳入对比；北大合作 | [官网](https://flageval.baai.ac.cn/) |

---

## 三、分组深度速览：差异化定位与最新演进

### 3.1 商业评测与数据服务公司（6 家）

1. **Scale AI**：以“专家标注 + 私有评测”双轮驱动，SEAL 刻意用私有题库对抗污染，依托 Data Foundry/Forge 供给 RLHF/RL 数据，是少数同时服务前沿实验室与美军（FedRAMP High 绝密级资质）的厂商。因深度绑定政府及前 CEO 2024 年离职加入 Meta，中立性存在一定讨论。
2. **Surge AI**：不靠 VC 烧钱也不做公开榜单，依靠 **5 万+**严选专家（作家、科学家、前量化工程师）承接高难度 RLHF 与开放式评测，质量口碑领先众包平台；2024 年收入破 10 亿美元，2025-07 首次启动约 10 亿美元外部融资。
3. **Patronus AI**：将“裁判本身”做成开源可审计小模型（`Glider / Lynx`），替代 GPT-4 做 Judge 号称降本约 **97%**；`FinanceBench` 为金融领域高引用标杆。2026 年战略重仓 **Generative Simulators**——为智能体自动生成可无限扩展的压力测试数字世界，并开放自助按量 API。
4. **Vals AI**：以律师、银行家、工程师、医生的真实经济价值任务重建可信度，主动防污染；开源 `Valkyrie` 基础设施，2026-08 获 a16z 领投 4000 万美元 A 轮。
5. **Arthur AI**：从传统 ML 风险监控延伸至 GenAI/Agent，2025-03 开源首个实时评测引擎 `Arthur Engine`，采用“二值 `pass/fail` + 自然语言解释 + 单故障模式模板”降低企业持续评测门槛，擅长强监管行业 VPC 私有化交付。
6. **Holistic AI**：主打端到端 AI 治理（影子 AI 发现 → 红队 → 欧盟 `EU AI Act` 合规执行）；2025-11 罕见公开发布面向 Qwen、DeepSeek 等中国开源模型的红队对比报告。

### 3.2 独立非营利 / 公共平台 / 行业联盟 / 高校（5 家）

7. **METR**：不做静态题库跑分，首创 **`50%` 任务完成时间跨度（Time Horizons / HCAST）**，揭示前沿模型自主任务时间跨度约每 **7 个月翻倍**，成为行业与政策圈公认的增速事实基线，并承接前沿实验室预部署测试。
8. **LMArena（现品牌 Arena）**：唯一超大规模“人类盲选驱动”公开榜单（成对盲测 + Elo，覆盖 150+ 国家、月活超 500 万），曾由众测提前印证 DeepSeek-R1 实力。2025 年公司化并完成 1 亿美元种子轮后，其商业化中立性备受业界关注。
9. **MLCommons**：系统级可复现性能基准事实工业标准（吞吐、延迟、能效，要求白盒软件披露），2025 年起纳入 `Llama 3.1 405B`、`DeepSeek-R1 671B` 等大模型并拓展至文生视频（注意其旗下并无“AIArena”产品，勿与 LMArena 混淆）。
10. **Stanford CRFM / HELM**：“整体评测（Holistic Evaluation）”提出者，开源全部 Prompt、原始输出与判分代码，迭代 `HELM Capabilities` 并拓展长上下文、视觉/音频与临床医疗。
11. **Apollo Research**：专注极其稀缺的**“策略欺骗（Scheming / Deception）”**评测，结合高保真沙箱、机制可解释性与治理，2024 年测出 6 个前沿模型中 5 个存在策略欺骗倾向，并承担 Claude Opus 4 部署前审计与 OpenAI `anti-scheming` 联合研究。

### 3.3 中国代表机构（4 家）

12. **OpenCompass 司南（上海 AI 实验室）**：国内工程化最成熟的开源框架（GitHub 星标过万，支持 200+ 大模型、150+ 多模态模型、300+ 评测集），2025 年升级“算力-模型-具身-安全-行业”五位一体，打通浦语训练与评测闭环并参与制定国标。
13. **中国信通院“方升” FactTesting（CAICT）**：国内唯一兼备“评测 + 行业标准（YD/T 6520 系列）+ 国际标准（ITU-T F.748.44）”三重背书，政策与产业采信度最高；鲸智平台汇聚 2700+ 开源模型与 380 数据集，2026-09 发布方升-Code 2.0。
14. **SuperCLUE（CLUE 社区）**：中文场景最完整的“客观题 + 开放对话 + 匿名对战”榜单，按月更新节奏最快，覆盖 Agent、安全、多模态与世界模型；环境化/沙箱评测相对较弱，且市场对“付费送测”存在一定讨论。
15. **FlagEval 天秤（智源研究院 BAAI）**：最早提出“自动 + 人工主观”融合体系，以“能力-任务-指标”覆盖 800+ 模型，首创 Arena、Debate 辩论、Robo 具身（仿真+真机）互动范式；2025 年联合北大重构推理评测，揭示“思考过程与最终答案不一致”等前沿漏洞。

---

## 四、其他值得关注的公共机构、开源基建与退场参照

以下机构或项目因属于政府监管机构、开源底层基建、趋势研究或已丧失独立性/停更，未计入上述 15 家主表，但在架构选型与历史溯源时不可忽略：

- **UK AI Security Institute（AISI，英国）**：国家级安全研究所，握有前沿模型预发布访问权，开源并推动 **`Inspect Sandboxing Toolkit`** 成为业界沙箱标配，与美国 CAISI（NIST）及 EU AI Office 深度协同。
- **Epoch AI（美国）**：非营利趋势研究机构，通过统计框架缝合已饱和基准推出 `Epoch Capabilities Index (ECI)`，广泛被 Stanford AI Index 引用。
- **EleutherAI**：开源非营利研究所，其 [`lm-evaluation-harness`](https://github.com/EleutherAI/lm-evaluation-harness)（60+ 基准）是学术界与模型厂商底层评测的事实标准工具。
- **Galileo（美国，已被 Cisco 收购）**：凭借 `Luna-2` 小模型 Judge 日处理 2000 万+ Trace，2026-04-09 被 Cisco 收购并入 Splunk Agent Observability，已失去独立第三方身份。
- **AGI-Eval（上海交大 + 美团等）& CLEVA（港中文 LaVi Lab）**：前者推出 `OlympicArena` 等奥赛级推理基准；后者以 31 任务、9 维度、题目轮换防污染运营中文平台并推出全球首个粤语动态评测平台 `CLEVA-Cantonese`。
- **已停更 / 被收购的参照对象**：Hugging Face Open LLM Leaderboard（2025-03-13 退役，累计评测 1.3 万+ 模型）；C-Eval Leaderboard（2025-07-26 停更，数据集仍由 OpenCompass 等集成）；Lakera（2025 年被 Check Point 收购）与 Robust Intelligence（2024 年被 Cisco 收购）。

---

## 五、核心公开来源索引

| 分组 | 关键一手来源（截至 2026-10-12） |
| :--- | :--- |
| **商业机构** | [Scale AI / SEAL](https://scale.com/leaderboard) · [Surge AI](https://www.surgehq.ai/blog/anthropic-surge-ai-rlhf-platform-train-llm-assistant-human-feedback) · [Patronus Generative Simulators](https://www.patronus.ai/blog/introducing-generative-simulators) · [Vals Index](https://www.vals.ai/benchmarks/vals_index?task=finance_agent) · [Arthur Engine](https://www.arthur.ai/blog/arthur-open-sources-first-real-time-ai-evaluation-engine) · [Holistic AI](https://www.holisticai.com/blog/red-teaming-open-source-ai-models-china) |
| **非营利 / 联盟 / 高校** | [METR Time Horizons](https://metr.org/time-horizons/)（[arXiv:2503.14499](https://arxiv.org/pdf/2503.14499)） · [Arena](https://arena.ai/blog/new-lmarena) · [MLCommons](https://mlcommons.org/2026/08/benchmark-is-worth-trusting/) · [Stanford HELM](https://crfm.stanford.edu/2025/03/20/helm-capabilities.html)（[arXiv:2211.09110](https://arxiv.org/abs/2211.09110)） · [Apollo Research](https://www.apolloresearch.ai/about) |
| **中国代表机构** | [OpenCompass 司南](https://www.shlab.org.cn/news/5444094) · [信通院鲸智平台](https://aihub.caict.ac.cn/rank_configurations?tab=benchmark) · [SuperCLUE](https://www.cluebenchmarks.com/superclue_2025)（[arXiv:2307.15020](https://arxiv.org/abs/2307.15020)） · [FlagEval 天秤](https://flageval.baai.ac.cn/docs/rules/arena-introduction.html)（[arXiv:2509.17177](https://arxiv.org/html/2509.17177)） |
| **政府安全与开源基建** | [UK AISI Frontier Trends](https://www.aisi.gov.uk/frontier-ai-trends-report) · [Inspect Sandboxing Toolkit](https://www.aisi.gov.uk/blog/the-inspect-sandboxing-toolkit-scalable-and-secure-ai-agent-evaluations) · [Epoch AI ECI](https://epoch.ai/data-insights/interpreting-eci) · [EleutherAI lm-eval](https://github.com/EleutherAI/lm-evaluation-harness) · [CLEVA (EMNLP)](https://aclanthology.org/2023.emnlp-demo.17/) |
