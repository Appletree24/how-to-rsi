# veRL + GRPO 分布式强化学习实战：算力账本、显存并行调优、实验剖析与排障手册

> **核心命题**：在强化学习后训练中，“写对损失函数”只占工程难度的 10%，剩下 90% 决定了实验能否跑起来、算力账单能不能承受：**如何在 Rollout 耗时占比超 `75%` 的瓶颈下用三层 Batch 与在线度 $s$ 换吞吐、如何在同时驻留多模型权重与 KV Cache 时用七步阶梯法止住 OOM、以及如何在单机/多机 Ray/NPU 环境下绕开隐蔽的依赖与硬件暗坑。**

---

## 一、PPO / GRPO 核心机制与三层 Batch 在线度体系

### 1.1 重要性采样比率、正负优势截断与偏离线陷阱

在 PPO 与 GRPO 中，策略梯度的核心锚点是新旧策略对同一生成序列的概率比——**重要性采样比率（Importance Sampling Ratio）** $r_t(\theta) = \frac{\pi_\theta(a_t \mid s_t)}{\pi_{\theta_{\text{old}}}(a_t \mid s_t)} = \exp(\text{log\_prob} - \text{old\_log\_prob})$：

- **双重作用**：① **加权更新**：当采样与更新存在步数滞后时，对概率变化更大的样本赋予不同梯度权重；② **限幅防崩塌**：若没有比率与 `clip(r_t, 1-ε, 1+ε)`，正样本学习目标退化为固定常数 $A_t$，会迅速引发**熵崩塌（Entropy Collapse）**。
- **正负样本非对称截断直觉**（以 $\epsilon=0.2$ 为例）：
  - **正优势 $A^+ > 0$**：优化目标希望拉高 $r_t$，此时起作用的是 **`clip` 上界 `1.2`**（$\min(1.5, 1.2) = 1.2$），防止正样本概率暴涨过快；
  - **负优势 $A^- < 0$**：优化目标希望压低 $r_t$，此时起作用的是 **`clip` 下界 `0.8`**（由于乘了负数，等价于 $\min(-0.6, -0.8) = -0.8$），防止负样本概率被一脚踩死。
- **为什么偏离线训练中“正样本概率也可能下降”？** 因为采样样本是由旧策略通过 top 概率采样产出的分布内高概率句；随着新策略不断更新漂移，分布重心移出旧采样区域，若同步滞后步距较大，正负样本在新模型下的绝对概率都可能出现下降。

### 1.2 三层 Batch 体系与在线程度 $s$ 公式

工程配置中最容易混淆 `train_batch_size`、`ppo_mini_batch_size` 与 `ppo_micro_batch_size_per_gpu` 三层概念（特别是 GRPO 下还会叠加 `rollout.n`）：

| 配置参数 | 实际物理含义 | 真实样本数换算（GRPO 必看） | 对显存与效果的影响 |
| :--- | :--- | :--- | :--- |
| **`data.train_batch_size`** | 单轮 Rollout 采样出的 Prompt 批大小 | 一次 Rollout 产出的总轨迹数为 **`train_batch_size × rollout.n`** | 决定策略滞后程度（在线度 $s$）；**不直接决定单卡前向峰值显存** |
| **`actor.ppo_mini_batch_size`** | Actor 每更新 1 次权重消耗的 Prompt 数 | veRL 源码强制同一 Prompt 的 `n` 条回答留在同一批内，真实 Mini-Batch 轨迹数为 **`mini_batch_size × rollout.n`** | 决定单轮 Rollout 后更新多少次 Optimizer；越大越稳但同步期更长 |
| **`actor.ppo_micro_batch_size_per_gpu`** | 每张 GPU 单次前向/反向实际塞入的微批 | 真实 Micro-Batch 轨迹数为 `micro_bs × rollout.n`（每累积 `n = mini_batch / micro_batch` 个微批执行一次 `optimizer.step()`） | **真正决定单卡激活值显存占用**的阀门 |

三层 Batch 与梯度累积、权重同步之间的完整调度闭环如下图所示：

