# veRL（HybridFlow）源码级架构深潜：混合控制器、引擎抽象、Rollout 与权重同步

> **核心命题**：SFT/DPO 本质上是“单模型在静态数据集上的微调”，而 RLHF / GRPO 则是 **Actor、Rollout、Reference、Critic 与 Reward 五类异构角色之间的分布式协同系统**——每个角色内部又是 FSDP/Megatron/vLLM/SGLang 等 SPMD 并行引擎，阶段切换时还会触发复杂的 many-to-many 数据与权重重分片（Resharding）。**[veRL](https://github.com/volcengine/verl)（HybridFlow，[arXiv:2409.19256](https://arxiv.org/abs/2409.19256)）给出的核心答案是“混合控制器编程模型”**：跨模型控制流与数据依赖用 **Ray Single-Controller** 集中编排，单模型内部算子计算则完全下放给 **Multi-Controller（SPMD）引擎**，在极致易编程性与 SOTA 吞吐之间取得了平衡。**

---

## 一、为什么 RL 训练需要专用引擎？HybridFlow 论文到源码映射

### 1.1 框架边界：veRL vs LLaMA-Factory / TRL

在动手跑训练前，先厘清三个常见框架边界问题：
1. **为什么不用 LLaMA-Factory 跑在线 RL？** SFT 只需在单个模型内部做标准前向反向，而在线 RL 需要在多个进程池中维护多个处于不同状态（训练态 vs 推理态、可训 vs 冻结）的模型与异构并行拓扑，架构范式完全不同；
2. **为什么不推荐用 veRL 跑 SFT / DPO？** 官方仓库中的 SFT 仅作 Demo 展示且多机优化不完善，DPO 则无完善产线支持；SFT 与离线/半在线偏好优化应交给 LLaMA-Factory、TRL 或 VeOmni；
3. **veRL 能自己训练 Reward Model 吗？** 不能——veRL 中的 `RewardModelWorker` 仅支持加载已通过其他框架训好、且继承自 HuggingFace `AutoModelForSequenceClassification` 的奖励模型做在线打分。

### 1.2 HybridFlow 核心概念到 veRL 源码的精确映射

| HybridFlow 论文概念 | 解决的架构痛点 | veRL 源码对应模块与核心类/文件 |
| :--- | :--- | :--- |
| **Single-Controller（Driver）** | 集中编写清晰的 RL 数据流主循环，避免多控制面逻辑碎片化 | `TaskRunner.run` + `RayPPOTrainer.fit`（`verl/trainer/main_ppo.py`、`verl/trainer/ppo/ray_trainer.py`） |
| **Multi-Controller（SPMD）** | 单模型内部矩阵算子不经过中心节点派发，最大化集合通信吞吐 | Worker 内 `torch.distributed` + FSDP/Megatron/vLLM/SGLang（`verl/workers/*`） |
| **多角色模型组合** | 按算法（PPO / GRPO / RLOO / DAPO）按需拉起角色进程组 | `role_worker_mapping` + `need_critic` / `need_reference_policy` / `need_reward_model`（`main_ppo.py`、`ppo/utils.py`） |
| **Transfer Protocol** | 把跨角色调用的 many-to-many 数据重分片拆成 **源端 Collect + 目标端 Distribute** | `Dispatch` + `@register` + `RayWorkerGroup.func_generator`（`single_controller/base/decorator.py`、`single_controller/ray/base.py`） |
| **Data Protocol** | 统一承载跨角色流转的 `prompts`、`responses`、`log_probs`、`rewards`、`advantages` | `DataProto`（`verl/protocol.py`） |
| **Flexible Placement** | 支持共置（Colocated）、分离（Split）与独立（Standalone）部署减少 GPU 空转 | `ResourcePoolManager` / `RayResourcePool` / Ray `PlacementGroup`（`single_controller/ray/base.py`） |
| **3D-HybridEngine** | 消除 Actor 在“训练并行拓扑”与“推理采样拓扑”切换时的冗余显存峰值与重分片通信 | `actor_rollout_ref.hybrid_engine`（`config/ppo_trainer.yaml`、`RayPPOTrainer.__init__`） |
| **Rollout Mode** | 适配同步混合、同节点共置、独立推理池三种物理形态 | `RolloutMode`（`HYBRID` / `COLOCATED` / `STANDALONE`，`workers/rollout/replica.py`） |
| **Weight Sync / Resharding** | Actor 参数更新后将新权重广播刷新到推理引擎 | `CheckpointEngineManager.update_weights` + vLLM/SGLang `update_weights`（`verl/checkpoint_engine/*`） |
| **Async Dataflow** | Future 化远程调用依赖，支持流水线与异步并发执行 | Ray `ObjectRef` + `materialize_futures`（`single_controller/base/decorator.py`） |

### 1.3 `veRL` 六层全局架构与多角色异步/共置范式

把上述映射拼合在一起，即可得到 `veRL` 完整的**六层工程架构全景**——从 Hydra 配置入口到底层的 FSDP/Megatron 训练面、vLLM/SGLang 推理面以及跨引擎权重同步面各司其职：

```mermaid
flowchart TB
  subgraph L1["1. 用户入口层"]
    User["Hydra YAML (ppo_trainer.yaml) + 启动脚本"]
  end

  subgraph L2["2. Driver 编排层 (Single-Controller)"]
    Driver["main_ppo -> TaskRunner -> RayPPOTrainer.fit()"]
  end

  subgraph L3["3. 控制面 (Ray) & 4. 数据与可观测性"]
    direction LR
    RayCtrl["ResourcePoolManager / RayWorkerGroup / Dispatch"]
    DataObs["StatefulDataLoader -> RLHFDataset / DataProto -> RewardFn / Logger Metrics 聚合"]
  end

  subgraph L5["5. 训练与推理计算面 (Multi-Controller SPMD)"]
    direction LR
    TrainPlane["训练数据面: Actor/Critic Worker -> TrainingWorker -> EngineRegistry -> FSDP / VeOmni / Megatron"]
    RolloutPlane["采样推理面: RolloutReplica -> vLLM / SGLang"]
  end

  subgraph L6["6. 权重同步面"]
    Sync["CheckpointEngineManager -> CheckpointEngine -> CheckpointEngineWorker -> vLLM / SGLang"]
  end

  L1 --> L2 --> L3 --> L5
  TrainPlane -- "更新权重" --> Sync
  Sync -- "热刷新权重" --> RolloutPlane
```

在多角色协同与硬件拓扑上，Classic RLHF 涉及四类模型角色与两种硬件放置策略：
- **四类核心角色状态矩阵**：`Actor`（`SFT 初始化 / 可训练`）、`Reference Policy`（`SFT 初始化 / 冻结`）、`Critic`（`RM 初始化 / 可训练`，GRPO 下省略）、`Reward Model`（`RM 初始化 / 冻结`或规则打分函数）。其中 `Rollout` 阶段由 `Prompt -> Response -> Concat -> Sentences` 生成完整序列，交由各角色分别前向产出 `old_log_prob`、`Values`、`Reference log prob` 与 `Score`，拼装进 `Batch Data` 后触发 Actor/Critic 参数更新。
- **异步驱动与物理放置（`w/o colocate` vs `w/ colocate`）**：Driver 并非同步卡死在单次 RPC 上，而是通过异步 `Call API / Receive Future` 调度各角色的 `WorkerGroup`，后者再映射到底层 `Resource Pool`——既可将 Actor、Critic、Ref 各自独占独立 GPU 池并行计算（`w/o colocate`），也可将它们与 vLLM 共置于同一 GPU 池分时复用（`w/ colocate`）。

---

## 二、Hydra 配置装配与 Ray Single-Controller 编排模型

veRL 的入口命令极其统一：`python3 -m verl.trainer.main_ppo`。其启动链路清晰划分为**Hydra 配置层 → Ray Driver → Ray 控制面 → Ray 计算面**四级穿透：

```mermaid
flowchart TB
  subgraph H["1. Hydra 配置层"]
    H1["main_ppo -> defaults 配置合并 -> 生成 DictConfig"]
  end
  subgraph D["2. Ray Driver"]
    D1["run_ppo(config) -> ray.init() + 创建远程 TaskRunner Actor"]
  end
  subgraph C["3. Ray 控制面"]
    C1["TaskRunner.run(): 构建 role_worker_mapping 与 ResourcePoolManager -> RayPPOTrainer -> init_workers()"]
  end
  subgraph W["4. Ray 计算面"]
    W1["PlacementGroups (原子资源预留) -> RayWorkerGroup -> Worker Actors (SPMD)"]
  end
  H --> D --> C --> W
```

1. **Hydra（配置装配器）**：`ppo_trainer.yaml` 通过 `defaults` 组合 `rollout`、`hf_model`、`critic`、`reward` 与 `rollout_correction` 子配置，并接收命令行 Override（如 `algorithm.adv_estimator=grpo`）生成最终 `DictConfig`。
2. **Ray（分布式执行编排器）**：`run_ppo` 初始化 Ray 后，启动单核 `TaskRunner` 远程 Actor 作为二级调度中心；`TaskRunner` 内通过 `RayClassWithInitArgs` 固化不同角色的构造参数，并交由 `ResourcePoolManager` 向集群申请 PlacementGroup，实例化 `RayWorkerGroup`（一组同构 Ray Actor，统一下发 `MASTER_ADDR/RANK/WORLD_SIZE` 环境变量，并通过 `execute_all_*` RPC 批量调度）。

核心角色映射开关如下所示（以 GRPO 为例，默认仅启用 `ActorRollout` 与 `RefPolicy`）：

```python
role_worker_mapping = {
    Role.ActorRollout: ray.remote(AsyncActorRolloutRefWorker if mode == "async" else ActorRolloutRefWorker),
    Role.Critic: ray.remote(CriticWorker),           # PPO 启用，GRPO 默认跳过
    Role.RewardModel: ray.remote(RewardModelWorker), # 仅 reward_model.enable=True 时启用
    Role.RefPolicy: ray.remote(ActorRolloutRefWorker),
}
```

---

## 三、GRPO 单步主循环源码级拆解（`RayPPOTrainer.fit`）

### 3.1 GRPO 与 PPO 在源码路径上的四大关键差异

| 维度 | GRPO（代码实现路径） | PPO（对照路径） |
| :--- | :--- | :--- |
| **Critic / Value 模型** | `need_critic(config) → False`，不实例化 `CriticWorker`，节省一张同尺寸可训大模型 | 必须启用 `CriticWorker`：`_compute_values()` → `update_critic()` |
| **组采样（一题多答）** | `rollout.n > 1`：`gen_batch.repeat(repeat_times=rollout.n, interleave=True)` | `rollout.n = 1`：每个 Prompt 仅采样 1 条回答 |
| **优势估计（Advantage）** | `compute_grpo_outcome_advantage`：按 `uid` 在组内做 mean/std 归一化，整条序列共享同一标量优势 | `compute_gae_advantage_return`：基于 `values` 做 Token 级逆序 TD + GAE 递推 |
| **KL 约束位置** | 默认通过 `actor.use_kl_loss=True` 直接将 `kl_penalty` 计入 Policy Loss（与 `use_kl_in_reward` 互斥） | 经典路径通过 `algorithm.use_kl_in_reward=True` 扣减在 Token Reward 中再参与 GAE |

### 3.2 六步主循环调用链精读

在 `verl/trainer/ppo/ray_trainer.py::RayPPOTrainer.fit` 中，每一个训练 Step 依次推进以下 6 步（进入循环前会先同步一次初始权重）：

1. **一题多答 Rollout**：将 `gen_batch` 按 `rollout.n` 交错复制并交由 `async_rollout_manager.generate_sequences` 采样生成 `responses`。
2. **重算 `old_log_probs`（极关键设计）**：默认情况下，veRL **不直接复用 vLLM/SGLang 在采样阶段返回的 `rollout_log_probs`**，而是将已生成的 `prompt + response` 送回训练侧 `actor_rollout_wg.compute_log_prob` 重新做一次前向传播！
   - **为什么宁可多算一次前向也不直接用推理引擎的 `log_probs`？**
     - ① 推理引擎（vLLM/SGLang）开启 Continuous Batching 与并发调度追求极致吞吐，不同请求在不同 Batch 切分下存在 [PyTorch 数值非确定性](https://pytorch.org/docs/stable/notes/numerical_accuracy.html#batched-computations-or-slice-computations)，导致 `logits` 存在微小漂移并在自回归中放大；
     - ② 训练阶段的策略更新必须以**训练引擎自身对已定稿 Token 序列的前向结果**作为 `old_log_prob` 锚点，才能保证后续 Mini-Batch 更新时的 Importance Sampling 比率 $\frac{\pi_\theta}{\pi_{\theta_{\text{old}}}}$ 数值完全自洽（同时顺带产出 `entropys` 指标）。
   - **“生成 Response” vs “重算 `log_prob`”的本质区别**：前者开启 `use_cache=True`（Prefill 并行 + Decode 自回归逐 Token 串行）；后者设置 **`use_cache=False`**，把完整的 `prompt + response` 一次性并行送入 `actor_module`，截取 `logits[:, -response_length - 1 : -1, :] / temperature` 并通过 `logprobs_from_logits` 一次性算出整条序列的精确对数概率。
3. **计算参考策略 `ref_log_prob`**：当启用 Reference Policy 时调用 `_compute_ref_log_prob(batch)`（参数冻结，仅单次前向）。
4. **奖励提取与组内优势计算**：`extract_reward`（来自规则 `reward_fn`、沙箱或离线加载的 RM）产出 `token_level_scores`，随后 `compute_advantage` 计算组内归一化优势（核心源码见 3.3）。
5. **Actor Mini-Batch 策略更新**：`_update_actor` 将一个 `train_batch` 按 `ppo_mini_batch_size` 切分，内部再按 `ppo_micro_batch_size_per_gpu` 做梯度累积；每轮依次计算新策略 `log_prob`、`compute_policy_loss`、Entropy 正则与 KL Penalty 后反向传播更新参数。
6. **权重同步到 Rollout**：`self.checkpoint_manager.update_weights(self.global_steps)`，保证下一个 Step 的 Rollout 使用最新权重。

将上述 6 步从 **Driver 编排 (`RayPPOTrainer`) → Worker 外壳 (`ActorRolloutRefWorker`) → 底层实现 (`vLLMRollout` / `DataParallelPPOActor` / `core_algos` / `reward`)** 逐层展开，可以得到精确到文件与函数粒度的三列调用链以及 Reward 路由分支：

```mermaid
flowchart TB
  subgraph Init["0. 初始化阶段"]
    I1["TaskRunner.run() -> role_worker_mapping -> init_model()"] --> I2["vLLMAsyncRollout.__init__() & DataParallelPPOActor.__init__()"]
  end

  subgraph Step1["1. 生成阶段 (Rollout)"]
    R1["Driver: async_rollout_manager.generate_sequences()"] --> R2["Worker: self.rollout.generate_sequences()"] --> R3["Impl: vllm_rollout_spmd.py::vLLMRollout.generate_sequences() -> inference_engine.generate()"]
  end

  subgraph Step2["2. Old / Ref LogProb 重算"]
    L1["Driver: actor_rollout_wg.compute_log_prob()"] --> L2["Worker: self.actor.compute_log_prob()"] --> L3["Impl: dp_actor.py::DataParallelPPOActor._forward_micro_batch() (产出 old_log_prob + entropy loss)"]
    RF1["Driver: ref_policy_wg.compute_ref_log_prob()"] --> RF2["Worker: self.ref_policy.compute_log_prob()"] --> RF3["Impl: dp_actor.py::_forward_micro_batch() (按 ref.log_prob_micro_batch_size_per_gpu 分块)"]
  end

  subgraph Step3["3. 奖励计算与路由 (reward.py::compute_reward)"]
    RW0{"config.reward_model.enable?"}
    RW0 -- "True (神经 RM)" --> RWM["rm_wg.compute_rm_score()"]
    RW0 -- "False (规则/自定义)" --> RWN["NativeRewardManager.__call__()"]
    RWN --> RWC{"custom_reward_function 存在?"}
    RWC -- "True" --> RWCustom["用户自定义 my_reward_fn()"]
    RWC -- "False" --> RWDef["utils/reward_score/__init__.py::default_compute_score() (如 gsm8k.py)"]
    RWM --> RWT["token_level_scores -> 可选 use_kl_in_reward -> token_level_rewards"]
    RWCustom --> RWT
    RWDef --> RWT
  end

  subgraph Step4["4. 优势计算 & 5. 策略更新 & 6. 权重同步"]
    A1["Driver: compute_advantage()"] --> A2["Impl: core_algos.py::compute_grpo_outcome_advantage() -> advantages"]
    A2 --> U1["Driver: actor_rollout_wg.update_actor() -> self.actor.update_policy()"]
    U1 --> U2["Impl: dp_actor.py::update_policy() -> compute_policy_loss() + 可选 kl_penalty() -> backward + step"]
    U2 --> S1["checkpoint_manager.update_weights() + 周期性 FSDP Checkpoint 保存"]
  end

  Init --> Step1 --> Step2 --> Step3 --> Step4
```

### 3.3 核心算法与数据协议源码精读

#### 数据与工具契约（`RLHFDataset`）
- 数据集加载入口 `trainer/main_ppo.py::create_rl_dataset()` 会先检查 `data.custom_cls` 是否配置：若命中则实例化用户自定义 `MyDataset()`，否则默认走内置 `RLHFDataset()`。
- 训练数据统一使用 `.parquet` 格式（支持 `prompt`、`reward_model.ground_truth`、`extra_info` 以及 VLM 场景下的 `images` 字段，通过 `data.image_key=images` 指定）；
- `RLHFDataset.__getitem__` 调用 `apply_chat_template(..., add_generation_prompt=True)` 后，默认执行 **Left Padding**（适配自回归续写），并在开启 `use_remove_padding=True` 时配合 Sequence Packing 消除冗余计算；
- Agentic/工具调用场景通过 `tool_config_path` 在初始化时批量解析 `tool_schemas` 注入上下文。

#### 组内优势与 Dr.GRPO（`compute_grpo_outcome_advantage`）
```python
# verl/trainer/ppo/core_algos.py
scores = token_level_rewards.sum(dim=-1)
for i in range(bsz):
    id2score[index[i]].append(scores[i])  # index[i] 即同一 Prompt 的 uid
for idx in id2score:
    t = torch.stack(id2score[idx])
    id2mean[idx], id2std[idx] = torch.mean(t), torch.std(t)
for i in range(bsz):
    if norm_adv_by_std_in_grpo:
        scores[i] = (scores[i] - id2mean[index[i]]) / (id2std[index[i]] + epsilon)
    else:  # Dr.GRPO (arXiv:2503.20783)：仅减均值不除标准差，消除题目难度方差偏置
        scores[i] = scores[i] - id2mean[index[i]]
advantages = scores.unsqueeze(-1) * response_mask
```

#### Dual-Clip PPO 策略损失与低方差 KL 惩罚（`compute_policy_loss` & `kl_penalty`）
veRL 的 `compute_policy_loss` 并非基础版单边 Clip，而是集成了 **Dual-Clip PPO**（[arXiv:1912.09729](https://arxiv.org/pdf/1912.09729)）：
- 对正优势 $A > 0$，标准截断限制 `ratio` 上界不超过 $1 + \epsilon_{\text{high}}$，防止高优样本一步拉爆导致熵崩塌；
- 对负优势 $A < 0$，当重要性采样比率 `ratio` 异常飙升（如超过 `clip_ratio_c=3.0`）时，额外引入第三项下界 `pg_losses3 = -advantages * clip_ratio_c` 并通过 `torch.min(pg_losses3, clip_pg_losses1)` 封顶负梯度幅度，极大提升了长序列离线/半在线训练稳定性。

KL 散度计算提供四种模式，默认采用 John Schulman 提出的无偏低方差非负估计 **`low_var_kl`（`k3`）**，并对结果做 `[-10, 10]` 截断防数值溢出：

$$\mathbb{D}_{\mathrm{KL}}^{k3}\left(\pi_\theta \,\|\, \pi_{\mathrm{ref}}\right) = \frac{\pi_{\mathrm{ref}}(o_i \mid q)}{\pi_\theta(o_i \mid q)} - \log\frac{\pi_{\mathrm{ref}}(o_i \mid q)}{\pi_\theta(o_i \mid q)} - 1$$

```python
if kl_penalty in ("low_var_kl", "k3"):
    kl = ref_logprob - logprob
    ratio = torch.exp(kl)
    kld = (ratio - kl - 1).contiguous()
    return torch.clamp(kld, min=-10, max=10)
```

---

## 四、训练后端统一抽象：FSDP2、VeOmni 与 Megatron-LM

为了解耦编排逻辑与底层分布式张量框架，veRL 设计了 **`TrainingWorker → EngineRegistry.new(...) → BaseEngine.train_batch`** 三层统一抽象。无论底层选用哪种策略，上层看到的永远是一致的 `train_batch` 模板（`maybe_fix_3d_position_ids` → `optimizer_zero_grad` → `forward_backward_batch` → `optimizer_step`）：

| 训练后端（`strategy`） | 源码实现与配置入口 | 核心机制与关键特性 | 适用模型与场景 |
| :--- | :--- | :--- | :--- |
| **FSDP / FSDP2** | `workers/engine/fsdp/transformer_impl.py`<br/>（`engine/fsdp.yaml`） | 仓库内实现最完备的引擎；FSDP2 支持 `MixedPrecisionPolicy`、`CPUOffloadPolicy(pin_memory=True)`、`reshard_after_forward` 与 `apply_fsdp2` 分片加载；内部通过 `prepare_micro_batches` 自动做 DP 间微批对齐 | `7B–32B/70B` 通用快速实验首选；开箱即用支持参数/优化器 CPU Offload |
| **VeOmni 适配层** | `workers/engine/veomni/transformer_impl.py`<br/>（`engine/veomni.yaml`） | 轻量适配外部 `veomni` 库，暴露 `ulysses_parallel_size`（长上下文序列并行）、`expert_parallel_size`（MoE EP）、`enable_full_shard`、`activation_gpu_limit`；以 `model_fwd_context / model_bwd_context` 托管激活值异步 Offload，并提供 `offload_veomni_model_to_cpu` | 超长上下文（多模态/长 CoT）、稀疏 MoE 大模型与极致激活显存受限场景 |
| **Megatron-LM** | `workers/megatron_workers.py`<br/>（`ppo_megatron_trainer.yaml`） | 支持完整的 **3D 并行**（`TP` 张量并行 + `PP` 流水线并行 + `CP` 上下文并行），配合 TransformerEngine 实现高性能混合精度算子 | `32B`、`70B` 及 `671B` 超大密集/MoE 模型大规模多机生产训练 |

---

## 五、Rollout 部署模式与 `CheckpointEngine` 四步权重同步

### 5.1 三种 `RolloutMode` 部署形态

在 `verl/workers/rollout/replica.py` 中，`RolloutMode` 枚举定义了训练引擎与推理引擎的物理拓扑关系：
- **`HYBRID`（默认混合共置）**：训练（FSDP/Megatron）与推理（vLLM/SGLang）复用同一批 GPU 进程/资源池分时复用，通过 CPU Offload 与 Sleep 机制让出显存，GPU 利用率最高；
- **`COLOCATED`（同节点共置）**：部署在相同的 PlacementGroup 物理节点内但独立进程隔离；
- **`STANDALONE`（独立资源池分离）**：Rollout 与 Trainer 各自独占独立 GPU 节点池，适合全异步 In-Flight RL 训练，彻底消除同步等待。

在具体实例化上，Driver 创建 `RolloutReplica` 时会并发驱动**资源分配、引擎派生与服务发现**三条初始化支路：

```mermaid
flowchart LR
  Driver["Driver"] -- "create" --> RR["RolloutReplica"]
  RR -- "allocate" --> RP["ResourcePool -> PlacementGroups"]
  RR -- "spawn" --> WG["RayWorkerGroup -> CheckpointEngineWorker"]
  RR -- "launch" --> Svc["Rollout 推理服务 (vLLM / SGLang)"]
  Svc -- "回传 server address" --> Driver
```

### 5.2 `CheckpointEngineManager.update_weights` 三域同步拓扑

每轮 Actor 参数更新完毕后，必须把最新权重安全、无竞态地刷入所有推理副本。从集群架构视角看，权重同步跨越**训练侧、协调器、采样侧**三个控制域——由 `CheckpointEngineManager` 与 `TopologyBuilder` 为双方构建匹配的 `PlacementGroup` 与通信拓扑，再并发执行 Sender 与 Receiver 更新 `ServerAdapter`：

```mermaid
flowchart LR
  subgraph TrainSide["训练侧"]
    ME["Model Engine"] --> CE["Checkpoint Engine"]
  end
  subgraph Coord["协调器 (Driver)"]
    CEM["CheckpointEngineManager"] --> TB["TopologyBuilder<br/>为训练/采样双方构建拓扑与 PG"]
  end
  subgraph RolloutSide["采样侧"]
    TWG["Trainer WorkerGroup"] -- "发送权重" --> RWG["Rollout WorkerGroup"]
    RWG -- "接收" --> CEW["CheckpointEngineWorker"] --> SA["更新 ServerAdapter (vLLM / SGLang)"]
  end

  CE -. "受控触发" .-> CEM
  TB -. "分配 PG 与建组" .-> TWG
  TB -. "分配 PG 与建组" .-> RWG
```

落到 `verl/checkpoint_engine/base.py` 源码中，每次触发都会固化执行以下四步标准协议：

```python
# 1. 中止推理副本上所有残留/在途生成请求，保证状态干净
await asyncio.gather(*[r.abort_all_requests() for r in self.replicas])
# 2. 让推理引擎进入休眠/释放临时 KV Cache 显存，腾出权重接收空间
await self.sleep_replicas()
# 3. 在 Trainer WorkerGroup 与 Rollout WorkerGroup 之间建通信拓扑（NCCL Process Group）
self.build_process_group(rollout)
# 4. Trainer 端广播与 Rollout 端接收并发执行，完成在线权重热更新
ray.get(trainer.update_weights(global_steps=global_steps) + rollout.update_weights(global_steps=global_steps))
```

---

## 六、VLM 实战速览：`Qwen3-VL (8B)` GRPO 启动参数解剖

下面以一个多模态视觉语言模型 `Qwen3-VL (8B)` 在 Megatron + vLLM 后端跑 GRPO 为例，展示核心启动命令与五大参数分组映射：

```bash
python3 -m verl.trainer.main_ppo --config-path=config \
  --config-name='ppo_megatron_trainer.yaml' \
  algorithm.adv_estimator=grpo \
  data.train_batch_size=512 data.max_prompt_length=1024 data.max_response_length=2048 \
  data.image_key=images \
  actor_rollout_ref.model.path=$HF_MODEL_PATH \
  actor_rollout_ref.actor.megatron.pipeline_model_parallel_size=$PP \
  actor_rollout_ref.actor.megatron.tensor_model_parallel_size=$TP \
  actor_rollout_ref.actor.megatron.context_parallel_size=$CP \
  actor_rollout_ref.rollout.name=vllm actor_rollout_ref.rollout.tensor_model_parallel_size=$GEN_TP \
  actor_rollout_ref.rollout.n=5 actor_rollout_ref.actor.use_kl_loss=True actor_rollout_ref.actor.kl_loss_coef=0.01
```

| 参数分组 | 关键参数 | 架构影响点 |
| :--- | :--- | :--- |
| **Hydra 入口** | `--config-name=ppo_megatron_trainer.yaml` | 装配 Megatron 后端、Rollout 与默认 Trainer 契约 |
| **RL 算法** | `adv_estimator=grpo`、`rollout.n=5`、`use_kl_loss=True`、`kl_loss_coef=0.01` | 关闭 Critic，按组内 5 次采样归一化，KL 直接入 Loss |
| **多模态数据** | `train_batch_size=512`、`max_prompt/response_length`、`data.image_key=images` | 决定总 Token 预算与 Parquet 图像列解析字段 |
| **训练并行拓扑** | `megatron.{TP, PP, CP}`、`optim.lr` | 切分训练侧模型权重与上下文通信域 |
| **推理 Rollout** | `rollout.name=vllm`、`rollout.tensor_model_parallel_size=$GEN_TP` | 独立配置推理侧张量并行度（可与训练侧 `TP` 不同，靠权重同步自动 Reshard） |

---

## 小结与下一篇预告

读懂 `veRL` 的混合控制器设计、`old_log_prob` 数值一致性防线、三引擎抽象与四步权重同步协议，便具备了在框架层精准定位扩展点的能力。但“代码能跑通”与“显存不炸、吞吐翻倍、Reward 稳步爬升”之间还隔着大量调参细节——下一篇 **[05 · veRL + GRPO 分布式强化学习实战：算力账本、显存并行调优、实验剖析与排障手册](#/ray-verl/verl-grpo-training-and-tuning-guide)** 将给出完整的 GPU 资源门槛表、实测耗时账本、OOM 七步止血法、GSM8K Token 级显微镜分析以及 12 类一线踩坑排障指南。
