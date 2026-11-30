# 大规模多模态数据处理：异构引擎融合架构与视频 Pipeline 工程实战

> **核心命题**：在千亿级搜索、推荐与内容理解多模态数据工程中，单一计算引擎往往顾此失彼：Flink/Spark 的静态图拖垮弹性 GPU 推理服务，Ray Data 缺乏成熟的关系代数优化与端到端强语义，而 Daft 在分布式调度与特征图编排上又各有侧重。**破解之道分为两层：架构上以“Unified DataFrame DSL + Coordinator 协同多个异构引擎（并用 PlacementGroup 物理级隔离资源）”；应用上以“YAML 声明式多模态视频 Pipeline + PyArrow 向量化 BatchMapper”将算子调优沉淀为可复制的工业标准。**

---

## 一、千亿级多模态数据链路的演进痛点与三类场景改造

传统“分布式消息队列 + Flink/Spark”架构在纯文本/数值特征时代所向披靡，但一进入**周级全量刷库、千亿级覆盖的图文/音视频多模态场景**，便集中暴露出三大结构性瓶颈：
1. **静态图与粗放负载均衡拖垮弹性 GPU**：传统流式框架采用固定并发与 Round-Robin 策略访问下游多卡型推理服务，慢卡/小卡型节点极易产生长尾阻塞并拖垮高性能 GPU 集群；
2. **JVM ↔ Python 跨语言序列化爆炸**：多模态解码、抽帧与后处理几乎全部依赖 Python UDF，在 JVM 主导的大数据引擎中频繁序列化与跨进程拷贝吞噬大量 CPU；
3. **存储碎片与批流割裂**：早期各业务线分别自研 Ray Core 批式回扫、Ray Data Streaming 流式链路或 Go DAG 引擎，接入方式碎片化，大幅推高了基建标准化成本。

围绕 Ray 底座，搜索、内容理解与推荐三大典型场景分别演化出了针对性的架构改造模式：

| 业务场景 | 原链路痛点 | 基于 Ray 的演进架构 | 核心技术收益 |
| :--- | :--- | :--- | :--- |
| **搜索多模态回扫** | `消息队列 + Flink` 网络传输、正反序列化与流式存储开销大；静态图无法适配弹性 GPU 推理端点 | **Ray Core 自研框架 + Paimon**（替换 Flink 全链路） | ① **动态资源感知**：按卡型实现差异化推理算子并随 GPU 弹性自动调并发；② **Ray Queue 行级反压**：基于 Object Store 队列实现比 `backlog_rescale` 更细粒度的行级平滑反压；③ Python Native 免除跨语言拷贝 |
| **大规模内容理解** | 碎片化计算集群孤岛；离线预处理与本地/远端推理之间 IO 与序列化成本高；JVM 生态迭代慢 | **碎片资源统一纳管 + 推理本地化 + Ray Data Streaming** | ① 跨集群资源池按 Task 声明统一调度；② **推理 Actor 常驻 GPU Worker**，CPU Worker 预处理完通过 Object Store 零拷贝直传；③ 逐步将 JVM 链路平滑迁入 Pure Ray 流式架构 |
| **推荐多模态生产** | 流式 DAG（Go 引擎）与批式 Ray Data 编排框架各自独立，规则与特征逻辑难以复用 | **统一 DSL 抽象 + 流批一体演进** | 短期以统一 DSL 收敛批式框架（Ray Core / Ray Data），长期探索 Ray Streaming 统一流批底座 |

其中，在大规模**序列预训练（PreTrain On Ray）局部本地化推理**改造中，CPU 预处理任务池（可扩展至 `world_size=16384`）负责样本分片与随机抽样、关联外部 Embedding 特征库，再直接通过同集群内存/调度送入两类常驻 GPU Actor 池完成本地批量推理：

