## 共识与依据

- 两个回答都认为：这里的截断是**固定长度的前缀截断**，不是按行、按段落、按语义重要性或按工具类型做差异化处理。超过 2000 字符就保留开头，并追加类似 `[... N more characters truncated]` 的提示。
- Codex 根据实际读取的源码进一步说明：提示行**不占 2000 字符额度**；截断发生在构造摘要请求时，原始会话记录仍然保留。
- gemini-4-neon-medium 补充了一个重要区分：这跟**工具执行返回阶段**的 `truncate.ts` 不是一回事。执行期可能有 `read` 用 `truncateHead`、`bash` 用 `truncateTail` 保末尾报错栈、MCP 超 20KB 去中间留头尾等差异化策略；而摘要前的 `serializeConversation()` 阶段不再做这些智能处理。
- 两边都认为：该截断只影响发给摘要模型的序列化文本，不改 JSONL/Durable 原始日志；压缩边界之后最近 `keepRecentTokens`（默认 20000）内的消息通常原样保留，不走这里的前缀截断。

## 分歧拆解

**事实分歧：到底是裸 `text.slice(0, 2000)`，还是经过 `sliceHead()`？**

- gemini-4-neon-medium 表述为直接 `text.slice(0, 2000)`。
- Codex 实际读取了 `compaction/utils.ts:94/147` 和 `truncate.ts:288`，说调用的是 `sliceHead()`：按 JavaScript **UTF-16 码元**计数，如果切点落在一个 emoji 的代理对中间，会往前退一个码元。

按 evidence 属性，Codex 有直接读取本地源码的证据，gemini-4-neon-medium 的源码断言缺少同等直接证据。因此这里应采信 Codex：**本质上仍是粗暴的前缀截断，但不是完全裸切，有一个 UTF-16 代理对安全边界处理**。这个差异不影响“是否粗暴”的结论。我未另行打开源码复核，以上按 Codex 的直接读取为准。

**边界风险：长 `bash` 输出末尾的报错是否一定丢？**

- Codex 指出：如果一条很长的 `bash` 输出只在最后一行报错，而该报错位于 2000 字符之后，摘要模型从这条结果里只能看到开头和截断提示，看不到那行报错。
- gemini-4-neon-medium 提醒：进入摘要序列化之前，工具执行阶段可能已经对 `bash` 做了 `truncateTail`，优先保留尾部报错栈。

两者并不完全互斥。准确表述是：**摘要序列化阶段本身不保证保留 2000 字符之后的内容，也不会为末尾报错破例；但执行期是否已经把报错保留下来，取决于 `truncate.ts` 的具体输出，不能由摘要阶段保证。** 因此不宜脱离执行期策略断言“所有末尾报错必丢”。

## 独有亮点与少数意见

- gemini-4-neon-medium 的两阶段区分很有价值：执行期 `truncate.ts` 的差异化截断 vs 摘要期 `serializeConversation()` 的简单前缀截断。它还提到关键文件路径通过独立的 `<read-files>` / `<modified-files>` 追踪逻辑保存到 `CompactionEntry.details`，不靠 `toolResult` 正文保底；以及 `keepRecentTokens` 默认 20000 的边界。这些应保留。
- Codex 的独有细节也应保留：截断提示不占 2000 额度；按 UTF-16 码元计数；代理对边界会回退一个码元；原始会话记录不受影响；以及“摘要模型可能看不到 2000 之后报错”的风险。

## 最终答案

是，**基本就是直接粗暴的固定长度头部截断**。准确说，它不是按行、按段落、按内容重要性或按工具类型做智能裁剪；`serializeConversation()` 对单条 `toolResult` 超过 2000 字符时，只保留开头，再追加 `[... N more characters truncated]` 之类的提示，提示不占 2000 的额度。计数单位是 JavaScript 的 UTF-16 码元；切点如果落在 emoji 代理对中间，`sliceHead()` 会往前退一个码元，所以不是完全裸的 `slice`，但仍然是粗暴前缀截断。

它只影响发给摘要模型的序列化文本，不改原始会话记录；压缩边界之后最近 `keepRecentTokens`（默认 20000）内的消息通常原样保留，不走这个截断。

不要把它和**工具执行返回阶段**的 `truncate.ts` 混淆：`read` 用 `truncateHead`、`bash` 用 `truncateTail` 保末尾报错栈、MCP 超 20KB 去中间留头尾等，都是执行期的差异化策略；摘要前的序列化阶段没有这些智能处理。因此，如果关键报错位于该 `toolResult` 文本 2000 字符之后，摘要阶段本身不会为它破例保留；但执行期可能已经对 `bash` 尾部做过保留，所以不能脱离执行期截断断言“所有末尾报错必丢”。若要改进，可考虑在摘要序列化阶段改成 head+tail 或调大常量，但要同时评估摘要 token 预算。
