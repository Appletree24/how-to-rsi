# Ray Data 深度解析：执行计划、流式引擎、企业级容错与 14 条最佳实践

> **核心命题**：Ray Data 的定位从来不是替代 Spark/Flink 去跑复杂的关系型 ETL 与多表 Join，而是成为**“从传统 ETL 到分布式机器学习训练/批量推理之间的最后一英里桥梁（The Last-Mile Bridge）”**。真正跑稳百万级任务的关键，在于看透它从 `LogicalPlan → PhysicalPlan → Streaming Execution` 的流式调度内核、应对潮汐抢占的血缘容错机制，以及避免小 Block Inline RPC 拖爆 Driver OOM 等一线调参铁律。

---

## 一、定位与核心编程模型

在现代 AI 数据流中，结构化表清洗与聚合通常由 Spark/Flink/SQL 引擎在数据湖内完成，而进入模型消费前的“最后一英里”——**非结构化多模态预处理（图像/音频/视频解码切片）、离线大模型批量推理（Batch Inference）、在线流式喂数给训练引擎（`iter_torch_batches`）**——则由 Ray Data 接管。

Ray Data 直接构建在 Ray Core 的 Task、Actor 与 Object Store 之上，对外暴露类似 DataFrame 的 `Dataset` API，支持按算子粒度精准声明资源与并发度：

```python
import pyarrow as pa, ray

# 1. 读取时显式控制初始分片数，同时执行 Parquet 列裁剪与行谓词过滤
ds = ray.data.read_parquet(
    "hdfs://path/to/images_dir",      # 支持目录，自动跳过 _SUCCESS / _temporary
    override_num_blocks=64,
    columns=["image_bytes", "label", "score"],
    filter=pa.dataset.field("score") > 5.0,
)

# 2. 有状态算子（传入 Class）：调度至支持动态扩缩容的 ActorPool
preds = ds.map_batches(
    ImageClassifier,
    concurrency=(2, 8),               # 动态 ActorPool：[min_size, max_size]
    num_gpus=1,
    batch_size=32,
)
```

其中，`map_batches` 会根据接收的是**普通函数（Stateless Function）**还是**可调用类（Callable Class）**走两条截然不同的执行路径：
- **传入函数 → Normal Task 路径**：每个 Arrow Block 触发一个无状态 Map Task，执行完即释放，适合轻量 CPU 变换；
- **传入类 → ActorPool 路径**：在集群中维护一组常驻 Actor（只在 `__init__` 加载一次大模型或创建对象存储客户端连接池），按负载在 `[min_size, max_size]` 间弹性扩缩容，避免重复初始化的巨大开销。

---

## 二、内部编译与流式执行引擎剖析

Ray Data 的整个执行期可严格拆解为**“计划编译（Plan）”**与**“流式调度（Streaming Execution）”**两大阶段。

```mermaid
flowchart LR
  API["Dataset API<br/>(Lazy 构建 LogicalOperator DAG)"] --> LO["LogicalOptimizer<br/>(ReorderRandomizeBlocksRule)"]
  LO --> Plan["Planner._plan<br/>(递归映射为 PhysicalOperator)"]
  Plan --> PO["PhysicalOptimizer<br/>(BlockSize · ReadParallelism · OperatorFusion · EliminateBuildOutput)"]
  PO --> SE["StreamingExecutor<br/>(OpState Input/Output RefBundle Queues 流式调度环)"]
```

### 2.1 三级计划编译：LogicalPlan → PhysicalPlan → Optimizer

1. **LogicalPlan（惰性 DAG 构建）**：
   - 所有 Creation 和 Transformation API（如 `read_parquet`、`map_batches`）均采用 **Lazy Execution**——仅构造 `LogicalOperator` 节点并维护 `input_dependencies` / `output_dependencies` 上下游指针；
   - 仅当遇到 **Sink API**（`write_parquet`、`iter_batches`、`take_all`、`count`、`materialize`）或个别特殊算子（`union`、`limit`）时，才真正触发执行。Lazy 机制既避免了中间结果的盲目落盘，也为算子融合保留了窗口。
