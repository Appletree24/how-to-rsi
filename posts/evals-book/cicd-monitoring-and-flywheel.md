# CI/CD 与飞轮篇：回归安全网、线上监控、护栏与持续演进（Ch 9）

> **对应原书**：Part IV · Production and Improvement（Chapter 9 *Continuous Integration and Deployment for LLM Agents*）  
> **核心命题**：让一个 Agent 在开发机上跑通只是起点，让它在模型厂商静默更新、用户流量漂移和 Prompt 不断叠补丁的半年后依然稳定可靠，才是真正的工程分水岭。正如 Chen et al.（2024）记录的经典事件——2023 年 3 月到 6 月间，同一 `gpt-4` 端点在素数判断任务上的准确率无预警从 `84%` 暴跌至 `51%`。只有将 **CI（已知未知的回归安全网）** 与 **CD（未知未知的线上采样监控 + 低延迟护栏）** 咬合成持续改进飞轮，系统才能越跑越稳。

---

## 一、CI 与 CD 在 AI 工程中的双角色分工

原书 **Table 9-1** 用一句话精辟概括了持续评测中 CI 与 CD 的互补边界：

| 环节 | 核心定位 | 解决什么问题 | 房产 CRM 助手典型场景（原书 Table 9-1） |
| :--- | :--- | :--- | :--- |
| **CI（持续集成）** | **Known Unknowns（已知未知）的单元测试安全网** | 发版前拦截回归（Regressions）：确保改了新 Prompt 或换了模型后，**过去修好的老 Bug 没有死灰复燃** | 修改邮件语气 Prompt 后，CI 自动验证上个月刚修好的 `Location Ambiguity` 问题没有退化 |
| **CD（持续部署与监控）** | **Unknown Unknowns（未知未知）的线上雷达** | 在真实生产流量中捕获**研发期根本没预料到的新失败模式**与数据分布漂移 | 新上线区域筛选功能后，线上监控告警发现模型把 `West Berkeley` 频繁错解析成不存在的 `Berkeley West`，且该片区任务完成率下滑 |

### 1.1 为什么不能直接照搬传统 ML 的 CI/CD？（原书 Table 9-2）

| 维度 | 传统机器学习（Traditional ML） | LLM Agent 系统 |
| :--- | :--- | :--- |
| **核心逻辑载体与数据集** | 逻辑固化在模型权重中；CI 靠海量标注集在重训后校验 | **核心逻辑活在 Prompt、工具契约与外部基座模型里**；CI 依赖围绕已知失败模式精挑细选的小而精黄金集（100–200 条） |
| **特有故障模式** | Data Drift、Concept Drift、特征工程 Bug | **Prompt 极度敏感、供应商无预警静默更新模型、幻觉、LLM Judge 自身漂移、多步级联推理出错** |
| **质量度量方式** | 确定性标签上的 Accuracy / F1 / AUC | 主观且多维（语气、忠实度、相关性），需对线上抽样流量运行定制自动评测器 |
| **确定性** | 固定权重下同输入必得同输出 | `temperature > 0` 或底层算子变动导致同输入产生不同输出，**CI 必须容忍合理随机性或多次采样判断** |

---

## 二、CI 黄金回归安全网：怎么建、怎么防泄漏、模型升级怎么瘦身

### 2.1 黄金数据集（Golden Dataset）的构建标准与门禁体系

黄金集**不是随机抽样的生产日志**，而是专门用来压测关键能力与历史高危 Bug 的“特种部队测试集”（原书建议起步 **20–50 条**，成熟系统维持在 **100–200 条**，切忌盲目堆大导致调试缓慢、成本失控）：
- 覆盖核心主链路功能（搜房、写信、排期）；
- 收录历史上线上暴露过的严重故障回归用例；
- 包含来自 Ch 3 错误分析的高难度边界样本；
- 刻意覆盖多分支路径（不同 RAG 场景、工具分支、安全注入）。

原书 **Figure 9-1 & Table 9-3** 展示了每次提交代码/Prompt 时并行跑通的三类 CI 门禁：

| 检查项 | 输入与参考基准 | CI 自动验证方式（失败即阻断合入） |
| :--- | :--- | :--- |
| `Tone match` | Agent Prompt + 客户画像 vs 人类验证参考标准 | **LLM-as-Judge** 验证语气符合画像期待 |
| `Tool argument schema` | 日历查询 Query vs Tool Schema 定义 | **Code-based 静态 Schema 校验器**拦截字段与格式错误 |
| `Email address existence` | 发邮件请求 vs 已知客户邮箱库 | **确定性代码核查**确认收件人真实存在、非模型编造 |

### 2.2 CI 最致命的两个低级失误

