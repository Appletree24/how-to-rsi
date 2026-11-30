# 生图模型底层原理与架构演进：从 DDPM、Flow Matching 到 DiT / MMDiT

> 生图模型的技术演进常被拆成一堆孤立名词：DDPM、DDIM、Score、ODE/SDE、Flow Matching、U-Net、DiT、MMDiT 与自回归。如果把它们放回同一条主线，本质上只回答两个问题：**① 生成轨迹怎么从纯噪声走向真实图像（扩散与连续流动力学）**；**② 由什么神经网络来表达这条轨迹并融合多模态条件（架构演进）**。

本篇作为 [AIGC 工程专题](#/aigc/overview) 的原理底座，系统打通从离散去噪到连续速度场的动力学推导，以及从潜空间 U-Net 到 DiT / MMDiT 与自回归视觉 Token 化的演进脉络；下一篇 [02 · 生图模型全栈工程实践：数据生产、后训练对齐、推理加速与业务闭环](#/aigc/image-gen-training-serving-and-business) 将进一步承接数据引擎、训练对齐与推理交付。

---

## 一、生成原理主线：从离散去噪到连续轨迹

> **核心逻辑**：DDPM 解释“为什么逐步去噪能从纯噪声生图”，DDIM 解释“为什么同一个模型可以跳步加速”，Score Matching 与 ODE/SDE 把去噪统一为概率流连续轨迹，而 Flow Matching 则直接学习轨迹上的速度场。

### 1.1 DDPM：为什么逐步去噪能从纯噪声生成图像

**[DDPM (Denoising Diffusion Probabilistic Models)](https://arxiv.org/abs/2006.11239)** 的核心不是“一步从噪声画出整张图”，而是把生成拆成两个对称过程：**人为设定的正向加噪过程 $q$**，以及**神经网络学习的反向去噪过程 $p_\theta$**。

- **正向过程（固定马尔可夫链）**：在 $T$ 个离散时间步上，按预先设定的方差调度 $\beta_t$ 逐步向真实图像 $x_0$ 注入高斯噪声：

$$q(x_t \mid x_{t-1}) = \mathcal{N}\!\left(x_t; \sqrt{1-\beta_t}\,x_{t-1}, \beta_t \mathbf{I}\right)$$

令 $\alpha_t = 1 - \beta_t$、$\bar{\alpha}_t = \prod_{s=1}^t \alpha_s$，由高斯分布的可加性与重参数化技巧，无需逐步模拟即可从 $x_0$ 一步采样出任意时刻 $t$ 的带噪图像 $x_t$：

$$x_t = \sqrt{\bar{\alpha}_t}\,x_0 + \sqrt{1-\bar{\alpha}_t}\,\epsilon, \quad \epsilon \sim \mathcal{N}(\mathbf{0}, \mathbf{I})$$

当 $t$ 接近 $0$ 时 $\bar{\alpha}_t \approx 1$（保留原图主体）；当 $t$ 增大到 $T$ 时 $\bar{\alpha}_t \to 0$，样本收敛至标准高斯分布 $x_T \sim \mathcal{N}(\mathbf{0}, \mathbf{I})$。

- **逆向过程（参数化去噪与噪声预测）**：推理时未知 $x_0$，网络学习高斯近似转移 $p_\theta(x_{t-1} \mid x_t) = \mathcal{N}(x_{t-1}; \mu_\theta(x_t, t), \Sigma_\theta(x_t, t))$。实践中 DDPM **不直接预测原图 $x_0$ 或反向均值 $\mu_\theta$，而是预测正向加进去的高斯噪声 $\epsilon_\theta(x_t, t)$**——因为三种参数化在数学上可相互转换，而噪声 $\epsilon \sim \mathcal{N}(0, I)$ 尺度恒定、分布规整，MSE 损失训练最为稳定：

$$\mathcal{L}_{\mathrm{simple}}(\theta) = \mathbb{E}_{t, x_0, \epsilon}\left[\left\|\epsilon - \epsilon_\theta(x_t, t)\right\|^2\right]$$

### 1.2 DDIM：不改训练，只重新设计采样轨迹

DDPM 生成慢，症结不在网络算得慢，而在于马尔可夫链被迫走完大量相邻时间步。**[DDIM (Denoising Diffusion Implicit Models)](https://arxiv.org/abs/2010.02502)** 基于非马尔可夫推断视角，**完全复用 DDPM 训练好的同一个 $\epsilon_\theta(x_t, t)$**，仅在采样阶段选用更稀疏的时间步子序列 $\tau = \{t_1, t_2, \dots, t_S\}$（$S \ll T$）实现跳步跨台阶下楼：

1. **先估计原图 $\hat{x}_0$**：根据当前的 $\epsilon_\theta(x_t, t)$ 反推清晰原图长相：

$$\hat{x}_0(x_t, t) = \frac{x_t - \sqrt{1 - \bar{\alpha}_t}\,\epsilon_\theta(x_t, t)}{\sqrt{\bar{\alpha}_t}}$$

2. **再跳向更早时间步 $t_{i-1}$**：

$$x_{t_{i-1}} = \sqrt{\bar{\alpha}_{t_{i-1}}}\,\hat{x}_0(x_{t_i}, t_i) + \sqrt{1 - \bar{\alpha}_{t_{i-1}} - \sigma_{t_i}^2}\,\epsilon_\theta(x_{t_i}, t_i) + \sigma_{t_i} z$$

当超参 $\eta = 0$ 使额外噪声方差 $\sigma_{t_i} = 0$ 时，DDIM 退化为**纯确定性采样**：相同初始噪声 $x_T$ 与 Prompt 下生成路径唯一固定，也正因去掉了逐步随机扰动，轨迹更平滑，得以用极少步数高精度近似原路径。

| 对比维度 | DDPM | DDIM |
| :--- | :--- | :--- |
| **训练目标** | 噪声预测网络 $\epsilon_\theta(x_t, t)$ | 直接复用同一个 DDPM 预训练网络 |
| **采样路径** | 必须沿相邻时间步逐步反推 | 选取更短子序列 $\tau$ 跳步执行 |
| **随机性** | 每步均引入随机高斯噪声 | $\eta=0$ 时为确定性路径 |
| **推理成本** | 通常需要数百至上千次前向推理 | 数十步即可高保真近似同一生成轨迹 |

### 1.3 分数匹配（Score Matching）与 ODE/SDE 连续视角

从概率分布视角重读噪声预测：对数概率密度的梯度 $\nabla_{x_t} \log p_t(x_t)$ 被称为 **Score（分数函数）**，它不是“打分”，而是指明“站在噪声图 $x_t$ 处，往哪个方向走更靠近高概率真实图像流形”的**局部方向向量场**。在高斯加噪设定下，模型学到的噪声估计恰好正比于负 Score：

$$s_\theta(x_t, t) \approx \nabla_{x_t} \log p_t(x_t) \approx -\frac{\epsilon_\theta(x_t, t)}{\sigma_t}$$

一旦有了连续时间下的方向场，就可以把分散的跳跃步骤连成一条连续轨迹（Song et al., NeurIPS 2020 证明了随机扩散过程 SDE 与确定性 **Probability Flow ODE** 在各时间点共享相同的边缘概率密度 $q_t(x)$）：

- **SDE（随机微分方程）**：“边看导航边带随机探索”，同条件下每次采样仍有微观差异；
- **ODE（常微分方程）**：$\frac{dx}{dt} = f_\theta(x, t)$，“按固定导航走确定路线”，也是 DDIM、现代高阶采样器与 Flow Matching 的统一数学底座。

**常见采样器的本质，是用有限离散步数值求解上述 ODE 轨迹**：

| 采样器 | 数值求解策略 | 核心优势与适用直觉 |
| :--- | :--- | :--- |
| **DDPM** | 原始离散马尔可夫链逐步采样 | 概念基准，步数多、延迟高 |
| **DDIM** | 非马尔可夫确定性跳步（$\eta=0$） | 不改训练实现加速，引出连续轨迹视角 |
| **Euler** | 一阶 ODE 近似（$x_{t_{i-1}} \approx x_{t_i} + \Delta t \cdot f_\theta$） | 简单极快，直接沿当前箭头跨出一步 |
| **Heun** | 二阶预测-校正法（先试走一步再用新位置方向修正） | 同步数下轨迹更稳、质量更好，单步耗两次 NFE |
| **[DPM-Solver / ++](https://arxiv.org/pdf/2206.00927v1)** | 专为扩散 ODE 半线性结构设计的高阶求解器 | 约 `10–20` 步即可生成高质量样本 |
| **[UniPC](https://arxiv.org/pdf/2302.04867v4.pdf)** | 统一免训练 Predictor-Corrector 框架 | 系统优化极少步数下的近似误差 |

### 1.4 Flow Matching：直接学习轨迹速度场

既然生成是从简单先验分布流向复杂图像流形的连续 ODE 轨迹，**Flow Matching** 选择跳过“先预测噪声再换算方向”的迂回路线，直接学习任意时刻 $t \in [0, 1]$ 上的**速度场 $v_\theta(x_t, t)$**。在最优传输（OT）线性插值路径 $x_t = (1-t)x_0 + t x_1$ 下（其中 $x_0$ 为噪声、$x_1$ 为真实图像），目标速度就是直指终点的常数向量 $(\mathbf{x}_1 - \mathbf{x}_0)$：

$$\mathcal{L}_{\text{FM}}(\theta) = \mathbb{E}_{t,\,\mathbf{x}_0,\,\mathbf{x}_1}\left[\left\|v_\theta(\mathbf{x}_t, t) - (\mathbf{x}_1 - \mathbf{x}_0)\right\|^2\right], \quad \mathrm{d}x_t = v_\theta(x_t, t)\,\mathrm{d}t$$

> **“方向 vs 速度”一句话区分**：**Score** 是概率地形在空间中的最陡坡度（往哪边更像真图）；**Flow Matching 速度场**是生成轨迹沿时间轴的运动法则（下一瞬间该以多快速度朝哪里动）。直线性更高的路径使 Flow Matching 在少步采样和大型 Transformer 扩展上更为自然高效。

---

## 二、模型架构演进：从 SD / U-Net 到 DiT、MMDiT 与自回归

确定了扩散或 Flow Matching 目标后，需要选择合适的神经网络架构去拟合噪声或速度场函数。架构演进围绕“降低计算维度 → 释放 Scaling Law → 深化图文联合交互 → 统一序列范式”四步展开：

```mermaid
flowchart LR
  A["SD / LDM<br/>(VAE 潜空间 + U-Net)"] --> B["DiT<br/>(Patch Token + Transformer)"]
  B --> C["MMDiT<br/>(文本-图像双流联合注意力)"]
  C --> D["Autoregressive<br/>(多尺度 / 离散视觉 Token 序列)"]

  A1["卷积局部先验强 · 插件生态成熟"] -.-> A
  B1["突破 U-Net 容量瓶颈 · 吃算力与数据 Scaling"] -.-> B
  C1["深化文本-空间-排版联合建模"] -.-> C
  D1["复用 LLM 统一多模态序列范式"] -.-> D
```

| 架构路线 | 核心结构与条件注入 | 解决的核心瓶颈 | 代表模型 |
| :--- | :--- | :--- | :--- |
| **[SD / LDM](https://arxiv.org/abs/2112.10752)** | VAE 压缩图像至潜空间 + U-Net 去噪 + Cross-Attention 注入文本 | 把扩散从高维像素空间搬进低维潜空间，大幅降低算力成本，并催生 ControlNet/LoRA/IP-Adapter 模块化生态 | Stable Diffusion 1.5 / SDXL |
| **[DiT](https://arxiv.org/abs/2212.09748)** | 将潜特征切分为 Patch Token 喂给标准 Transformer，通过 `adaLN / adaLN-Zero` 注入时间与条件 | 摆脱 U-Net 卷积归纳偏置的尺度上限，将图像生成拉入与大模型同构的 **Scaling Law** 轨道 | DiT、PixArt-α |
| **[MMDiT](https://arxiv.org/abs/2403.03206)** | 文本 Token 与图像 Token 使用独立权重投影并在联合 Self-Attention 中双向深度交互 | 克服单向 Cross-Attention 理解浅的问题，显著提升多主体关系、空间布局、复杂排版与文字渲染 | SD3、FLUX |
| **自回归（AR）** | 用视觉 Tokenizer 将图像离散化为序列化或多尺度 Bitwise Token，类似语言模型按序预测（[Parti](https://arxiv.org/abs/2206.10789) / [VAR](https://arxiv.org/abs/2406.06525) / [Infinity](https://arxiv.org/html/2412.04431v2)） | 统一“理解与生成”多模态序列范式，直接复用 LLM 上下文建模与后训练栈；挑战在于 Token 巨量带来的延迟与 Tokenizer 重建损失 | Parti、LlamaGen、Infinity |

> **小结**：从 U-Net 到 MMDiT 再到多尺度自回归，改变的从来不是“从简单先验生成高质量视觉内容”的目标，而是**网络表达复杂生成轨迹的容量上限，以及接收多模态复杂控制条件的深度**。
