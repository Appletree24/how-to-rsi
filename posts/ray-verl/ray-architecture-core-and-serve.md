# Ray 分布式计算底座：分层架构、Core 原语、Ray vs Spark 与 Ray Serve

> **核心命题**：AI 时代的计算负载不再是整齐划一的同构批量表计算，而是“Python 原生胶水代码 + CPU 预处理 + GPU 推理/训练 + 有状态服务/模型驻留”高度交织的动态有向无环图。**Ray 的本质不是另一个大数据 SQL 引擎，而是一个面向 Python 的细粒度分布式运行时底座**：它用 `Task / Actor / Object / PlacementGroup` 四组极简原语屏蔽了底层 Kubernetes 集群差异，让单机 Python 脚本平滑演化为支持千节点异构调度的分布式系统。

---

## 一、Ray 定位、分层架构与集群物理拓扑

### 1.1 从 RISELab 到 AI 基础设施统一底座

[Ray](https://github.com/ray-project/ray) 起源于 UC Berkeley RISELab（曾孵化 Spark 的 AMPLab 继承者），最初为解决强化学习中环境仿真、推理采样与策略训练高度异构的调度难题而设计，现已演进为“**聚焦 AI，但不限于 AI**”的通用分布式计算框架。在工程栈中，Ray 位于底层云基础设施（Kubernetes / KubeRay Operator / 裸金属资源池）之上，向上分为两层：

```mermaid
flowchart TB
  subgraph Libraries["Ray AI Libraries（面向特定 AI 负载的高层库）"]
    L1["Ray Data<br/>(流式非结构化数据预处理与离线推理)"]
    L2["Ray Serve<br/>(模型组合与高吞吐在线服务)"]
    L3["Ray Train / Tune<br/>(分布式训练与超参搜索)"]
    L4["第三方生态<br/>(veRL · Daft · Data-Juicer · RayDP)"]
  end

  subgraph Core["Ray Core（无语义约束的底层分布式运行时）"]
    C1["Task (无状态函数)"]
    C2["Actor (有状态实例)"]
    C3["Object Store (分布式共享内存)"]
    C4["PlacementGroup / RuntimeEnv"]
  end

  subgraph Infra["基础设施屏蔽层"]
    I1["Kubernetes + KubeRay Operator（稳定 / 弹性 / 潮汐抢占资源池）"]
  end

  Libraries --> Core
  Core --> Infra
```

- **Ray Core 层**：不绑定任何固定计算范式或数据模型（既不强求 DataFrame 也不限于参数服务器），提供原生的 Python/Java/C++ 跨语言分布式编程能力。
- **Ray AI Libraries 层**：基于 Ray Core 构建的一站式机器学习库，工业生产中应用最广的是 **Ray Data**（多模态预处理与离线推理）、**Ray Serve**（多模型组合在线服务），以及构建在 Ray Core 之上的第三方大模型强化学习引擎（如 **veRL**）。

### 1.2 Master-Slave 物理架构与集群扩展上限

与传统无状态 RPC 服务不同，Ray 强依赖 **Cluster（集群）** 的概念。在 Kubernetes 环境下，每个 Ray 节点对应一个 Pod，形成典型的 Master-Slave 物理拓扑：

| 节点 / 组件 | 核心职责 | 生产配置红线与稳定性原则 |
| :--- | :--- | :--- |
| **Head 节点** | 集群控制中枢，运行 **GCS（Global Control Service）**、全局调度器（Global Scheduler）、KV 存储、PubSub 与 Ray Dashboard / HistoryServer | **必须使用稳定不可抢占的 CPU 节点**；生产默认禁止在 Head 上运行业务 Task/Actor，防止业务 OOM 拖垮整个集群。建议至少 `8 CPU / 32 GiB`（大作业建议 `64 GiB`，内存不少于 CPU 核数的 **4 倍**）。若 Head 必须带 GPU 协同计算（如部分 NPU/GPU 受限场景），需开启容错重提交并将 Head 设为与 Worker 同规格卡型 |
| **Worker 节点** | 承载实际 Task/Actor 计算负载；支持按 Worker Group 配置不同镜像、卡型与自定义资源标签 | 支持稳定资源、潮汐/可抢占低优资源混合配置；**单个节点 CPU 建议 `> 4c`**（严禁使用 `1c` 碎片节点），容器预留端口数建议 `>= 10`；注意多 Worker Group 在同一集群下通常不混用异构 GPU 卡型，或需通过自定义资源标签严格路由 |
| **Object Store** | 由各节点划出的一部分共享内存（Plasma `/dev/shm`）拼装而成的集群只读分布式对象存储 | 用于 Task/Actor 间的零拷贝（单机）与跨节点参数/返回值传输；超过内存上限会自动 Spill 到本地磁盘，导致吞吐断崖下降 |

根据 Ray 官方发布的扩展性压测基准，**单个 Ray Cluster 可稳定承载 `2,000+` 节点、`40,000+` 常驻 Actors 以及 `10,000+` 并发运行的 Tasks**，足以支撑千亿级多模态回扫与百卡级 RL 后训练。

### 1.3 三种生产集群部署模式选型

在云原生机器学习平台上，Ray 的生命周期管理主要分为三种模式：

1. **Single-Job / Per-Job 模式（正式离线任务首选）**：作业与 Ray Cluster 生命周期强绑定——任务提交时由 KubeRay 自动拉起 Head + Worker，入口命令执行完毕后自动销毁释放全部资源。入口命令直接填写 `python3 main.py`（由调度器内部托管 `ray job submit` 语义），排障时既可聚合查看 Driver 日志，也可切到节点维度看 `stdout/stderr`。
2. **常驻集群（Interactive / Dev 模式）**：只拉起 Head 与 Worker Pod 而不立即执行脚本，通过 `ray job submit --address=...` 反复提交调试脚本，免去每次重复拉起容器和加载基础环境的等待时间。需注意多个作业共享常驻集群时极易互相挤占内存引发 `exit code -9`（OOM Kill）。
3. **联邦集群（Federated Ray）**：面向跨集群/跨可用区大算力池的联邦作业编排，由联邦控制面将算子或子作业分发到多个独立物理集群执行。

```mermaid
flowchart TB
  Head["Federated Head<br/>(联邦统一控制与调度入口)"]
  Head --> PoolCPU["CPU 调度队列<br/>(Worker 1..3)"]
  Head --> PoolGPU1["GPU 训练资源池 Group-1<br/>(Worker 4..6)"]
  Head --> PoolGPU2["GPU 训练资源池 Group-2<br/>(Worker 7..10)"]
  Head --> PoolElastic["弹性 / 推理资源池<br/>(Worker 11..12)"]
```

---

## 二、Ray Core 五大原语与调度“潜规则”

### 2.1 Task、Actor 与 Object：单机 Python 秒变分布式

Ray Core 的编程哲学极其克制——**Task 对应 Python 函数，Actor 对应 Python 类，Object 对应方法间的传参和返回值**。下面的对照直观展示了单机代码到分布式原语的映射：

```python
# ==================== 单机 Python 版本 ====================
class Counter:
    def __init__(self): self.i = 0
    def incr(self, value): self.i += value; return self.i

def sum_matrix(matrix):
    return np.sum(matrix)

counter = Counter()
print(counter.incr(1))
print(sum_matrix(np.ones((1000, 1000))))

# ==================== Ray Core 分布式版本 ====================
import ray, numpy as np

@ray.remote
class Counter:
    def __init__(self): self.i = 0
    def incr(self, value): self.i += value; return self.i

@ray.remote
def sum_matrix(matrix):
    return np.sum(matrix)

# 1. 实例化有状态 Actor（可声明 GPU、生命周期及自定义资源）
counter = Counter.options(num_gpus=4, lifetime="detached").remote()
ref = counter.incr.remote(1)
print(ray.get(ref))

# 2. 显式将大对象放入 Object Store，避免多次序列化传递
matrix_ref = ray.put(np.ones((1000, 1000)))
print(ray.get(sum_matrix.options(num_cpus=2).remote(matrix_ref)))
```

- **Task（无状态、短生命周期）**：执行完毕即释放，适合纯函数映射与短时计算；可通过 `@ray.remote(max_retries=x)` 配置失败重试（默认 3 次，`-1` 表示无限重试）。
- **Actor（有状态、长驻进程）**：每个 Actor 是一个独立的 Worker 进程，内部串行（或通过 `async def` 成为 AsyncIO Actor 并发）处理方法调用，适合驻留大模型权重、数据库连接池与状态机。高阶特性还包括 **Named Actor**（跨脚本按名寻址）、`lifetime="detached"`（脱离当前 Driver 生命周期常驻）与 **Generators**（流式逐块 yield 返回大结果，降低单次峰值内存）。
- **Object（`ObjectRef`）**：异步 Future 句柄。所有超过阈值的大参数/返回值自动存入 Object Store，本地同节点多进程读取可通过共享内存实现**零拷贝（Zero-Copy）**。

### 2.2 调度陷阱：逻辑资源 ≠ 物理隔离

> **工程红线**：Ray 调度器感知的 `CPU / GPU / Memory` **全部是逻辑计数，而不是像 cgroup 那样的物理强隔离**。

假设某节点物理配置为 10 CPU，若你调度了 5 个 `num_cpus=2` 的 Actor，Ray 调度器只会扣减逻辑额度而不限制每个 Actor 实际启动多少线程或进程——如果代码内部用了 `OMP_NUM_THREADS=16` 或 `DataLoader(num_workers=8)`，5 个 Actor 会在同一节点疯狂争抢线程导致上下文切换雪崩。同样，声明 `num_gpus=0.25` 仅允许 4 个任务/Actor 逻辑上共置在同一张物理卡上，**并不代表 Ray 为进程做了硬件显存或算力切分（MPS/MIG 需自行在基础设施层开启）**。

此外，Ray 的**自定义资源标签（Custom Resources）**是实现异构 Worker Group 精细路由的利器：

```bash
# 节点启动时挂载自定义资源标签（相当于调度 Label）
ray start --num-cpus=16 --num-gpus=2 --resources='{"my_resource_nvlink": 100}'
```

```python
# 代码侧精准绑定到具备该标签的 Worker Group
actor = Worker.options(num_cpus=4, resources={"my_resource_nvlink": 1}).remote()
```

结合自定义资源标签与多 Worker Group（WG），单个 Head 可以精确将异构计算负载路由到不同规格的资源池：

```mermaid
flowchart TB
  Head["HEAD 节点 (CPU: 16 / MEM: 32G)<br/>全局调度与自定义资源标签路由"]
  Head --> WG1["WG1: CPU 轻量节点 (Worker 1..3)<br/>CPU: 4 / MEM: 8G / my_resource_1: 100"]
  Head --> WG2["WG2: CPU 大内存节点 (Worker 1..3)<br/>CPU: 8 / MEM: 16G / my_resource_1: 200"]
  Head --> WG3["WG3: GPU 异构节点 A (Worker 4..6)<br/>CPU: 4 / MEM: 8G / V100: 4卡 / my_resource_2: 100"]
  Head --> WG4["WG4: GPU 异构节点 B (Worker 4..6)<br/>CPU: 4 / MEM: 8G / A100: 2卡"]
```

### 2.3 PlacementGroup 与 RuntimeEnv

1. **PlacementGroup（PG · Gang 调度与共置/打散）**：
   - 将资源封装为不可跨节点拆分的最小单位 **Bundle**（如 `{"CPU": 4, "GPU": 1}`），再将一组 Bundle 打包成 PG 原子性预留资源，彻底消除多角色训练时的资源死锁与碎片化。
   - **策略选型**：`STRICT_PACK`（所有 Bundle 强制落在同一物理节点，适合同机多卡通信）、`PACK`（尽量集中）、`SPREAD`（尽量打散到不同节点均衡 IO/网络带宽）、`STRICT_SPREAD`（强制跨节点分布）。第 03 篇将展示如何用 PG 实现多引擎隔离，第 04 篇将展示 veRL 如何用 PG 实现 Actor/Rollout/Critic 的 **Colocated 与 Standalone** 灵活放置。
2. **RuntimeEnv（动态依赖管理与 Pending 排坑）**：
   - 支持 Per-Job（`ray.init(runtime_env=...)` 或 `ray job submit --runtime-env`）与 Per-Actor/Task（`.options(runtime_env=...)`）两个粒度配置 `pip`、`conda`、`working_dir`、`py_modules` 与 `env_vars`。
   - **生产避坑铁律**：切勿在 `runtime_env` 的 `pip` 字段中塞入 `torch`、`vllm` 等重量级二进制包！每次启动新节点或重启 Worker 都会触发全量拉取与虚拟环境构建，在网络抖动时极易导致作业长期处于 `Pending` 假死状态。**重依赖必须固化在基础 Docker 镜像中，仅将轻量纯 Python 代码与配置通过 `working_dir` / `runtime_env` 分发**；同时注意企业内切勿在选装包里混装开源 `ray` 覆盖集群内增强版组件，否则会引发协议不兼容无法启动集群。

---

## 三、Ray vs Spark：为什么传统大数据框架跑不动现代 AI 流水线？

很多工程师会困惑：既然已有 Spark 和 Flink，为什么大模型数据处理与 RL 还要全面转向 Ray？根源在于两者的**执行抽象粒度与并行范式差异**：

| 对比维度 | Apache Spark / Flink | Ray（Core & Data） | 对 AI 负载的工程影响 |
| :--- | :--- | :--- | :--- |
| **抽象粒度** | 粗粒度关系代数 / Table / SQL | 细粒度 Task（函数）+ Actor（类/状态机） | Ray 可原生驻留重初始化的大模型权重，避免按分区重复加载模型 |
| **并行范式** | **同步 BSP**（Bulk Synchronous Parallel）或静态 DAG 算子绑定 | **异步任务图 + Streaming Execution** | Spark 同 Stage 内算子串行绑定资源；Ray 支持前后阶段独立扩缩容流式接力 |
| **语言与数据面** | JVM 为主，Python UDF 需跨进程序列化/反序列化 | **Python Native + Arrow / 共享内存零拷贝** | 消除了多模态图像/张量在 JVM 与 Python 进程间反复拷贝的巨大 CPU/内存开销 |
| **控制流灵活性** | 静态编译期确定 DAG 拓扑 | 运行时动态编程（`if/while`、Actor 互相通信） | 支撑 RLHF 多角色循环（Rollout → Reward → Update → Weight Sync） |

以最常见的**“CPU 图像/视频解码预处理 → GPU 模型推理”**二段式流水线（`df.map(preprocess_cpu).map(infer_gpu)`）为例，两者的硬件利用率存在本质差距：

```mermaid
flowchart LR
  subgraph SparkMode["Spark 同步 Stage 绑定模式（资源严重空转）"]
    direction TB
    S1["Stage 内每个 Task 绑定 CPU + GPU 逻辑链:<br/>先运行 CPU preprocess，再运行 GPU infer"]
    S2["受限于仅有 2 张 GPU:<br/>第 3/4 号 CPU 分区必须干等前 2 个 Task 跑完 GPU 才能开始"]
    S1 --> S2
  end

  subgraph RayMode["Ray Streaming + 独立 ActorPool 解耦模式"]
    direction LR
    P1["CPU Worker / ActorPool 1<br/>(并发度 8，全速解码预处理)"] --> Obj[("Ray Object Store<br/>(共享内存异步缓冲队列)")]
    Obj --> P2["GPU ActorPool 2<br/>(并发度 2，模型常驻零空转)"]
  end
```

在 Spark 中，由于窄依赖算子会被融合进同一个 Stage，同一 Task 既要占用 CPU 又要绑定 GPU，导致 CPU 在推理期闲置、GPU 在预处理期饿死；而在 Ray 中，**CPU 预处理池与 GPU 推理池各自作为独立的 ActorPool 按异构资源需求独立扩缩容**，中间通过 Object Store 异步缓冲解耦，前一批刚完成预处理即可立刻喂给 GPU，最大化压榨昂贵 GPU 算力。

---

## 四、Ray Serve：面向模型组合的在线推理引擎

**Ray Serve** 是构建在 Ray Core 之上的框架无关在线模型服务库（支持 PyTorch、TensorFlow、vLLM 及任意 Python 业务逻辑），在**多模型串联/组合（Model Composition）**、在线 LLM 裁判（Reward/Judge Server）及流式推理场景中尤为强悍。

### 4.1 四大核心概念与声明式部署

- **Deployment**：封装单个模型或业务逻辑的服务单元（使用 `@serve.deployment` 装饰）。运行时由多个 **Replica（副本）** 组成，每个 Replica 是一个独立 Ray Actor 进程，可根据请求队列负载自动扩缩容。
- **Application**：Serve 集群的独立部署与升级单元，由一个或多个 Deployment 组成，其中指定一个 **Ingress（入口）** Deployment 接收外部 HTTP/gRPC 流量。
- **DeploymentHandle**：用于在不同 Deployment 间通过 Python 原生异步 API（`await handle.remote(...)`）发起组合调用并自动完成负载均衡。

```python
from ray import serve
from ray.serve.handle import DeploymentHandle

@serve.deployment(num_replicas=2, ray_actor_options={"num_cpus": 1})
class Preprocessor:
    async def __call__(self, text: str) -> str:
        return text.strip().lower()

@serve.deployment(num_replicas=2, ray_actor_options={"num_gpus": 1})
class ModelScorer:
    def __init__(self, prep: DeploymentHandle):
        self._prep = prep

    async def __call__(self, text: str) -> float:
        clean = await self._prep.remote(text)
        return float(len(clean)) * 0.1

# bind() 将下游句柄注入入口构造器，构成可组合 Application
app = ModelScorer.bind(Preprocessor.bind())
handle: DeploymentHandle = serve.run(app)
```

除了 Python 代码直接 `serve.run(app)`，生产环境更常用 `serve build` 导出类似 Kubernetes 风格的声明式 YAML（配置 `proxy_location: EveryNode`、`http_options`、`applications` 与各 Deployment 的 `num_replicas` / `ray_actor_options`），实现版本化发布与零停机升级。

### 4.2 三层架构、`ServeController` 控制环与三条交互流

Ray Serve 在多节点集群中呈现清晰的**控制流 / 状态流 / 数据流**三流分离架构，且每个计算节点上均会成对部署 HTTP/gRPC Proxy 与一组自带请求队列的 Replica：

```mermaid
flowchart LR
  subgraph DataPlane["数据流与状态流（每节点部署 Proxy + Replica）"]
    direction LR
    Client["外部 HTTP / gRPC 客户端"] -- "数据流: 请求流量" --> Proxy["Node-0..N: HTTP Proxy / gRPC Proxy<br/>(Uvicorn Server + 服务发现注册)"]
    Proxy -- "数据流: 路由转发" --> Rep1["Ingress Replica (Ray Actor)<br/>内置 Request Queue + async 并发"]
    Rep1 -- "DeploymentHandle" --> Rep2["Downstream Replica<br/>内置 Request Queue"]
  end

  subgraph ControlPlane["ServeController（全局唯一协调 Actor）"]
    direction TB
    SM["ProxyStateManager / ApplicationStateManager"]
    DM["DeploymentStateManager / EndpointState / AutoScaler"]
  end

  Rep1 -- "状态流: 上报队列深度与健康状态" --> DM
  Rep2 -- "状态流: 上报队列深度与健康状态" --> DM
  ControlPlane -. "控制流: 下发最新路由表" .-> Proxy
  ControlPlane -. "控制流: 扩缩容 (Scale Up/Down) 与重建 Replica" .-> Rep1
  ControlPlane -. "控制流: 扩缩容与副本调谐" .-> Rep2
```

- **Controller（全局唯一 Actor）**：持续执行类似 K8s Operator 的协调控制循环（`run_control_loop`），通过 `ProxyStateManager`、`ApplicationStateManager`、`DeploymentStateManager`、`EndpointState` 与 `AutoScaler` 监听 Replica 上报的负载状态、实时触发扩缩容并向所有 Proxy 下发最新路由表。
- **HTTP/gRPC Proxy（每节点一个）**：基于 Uvicorn 的无状态转发层，向内部服务发现系统注册同一服务名，监听 Controller 的路由变更表并以 Round-Robin 将流量路由到各 Replica。
- **Replica（计算实例）**：真正加载权重执行推理的进程，每个 Replica 内部维护独立的请求 `queue`。若 `__call__` 定义为 `async def`，单个 Replica 可非阻塞并发处理多条请求（配合 Dynamic Batching 显著提升吞吐）。

### 4.3 典型应用模式：离线评测 / Driver 动态拉起 Ray Serve

除了常驻在线服务，Ray Serve 也常在**离线批量评测**中以“按需拉起”的方式作为可扩缩推理后端使用，其控制与数据闭环如下：

```mermaid
sequenceDiagram
  participant Driver as "评测 Driver"
  participant Data as "评测数据集"
  participant Ctrl as "Serve Controller"
  participant Rep as "Inference Replicas (Actor Pool)"
  participant Weights as "对象存储 / 模型权重"

  Driver->>Data: "1. 读取评测样本分片"
  Driver->>Ctrl: "2. 动态拉起 Ray Serve 实例 (serve.run)"
  Ctrl->>Rep: "3. 创建并调度多个推理 Replica"
  Rep->>Weights: "4. 各 Replica 独立拉取并加载模型权重"
  Driver->>Rep: "5. 并发调用推理接口并收集结果"
```

该模式的工程优势在于：同一套 Ray Serve 代码既可作为离线评测服务运行（用完即毁），也可零改动部署为常驻 HTTP/gRPC 微服务或 RL 训练中的动态 Reward Judge。

---

## 五、实战复盘：从单机脚本到 100 台机器（31 万条视频 41 天 → 15 小时）

很多业务团队并不需要一开始就重造复杂的流式调度框架，**把已跑通的单机 Python 处理脚本平稳迁上 Ray Core，往往是投资回报率最高的分布式改造路径**。在一个真实的视频理解数据集构建任务中，团队需要将 **312,396 条**视频按 VID 批量下载并用 FFmpeg 压缩至 15MB 以内——单机耗时预计超过 **1,000 小时（约 41 天）**；迁移至 Ray 后，启动 **100 台 8 CPU / 32 GiB 节点**，在 **15 小时+** 内即全部完成。

这一改造之所以零数据损坏且一次跑通，关键在于以下 **4 条分布式迁改铁律**：

1. **共享目录幂等检查**：所有 Worker 挂载同一套分布式共享存储（NAS / HDFS Fuse），处理前先判断目标 `output_dir/{vid}.mp4` 是否已存在，存在则直接跳过，使重试与断点重跑天然幂等。
2. **`uuid.uuid4()` 唯一临时路径隔离**：不同 Worker 拿到的数据分片中可能包含重复的 `vid`。若共用固定临时文件名（如 `tmp/{vid}.mp4`），多机并发下载/压缩必然互相覆盖损坏文件。必须在临时工作文件与临时输出文件中同时嵌入 `uuid.uuid4()`。
3. **同文件系统 `os.rename` 原子提交（避坑 `shutil.move`）**：直接用 `shutil.move` 跨文件系统移动文件时，其底层实现是“先复制后删除”——在 100 台并发写场景下，若进程中途崩溃或被另一台机器半路读取，会产生残缺 MP4。正确做法是**先 `shutil.move` 到最终目标目录同级（同文件系统）的 `.{uuid}.tmp.mp4`，再调用 POSIX 原子操作 `os.rename(temp_output_path, video_path)`**，并捕获 `OSError` 判断是否已被并发进程抢先落盘。
4. **`@ray.remote(num_cpus=8)` 精确对齐单机核数防调度扎堆**：这是极易踩坑的一点——假设每台 Worker 有 8 个 CPU 且单机函数内部已跑满多核/多线程 FFmpeg，如果装饰器只写 `@ray.remote`（默认 `num_cpus=1`），Ray 调度器会把 8 个甚至更多分片同时塞进同一台机器导致内存和 CPU 彻底打爆。**将 `num_cpus` 显式设为单台 Worker 的逻辑核数（如 `8`）**，即可强制保证每台节点同一时刻只接收一个分片任务，实现集群负载均衡。

```python
import os, uuid, shutil, ray

def process_video(vid: str, work_dir: str, output_dir: str):
    video_path = os.path.join(output_dir, f"{vid}.mp4")
    if os.path.exists(video_path):
        return video_path  # 1. 幂等跳过

    uid = uuid.uuid4()
    tmp_dl = os.path.join(work_dir, f"{vid}.{uid}.dl.tmp.mp4")
    tmp_out = f"{video_path}.{uid}.tmp.mp4"  # 2. UUID 隔离 + 同文件系统临时路径
    try:
        download_video(lookup_url(vid), tmp_dl)
        reduced = reduce_video_by_ffmpeg(tmp_dl, max_size=15)
        shutil.move(reduced, tmp_out)        # 先跨盘/同盘搬运到目标同级目录
        try:
            os.rename(tmp_out, video_path)   # 3. 同文件系统原子提交
        except OSError:
            if not os.path.exists(video_path):
                raise
        return video_path
    finally:
        for p in (tmp_dl, tmp_out):
            if os.path.exists(p):
                os.remove(p)

@ray.remote(num_cpus=8)  # 4. 对齐 Worker 核数，防止多任务扎堆单机 OOM
def process_shard(items: list[dict], work_dir: str, output_dir: str):
    done = []
    for item in items:
        path = process_video(item["vid"], work_dir, output_dir)
        if path:
            done.append({**item, "video_path": path})
    return done
```

---

## 小结与下一篇预告

本篇从 Ray 的物理架构、Core 五大原语、逻辑资源陷阱、与 Spark 的对比以及 Ray Serve 模型组合切入，给出了从单机走向百机并发的最小工程闭环。然而，当业务从简单的 `map_shard` 走向包含多级异构算子、百万级对象传递与潮汐抢占资源的大规模流水线时，手写 Ray Core 调度与反压逻辑会迅速失控——下一篇 **[02 · Ray Data 深度解析：执行计划、流式引擎、企业级容错与 14 条最佳实践](#/ray-verl/ray-data-internals-and-best-practices)** 将深入 Ray Data 内核一探究竟。