1. **把“CI 全部绿灯”误当成“线上质量优秀”**：黄金集只有一两百条人为构造的防守题，它只相当于软件工程里的 **Smoke Test（冒烟测试）**——挂了说明一定有问题，过了只说明“已知问题没复发”，绝不代表线上真实准确率也是 100%。
2. **黄金集与 Prompt 发生数据泄漏（Data Leakage）**：开发同学顺手把黄金集里的 3 条经典 Bad Case 复制粘贴进系统 Prompt 当 Few-shot 示例，导致 CI 分数瞬间虚高但真实泛化毫无长进。**工程硬防御：把黄金集放在独立目录/仓库，每次 Git Commit 自动跑一遍查重脚本比对黄金输入与所有 Prompt 文本！**

### 2.3 当基座模型升级时：四步迁移与“Prompt 瘦身（Revisiting Prompts）”

原书给出了两个极具警示意义的真实翻车案例：
- **Voiceflow（2023）**：直接把客户意图分类器从旧版 GPT-3.5 无缝切到新版 GPT-3.5，原以为稳赚，结果同份 Prompt 下**准确率暴跌约 10 个百分点**，不得不紧急重写措辞、加回样例才救回来；
- **OpenAI `gpt-4o` 无版本号别名切换（2024.10）**：未锁定快照版本的团队一觉醒来发现工具调用突然退化为纯文本输出，而锁定了 `gpt-4o-2024-05-13` 的团队毫发无损。

因此，模型升级必须当作**高风险代码变更**走完整 CI 门禁，并顺势给“历史补丁式 Prompt”瘦身：
1. **带旧 Prompt 跑全量 CI**，看哪里过、哪里崩；
2. **对依然通过的 Prompt 做减法试探**：许多指令（如 *“必须写 4–5 句话、以商品名开头”*）只是当年为了弥补老模型缺陷打的笨重补丁；对更聪明的新模型删掉这些死板微操后重跑 CI，若质量持平或更高，**保留更精简、Token 更省、且不限制模型自由发挥的新 Prompt**；
3. **对失败项区分“真退化”还是“格式微调触发了脆弱正则”**；
4. **对新模型输出重新抽样做一轮小规模 Error Analysis（Ch 3）**，因为更强的模型也会带来全新的故障模式（如过度推理或过度主动）。

---

## 三、CD 线上监控、同步护栏（Guardrails）与裁判漂移（Judge Drift）

### 3.1 全量可观测性 + 异步抽样校正评测

通过 LangSmith、Arize Phoenix、W&B Weave 或 OpenTelemetry 采集完整线上 Trace / Span / Session（含用户点踩、二次编辑与后续追问）后，由于 LLM-as-Judge 耗时高、费用贵，生产监控通常按 **1%–5% 的线上流量异步旁路抽样**，并行运行 5–7 个关键指标检查器。

**最关键的结合点**：跑完异步抽样 Judge 后，**切忌直接把原始通过率画在看板上报警**！必须代入 Ch 5 的 **`judgy`（Rogan–Gladen + Bootstrap）**，利用已知测试集 `(TPR, TNR)` 还原真实成功率的 **95% 置信区间**，当置信区间穿越红线阈值时触发告警。

### 3.2 同步 Guardrails（护栏）与异步 Eval 的工程界限

与事后抽样的监控不同，**Guardrails（护栏）直接嵌入用户请求的关键同步路径上，在响应到达用户前执行拦截**，因此必须遵守两条铁律：
1. **极低延迟（毫秒级）**：基本排除了 2–3 秒的通用 LLM-as-Judge，主力采用正则匹配（PII/SSN/信用卡号）、`jsonschema` 校验、`sqlparse` / `ast.parse` 语法解析或极轻量高速分类器；
2. **极低误杀率（FPR < 1%）**：护栏误杀一次正常回复，在用户眼里就是功能彻底坏了。上线任何护栏前，必须在大量已验证通过的历史 Trace 上测出 **False Positive Rate < 1%**！

护栏触发后的三选一兜底策略：**① 拦截并返回安全降级文案**（如 Ch 9 敏感信息正则拦截示例）；**② 温度采样重试一次**；**③ 降级至更稳妥的模型或人工接管流程**。同时要分清**不可妥协红线（如脱敏 PII、合法 SQL）**与**可调优偏好（如回答长度）**。

### 3.3 隐形杀手：Judge Drift（裁判漂移）的三防线

自动裁判并不是一劳永逸的“标尺”，两股力量会悄悄让它失准：
- **底层模型暗改**：哪怕不换版本名，供应商后台配置微调（Chen et al. 2024）或你用了动态别名，裁判宽严度也会一夜突变；
- **团队标准演化（Criteria Drift）**：随着业务演进，专家心中“Pass”的门槛已经悄悄提高，但半年前校准的 Judge Prompt 还停留在旧标准。

