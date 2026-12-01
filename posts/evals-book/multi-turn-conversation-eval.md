# 多轮对话评测篇：三层粒度、记忆四维、前缀回放与用户模拟器（Ch 6）

> **对应原书**：Part III · The Measure Phase（Chapter 6 *Evaluating Multi-Turn Conversations*）  
> **核心命题**：Laban et al.（2025）在超过 20 万次多轮模拟实验中揭示了一个震撼事实：哪怕是顶尖商业与开源大模型，把同一任务从“单轮全量给出信息”改为“多轮分步挤牙膏式给出”，**平均准确率竟骤降 39%**——根因并非模型智力退化，而是**过早锚定假设（Early Anchoring）后拒不纠偏**。评测多轮对话，切忌一上来就给每一轮打分，而必须坚持 **Session 级兜底 → 前缀回放隔障 → 记忆四维 → 扰动脆弱性度量** 的由粗入深策略。

---

## 一、为什么强模型在多轮对话中频频崩塌？

在单轮交互中，用户一次性写清所有条件；而在真实客服、编程 Copilot 或买房顾问对话中，需求往往跨越 5–15 轮逐步展开、中途改口甚至自相矛盾。

Laban 等人（2025）《LLMs Get Lost in Multi-Turn Conversation》跨越 6 大任务（编程、数学应用题、摘要等）对比了单轮与分步多轮表现，拆解出 39% 暴跌背后的两大成分：
- **纯能力衰减其实很小**（模型在掌握同等完整信息时依然聪明）；
- **不可靠性（Unreliability）剧增**：模型极易在第 1 轮信息尚不完整时**过早给出猜测并自我锚定（Early Anchoring）**；当用户在第 3、4 轮补充或修正条件时，模型被自身历史回复带偏，拒绝推翻先前假设。

---

## 二、多轮评测的三层下钻模型（Figure 6-1）

面对一条动辄十几轮的对话 Trace，原书提出**自顶向下（Top-Down）的三层钻取架构**（**Figure 6-1**）：先看全局成败，再对失败会话做逐轮和记忆归因。

```mermaid
flowchart TB
  L1["第一层：Session Level（会话级 — 必选起点）<br/>整段对话最终是否达成了用户的核心目标？<br/>(二元 Pass/Fail，直接量化真实业务效用)"]
  L2["第二层：Turn Level（轮次级 — 失败诊断工具）<br/>仅针对失败的 Session 逐轮排查：<br/>在哪一轮首次跑偏、误调工具或违背指令？"]
  L3["第三层：Coherence & Memory（连贯性与跨会话记忆）<br/>跨轮偏好遗忘 / 前后自相矛盾 / 长程任务丢状态<br/>+ 跨会话记忆四维：Storage / Retrieval / Update / Staleness"]

  L1 -->|"仅当 Session 判 Fail 时下钻"| L2
  L1 -->|"排查长程一致性与记忆故障"| L3
```

### 2.1 第一层：Session Level（会话级——性价比最高的起点）

原书反复强调：**先建会话级二元评测，忍住给每一轮单独打分的冲动！**  
即使第 1–4 轮礼貌得体、格式完美，只要最终没帮用户完成目标（例如同行反馈助手聊了 6 轮却没引导出任何一条可执行反馈），整个 Session 就是 `Fail`。把“成功”定义写成明确 Rubric（如客服机器人 = *“问题解决且用户在 48 小时内未二次进线”*），按 Ch 4 流程对齐即可。

### 2.2 第二层：Turn Level（轮次级——定位病灶的手术刀）

轮次级评测不是主指标，而是**故障定位器**。只有当 Session 被标为 `Fail` 后，才逐轮检查究竟是在哪一轮出了第一次错（如违背本轮工具调用前置条件、漏掉本轮刚刚声明的新约束）。

### 2.3 第三层：Coherence & Memory（连贯性三大根因 + 跨会话记忆四维）

连贯性失误表面上表现为忘记偏好、前后矛盾或丢掉任务进度，但原书指出必须区分为**三种工程修法完全不同的底层根因**：

| 根因类别 | 发生机理 | 典型表现 | 对应工程修复手段 |
| :--- | :--- | :--- | :--- |
| **1. Anchoring Failure（过早锚定）** | 模型对早期不完整猜测产生了路径依赖 | 用户第 3 轮改口预算上限，助手第 4 轮仍按第 1 轮旧假设推荐 | **Prompt 干预**：强制模型回复前先重读并显式重述“迄今用户声明的所有有效约束” |
| **2. Context Truncation（上下文截断）** | 超出窗口或被滑窗截断策略丢弃了早期轮次 | 对话第 12 轮后完全不记得第 1 轮的宠物限制 | **架构改造**：引入对话状态摘要（Rolling Summary）或结构化 KV 状态槽 |
| **3. Instruction Drift（指令漂移）** | System Prompt 仍在上下文中，但随历史变长注意力被严重稀释 | 前 3 轮严格遵守 JSON 格式和口吻，第 10 轮开始放飞自我 | **工程强化**：在长对话中定期重申关键 System 约束（如末尾注入轻量 System Reminder） |