```mermaid
flowchart LR
  ActorRollout["Actor_Rollout 模型"] -- "采样 train_batch_size 条" --> RolloutSamples["Rollout 样本池"]
  RolloutSamples -- "按 mini_batch_size 切分 (共 s 步)" --> Trainer["Trainer (参数更新步)"]
  Trainer -- "按 micro_batch_size 切分" --> Bwd["Loss 计算 & 反向传播"]
  Bwd --> GradAcc{"是否完成梯度累积 n 次?"}
  GradAcc -- "否 (继续累积)" --> Bwd
  GradAcc -- "是 (optimizer.step)" --> SyncCheck["完成 1 个 Mini-Batch 更新"]
  SyncCheck -- "每 s 次更新 sync model weights" --> ActorRollout
```

由此可精确定义 RL 训练的**在线程度（On-policy Degree）** $s$（当 `ppo_epochs = 1` 时）：

$$s = \text{ppo\_epochs} \times \frac{\text{data.train\_batch\_size}}{\text{actor.ppo\_mini\_batch\_size}}$$

- **$s = 1$（纯在线 / Pure On-Policy）**：Rollout 一次仅更新一次参数，样本新鲜度最高，`old_log_prob == log_prob`（IS 比率恒为 1 退化为纯在线梯度），但每步都要等同步 Rollout，吞吐最低；
- **$s = N$（半在线 / Semi-Online，veRL 默认实战态）**：先串行采样一批大 `train_batch_size`，再切分成 $N$ 个 `mini_batch` 连续更新 $N$ 步，用轻微滞后换取大幅加速；
- **$s = \infty$（完全离线）**：退化为预采样离线数据集，随着策略偏离，IS 比率衰减至近零，样本效率最低。

> **超慢 Reward 场景（如复杂沙箱/多轮 Agent 裁判）的异步改造思路**：当单条 Reward 评估耗时极大或步距很大时，可在工程上将 Rollout 与 Trainer 解耦，维护一个带**策略版本号与背压水位线**的样本池 $P$：Rollout 持续生产（带当前版本号）并投递给异步 Reward 服务；Reward 完成后落入样本池 $P$（当 $P$ 积压超阈值时反压降速 Rollout）；Trainer 端持续从 $P$ 中抽取 `mini_batch_size` 更新参数并周期刷新 Rollout 权重。

---

## 二、算力门槛与阶段耗时实测账本

### 2.1 7B–70B 模型 GRPO 最低硬件资源参考

强化学习需同时容纳 Actor 训练态/推理态权重、优化器状态、Reference 模型以及 Rollout KV Cache，显存需求远高于同尺寸 SFT：

| 模型规格 | 最低实测 GPU 配置 | 训练后端 | Rollout 引擎 | `train_bs` | `micro_bs` | Rollout `TP` | `gpu_memory_utilization` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Qwen2-7B** | `2 × A100 (80G)` | FSDP | vLLM | `1024` | `16` | `2` | `0.6` |
| **Qwen2-14B** | `4 × A100 (80G)` | FSDP | vLLM | `1024` | `16` | `4` | `0.5` |
| **Qwen2-32B** | `8 × H20 (96G)` | Megatron | vLLM | `512` | `1` | `8` | `0.8` |
| **Qwen3-32B** | `16 × A100 (80G)` | FSDP | vLLM | `256 / 32` | `1` | `4` | `0.6` |
| **Qwen2-70B** | `32 × H20 (96G)` 或 `32 × A100 (80G)` | FSDP | vLLM | `1024` | `dynamic` | `16` | `0.6` |

- **硬性规模规律**：① **32B 模型无法塞进单机 `8 × A100 (80G)`**，至少需要 `16 × A100` 或 `8 × H20 (96G)` 配合 Megatron；② **8 卡以内强烈建议单机运行**，切忌拆成“2 机 × 4 卡”，跨机通信延迟会明显拖慢训练。

### 2.2 16×A100 阶段耗时剖析：Rollout 占比高达 `76%–85%`

以下是在 `16 × A100`、约 `8k` 上下文、`ppo_mini_batch_size = 16` 固定条件下，改变 `train_batch_size`（即在线程度 $s$）测得的各阶段耗时与占比（单位：秒）：

