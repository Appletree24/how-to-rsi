# AIGC 工程全景：底层原理、视觉生成与业务生产闭环

> 从扩散轨迹与 DiT/MMDiT 底座原理出发，经过任务级合成数据工厂、Captioner/PE 训推同构协议与偏好对齐，再到图像先验锚定视频、原生透明通道资产、离线推理与在线确定性分层——真正把 AIGC 从“惊艳 Demo”变成每天稳定产出百万级商业物料与亿级曝光收益的工程体系，靠的是**原理贯通、数据闭环与人机协同边界的精准切分**。

本专题与 [评测工程全景（#eval）](#/eval/overview) 形成姊妹闭环：评测模块解决“如何量化好坏、守住红线与训练防刷分 Reward Model”，本模块则沿着 **“01–02 生图底层原理与全栈工程底座 → 03–06 视频协同、原生 RGBA、泛营销策略与垂类生产闭环”** 的六篇脉络，系统拆解 AIGC 从公式到产线的完整图景。

```mermaid
flowchart LR
    A01["01 生图原理与架构演进<br/>(DDPM/Flow/DiT/MMDiT)"] --> A02["02 生图全栈工程实践<br/>(数据/对齐/加速/业务)"]
    A02 --> A1["03 图生视频协同与短剧/广告生产"]
    A1 --> A2["04 原生 RGBA 资产与视频工程师范式"]
    A2 --> A4["06 激励拼接、直播分身与研发落地"]
    A3["05 意图驱动泛营销 AIGC 策略引擎"] --> A4
    A4 -. "质检左移与准出红线" .-> E10["eval/10 评测原子与准出 SOP"]
    A2 -. "结构与对齐 RM 协同" .-> E13["eval/13 EvalMuse 与结构检测"]
```

---

## 六篇实战路线图

| 篇目 | 核心主题与解决的工程问题 | 状态 |
| :--- | :--- | :--- |
| [01 · 生图模型底层原理与架构演进：从 DDPM、Flow Matching 到 DiT / MMDiT](#/aigc/image-gen-principles-and-architectures) | DDPM 噪声预测与正逆过程、DDIM 确定性跳步、Score 方向场与 ODE/SDE 连续轨迹、DPM-Solver/UniPC 采样器、Flow Matching 速度场与 OT 路径；SD/LDM 潜空间、DiT Scaling Law、MMDiT 双流交互与 Infinity 自回归演进 | 已上线 |
| [02 · 生图模型全栈工程实践：数据生产、后训练对齐、推理加速与业务闭环](#/aigc/image-gen-training-serving-and-business) | 三层编辑数据合成工厂、缺陷感知 Mask 过滤、Captioner/PE 训推同构协议、四轴采样预算分配；`PT → CT → SFT → Diffusion-DPO / Flow-GRPO / Flow-OPD`；失败归因路由与五层推理加速（TeaCache/WaveSpeed/W4A4）；2C vs 2B 业务落地四维法则 | 已上线 |
| [03 · 图生视频协同与短剧/广告全链路视频生产工程](#/aigc/video-production-pipelines) | 生图锚定生视频（I2V / 首尾帧）十大故障修复配方；5 步 HITL 短剧工作流；DiT 精细擦字幕、高光智剪、声影本地化挂起恢复、VLM 理解（ROI 裁剪省 65% Token）与低清超分降本 50% | 已上线 |
| [04 · 原生 RGBA 透明通道生成与新一代视频模型工程师范式](#/aigc/native-rgba-and-aigc-engineering) | `Direct RGBA I2V`（`Wan2.1-I2V-14B` + DoRA + Alpha 稀疏路由）；`Qwen-Image-Layered` 全画布真透明单层与 OCR 定向 `RGBA VAE`；长视频分段与上下文管理、ReAct+抽卡质量策略及工程师基本功回归 | 已上线 |
| [05 · 意图驱动的泛营销 AIGC 智能表达策略引擎](#/aigc/marketing-aigc-strategy-engine) | 离线生成 + 在线确定性 Serving 铁律；三层解耦与端智能优先级（实时意图 > 价格偏好 > 基础人群）；6.33× 类目压缩与 180 万品 TPM 算账；6 层工程闸门、SRM 校验与 5 级优胜劣汰闭环 | 已上线 |
| [06 · 场景化 AIGC 生产实战：激励视频拼接、直播数字分身与研发落地全景](#/aigc/aigc-vertical-apps-and-rd-panorama) | KOC（异化词搜索归因）vs UGC（活动挂件实时低延迟）四段拼接与 B/C 渲染分流；直播回放选帧 + `5s` 免训练 vs `30min` LoRA 数字分身；AI 研发 97.28% 渗透实证、RAG 反模式与内部 MCP 标准化 | 已上线 |