**三项硬维护纪律**：① **Agent 与 Judge 双双严格锁定精确版本快照 ID**（绝不用 `-latest` 或无日期别名）；② **每隔数周从最新线上流量抽样由人类重标，重新计算裁判的 `TPR / TNR`**，跌破门槛立刻重新校准 Prompt；③ **只要更换裁判模型，必须完整重跑 Ch 5 的三集校准验收**。

---

## 四、持续改进飞轮（Continuous Improvement Flywheel，Figure 9-2）

原书用房产助手的真实推演串联起 CI 与 CD 的闭环生命力：

```mermaid
flowchart TB
  Deploy["1. 带版本锁与 CI 门禁发布新特性<br/>(Neighborhood-Targeting 上线)"] --> Monitor["2. 线上 CD 监控预警<br/>(Location Ambiguity 失败率飙升 + 业务会话完成率下跌)"]
  Monitor --> Analyze["3. 拉取告警 Trace 做 Error Analysis<br/>(发现模型混淆 West Berkeley 与不存在的 Berkeley West)"]
  Analyze --> UpdateEval["4. 固化评测资产<br/>(抽 5–10 条入 CI 黄金集 + 新增合法街区代码校验器)"]
  UpdateEval --> Fix["5. 修复 Agent Prompt / 工具逻辑<br/>(注入合法社区白名单)"]
  Fix --> Gate{"6. 跑通 CI 安全网门禁"}
  Gate -->|"通过"| Deploy
```

每一圈飞轮转动，都会把“线上的未知故障”永久沉淀为“CI 里永不再犯的已知门禁”，整个系统的抗退化护城河随之滚雪球式加深。

---

## 五、深度与广度拓展（Deep & Broad Expansion）

### 5.1 拓展一：分层 CI 测试金字塔与 GitHub Actions 工程蓝图

为了同时兼顾研发敏捷度（PR 不能等半小时）与回归严密性，工业界通常将原书的 CI 拆分为三层执行频率：

| 层级 | 触发时机 | 用例规模与评测器类型 | 耗时预算 | 门禁策略 |
| :--- | :--- | :--- | :---: | :--- |
| **Tier 1 · PR Fast Gate** | 每次 Pull Request | 20–50 条核心黄金冒烟集 + 100% **Code-based 断言**（Schema / SQL 解析 / PII / **黄金集防泄漏查重**） | `< 60 秒` | **硬阻断合并** |
| **Tier 2 · Nightly Regression** | 每日凌晨定时 / 发版候选包 | 全量 100–200 条黄金集 × $k=3\sim 5$ 次采样 + **已校准 LLM-as-Judge（带 `judgy` 置信区间）** | `5–15 分钟` | **跌破置信区间下界自动拦截发版并告警** |
| **Tier 3 · Weekly Stress & Red-Team** | 每周 / 基座模型切换前 | 困难合成对抗集 + 多轮扰动模拟 + 20–30 项直接/间接注入用例 | `30–60 分钟` | **生成发布准出报告与热力图 Diff** |

### 5.2 拓展二：Shadow / Canary 发布、OOC 验证与 CUPED 方差缩减