| 模型 | `train_bs` | 在线度 $s$ | Rollout 耗时 / 占比 | `old_log_prob` | `ref_log_prob` | `update_actor` | 单轮总耗时 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Qwen3-32B** | `16` | `1`（纯在线） | `166s` / **`76.1%`** | `10s` | `17s` | `25s` | `218s` |
| **Qwen3-32B** | `32` | `2` | `166s` / `64.1%` | `18s` | `24s` | `51s` | `259s` |
| **Qwen3-32B** | `64` | `4` | `166s` / `51.1%` | `26s` | `31s` | `102s` | `325s` |
| **Qwen3-32B** | `128` | `8` | `221s` / `41.3%` | `53s` | `59s` | `203s` | `536s` |
| **Qwen3-8B** | `16` | `1`（纯在线） | `97s` / **`85.1%`** | `4s` | `5s` | `8s` | `114s` |
| **Qwen3-8B** | `32` | `2` | `98s` / `75.4%` | `8s` | `10s` | `14s` | `130s` |
| **Qwen3-8B** | `64` | `4` | `104s` / `66.2%` | `13s` | `12s` | `28s` | `157s` |
| **Qwen3-8B** | `128` | `8` | `117s` / `56.5%` | `14s` | `21s` | `55s` | `207s` |

**两大关键洞察**：
1. 在纯在线（$s=1$）模式下，**`76.1%–85.1%` 的时间全卡在自回归 Rollout 上**，训练算力大量闲置；
2. **Rollout 具有极佳的批量并发弹性**：以 `Qwen3-8B` 为例，当 `train_bs` 从 `16` 扩大 **`8 倍`** 至 `128` 时，Rollout 耗时仅从 `97s` 增长到 `117s`（**仅增 `1.2 倍`**），而单步有效更新样本量却扩大了 8 倍。**适当放大 `train_batch_size`（如 $s=4 \sim 8$），是以微幅离线度换取数倍端到端吞吐的高性价比工程杠杆。**

---

## 三、单机、多机 Ray、异构 NPU 部署与权重闭环

### 3.1 单机 vs 多机 Ray 集群环境铁律

1. **依赖隔离边界**：单机验证不要创建多机 Ray 集群，可直接清理冲突包并 `pip install -e .` 本地可编辑安装；**多机训练必须保留与集群控制面一致的增强版 Ray 包**，严禁靠人工逐台登录 Worker 容器 `pip install`（Worker 随时可能因节点抢占重建导致手装包丢失），所有依赖与代码必须通过镜像、平台选装包配置或 `ray job submit --runtime-env=verl/trainer/runtime_env.yaml` 统一下发。
2. **节点计数口径**：`trainer.nnodes` **只统计 GPU Worker 节点数，绝对不要把纯 CPU Head 节点算进去**（例如 1 台 CPU Head + 2 台 8 卡 Worker，填 `trainer.nnodes=2`、`trainer.n_gpus_per_node=8`）。
3. **存储安全红线**：`DATA_HOME`、模型权重、`trainer.default_local_dir` 与 TensorBoard 目录**全部必须指向共享网络存储（NAS / HDFS Fuse）**，严禁写入容器本地临时目录 `/tmp`，否则高频保存 Checkpoint 会瞬间打爆宿主机磁盘导致节点被驱逐。
4. **Ascend 910B NPU 多机训练注意**：在昇腾 910B NPU 集群上拉起 Ray 集群时，**Head 节点必须选用与 Worker 完全一致的 NPU 卡型与规格**，否则极易在调度初始化阶段触发 `torch_npu` 初始化失败。

### 3.2 自定义 Reward 函数与业务落地三路线