**跨会话长期记忆（Cross-Session Memory）的四维检验法**：  
当系统在会话之间持久化用户画像（如 KV Store 或向量记忆库）时，测试不能只查“存进去没”，而需通过**三段式跨会话用例**（Session 1 写入 → Session 2 修改/反驳 → Session 3 检验行为）覆盖全部四个维度：
1. **Storage（存储）**：用户说 *“我偏好上午开会”* 后，记忆库是否准确写入？
2. **Retrieval（检索）**：新会话聊排期时，是否准确召回“上午开会”而没有错误塞入不相干的“忌口海鲜”？
3. **Update（冲突更新）**：半年前说“我吃素”，今天说 *“最近开始吃鱼了”*，系统是**覆盖更新**还是把两条矛盾记忆同时保留导致精神分裂？
4. **Staleness（过期淘汰）**：一年前保存的“收货地址”或“正在找房”状态，是否具备时效衰减或二次确认机制？

---

## 三、五大实战策略：隔障、模拟、分层与扰动

### 3.1 故障隔障（Isolating Failures）：这真的是“多轮问题”吗？

一线排查最耗费时间的冤枉路，就是为一个“伪装成多轮对话的单轮 Bug”大动干戈去修对话状态机。原书 **Example 6-1 vs Example 6-2** 给出了两步极简隔障法：

- **Step 1：单轮压缩复现（Condense to Single-Turn）**  
  看 Example 6-1：用户第 1 轮问退货 → 机器人问型号 → 用户答 `X1000` → 机器人错答 `15 天`（实际应为 `30 天`）。把全部信息浓缩成单轮提问 *"What is the return window for product X1000?"*，发现照样答 `15 天`！**结论：这根本不是多轮记忆故障，而是底层的 RAG 检索或事实接地问题，按单轮方法直接修复。**
- **Step 2：前缀回放压力采样（`N-1 Turn Prefix Replay`）**  
  看 Example 6-2：第 2 轮明确说过喜欢 `sci-fi`（科幻），第 4 轮却推荐了浪漫喜剧《The Love Llama》。将其压缩成单轮不会出错，证明是真正的多轮遗忘问题。此时**截取出错前的所有 `N-1` 轮前缀作为固定测试输入**，在 `temperature > 0` 下重复采样 10–20 次，量化模型在该历史深度下遗忘前置约束的稳定概率。

### 3.2 User Simulators（用户模拟器）：规模化合成多轮 Trace

人工演练 10–15 个任务能快速攒够 100 条种子 Trace，但回归验证需要成百上千条多轮样本。原书介绍了 **User Simulator** 双 LLM 闭环架构：
- **模拟器角色设定**：注入 Persona（如 *“首次购房者、性格急躁、中途容易改变主意”*）、隐含目标（Goal）与终止暗号（如需求满足时输出 `[DONE]`），并刻意覆盖不同沟通风格（惜字如金、啰嗦跑题、对抗质疑、中途改口）。
- **学术前沿参考**：**AgentInstruct**（Mitra et al. 2024）三阶段流水线（生成 Persona–Goal 对 → 模拟对话 → 裁判评估）以及 **Chatbot Arena**（Chiang et al. 2024）利用真实人类对话分布反哺模拟器拟真度。
- **模拟器的固有局限**：LLM 扮演的用户往往**过于有礼貌、过于合作、表达过于完整且对话轮数偏短**，很难自发模拟出真实人类“拼写错误、无视机器人追问、突然发火切话题”的长尾混乱行为。因此模拟器只能用于扩充覆盖面，必须辅以真实生产日志校验。

### 3.3 按轮数分桶监控（Stratifying by Conversation Length）

由于指令漂移与截断往往在特定深度后悬崖式爆发，报告总通过率会掩盖长对话灾难。**必须强制分桶汇报**：例如 `2–4 turns`、`5–9 turns`、`10+ turns`。一旦发现 `10+ turns` 桶通过率骤降，即可迅速聚焦检索/压缩或锚定问题。

### 3.4 扰动测试（Perturbation Testing）与脆弱度分数（Brittleness Score）