当离线 CI 全绿准备推向全量用户时，还存在“离线评价是否真能预测线上用户满意度”的最后一公里（参见 [Harness 解耦与开源 EvalOps](#/eval/online-eval-harness-and-evalops)）：
1. **Shadow Traffic（影子流量）与 Canary（金丝雀灰度）**：先将 1%–5% 生产请求镜像发给新版本异步对比延迟、护栏触发率与成本（零用户风险），再放 5% 真实灰度观察行为指标；
2. **线上线下相关性校验（OOC, Online-to-Offline Correlation）**：定期校验离线 Judge 通过率与线上真实业务北极星指标（任务完成率、无二次进线率、采纳率）之间的 Spearman 相关系数。如果离线涨了 5% 而线上纹丝不动，说明评测体系存在指标失真（Disconnect between AI & Product Metrics）；
3. **线上 A/B 实验用 CUPED 加速**：在线上灰度和 A/B 测试中，利用实验前历史基线特征（如用户历史转化率/会话长度）做协方差回归调整（**CUPED**），通常可将达到统计显著所需的样本量与观察天数压缩 **30%–50%**。

### 5.3 拓展三：可运行的 CI 黄金集防泄漏检查 + Judge Drift 定期哨兵脚本

```python
import difflib
from typing import Dict, List, Sequence, Tuple


def check_golden_prompt_leakage(
    golden_inputs: Sequence[str],
    prompt_templates: Dict[str, str],
    similarity_threshold: float = 0.85,
) -> List[Dict[str, object]]:
    """
    CI pre-commit check: detect exact substring or high-similarity overlap
    between held-out golden test inputs and production/judge prompt templates.
    """
    leaks: List[Dict[str, object]] = []
    for p_name, p_text in prompt_templates.items():
        p_lower = p_text.lower()
        for idx, g_in in enumerate(golden_inputs):
            g_norm = g_in.strip().lower()
            if len(g_norm) >= 20 and g_norm in p_lower:
                leaks.append({"prompt": p_name, "golden_idx": idx, "type": "exact_substring", "score": 1.0})
                continue
            # Sliding/sentence check for near-duplicate leakage
            for line in p_lower.splitlines():
                line = line.strip()
                if len(line) < 20:
                    continue
                ratio = difflib.SequenceMatcher(None, g_norm, line).ratio()
                if ratio >= similarity_threshold:
                    leaks.append({"prompt": p_name, "golden_idx": idx, "type": "fuzzy_overlap", "score": round(ratio, 3)})
    return leaks


def judge_drift_sentinel(
    anchor_labels: Sequence[int],
    anchor_preds_baseline: Sequence[int],
    anchor_preds_current: Sequence[int],
    max_allowed_drop: float = 0.05,
) -> Dict[str, object]:
    """
    Weekly Judge Drift sentinel: compare current judge TPR/TNR on a fixed
    labeled anchor set against calibrated baseline metrics.
    """
    def metrics(y: Sequence[int], p: Sequence[int]) -> Tuple[float, float]:
        pos = sum(1 for v in y if v == 1)
        neg = len(y) - pos
        tpr = sum(1 for a, b in zip(y, p) if a == 1 and b == 1) / pos
        tnr = sum(1 for a, b in zip(y, p) if a == 0 and b == 0) / neg
        return tpr, tnr

    base_tpr, base_tnr = metrics(anchor_labels, anchor_preds_baseline)
    cur_tpr, cur_tnr = metrics(anchor_labels, anchor_preds_current)
    drifted = (base_tpr - cur_tpr > max_allowed_drop) or (base_tnr - cur_tnr > max_allowed_drop)
    return {
        "baseline": {"tpr": round(base_tpr, 3), "tnr": round(base_tnr, 3)},
        "current": {"tpr": round(cur_tpr, 3), "tnr": round(cur_tnr, 3)},
        "drift_alert": drifted,
    }


if __name__ == "__main__":
    golden = [
        "Find me 3-bedroom homes under 600k USD near downtown Berkeley with backyard",
        "Check calendar availability for next Tuesday afternoon",
    ]
    prompts = {
        "agent_system": "You are a real estate CRM assistant.\nExample: Find me 3-bedroom homes under 600k USD near downtown Berkeley with backyard",
        "tone_judge": "Evaluate whether email tone fits the persona.",
    }
    print("Leakage Check:", check_golden_prompt_leakage(golden, prompts))

    y = [1] * 20 + [0] * 20
    p_base = [1] * 18 + [0] * 2 + [0] * 18 + [1] * 2
    p_curr = [1] * 15 + [0] * 5 + [0] * 17 + [1] * 3
    print("Drift Sentinel:", judge_drift_sentinel(y, p_base, p_curr))
```

---

## 六、常见陷阱与工程落地自检清单

### 6.1 原书 Ch 9 警示的四大 CI/CD 陷阱

1. **陈旧固化的黄金集（Stale Golden Datasets）**：线上业务早已演进，黄金集一年不加新样本、也不淘汰过时路径，CI 逐渐沦为形式主义。
2. **指标互搏而不设优先级（Conflicting Metrics）**：把“极致精简”和“事实完整”并列却没有裁决优先级，导致优化一个指标打崩另一个。必须明确安全与事实准确护栏拥有一票否决权。
3. **AI 指标与产品指标脱节（Disconnected Metrics）**：自动评测分数飘红，用户留存却在暴跌（或反之）。必须联动排查 UX 问题与未被现有裁判捕获的新 AI 质量缺陷（如过度冗长逼走用户）。
4. **只看自动监控，彻底停止人工随机抽读**：再好的 LLM-as-Judge 都有盲区；**哪怕一切指标绿灯，团队每周仍须随机抽看一批“系统以为没问题”的生产 Trace。**

### 6.2 CI/CD 与线上闭环自检清单

- [ ] 我的生产 Agent 与 LLM-as-Judge 是否全都锁定了**精确模型版本快照 ID**（而非自动漂移的别名）？
- [ ] 我的 CI 是否接入了**黄金集防泄漏比对**，并区分了 PR 秒级确定性门禁与定时统计置信门禁？
- [ ] 我部署在关键路径上的同步 **Guardrails** 是否均在全量正确 Trace 上测得 **FPR < 1%** 且延迟在毫秒级？
- [ ] 我是否建立了定期（如每 2–4 周）用固定人类金标重测裁判 `TPR/TNR` 的 **Judge Drift 监控机制**？
- [ ] 当基座模型升级时，我是否遵循了“CI 摸底 → 删减过期补丁指令瘦身 → 新一轮小规模错误分析”的四步 SOP？