2. **LogicalOptimizer（逻辑计划优化）**：
   - 默认规则 `ReorderRandomizeBlocksRule` 会把随机打散算子后移至 `AbstractUDFMap` 算子之后，为后续物理层算子融合创造连续的 Map 序列。
3. **Planner 与 PhysicalOptimizer（物理计划优化）**：
   - `Planner._plan` 递归将逻辑算子转为物理算子，随后 `PhysicalOptimizer` 应用 4 条核心规则：
     - `InheritTargetMaxBlockSizeRule`：向下传递目标最大 Block 尺寸（默认 **128 MiB**）；
     - `SetReadParallelismRule`：计算并设置 Read 阶段拆分并行度；
     - `OperatorFusionRule`：**算子融合**（如把相邻的 `Read → MapBatches → Filter` 融合成单个 Task 内联执行，免去中间 Block 写入 Object Store 的网络与序列化代价）；
     - `EliminateBuildOutputBlocks`：消除流水线中冗余的中间 Block 构造步骤。

### 2.2 Streaming Execution 核心调度机制

相较于 Spark 的同步 BSP（必须等前一阶段全部分区算完才能进入下一阶段），Ray Data 默认采用 **Streaming Execution（流水线执行）**：上游每产出一组 Block（封装为 `RefBundle`），立即推入下游算子的输入队列并触发调度，各阶段在资源约束下最大化并发，且 Object Store 中始终只驻留“正在流转中的热数据”。

#### Streaming Executor 主循环与调度策略
1. 遍历物理 DAG 为每个算子构造 `OpState`（包含 `input RefBundle queue` 与 `output RefBundle queue`），并将上游的 `output queue` 与下游的 `input queue` 首尾相连；
2. 调度器在 `while` 主循环内不断推进两件事直到整个 DAG 结束：
   - **回收已完成输出**：收集已就绪 `DataOpTask` 产出的 `RefBundle`，压入该算子 `output queue`（即下游立刻可见）；
   - **选优派发新 Task**：首先优先调度创建 ActorPool 等 **Metadata Task**；随后在**算子并发度上限**与**Object Store 内存反压阈值**的双重约束下，优先选择当前 **Object Store 内存占用最小的算子**派发新任务（促使本地数据尽快被消费释放，防止管道积压）。

#### 单个 Map Task 内部三段式变换（`MapTransformer`）
每个 `DataOpTask` 执行 `_map_task` 时，并非粗暴把整块内存一次性塞进 UDF，而是通过 `MapTransformer` 串联三段迭代器流式处理：
1. `BlocksToBatchesMapTransformFn`：按 `batch_size` 和 `batch_format`（`pyarrow` / `pandas` / `numpy`）切片（支持 Zero-Copy）；
2. `BatchMapTransformFn`：执行用户编写的 UDF（`fn` 或 `Actor.__call__`）；
3. `BuildOutputBlocksMapTransformFn`：将输出批次重新打包为不超过 `target_max_block_size` 的 Arrow Block，并附带 `BlockExecStats` 元数据流式 `yield` 回调度器。

#### 注意 All-to-All 算子的流式屏障效应
> **关键认知**：并非所有算子都能流式穿透。凡涉及全局视图的 **All-to-All 算子**（如 `sort`、`repartition`、`random_shuffle`、`groupby`），本质上都会在流水线中形成一道**全局同步屏障（Barrier）**——必须等待上游所有 Block 全部产生并加载到 Object Store 后，才能开始下游算子的执行，极易引发 Spill 或 OOM。

```mermaid
flowchart LR
  R["ReadParquet (流式)"] --> M1["MapBatches (流式)"]
  M1 -- "全部 Block 落齐才能继续" --> S["Sort / Repartition<br/>(All-to-All 全局屏障 · 阻塞流水线)"]
  S --> M2["MapBatches (被迫等待)"]
  M2 --> W["WriteParquet"]
```