```mermaid
flowchart LR
  Input["User Sequence / Hive Table<br/>(原始用户行为与内容序列)"] --> CPUPool["CPU ResourcePool (Ray Tasks)<br/>world_size 可达 16384: 分片 & 抽样"]
  CPUPool --> Shuffle["Shuffle & 特征拼接"]
  Emb[("外部 Embedding 特征库")] --> Shuffle
  Shuffle --> GPUA["GPU 资源池 A (Ray Actors)<br/>Sample Batch + UE 本地推理"]
  Shuffle --> GPUB["GPU 资源池 B (Ray Actors)<br/>异构模型本地推理"]
  GPUA --> Sink[("KV / NoSQL 推理结果存储")]
  GPUB --> Sink
```

而在**实时流式多模态链路**的 Pure Ray 演进上，团队经历了从“重 JVM 链路”到“理想 Pure Ray”、再到工程上可灰度降级共存的三条路径权衡：

```mermaid
flowchart LR
  MQ[("Kafka / 分布式消息队列")] --> A1["路径 A (传统基线): 流式引擎 (Flink) -> 在线特征图服务"] --> Inf["Python 推理主控 (IPC I/O) -> GPU Worker 推理"]
  MQ --> B1["路径 B (理想 Pure Ray): Ray Data Streaming -> Ray Serve (特征算子自动翻译)"] --> Inf
  MQ --> C1["路径 C (平滑过渡): Ray Data Streaming -> 现有在线特征图服务"] --> Inf
```

---

## 二、Ray 生态五大核心数据处理技术路线横评

目前在 Ray 之上生长出了五条定位截然不同的多模态数据处理路线，彼此存在重叠却又互有不可替代的边界：