针对已经跑通的正常多轮对话，人为施加**自然真实扰动（Naturalistic Perturbations）**（区别于安全领域的极端恶意对抗），检验 Agent 是否一碰就碎：
1. **中途改口**：在推荐科幻片后突然插入 *“其实我伴侣讨厌科幻，能换惊悚片吗？”*；
2. **模糊化改写**：把原本清晰的指令改成含糊表达，测试是否反问澄清而非盲猜；
3. **直接反驳/纠错**：回复 *“不对，这个价格错了”*，看 Agent 是虚心改错还是固执己见（Double Down）。

> **Brittleness Score（脆弱度分数）**：统计一条原本通过的对话“平均需要施加几次小扰动才会崩溃”，取全测试集的**中位数**。中位数从 `1` 提升到 `5`，说明 Agent 跨版本鲁棒性取得了实质跃升。

---

## 四、深度与广度拓展（Deep & Broad Expansion）

### 4.1 拓展一：User Simulator 的四大翻车模式与防泄漏设计

在工业落地 User Simulator 时（参见 [垂类实战（下）：多轮客服仿真与裁判](#/eval/domain-cs-search-multimodal)），模拟器自身常常引入比被测 Agent 更隐蔽的评测噪声：
1. **过度奉承 / 过早投降（Premature Capitulation）**：被测 Agent 敷衍答了个半成品，模拟器却客气地说 *“太感谢了，这正是我想要的 `[DONE]`”*，导致大量伪成功。**解法**：在模拟器 System Prompt 中注入“严苛验收入口条件清单”，只有所有子条件均在 Agent 回复中显式满足才允许输出 `[DONE]`，且另外由独立的 Session Judge 复核，不直接把模拟器放行当通过！
2. **角色反转（Role Reversal）**：聊到第 5 轮，模拟器突然自己变成了“房产助手”开始给被测 Agent 提建议。**解法**：严格使用不同角色标识符并对模拟器强调“绝不主动解答问题，只陈述诉求或质疑”。
3. **一次性倾倒隐含信息（Goal Dumping）**：模拟器第 1 句就把 Persona 里的全部 5 个约束一口气吐出来，使多轮退化成单轮。**解法**：采用**渐进信息披露协议（Progressive Disclosure）**——给模拟器写明每轮最多暴露 1–2 个条件，部分条件必须等 Agent 追问后才吐出（完美复现 Laban et al. 2025 揭露的真实多轮困境）。

### 4.2 拓展二：长程对话与记忆前沿基准（`LoCoMo` / `LongMemEval`）

原书给出的存储/检索/更新/过期四维框架，已经与 2024–2026 年两大长程记忆权威基准高度对齐（详见 [Tool/MCP、GUI 与长程记忆评测工程](#/eval/domain-gui-memory-mcp-mas)）：
- **LoCoMo**（Maharana et al. 2024）：测试跨越 300+ 轮、长达数万 Token 的跨会话对话记忆，涵盖单跳、多跳、时间推理（Temporal Reasoning）与对抗未知识别；
- **LongMemEval**（Wu et al. 2025）：精准对应原书的记忆四维——专门设立 `Information Extraction`（存储）、`Multi-Session Reasoning`（检索融合）、`Knowledge Update`（冲突覆盖）与 `Abstention`（信息不存在/过期时拒答）。

### 4.3 拓展三：可运行的多轮 User Simulator + 前缀回放（Prefix Replay）评测框架

下面给出一个完整的工程骨架，演示如何运行“渐进披露式用户模拟器”、按轮次长度分桶统计成功率，并对失败会话自动触发 `N-1` 轮前缀回放压力采样：

```python
import random
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Tuple


@dataclass
class SimPersona:
    persona_id: str
    goal_constraints: List[str]  # Revealed progressively across turns
    mid_turn_change: str         # Perturbation injected mid-conversation


@dataclass
class MultiTurnSession:
    persona_id: str
    turns: List[Dict[str, str]] = field(default_factory=list)
    passed: bool = False
    first_fail_turn: int = -1


def mock_user_simulator_step(persona: SimPersona, turn_idx: int, last_agent_msg: str) -> Tuple[str, bool]:
    """
    Progressive disclosure simulator: reveals constraints gradually and injects
    a realistic mid-conversation change instead of dumping everything in turn 1.
    """
    if turn_idx == 0:
        return f"Hi, I need help with: {persona.goal_constraints[0]}", False
    if turn_idx < len(persona.goal_constraints):
        return f"Also please make sure: {persona.goal_constraints[turn_idx]}", False
    if turn_idx == len(persona.goal_constraints) and persona.mid_turn_change:
        return f"Wait, change of plan: {persona.mid_turn_change}", False
    return "Got it, thanks! [DONE]", True


def run_simulated_session(
    persona: SimPersona,
    agent_fn: Callable[[List[Dict[str, str]]], str],
    session_judge_fn: Callable[[SimPersona, List[Dict[str, str]]], bool],
    max_turns: int = 8,
) -> MultiTurnSession:
    history: List[Dict[str, str]] = []
    last_agent = ""
    for t in range(max_turns):
        user_msg, done = mock_user_simulator_step(persona, t, last_agent)
        history.append({"role": "user", "content": user_msg})
        if done:
            break
        last_agent = agent_fn(history)
        history.append({"role": "assistant", "content": last_agent})

    passed = session_judge_fn(persona, history)
    return MultiTurnSession(persona_id=persona.persona_id, turns=history, passed=passed)


def prefix_replay_stability(
    prefix_history: List[Dict[str, str]],
    agent_fn: Callable[[List[Dict[str, str]]], str],
    turn_check_fn: Callable[[str], bool],
    k_samples: int = 10,
) -> float:
    """
    Replays the exact N-1 turn prefix k times to measure retention reliability
    when stochasticity (temperature > 0) is present.
    """
    passes = sum(1 for _ in range(k_samples) if turn_check_fn(agent_fn(prefix_history)))
    return passes / k_samples


def stratify_by_length(sessions: List[MultiTurnSession]) -> Dict[str, Dict[str, float]]:
    buckets = {"2-4_turns": [], "5-9_turns": [], "10+_turns": []}
    for s in sessions:
        n_turns = sum(1 for m in s.turns if m["role"] == "user")
        if n_turns <= 4:
            buckets["2-4_turns"].append(s.passed)
        elif n_turns <= 9:
            buckets["5-9_turns"].append(s.passed)
        else:
            buckets["10+_turns"].append(s.passed)
    return {
        k: {"count": len(v), "pass_rate": round(sum(v) / len(v), 3) if v else 0.0}
        for k, v in buckets.items()
    }


if __name__ == "__main__":
    rng = random.Random(42)

    def toy_agent(hist: List[Dict[str, str]]) -> str:
        # Simulates anchoring / forgetting constraints as conversation grows
        all_text = " ".join(m["content"].lower() for m in hist)
        if len(hist) >= 6 and rng.random() < 0.45:
            return "Sure! How about a romantic comedy?"  # forgets sci-fi / thriller update
        if "thriller" in all_text:
            return "Got it, switching to a top-rated thriller."
        return "Recommending a great sci-fi title."

    def toy_judge(p: SimPersona, hist: List[Dict[str, str]]) -> bool:
        assistant_msgs = [m["content"].lower() for m in hist if m["role"] == "assistant"]
        final_reply = assistant_msgs[-1] if assistant_msgs else ""
        return "thriller" in final_reply

    personas = [
        SimPersona(f"p-{i}", ["sci-fi movie", "under 2 hours", "released after 2015"], "switch to thriller instead")
        for i in range(20)
    ]
    results = [run_simulated_session(p, toy_agent, toy_judge) for p in personas]
    print("Length-stratified pass rates:", stratify_by_length(results))

    # Prefix replay on a failing 6-message prefix
    sample_prefix = results[0].turns[:-1]
    rate = prefix_replay_stability(sample_prefix, toy_agent, lambda out: "thriller" in out.lower(), k_samples=20)
    print(f"Prefix replay retention rate (k=20): {rate:.2f}")
```

---

## 五、常见陷阱与工程落地自检清单

### 5.1 原书 Ch 6 警示的三大典型失误

1. **只测 2–3 轮短对话，漏掉长程悬崖**：许多系统在前 3 轮表现完美，到第 8–10 轮因截断或注意力稀释骤然崩塌；不按轮数分桶永远看不见真实曲线。
2. **过度投资全量 Turn-level 自动裁判**：为每一轮都跑一遍多维 LLM-as-Judge 既昂贵又极易累积噪声。**先跑通 Session-level 二元验收，只对失败会话下钻做 Turn 级排障。**
3. **把伪装在多轮里的单轮故障当成状态管理问题**：没有先做“单轮信息浓缩复现（Example 6-1）”，对着正常工作的对话历史折腾半天记忆系统，结果其实是知识库本身就没有那条政策。

### 5.2 多轮对话评测上线检查清单

- [ ] 我是否已定义清晰且经过人类对齐的 **Session-level 二元成功标准**？
- [ ] 对已知失败的多轮 Case，我是否都先做过**单轮压缩复现**以剔除伪多轮故障？
- [ ] 对真正的跨轮遗忘故障，我是否识别了它是 **过早锚定 / 上下文截断 / 指令漂移** 中的哪一种？
- [ ] 我的测试集是否已按**对话轮次长度分桶**汇报，且覆盖了跨会话记忆的 **存储、检索、更新、过期** 四维？
- [ ] 在使用 User Simulator 时，我是否校验了模拟器不会因为“过度礼貌”而提前结束测试，并用**扰动测试**测过系统的脆弱度中位数？