---

## 三、面向潮汐与大规模集群的企业级增强体系

社区版 Ray Data 的容错高度依赖 Ray Core 原生机制（Task 失败默认 `max_retries=3`；Actor 通过 `max_restarts`/`max_task_retries` 重启；Object 通过 Lineage 重建）。但在真实的工业生产环境——尤其是混用**随时可能被抢占回收的潮汐 GPU / 低优资源**以及**千亿级长周期任务**时，原生社区版会出现数据丢失、卡死（Hang）或从头重跑的致命短板。企业在生产实践中围绕 Ray Data 沉淀了一套完整的稳定性与观测性增强体系：

| 能力域 | 核心工程增强与机制 | 解决的生产痛点 |
| :--- | :--- | :--- |
| **1. Block 级 Checkpoint** | 持久化记录已成功落盘的输入数据源分片进度；作业崩溃重启后自动在 Read 后注入 `CkptSkip()` 算子跳过已完成行 | 避免跑了十几小时的任务在最后 5% 失败时从头重算（注意：**开启 Checkpoint 后与 All-to-All 算子不兼容**，且下游默认不再对膨胀后的 Block 做二次切分） |
| **2. 潮汐抢占资源三件套** | ① **Task Reassignment**：节点被抢占立即重调度在途 Task 而非挂起；② **Actor Replace**：在存活/新补入节点自动拉起替代 Actor；③ **Ray Data Block Reconstruct**：利用算子血缘让上游精准重算丢失节点的 Object Store 分片；配合 KubeRay 在资源回补时自动扩入节点 | 彻底解决开源 Ray Data 在 Spot/潮汐 GPU 节点被回收时因 Object Store 内存丢失导致整作业不可恢复的痛点 |
| **3. 长尾、坏卡与自动扩缩** | ① **Task Speculation（推测执行）**：类似 Spark，为慢节点上的拖尾 Task 启动副本竞速；② **Blacklist**：自动识别硬件异常坏卡并拉黑跳过；③ **长尾 Kill Actor + Global Scaling / Fixed Policy**：对 ActorPool 做全局负载感知扩缩与防长尾卡死回收 | 消除千卡混跑时单张亚健康卡或孤立慢节点拖垮整个作业尾延迟 |
| **4. 观测性与日志增强** | ① **Dataset Tag 弹窗**：直接暴露触发该 Dataset 的调用栈（Call Stack）、Logical Plan 与 `DataContext`；② **分位数倾斜透视**：除行数外新增输出字节数与 P05–P99 分位数分布检测 Block 倾斜；③ **Full vs Slim Logs**：提供剔除周期指标刷屏的精简日志定位真实堆栈；④ **Grafana + Streaming Barrier 计数** | 解决大型作业“报错淹没在指标日志海里”“不知哪段代码触发了哪张 DAG”“不知是否数据倾斜”三大排查盲区 |
| **5. 运行时与数据生态扩展** | 原生打通 **Streaming Shuffle / Bucketing**、**Split Datasets**、**运行时动态修改算子并发度**、**调度器 Hang 自动检测**；并扩展支持读写 **Iceberg 数据湖**、**Hive 表**、**SQL 下推**与 **分布式消息队列（流式无界数据）** | 让 Ray Data 既能无缝接入企业数仓/湖仓基建，也能支撑长周期流式消费 |

> **提交方式铁律**：生产与排障场景中务必使用 **`ray job submit`** 提交作业，严禁依赖 Ray Client 模式——Client 模式不仅历史上多次触发仅在该链路复现的 Bug，还会导致作业日志无法完整归档到集群日志系统中。

---

## 四、故障排查三板斧与 14 条生产级最佳实践

### 4.1 线上故障排查三板斧