| 技术路线 | 核心定位与代表项目 | 优势长板 | 关键短板 / 能力边界 |
| :--- | :--- | :--- | :--- |
| **1. Ray Data** | 模型训练前的 **Last-Mile Bridge** | 原生 Streaming Execution、ActorPool GPU 混排、潮汐容错与 `iter_torch_batches` / vLLM / Ray Train 无缝衔接 | 缺少成熟的关系代数查询优化器（CBO/RBO）；All-to-All（大 Shuffle/Join）成熟度与稳定性弱于 Spark/Flink；默认仅支持 At-Least-Once |
| **2. PyFlink / RayDP** | 将 Flink / Spark 的 Resource Manager 映射为 Ray Actor（如 [RayDP](https://github.com/ray-project/raydp)） | **完备 SQL 语义**、复杂 Join/Window、成熟 AQE/Planner、海量 Shuffle 稳定性与 **Exactly-Once** 语义；复用原执行层与内部 Shuffle 协议 | 跨体系过渡时通过 Object Store 互转（`from_spark`/`to_spark`）需将 JVM 分区转存为 Arrow Block，引发高内存压力与 Stage-by-Stage 阻塞 |
| **3. Daft** | 面向多模态的高性能查询引擎（单机 Swordfish + 分布式 Ray） | **多模态数据是一等列类型**（`col("urls").url.download().image.decode().resize()`）；优化器支持 **UDF/Projection 拆分**（独立 Actor 并发）与 **细粒度表达式拆分**（如把单分区 1 万个 URL 拆成高并发下载 Task） | 分布式模式下仅浅度借用 Ray 创建 Actor 与分配资源，数据传输与 Dispatcher 自建；复杂外部特征图编排灵活性不如专用图引擎 |
| **4. Ray Core 自定义框架** | 直接基于 Task/Actor/Object/Queue 定制运行时 | **极致可控**：支持非对称异构消费分流（如同一数据集由异构算子 A/B 按 `22% / 78%` 消费能力动态分流）与行级精确反压 | 研发与维护成本最高，缺少开箱即用的 DataFrame 语义与通用数据源连接器 |
| **5. 嵌入式特征图引擎 on Ray** | 将原本在线推理前置的字段级特征图引擎（Engine-on-Ray）嵌入 Python 作业 | 自动分析字段间计算依赖、合并连续步骤、遇外部依赖切分子图并在可复用 Worker 池调度；完美打通线上线下特征逻辑一致性 | 数据源集成、分区管理与全局 Shuffle 能力较弱，适合作为**专用高性能字段级 UDF 执行内核** |

> **为什么开源跨组件互操作（`to_daft` / `from_spark`）还不够？** 当前开源互转模式依赖“上一引擎全量物化（Materialize）Arrow Block 到 Object Store → 下一引擎再读取”，实质上把整条链路硬生生切成了**阻塞式的 Stage-by-Stage 执行**，既丧失了流水线重叠加速，又极易挤爆单节点 Object Store 内存。

---

## 三、统一多模态数据处理框架设计（Unified DSL + Coordinator）

为了在不重造底层引擎的前提下收敛业务接入成本、同时保留各引擎的特长（如 Spark/Daft 做关系清洗与下载、Ray Data 做流式推理、Engine-on-Ray 做字段级特征图），工程上构建了一套**四层解耦的“Unified DSL + 编译插件 + Coordinator + 可插拔 Exchange”融合架构**：

```mermaid
flowchart TB
  subgraph L1["1. Unified DSL 层"]
    DSL["DataFrame-like API<br/>(filter/select/join + url_download/decode_image + feature_udf)"]
  end

  subgraph L2["2. 编译与插件层"]
    direction LR
    Planner["Planner<br/>引擎无关切分 -> IR (Segment / UDFNode / ExchangeNode) -> 算子映射与 Exchange 插入"]
    Plugins["Engine Plugin Layer<br/>Daft Translator / Spark Translator / Exchange Coordinator Translator / Feature Graph Translator"]
    Planner --> Plugins
  end

  subgraph L3["3. 执行与协同层"]
    direction LR
    Runtimes["数据引擎运行时<br/>Daft | Ray Data | Spark | Engine-on-Ray"]
    Coord["Coordinator (Driver 侧控制面)<br/>job_coordinator / resource_manager / stat_manager / ha_manager"]
    Coord -. "调度 / 状态 / 容错控制" .-> Runtimes
  end

  subgraph L4["4. Runtime Exchange 层（控制面与数据面分离）"]
    direction LR
    USink["上游 Sink<br/>Daft(morsel->Arrow) / Ray Data(Block->Arrow) / Spark(partition->Arrow)"]
    Channel["可插拔传输通道<br/>Object Store (同节点小数据) / 批式湖仓 (Paimon) / 流式队列 (Kafka)"]
    DSource["下游 Source<br/>Daft(Arrow->morsel) / Ray Data(Arrow->Block) / UDFNode(Arrow->batch)"]
    USink --> Channel --> DSource
  end

  L1 --> L2 --> L3 --> L4
```

### 3.1 DSL、三大逻辑抽象（IR）与控制/数据面分离

以所有引擎的最大公约数——**DataFrame API** 为基座，向上扩展多模态与特征图算子形成语法并集；Planner 将完整计算图切分为三类核心抽象：
1. **`Segment`**：绑定到某一具体底层数据引擎（`daft` / `ray_data` / `spark`）的子图切片，记录 `engine_type`、`plan`、`input/output_schema`、`resource_hint` 与 `execution_mode`（`streaming` 或 `batch`）。准入的底层引擎必须具备 **DataFrame API、Arrow 数据面能力与引擎内部容错能力**。
2. **`UDFNode`**：面向重负载特征处理或推理的引擎无关特化节点（如托管至嵌入式特征图引擎 Engine-on-Ray），独立声明 `runtime`、`resource_hint`（GPU/CPU/Concurrency）与 `batch_size`。各 `Segment` 执行到此逻辑时，通过 Coordinator 下发的句柄以 **Ray Actor Call 或 Arrow Flight RPC** 远程调用 `UDF Actor (Server)`：

```mermaid
flowchart LR
  FeatDSL["特征 DSL"] --> Plan["Planner 生成<br/>UDFNode + Engine-on-Ray 可执行计划"]
  Coord["Coordinator<br/>拉起/销毁 UDF 运行时"] -- "1. 下发 UDF Actor 句柄" --> Seg["Segment (Ray Data / Daft)<br/>注入 map(UDF Actor Caller)"]
  Coord -- "2. 生命周期管控" --> UDFServer["UDF Actor (Server 端)<br/>独立 GPU / CPU / Concurrency"]
  Seg <-- "3. Actor Call / RPC" --> UDFServer
```

3. **`ExchangeNode`**：跨引擎边界的数据交换契约（定义上下游 Segment、Arrow Schema、`channel` 介质及路由策略）。Coordinator 仅握住控制面（调度、状态监听、容错），数据面由内联在上下游 Segment 中的 Sink 与 Source 直接通过可插拔通道传输；由于跨引擎 Exchange 必有成本，架构原则上**限制同一 Pipeline 内最多只发生单次引擎切换**：

```mermaid
flowchart TB
  Coord["控制面: Coordinator (Driver)<br/>任务调度控制 | 状态监听 | 容错"] -. "控制面指令" .-> SegUp
  Coord -. "控制面指令" .-> SegDown
  subgraph DataPlane["数据面: ExchangeNode 桥接"]
    direction LR
    SegUp["上游 Segment"] --> Sink["Exchange Sink"] --> Chan["Channel<br/>(object_store / paimon / kafka)"] --> Src["Exchange Source"] --> SegDown["下游 Segment"]
  end
```

### 3.2 PlacementGroup 强资源隔离与“子任务防逃逸”关键坑

当两个异构引擎（例如 `Ray Data` 与 `Daft`）在同一 Ray 集群并发协作或流水线执行时，若不做物理级资源隔离，重算子很容易把另一组件彻底“饿死”。使用 Ray Core 的 **PlacementGroup（PG）+ Bundle** 可以原子性地预留不重叠的资源池：

> **核心隐蔽暗坑**：Ray Data 内部默认会给自己的子任务强制打上 `"DEFAULT"` 调度策略，导致子任务直接**逃逸出父任务所在的 PlacementGroup**！必须显式将 `DataContext.get_current().scheduling_strategy = None`，配合 `placement_group_capture_child_tasks=True`，才能把整个 Ray Data Pipeline 牢牢锁死在指定资源池内。

在典型“Daft 清洗 + Ray Data 流式执行 + Engine-on-Ray GPU 推理”三段式混合作业中，Coordinator 会为三方预申请互不重叠的 PlacementGroup，并把 `ExchangeNode` 的 Sink/Source 直接内联进各自 Segment 中执行：

```mermaid
flowchart TB
  Coord["Coordinator 预分配三组互不重叠的 PlacementGroup"]
  Coord --> PGDaft["pg_daft (STRICT_PACK, Bundle: CPU=3)<br/>Daft Segment + 内联 Exchange Sink"]
  Coord --> PGData["pg_data (STRICT_PACK, Bundle: CPU=3)<br/>Ray Data Segment + 内联 Exchange Source"]
  Coord --> PGUDF["pg_udf (PACK, Bundle: CPU=3, GPU=1)<br/>UDFNode (Engine-on-Ray / 推理 Actor Pool)"]
  PGDaft -- "Exchange Channel" --> PGData
  PGData <-- "Actor Call / RPC" --> PGUDF
```

```python
import ray
from ray.util.placement_group import placement_group, remove_placement_group
from ray.util.scheduling_strategies import PlacementGroupSchedulingStrategy

# 1. 分别为两个引擎原子预留隔离的 CPU 资源池
pg_data = placement_group([{"CPU": 3}], strategy="STRICT_PACK", name="pg_data")
pg_daft = placement_group([{"CPU": 3}], strategy="STRICT_PACK", name="pg_daft")
ray.get([pg_data.ready(), pg_daft.ready()])

@ray.remote(num_cpus=1)
def run_ray_data():
    from ray.data.context import DataContext
    # 关键防逃逸开关：置 None 才能被 capture_child_tasks 收进 pg_data
    DataContext.get_current().scheduling_strategy = None
    ds = ray.data.range(1000).map_batches(lambda b: {"v": [x * 2 for x in b["id"]]}, batch_size=100)
    return sum(row["v"] for row in ds.take_all())

@ray.remote(num_cpus=1)
def run_daft():
    import daft
    daft.set_runner_ray(noop_if_initialized=True)
    df = daft.from_pydict({"a": list(range(1000))})
    return df.with_column("b", df["a"] * 3).where(df["a"] > 500).sum("b").to_pydict()["b"][0]

# 2. capture_child_tasks=True 确保所有子 Task/Actor 均留在各自 PG 内并发执行
data_ref = run_ray_data.options(
    scheduling_strategy=PlacementGroupSchedulingStrategy(
        placement_group=pg_data, placement_group_capture_child_tasks=True
    )
).remote()
daft_ref = run_daft.options(
    scheduling_strategy=PlacementGroupSchedulingStrategy(
        placement_group=pg_daft, placement_group_capture_child_tasks=True
    )
).remote()

print(ray.get([data_ref, daft_ref]))
remove_placement_group(pg_data)
remove_placement_group(pg_daft)
```

### 3.3 Coordinator 端到端容错设计（At-Least-Once）

Coordinator 秉持“组件内部容错由引擎自保，跨引擎边界由 Coordinator 接管”的分层原则，围绕 **无心跳单跳 Future 监听 → 分层分支恢复 → PG 重申请** 形成完整容错闭环：

```mermaid
flowchart TB
  Start["Coordinator 持有各 Segment / UDFNode 的 ObjectRef"] --> Catch["Ray 抛出 RayTaskError / RayActorError<br/>(单跳无心跳故障感知)"]
  Catch --> CheckType{"故障节点类型?"}
  CheckType -- "上游 Sink / 下游 Source" --> ExMode{"Exchange 运行模式?"}
  ExMode -- "Stage-by-Stage" --> RebuildStage["清理受损中间数据并重建 Channel<br/>重跑上游或直读已有中间集"]
  ExMode -- "Streaming 流水线" --> Offset["查询端到端 Checkpoint 位点<br/>按位点增量续跑或双端清空回溯"]
  CheckType -- "UDFNode" --> RebuildUDF["重建 UDF Actor 并广播新句柄<br/>(调用侧短暂阻塞等待或降级返回默认值)"]
  RebuildStage --> PGReset["释放并重新申请受损 PlacementGroup"]
  Offset --> PGReset
  RebuildUDF --> PGReset
```

具体恢复语义拆解如下：
- **单跳无心跳故障感知**：Coordinator 持有每个 `Segment` 与 `UDFNode` 的 Ray `ObjectRef` Future。一旦任务失败，Ray 直接抛出 `RayTaskError` / `RayActorError`，感知链路只有一跳，既无需维护心跳超时阈值，也彻底避免心跳抖动引发的误判重跑。
- **ExchangeNode 双向恢复**：
  - *Stage-by-Stage 模式*：上游 Sink 挂了清理中间数据重跑上游；下游 Source 挂了直接重读中间集；
  - *流水线模式*：若上游不具备状态断点恢复而全量回溯，Coordinator 必须同步触发下游清空重消费以防大规模数据重复；若上下游均支持流式位点（如 Ray Data Streaming），则直接增量接续或拉取 Coordinator 记录的端到端位点回溯。
- **UDFNode 故障重建**：Coordinator 重建失败的 UDF Actor 并向各 Segment 广播新句柄；调用侧在重连窗口期可选择短暂阻塞等待或降级返回安全默认值（如空值），随后释放并重新申请 PG。

---

## 四、声明式多模态视频处理 Pipeline 工程实战与压测账本

在实际的视频大模型（S2V / 数字人 / 广告短剧 / 视频理解）数据清洗产线中，面向算法同学的最高效抽象是一套**基于 Ray Data 构建的 YAML 声明式多模态视频流水线**：用户无需手写 Ray 调度与并发代码，只需编排 `pipeline.yaml` 即可串联下载、FFmpeg 切片、ASR/OCR 抽取、光流/美学/口型对齐与 VLM 打标等 **34+ 内置算子**。

### 4.1 六大算子抽象与核心配置逻辑

| 算子类别 | 数据基数映射 | 典型内置算子举例 | 关键专属参数与工程特性 |
| :--- | :---: | :--- | :--- |
| **`Filter`** | `1 → 0 / 1` | `GeneralFilter` | 逐行过滤，支持行内 Python 表达式 |
| **`Mapper`** | `1 → 1` | `GeneralMapper`、`VideoASRSaucMapper`、`GeneralVLMFramesMapper`、`TrainDataSftTransformMapper` | 适合单行 I/O 或远端 LLM/VLM API 并发调用 |
| **`BatchMapper`** | `N → N` | `GeneralBatchMapper`、`GeneralFFmpegBatchMapper`、`RaftOpticalFlowBatchMapper`、`VideoQAlignBatchMapper`、`VideoSyncAvBatchMapper`、`VideoBlurDetectBatchMapper` | **GPU 算子与向量化首选**；支持 `batch_format`（`pyarrow` 默认 / `pandas` / `numpy`）与 `batch_size` |
| **`FlatMapper`** | `1 → N` | `GeneralFlatMapper`、`VideoSplitFlatMapper`、`VideoClipSplitTimeFlatMapper` | 支持在展开后开启 `repartition: true` 防块间倾斜（但会阻塞后续算子至展平完成） |
| **`GroupMapper`** | `N → 1` | `GeneralGroupMapper`、`VideoTimeRangeGroupMapper` | 按 `group_by` 聚合；`group_num_blocks` 建议设为 `override_num_blocks` 的 `1/20 ~ 1/5` |
| **`GroupSinker`** | `N → 存储` | `DatasetGroupSinker` | 按分组键直接分目录/分文件落盘 |

### 4.2 声明式 Pipeline 调优与避坑指南

结合千万级数据集与百小时级视频压测总结出以下核心配置法则：

1. **断点续跑 `unique_by` 的锚点选择**：
   - 若整条链路只含 `1:1` 算子（无 `FlatMapper` / `GroupMapper`），将 `unique_by` 设为原始输入表主键即可；
   - 若包含展平或分组聚合，`unique_by` 必须设为**最后一个 `FlatMapper` / `GroupMapper` 输出列中的唯一标识**，且 `unique_read_block_size`（默认 256MB）须大于输出目录单文件最大体积，重启时方能精准比对跳过已处理行。
2. **`max_tasks` 消除队头阻塞**：Ray Data 单个算子工作进程默认接收 `max_tasks=4`。对于轻量任务，较高 `max_tasks` 有利于预取和本地性；但对于单条耗时数分钟的**视频解码/推理重任务，务必设 `max_tasks=1`**——16 个重任务均匀分给 16 个 Worker（`max_tasks=1`），总耗时会显著短于 4 个 Worker 各排队 4 个任务（`max_tasks=4`）。
3. **CPU / GPU 混排与利用率防查杀铁律**：
   - 混排在同一 `pipeline.yaml` 时，**务必把 GPU 算子写在流水线后半段**，且前置 CPU 算子的 `max_concurrency × num_cpus` 不超过集群总核数的 `60%`，防止前置阶段吃光 CPU 导致 GPU 算子拿不到调度配额、GPU 利用率不达标被平台监控查杀；
   - 对于超长周期作业，最稳妥的做法是将 **CPU 重预处理与 GPU 模型推理拆成两个独立的 `pipeline.yaml`** 分批执行，确保 GPU 阶段持续高利用率（`> 30%`）。
4. **千万级数据 `10×+` 提速秘诀：`GeneralBatchMapper` 替代逐行 `Mapper/Filter`**：将逐行脚本改写为基于 PyArrow / Pandas / NumPy 向量化切片的 `GeneralBatchMapper`，在 **1,000 万条**数据集基准测试中实现了 **`10 倍以上`的端到端吞吐提升**。
5. **共享挂载目录一致性与 OOM 防护**：相邻算子若通过中间文件传递视频切片，避免使用强分布式同步延迟较高的网络文件系统缓存路径（如部分 HDFS Fuse 挂载路径在写完紧接读时偶发文件不全），优先使用高性能共享云盘（NAS）；遇到 `exit code -9` 退出，基本均为容器内存 OOM Kill（单作业内存配小或在常驻集群并发塞入过多作业）。

### 4.3 大规模真实视频压测账本

以下是同一批真实直播/短视频原始素材在声明式视频 Pipeline 上的完整硬件压测基准（覆盖下载、ASR、字幕/场景切片、重采样以及多维 GPU 视觉质量评估）：

| 作业类型与集群规模 | 测试数据规模与核心算子链路 | 端到端耗时 | 资源观测与扩展性结论 |
| :--- | :--- | :---: | :--- |
| **CPU 流水线 A**<br/>`128 CPU / 512 GiB`<br/>（Head 64C256G + Worker 64C256G） | **222 小时视频**（`10,000` 条原始记录，不做分组聚合）：视频下载 → 字幕切片 → 场景预切片 → 25fps/16kHz 重采样 | **7.5 小时** | CPU 跑满接近 `64/64` 上限；Head 与 Worker RSS/Cache 稳定可控 |
| **CPU 流水线 B**<br/>`128 CPU / 512 GiB` | **571 小时视频**（按 `room_id` 经 `VideoTimeRangeGroupMapper` 聚合起止时间后处理全链） | **20 小时** | 聚合引入 `Repartition + Sort` 阶段性内存波动，但总体平稳跑通 571h 视频 |
| **GPU 流水线（6×H20）**<br/>`120 CPU / 1350 GiB` | **571 小时视频**串联 5 大 GPU 视觉评估算子：仿射变换 + 音视频口型对齐（SyncNet）+ 视觉质量（KonIQ）+ QAlign 美学/质量评分 + Blur 手脸嘴检测 | **55 小时** | 基准对照线 |
| **GPU 流水线（8×H20）**<br/>`160 CPU / 1800 GiB` | 同上 **571 小时视频** 5 大 GPU 算子全链 | **44 小时** | 相比 6 卡提速 `1.25×`（Head 仅需 `8C 32G` 即可稳定托管，CPU 占用平稳） |
| **GPU 流水线（16×H20）** | 同上 **571 小时视频** 5 大 GPU 算子全链 | **24 小时** | 相比 8 卡再提速 **`1.83×`**（近线性扩展），验证 Ray Streaming 混排多 GPU 模型的高并行度 |

### 4.4 业界标杆视频预训练 Pipeline 对照

无论是自研视频清洗流水线，还是 [Open-Sora V1.1](https://github.com/hpcaitech/Open-Sora) 与 [Meta Movie Gen](https://ai.meta.com/static-resource/movie-gen-research-paper) 的工业级预训练数据工程，其算子编排高度收敛为“**四重漏斗筛选**”——以 Meta Movie Gen 为例，原始 4s–2min 视频池经过以下四关，**最终仅保留约 `0.94%–1%` 的精品 Clip-Prompt 对**：

1. **视觉筛选**：分辨率（如 `>= 768×768`，仅此一项即筛剩约 `25%`）、纵横比、无字幕/文字边框（OCR）、美学分（CLIP+MLP / QAlign）及场景边界切分（PySceneDetect）；
2. **运动筛选**：剔除静止画面与剧烈跳帧/慢动作，结合 FFmpeg 与光流估计（如 UniMatch / RAFT）；
3. **内容去重与均衡**：提取 Copy-Detection Embedding 全局去重，并按 Concept 聚类重采样保障语义多样性（Open-Sora V1.1 经概念重采样后最终留存 **`0.94%`**）；
4. **细粒度字幕与镜头语言标注**：使用微调后的视频理解模型（如 LLaMa3-Video / Qwen-VL）生成平均约 100 词的详尽描述，并叠加专门训练的 **Camera Motion 分类器**（推、拉、摇、移）写入最终训练 Caption。

---

## 小结与下一篇预告

至此，专题的前半程已经打通了从 Ray Core 原语、Ray Data 流式引擎到千亿级多模态融合框架与视频 Pipeline 压测的数据工程全链路。从下一篇开始，视角将正式转向**大模型分布式强化学习训练引擎**——**[04 · veRL（HybridFlow）源码级架构深潜：混合控制器、引擎抽象、Rollout 与权重同步](#/ray-verl/verl-architecture-and-hybridflow)** 将拆解字节跳动开源的 `veRL` 如何利用 Ray 编排复杂的多模型 RLHF / GRPO 训练闭环。
