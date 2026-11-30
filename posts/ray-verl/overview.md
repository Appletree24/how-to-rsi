# Ray 与 veRL 全景：分布式多模态数据基建与 RL 训练底座

> **核心命题**：大模型时代的算力瓶颈正在从单机单卡训练向“**大规模非结构化/多模态数据处理**”与“**多角色异构强化学习后训练**”两极外溢。传统大数据引擎（Spark/Flink）的静态图与同步 BSP 范式难以驾驭 CPU 预处理与 GPU 推理混排的异构流水线，而单模型训练框架（如 SFT/DPO 框架）也无法支撑 Actor、Rollout、Ref、Critic 与 Reward 模型间的多角色编排与权重重分片。**Ray 以细粒度 Actor/Task 原语与分布式 Object Store 为底座，向上同时支撑了多模态数据流（Ray Data / Daft）与多角色 RL 训练引擎（veRL / HybridFlow），构成现代 AI Infra 的统一分布式基石。**

本专题整合 8 份一线分布式架构设计、引擎源码拆解与大规模训练/数据压测实践，与 [大模型训练全景（#training）](#/training/overview)、[Rubric RL 专题（#rubric-rl）](#/rubric-rl/overview) 及 [视频生产全链路（#aigc）](#/aigc/video-production-pipelines) 形成上下游闭环：

```mermaid
flowchart TB
  R1["01 · Ray 分布式计算底座<br/>(分层架构 · Core 原语 · Ray vs Spark · Ray Serve · 单机迁分布式)"]

  subgraph DataPath["大规模多模态数据工程线"]
    R2["02 · Ray Data 深度解析<br/>(Logical/Physical Plan · Streaming 执行 · 潮汐容错 · 14 条最佳实践)"]
    R3["03 · 异构引擎融合与视频 Pipeline<br/>(RayData/RayDP/Daft 横评 · Unified DSL · PG 隔离 · 571h 视频压测)"]
  end

  subgraph RLPath["多角色分布式强化学习线"]
    R4["04 · veRL（HybridFlow）源码级架构<br/>(混合控制器 · old_log_prob 机理 · FSDP2/VeOmni/Megatron · 权重同步)"]
    R5["05 · veRL + GRPO 调优与实战<br/>(三层 Batch 与在线度 · 耗时账本 · OOM 七步止血 · Token 级分析 · 排障)"]
  end

  R1 --> R2
  R2 --> R3
  R1 --> R4
  R4 --> R5

  R3 -. "清洗/Tokenize 供给语料" .-> T["大模型训练全景 (#training)"]
  R5 -. "分布式异步训练引擎" .-> T
  R5 -. "承载 RaR / GRPO 奖励闭环" .-> Rub["Rubric RL 专题 (#rubric-rl)"]
  R3 -. "支撑短剧/广告视频清洗" .-> Vid["视频生产流水线 (#aigc)"]
```

---

## 一、五篇内容路线图

| 篇目 | 核心定位与涵盖的重点内容 | 状态 |
| :--- | :--- | :--- |
| [01 · Ray 分布式计算底座：分层架构、Core 原语、Ray vs Spark 与 Ray Serve](#/ray-verl/ray-architecture-core-and-serve) | Master-Slave 物理架构与集群配置红线；Task/Actor/Object/PlacementGroup/RuntimeEnv 原语与**逻辑资源非隔离本质**；`preprocess→inference` 对照剖析 Ray vs Spark 异构流水线优势；Ray Serve 三层控制环与组合部署；31 万条视频 41 天缩至 15 小时的单机迁分布式原子提交实战 | 已上线 |
| [02 · Ray Data 深度解析：执行计划、流式引擎、企业级容错与 14 条最佳实践](#/ray-verl/ray-data-internals-and-best-practices) | Logical→Physical DAG 编译与 `OperatorFusionRule`；Streaming Executor 主循环与 `RefBundle` 流水线调度；All-to-All 屏障阻塞；Block Checkpoint、潮汐抢占资源三件套、Task Speculation 与坏卡 Blacklist；小 Block `<10MB` Inline RPC 拖爆 Driver OOM 根因；14 条压测级最佳实践 | 已上线 |
| [03 · 大规模多模态数据处理：异构引擎融合架构与视频 Pipeline 工程实战](#/ray-verl/multimodal-data-engines-and-video-pipelines) | 搜索/内容理解/推荐多模态链路痛点改造；Ray Data / RayDP / Daft / Ray Core 自定义算子 / 嵌入式特征图引擎五路线横评；Unified DSL（`Segment` / `UDFNode` / `ExchangeNode`）与 Coordinator 容错；PlacementGroup 隔离（防子任务逃逸）；声明式视频 Pipeline 6 大算子、`BatchMapper` 10× 提速与 571h 视频 `6/8/16×H20` 压测账本 | 已上线 |
| [04 · veRL（HybridFlow）源码级架构深潜：混合控制器、引擎抽象、Rollout 与权重同步](#/ray-verl/verl-architecture-and-hybridflow) | HybridFlow 十大论文概念到源码映射；Hydra 装配 + Ray Single-Controller + SPMD 引擎分层；`RayPPOTrainer.fit` 6 步主循环精读；为何重新前向计算 `old_log_probs`；Dual-Clip PPO 与 `k1/k2/k3` KL 源码；`TrainingWorker→EngineRegistry` 抽象下的 FSDP2/VeOmni/Megatron 对比；`RolloutMode` 与 `CheckpointEngineManager` 四步权重同步；Qwen3-VL 8B 启动速查 | 已上线 |
| [05 · veRL + GRPO 分布式强化学习实战：算力账本、显存并行调优、实验剖析与排障手册](#/ray-verl/verl-grpo-training-and-tuning-guide) | 重要性采样双重作用与正负优势截断直觉；三层 Batch 与在线程度 $s$ 公式及超慢 Reward 异步池设计；7B–70B GPU 最低资源与 16×A100 耗时账本（Rollout 占 76%–85%）；单机/多机 Ray/910B NPU 部署与权重合并；OOM 七步止血法与吞吐优化；GSM8K 准确率 `22.1%→90.1%` 实验与 Token 级概率比显微镜；12 类生产故障排障 | 已上线 |

---

## 二、按角色阅读指南

| 你的角色 | 建议优先阅读顺序 | 重点关注 |
| :--- | :--- | :--- |
| **AI Infra / 平台架构师** | `01 → 03 → 04` | Head/Worker 资源配比红线、PlacementGroup 资源隔离与防逃逸、Unified DSL + Coordinator 跨引擎编排、HybridFlow 混合控制器与 `CheckpointEngine` |
| **多模态数据工程师** | `01 → 02 → 03` | 单机迁 Ray 原子性改造、Streaming Execution 与小 Block Inline OOM 防护、14 条调参实践、`BatchMapper` 10× 向量化与声明式视频 Pipeline 压测基准 |
| **RL 后训练算法工程师** | `04 → 05 → 01` | `RayPPOTrainer` 主循环与 `old_log_prob` 数值稳定性机理、FSDP2/VeOmni/Megatron 选型、三层 Batch 与在线度 $s$ 权衡、OOM 7 步调优、Token 级截断与 12 类排障 |

---

## 三、核心开源项目与参考文献索引

| 项目 / 论文 | 领域定位 | 一句话核心价值 | 对应章节 |
| :--- | :--- | :--- | :--- |
| [Ray (ray-project/ray)](https://github.com/ray-project/ray) | 通用分布式计算框架 | 以 Task/Actor/Object/PG 原语屏蔽底层集群差异，支撑异构 AI 编排与单集群 2K+ 节点扩展 | [第 01 篇](#/ray-verl/ray-architecture-core-and-serve) |
| [Ray Data](https://docs.ray.io/en/latest/data/data.html) | 分布式 AI 数据处理 | 基于流式执行与 ActorPool 连接 ETL 与分布式训练/推理的 Last-Mile Bridge | [第 02 篇](#/ray-verl/ray-data-internals-and-best-practices) |
| [Daft](https://github.com/Eventual-Inc/Daft) | 多模态高性能查询引擎 | 将图像/URL 等作为一等列类型，结合 Arrow 与投影/UDF 拆分优化多模态查询 | [第 03 篇](#/ray-verl/multimodal-data-engines-and-video-pipelines) |
| [RayDP](https://github.com/ray-project/raydp) | Spark on Ray | 将 Spark Executor 映射为 Ray Actor，打通关系型 ETL 与 Ray 生态的数据互转 | [第 03 篇](#/ray-verl/multimodal-data-engines-and-video-pipelines) |
| [Data-Juicer](https://github.com/modelscope/data-juicer) | 多模态数据清洗框架 | 基于 Ray Data 构建的模块化文本/图像/音频/视频大模型数据清洗与合成流水线 | [第 02 篇](#/ray-verl/ray-data-internals-and-best-practices) |
| [Open-Sora](https://github.com/hpcaitech/Open-Sora) & [Meta Movie Gen](https://ai.meta.com/static-resource/movie-gen-research-paper) | 视频生成预训练数据工程 | 四阶段视觉/运动/内容去重/相机运动字幕漏斗，从海量原始视频筛出 ~1% 精品 clip | [第 03 篇](#/ray-verl/multimodal-data-engines-and-video-pipelines) |
| [veRL (volcengine/verl)](https://github.com/volcengine/verl) | 生产级 LLM/VLM RL 框架 | HybridFlow 开源实现，支持 PPO/GRPO/DAPO 及 FSDP2/Megatron/vLLM/SGLang 组合 | [第 04 篇](#/ray-verl/verl-architecture-and-hybridflow) |
| [HybridFlow (arXiv:2409.19256)](https://arxiv.org/abs/2409.19256) | RLHF 系统架构论文 | 提出 Single-Controller + Multi-Controller 混合编排、Transfer Protocol 与 3D-HybridEngine | [第 04 篇](#/ray-verl/verl-architecture-and-hybridflow) |
| [Dr.GRPO (arXiv:2503.20783)](https://arxiv.org/abs/2503.20783) | 强化学习优势去偏 | 揭示 GRPO 标准差归一化引入的难度偏置，veRL 通过 `norm_adv_by_std_in_grpo=False` 支持 | [第 04 篇](#/ray-verl/verl-architecture-and-hybridflow) |
| [Dual-Clip PPO (arXiv:1912.09729)](https://arxiv.org/abs/1912.09729) | 策略梯度稳定性 | 在负优势 $A < 0$ 时引入下界截断 `clip_ratio_c=3.0`，防止重要性采样比率暴涨引爆梯度 | [第 04 篇](#/ray-verl/verl-architecture-and-hybridflow) |
| [Approximating KL Divergence](http://joschu.net/blog/kl-approx.html) | KL 散度无偏低方差估计 | John Schulman 推导 `k3`（`low_var_kl`）无偏非负低方差估计，成为 veRL 默认 KL 实现 | [第 04 篇](#/ray-verl/verl-architecture-and-hybridflow) |