在 veRL 中，Reward 调度器位于 `verl/trainer/ppo/reward.py::compute_reward()`（具体双分支路由图参见 **[第 04 篇三列调用链与 Reward 路由图](#/ray-verl/verl-architecture-and-hybridflow)**）：当 `reward_model.enable=True` 时走神经 RM 路径；当关闭 RM 时进入 `NativeRewardManager.__call__()`，若配置了 `custom_reward_function.path` 与 `.name`（签名 `compute_score(data_source, solution_str, ground_truth, extra_info=None)`）则执行用户自定义打分函数，否则回落到内置 `default_compute_score()`（如 `gsm8k.py`），并配合 `reward_model.reward_manager=naive|batch|prime|dapo` 控制串行或批量并发调用。业务上产生奖励信号分为三条清晰路线：
- **规则奖励（Rule-based）**：用于数学/代码及带强结构约束的任务（JSON Schema、字数/格式控制、工具调用终态验证）；
- **奖励模型（RM / Rubric-RM）**：用于无唯一标准答案、偏主观风格或开放域生成（详见 [Rubric RL 专题](#/rubric-rl/overview)）；
- **线上后验反馈**：直接采用真实用户点击/转化等后验信号，准确度最高但训练反馈周期最长。

### 3.3 FSDP Checkpoint 合并与推理部署

FSDP 默认按 `world_size` 分片保存 `model_world_size_*_rank_*.pt`、`optim_*` 与 `extra_state_*`。训练完成后需合并为标准 HuggingFace 权重，再交给 vLLM / SGLang 等高性能推理引擎部署上线（无 GPU 的纯 CPU 登录机执行合并时需加上 `--use_cpu_initialization`；老版本目录结构使用 `verl/scripts/legacy_model_merger.py`）：

```bash
export CKPT_PATH=${checkpoint_save_path}/global_step_${i}
python3 scripts/model_merger.py merge \
  --backend fsdp \
  --local_dir ${CKPT_PATH}/actor \
  --target_dir ${CKPT_PATH}_hf
```

---

## 四、显存优化（OOM 七步止血法）与吞吐加速

RL 训练中 **OOM 几乎全集中在 Rollout 阶段**，因为此时 GPU 显存峰值同时背负着：**`未卸载的模型/优化器分片 + Rollout 副本权重 + 自回归生成产生的 KV Cache`**。

### 4.1 OOM 七步阶梯止血清单（按生效速度排序）

1. **微批压底**：把所有带 `_per_gpu` 的 `micro_batch_size`（`actor.ppo_micro_batch_size_per_gpu`、`rollout.log_prob_micro_batch_size_per_gpu`、`ref.log_prob_micro_batch_size_per_gpu`）优先降至 `1`。
2. **增大 Rollout 张量并行度 `TP`**：效果最立竿见影；但必须遵守铁律——**`TP` 必须能整除模型的 `num_attention_heads`**（如 Qwen2-7B 有 28 个注意力头，`TP` 只能取 `1/2/4`，设 `8` 会直接报 `ValueError`；不过允许 `TP < num_gpus`，例如 8 卡跑 `TP=4`）。注意 FSDP 切分显存收益呈反比例曲线（32B 模型 FP16 占 64G，8 卡每卡 8G，扩到 16 卡仅多省 4G 却引入跨节点通信开销），因此尽量以**整机节点数**规划分片。
3. **调低 `rollout.gpu_memory_utilization`**（常规推荐区间 `[0.5, 0.7]`）：务必注意不同推理引擎版本对该参数的语义完全不同：
   - **vLLM `< 0.7.0`**：按当前**剩余可用显存**的该比例预分配 KV Cache；
   - **vLLM `>= 0.7.0`**：限制 vLLM 最多使用**整卡总显存**的该比例（若训练参数未 Offload，设过高必 OOM）；
   - **SGLang**：静态划拨模型权重 + KV Cache 的比例，但推理期临时激活仍会额外占用余下的 `(1 - ratio)` 空间。
4. **开启梯度检查点**：`actor_rollout_ref.model.enable_gradient_checkpointing=True`，大幅压缩前向保留的激活显存。
5. **开启 FSDP Offload**：设置 `actor.fsdp_config.param_offload=True` 与 `optimizer_offload=True`（Reference 模型默认已开启 `param_offload=True`），在 Rollout 期将参数和优化器状态临时卸载到主机内存。
6. **长上下文启用 `dynamic_batchsize` + 序列并行（SP）**：对于超长文本/视频任务，直接切到动态微批模式配合 `ulysses_sequence_parallel_size`，只需确保单卡总 Token 在 `max_token_per_gpu × sp_size` 以内即可杜绝序列长度波动引发的偶发 OOM。
7. **控制 Checkpoint 保留数与保存频率**：高频全量存盘不仅可能打满磁盘，部分异步写盘过程还会引发主机内存持续攀升被 kubelet 驱逐。

### 4.2 显存充裕时的三大“空间换时间”加速法则

一旦显存出现富余，可反向放宽以下三项直接拉升整体吞吐：
1. **减小 `TP`**：减少跨卡 Tensor Parallel 集合通信，获得更多独立 Rollout 副本并发采样；
2. **提高 `gpu_memory_utilization`**：给 vLLM 更多 KV Cache 空间，杜绝并发打满时频繁触发 Preemption / Recompute / Swap 导致的真实 Token 吞吐暴跌；
3. **调大 `max_num_seqs` 与 `max_num_batched_tokens`**：提升 Decode 阶段有效 Batch Size，吃满 Tensor Core 算力。

---

## 五、GSM8K 实验剖析与 Token 级重要性采样显微镜

### 5.1 Qwen2-7B-Instruct（8×A100，15 Epochs / 435 Steps / 6 小时）实证现象

在标准 GSM8K（7.5K 训练 + 1K 验证，规则奖励：格式 `####` 与数值均正确计 `1.0`，否则 `0`）上跑完 15 个 Epoch 后：
- **准确率跃升**：严格口径（数值 + 格式全对）从基座的 **`0.221`（22.1%）** 飙升至 **`0.901`（90.1%）**；由于格式对齐门槛极易习得，训练仅第 **20 Step** 验证集 Reward 即冲上 `0.85`，此后稳步向推理准确率爬升。
- **反直觉现象：为什么输出反而变短、没有出现 DeepSeek-R1 式的“Aha Moment”反思？**
  - 一方面，基座模型本身偏冗长且带 CoT Prompt，优化后剥离了冗余废话，输出更加紧凑；
  - 另一方面，GSM8K 属于较简单的四则应用题，模型直接步进即可拿满 Reward，**任务难度与基座推理潜力尚未逼迫出“Wait, let me double check”式的自我回溯反射**（相比之下，更高阶的 `Qwen3` 模型则常出现过度反思甚至在非思考模式刷反思词的倾向，参见 [后训练实战（下）](#/training/post-training-alignment-and-rl)）。
- **熵收敛轨迹**：在 `iter_20` 时 Logit Entropy 约 **`0.28`**，同一问题采样 3 次呈现出多样的解题表述；训练到 `iter_400` 时熵降至 **`0.08`**，3 次采样的推理路径与句式几乎高度收敛一致。

### 5.2 Token 级概率比显微镜：Clip 到底截断了哪些 Token？

将同一段 Prompt 与固定参考 Response 分别喂给原始 `Qwen2-7B-Instruct`（`old_prob`）与训练 20 步后的 GRPO 模型（`new_prob`），在 $\epsilon = 0.2$（合法比值区间 $[0.8, 1.2]$）下观察逐 Token 的重要性采样比值 $r_t = \text{new\_prob} / \text{old\_prob}$，会发现一个极具启发性的规律：

| 典型 Token 片段 | 基座概率 (`old_prob`) | GRPO-20 概率 (`new_prob`) | 概率比 (`new / old`) | 是否被 $\epsilon=0.2$ 截断 |
| :--- | :---: | :---: | :---: | :--- |
| 数字与确定实体（如 `1`、`6`、`eggs`、`day`） | `0.9998 ~ 1.0000` | `1.0000` | `1.0000 ~ 1.0002` | 否（高度稳定） |
| 换行与结构分隔符（`.\n`） | `0.1418` | `0.0834` | **`0.5879`** | **是（触发下界截断）** |
| 公式引导符（`:\n` / `\[`） | `0.0573` / `0.0808` | `0.0189` / `0.0284` | **`0.3298`** / **`0.3510`** | **是（放弃旧 LaTeX 格式）** |
| 话语转折词（`So`） | `0.1312` | `0.0004` | **`0.0029`** | **是（路径选择切换）** |
| 旧答案格式锚点（`**` / `$` / `1`） | `0.1353` / `0.5188` / `0.9975` | `0.0079` / `0.0000` / `0.0098` | **`0.0582`** / **`0.0000`** / **`0.0098`** | **是（强力抑制错误 `**$18**` 格式，转向 `#### 18`）** |

**核心结论**：RL 微调期间绝大多数内容性 Token 的概率比几乎贴近 `1.0`；**真正触发 Clip 截断的，高度集中在高熵的格式分隔符（换行、Markdown 加粗、LaTeX 括号）与逻辑转折词（`So`）上**——它们正是模型改变格式分布与切换解题分支的“决策枢纽 Token”。

---

## 六、生产参数速查与 12 类高频故障排障手册

### 6.1 核心参数速查归档

| 模块 | 核心参数 | 默认值 / 推荐设置与注意点 |
| :--- | :--- | :--- |
| **Algorithm** | `adv_estimator` / `use_kl_in_reward` | 设为 `grpo`；**`use_kl_in_reward` 与 `actor.use_kl_loss` 绝不能同时为 `True`** |
| **Actor** | `optim.lr` / `clip_ratio` / `kl_loss_coef` / `kl_loss_type` | `lr=1e-6`、`clip_ratio=0.2`、`kl_loss_coef=0.001`、`low_var_kl` |
| **Model** | `use_remove_padding` / `enable_gradient_checkpointing` | 均推荐 `True`，兼顾 Sequence Packing 吞吐与显存安全 |
| **Rollout** | `name` / `mode` / `n` / `gpu_memory_utilization` | `vllm`（或 `sglang`）、`async`、`n=5`、`[0.5, 0.7]` |
| **Trainer** | `save_freq` / `test_freq` / `val_before_train` / `logger` | Checkpoint 存共享盘并调大 `save_freq`（如 `20`–`1000`）防爆盘 |

### 6.2 12 类高频生产报错与根因速查

| 序号 | 报错现象 / 日志特征 | 真实根因与一招解法 |
| :---: | :--- | :--- |
| **1** | `Waiting for register center actor ... 0s out of 300s` 卡死 | V100 在特定 Ray 版本下不兼容（换 A100+）；或误从命令行启动工具拉起集群（改用标准任务模板提交，单机勿勾创建 Ray 集群） |
| **2** | `Qwen3ForCausalLM has no vLLM implementation` | vLLM 版本过低不支持 Qwen3；升级 vLLM 至 **`>= 0.8.4`**（或升级对应新版基础镜像） |
| **3** | `cannot import name 'ForkingPickler' from 'torch.multiprocessing.reductions'` | 开源 `ray` 与集群增强版 `ray` 包混装冲突；卸载重装匹配环境的单个 Ray 包 |
| **4** | `FlashInfer is not available. Falling back to PyTorch-native...` | 缺少 FlashInfer（跑 Qwen3 等强烈依赖）；按当前 CUDA 与 PyTorch 版本精确匹配对应 `flashinfer-python` whl 源安装 |
| **5** | `WARN: rank 0 grad_norm is not finite: nan` | 高概率为单机 GPU 硬件异常（ECC/显存错误），将异常节点加入集群黑名单（Blacklist）换机重试 |
| **6** | `size mismatch ... copying a param with shape [...] from checkpoint` | 更换了不同参数量模型，却沿用了相同的 `trainer.project_name / experiment_name` 导致自动 Resume 加载了旧尺寸 Checkpoint |
| **7** | `RuntimeError: No available nccl backend found on device type cpu` | 宿主机显卡驱动过旧（`4xx` 版本不兼容新 NCCL，需 **`535+`**）；拉黑该低版本驱动机器重试 |
| **8** | 多机训练用户组无 CPU Quota，如何拉起 Head 节点？ | 将 Head 选为与 Worker **完全相同的 GPU 卡型与规格**，开启容错重提交与 Ray 作业模式，并关闭“Head 禁止跑计算”的开关环境变量 |
| **9** | 多机 `ray job submit` 报 `403 Forbidden` 或缺失网关认证头 | 检查 `RAY_ADDRESS` 是否误填成了 Dashboard URL 而非 Job Submit Port（IPv6 需带方括号 `http://[...]:port`），并确认认证 Token 环境变量有效 |
| **10** | `No available node types can fulfill resource request` | 检查 `trainer.nnodes × n_gpus_per_node` 是否超过了 Worker 实际可用 GPU 总数（切记勿把 CPU Head 计入 `nnodes`） |
| **11** | DataLoader 阶段报 `ConfigModuleInstance` 无法被 Pickle 序列化 | 部分版本多进程读取兼容缺陷（如 `verl#4894`），将 DataLoader `num_workers` 设为 `0` 即可绕过 |
| **12** | 磁盘暴涨或节点被 kubelet 驱逐（Pod Evicted） | 检查 `save_freq` 是否过小且未限制最大保留 Checkpoint 数量；同时注意将所有输出路径从容器本地盘迁到共享存储 |

---

## 小结

至此，**[Ray 与 veRL 专题（#ray-verl）](#/ray-verl/overview)** 五篇全部完结：从 Ray Core 原语与单机迁百机，到 Ray Data 流式执行与 14 条避坑实践，再到千亿级多模态融合框架与视频 Pipeline 压测，最后贯通 veRL（HybridFlow）源码剖析与 GRPO 实战调优。建议结合以下姊妹专题进一步串联全栈认知：
- [大模型训练全景（#training）](#/training/overview)：衔接 SFT 配比、DPO/APO 偏好优化与异步 GRPO/GOLD 蒸馏；
- [Rubric RL 专题（#rubric-rl）](#/rubric-rl/overview)：深入探索开放域任务中如何构造结构化 Rubric 奖励接入 veRL 训练闭环。
