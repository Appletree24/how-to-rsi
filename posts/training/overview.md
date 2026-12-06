# 大模型训练全景：预训练、数据合成与后训练工程

> 预训练决定大模型“懂多少”（能力上限），Mid-training 与数据合成决定底座分布能塑形到多精细，而后训练（SFT → 偏好对齐 → On-policy RL / 蒸馏）决定模型到底“有多好用、多可靠”。**现代大模型训练已经从单点调参的“炼丹”，全面工程化为数据配比、评估先行、模板契约与奖励闭环协同的系统工程。**

本专题整合大模型训练底座原理、八阶段数据合成工厂以及基于 `SmolLM3` 一线开源配方的后训练实战经验，与 [Judge 训练专题（#judge-training）](#/judge-training/overview)、[Ray 与 veRL 基建（#ray-verl）](#/ray-verl/overview)、[Rubric RL 专题（#rubric-rl）](#/rubric-rl/overview) 及 [评测工程全景（#eval）](#/eval/overview) 形成完整闭环：

```mermaid
flowchart LR
  T1["01 · 大模型训练全景图鉴<br/>(Pre-training · Transformer · Post-training · 多模态)"] --> T2["02 · 数据合成工程全景<br/>(7 阶段闭环 · 5 大范式 · Mid-training · 企业数据工厂)"]
  T2 --> T3["03 · 后训练实战 (上)：SFT 与数据艺术<br/>(评测先行 · 11 框架 · SmolLM3 配比 · 模板/Packing/LR)"]
  T3 --> T4["04 · 后训练实战 (下)：对齐、RL 与蒸馏<br/>(APO/DPO · GRPO Policy Lag · DAPO 防假思考 · GOLD 蒸馏)"]
  T4 -. "裁判与生成式 RM 训练" .-> JT["Judge 训练专题 (#judge-training)"]
  T4 -. "开放域细粒度奖励" .-> R["Rubric RL 专题 (#rubric-rl)"]
  T4 -. "底层分布式执行与调优" .-> RV["Ray 与 veRL 基建 (#ray-verl)"]
  T3 -. "去污染与元评测" .-> E["评测专题 (#eval)"]
```

---

## 四篇内容路线图

| 篇目 | 核心主题与解决的工程问题 |
| :--- | :--- |
| [01 · 大模型训练全景图鉴：预训练、Transformer、后训练与多模态](#/training/llm-training-panorama) | 两段式七节点全链路图谱；预训练四部曲与 Scaling Law；Transformer Decoder-Only 与 Q/K/V 自注意力机制；后训练三级火箭与 3H 对齐原则；成本（95% vs <5%）与数据规模对照、主流模型路线及多模态三步对齐框架 |
| [02 · 大模型数据合成全景：生成方法、训练阶段映射与企业级数据工厂](#/training/llm-synthetic-data-panorama) | 十大核心判断与七阶段生命周期；Self-Instruct / Evol-Instruct / Magpie / RAG-grounded / Agentic 五大高级方法；八大训练阶段落点（重点剖析 Mid-training 6 大用途与 5 项验证）；五层评估与下游效用消融；八大风险治理与九模块企业级数据工厂 |
| [03 · LLM 后训练实战（上）：评测先行、数据配比与 SFT 避坑手册](#/training/post-training-sft-and-data-art) | DL vs RL 与 SFT vs RL 深度对照；Be Paranoid 评测先行（去污染 + Vibe Check）；11 大主流后训练框架选型；`SmolLM3` 推理/非推理 Token 配比艺术；7 大 Chat Template 差异与训练期保留 `<think>` 铁律；Baby Baselines、User Masking、Packing 利弊与 `3e-6–1e-5` 学习率红线 |
| [04 · LLM 后训练实战（下）：DPO、GRPO、防假思考与 GOLD 跨词表蒸馏](#/training/post-training-alignment-and-rl) | 突破模仿学习瓶颈：DPO / KTO / ORPO / APO-zero 算法对比与 LR/Beta/数据量消融；Semi-online DPO vs GRPO 实证；RLVR 与异步 GRPO（Policy Lag + 重要性采样 + 截断，`4–5×` 吞吐）；`/no_think` 伪思考 `"Wait..."` 破解与 DAPO 超长惩罚；On-policy 蒸馏 10× 算力优势与 **GOLD 跨词表蒸馏** |

---

## 按角色阅读指南

| 你的角色 | 建议优先阅读顺序 | 重点关注 |
| :--- | :--- | :--- |
| **大模型算法 / 后训练研发** | `03 → 04 → 02` | `SmolLM3` SFT 数据配比与模板踩坑、`APO-zero` / `GRPO` / `DAPO` 超长惩罚、On-policy 蒸馏与 `GOLD` 跨词表突破 |
| **数据工程 / 平台架构师** | `02 → 03` | 七阶段合成闭环、Mid-training 混配与防坍缩、11 大框架选型、九模块企业级数据工厂与下游效用消融 |
| **入门同学 / 全栈技术负责人** | `01 → 02 → 03` | 建立“预训练打知识基础 + 后训练调教行为 + 多模态对齐”的系统心智模型，避开常见投入误区 |