1. **任务抛错失败**：直接进入 Ray Dashboard / HistoryServer 定位 Head 节点的 **`ray-data.log`**（或 Slim Logs），报错原因与异常堆栈通常位于日志末尾，并明确带有出错所在的 Node ID 与 Actor ID，据此再下钻对应 Worker 日志即可定位。
2. **任务长时间卡住（Hang）**：
   - 若日志持续打印 `Waiting for xxx pool actors to start`，说明 ActorPool 正在初始化（模型加载过慢或集群 GPU/CPU 配额不足无法拉起最小并发数）；
   - 通过 Dashboard 的 **`Stack Trace (Driver)`** 抓取当前调度器停留在哪一步，结合 Metrics 与算子进度条确认是上游阻塞还是下游反压。
3. **OOM 排查（Driver OOM vs Worker OOM）——极隐蔽的“小 Block RPC Inline 陷阱”**：
   - **Worker 节点 OOM**：在 Dashboard Overview 与 Cluster 页会看到明确的 Dead Node 与内存曲线冲顶。
   - **Driver 进程 OOM（日志末尾出现 `Killed`）**：除 `take_all()` 误拉全量数据回 Driver 外，最隐蔽的元凶是 **小 Block（`< 10 MB`）内联 RPC 膨胀**！Ray Core 默认会把小于 `10 MiB` 的 Object 直接 Inline 塞进控制面 RPC 报文里（而不是放进分布式 Object Store），当上游产生数千个碎小 Block 时，所有数据帧都会涌入 Driver 堆内存将其直接击穿。
   - **生产必配环境变量**：显式将 Inline 阈值压低至 10 KiB，并限制单任务血缘元信息体积上限：
     ```bash
     export RAY_task_rpc_inlined_bytes_limit=10240
     export RAY_max_lineage_bytes=5368709120
     ```

### 4.2 14 条生产级最佳实践速查表

下面汇总社区官方建议与千亿级多模态生产实践验证过的 **14 条调参准则**：

| 编号 | 最佳实践 | 工程机理、反例与量化实测效果 |
| :---: | :--- | :--- |
| **1** | **重初始化资源一律用 Actor（Class）** | 对象存储 Client 初始化、大模型权重加载只发生在 `__init__`，切勿放在无状态函数每次调用里重复创建；配合 `concurrency=(min, max)` 与 `scheduling_strategy="SPREAD"` 打散网络/IO 热点 |
| **2** | **调小 `batch_size` 显著压降 Heap OOM** | Ray Data 在 `map_batches` 时需将整批数据放入 **Worker Heap Memory**（Heap 超限直接 OOM Kill，不像 Object Store 可 Spill）。将大 Tensor 场景默认的 `batch_size=1024` 调至 **`32`** 实测：**Peak Heap 从 `4,233.5 MiB` 骤降至 `1,569.6 MiB`（-63%），耗时从 `1.33s` 缩短至 `0.51s`**；同时配合 `override_num_blocks` 拆细初始大 Block |
| **3** | **操作向量化优先用 `map_batches`** | 相比逐行调用 `ds.map()`，`map_batches()` 以 PyArrow / Pandas / NumPy 批为单位执行，消除了高频 Python 函数调用与逐行装箱开销，吞吐提升可达数量级 |
| **4** | **用 `override_num_blocks` 无 Shuffle 调优读取并行度** | 读取单个大文件时自动注入 `SplitBlocks` 拆出并发；读取海量碎小文件时自动合并为指定 Block 数，**全程不触发跨节点 Shuffle**（代价是仅大致均衡，非绝对等分） |
| **5** | **Parquet 读取显式列裁剪与行过滤** | Ray Data 无 Spark 式全局投影下推（Projection Pushdown），务必直接在 `read_parquet(..., columns=[...], filter=pa.dataset.field(...) > ...)` 中裁剪无关宽列（避免把大 Blob 列带进内存） |
| **6** | **正式任务禁止在变换后反复调用 `ds.count()`** | 每次 `count()` 都会触发完整 DAG 重算一遍（在首行 `read_parquet` 后立刻调用除外，此时走元数据免算）。检查最终写入行数应看 Dashboard 中 Write 前一算子的 `Rows Outputted` |
| **7** | **严禁无脑 `materialize()` 与 `take_all()`** | 常规流式管道仅将活跃切片留于内存；`materialize()` 会强行把全量数据集锁进 Object Store 直到变量销毁，极易引发磁盘 Spill；`take_all()` / `repartition(1)` 会把全量数据拽向单节点直接爆内存（仅当下游被明确复用多次且总集较小时，才用 `materialize()` 空间换时间） |
| **8** | **无全局排序需求不用 All-to-All 算子** | `repartition` / `sort` / `random_shuffle` 既阻塞流水线又引起全网 Shuffle 与 Checkpoint 失效；调 Block 尺寸优先依赖 `target_max_block_size` 自适应 |
| **9** | **提高 Object Store 内存比例防 Spill** | 当节点内存充裕但频繁出现磁盘 Spill 拖慢进度时，可将 Object Store 占比从默认 `0.3` 调高至 `0.5`（如 32G 内存给到 16G），该调整不影响 `remote(memory=...)` 声明 |
| **10** | **异常一律 `raise Exception`，区分 Fail-Fast 与换节点** | 用户代码显式抛错会触发 `UserCodeException` Fail-Fast 立即终止暴露问题；仅在怀疑底层硬件/节点坏卡需触发 Ray 系统级重调度时，才以 `sys.exit()` 模拟 Worker Crash 强制换机重试 |
| **11** | **5 种输出小文件治理策略权衡** | 优先选 **`write_parquet(..., num_rows_per_file=3000)`** 或 `min_rows_per_file`；次选调整上游已有 `map_batches` 的 `batch_size`（注意若该算子有数据膨胀逻辑会抬高 Heap）；读端压小 `override_num_blocks` 会导致全链路全程背负超大 Block 降低并行效率；尽量避开阻塞流式的 `repartition(N)` |
| **12** | **触发纯副作用执行用 `count()`，禁踩 `schema()`** | 仅做下载/上传而不落盘时，用末尾 `.count()` 触发提前执行；**切勿用 `ds.schema()` 触发**，因为 `schema()` 内置 Limit 优化，拿到首批样本即提前截断上游 |
| **13** | **容错跳过与读写契约配置** | 遇到偶发分布式存储抖动（如 `Input/output error`）配置 `DataContext.get_current().write_file_retry_on_errors.append(...)`（默认重试 10 次）；读取坏 Parquet 分片用 `read_file_ignore_on_errors.append("only has 0 row groups")`；读含 PyArrow 不支持的 tuple array JSON 时，用 `pyarrow.json.ParseOptions(explicit_schema=..., unexpected_field_behavior="ignore")` 显式锁定 Schema |
| **14** | **异构 NPU/专用加速器调度写法** | 除标准 `num_gpus` 外，对于昇腾 NPU 等国产加速卡或自定义硬件，统一通过 `ray_remote_args={"resources": {"NPU": 1}}` 透传给底层 Ray Core 调度器 |

---

## 小结与下一篇预告

掌握 Ray Data 的三级计划编译、Streaming 执行内核与上述 14 条调参红线，已经能解决绝大多数常规离线预处理与批量推理问题。但在真实的千亿级多模态生产环境中，业务往往同时混杂了**流批一体、高并发模型服务访问、字段级复杂特征图以及异构算力隔离**——单个 Ray Data 难以包打天下。下一篇 **[03 · 大规模多模态数据处理：异构引擎融合架构与视频 Pipeline 工程实战](#/ray-verl/multimodal-data-engines-and-video-pipelines)** 将深入拆解多引擎协同框架设计、PlacementGroup 强隔离实战，以及百卡级视频清洗 Pipeline 的真实压测账本。
