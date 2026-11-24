I'll search the workspace for references to Pi, "摘要前的序列化", and the 2000-character tool result truncation to inspect how it is described and implemented.

I found the relevant passages in `posts/harness/pi.md` and `posts/harness/pi-interview.md`. I'll read both sections to see what the local notes say, and in parallel look up `serializeConversation` in Pi's source code to confirm the exact truncation behavior.

The local notes in `posts/harness/pi.md` only mention that `serializeConversation()` caps each tool result at 2,000 characters without detailing the truncation logic. I'll search for the exact source implementation of `serializeConversation` in `pi-mono` to check whether it's a straight prefix cut, head/tail split, or boundary-aware truncation.

**是的，基本就是直接按前缀粗暴截断（保留前 2000 字符 + 追加省略提示）。**

具体分成「本仓库笔记里的表述」和「Pi 上游源码的实际实现」两层来看：

### 1. 本仓库文档现状
- [pi.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi.md#L161-L164) 和 [pi-interview.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi-interview.md#L156) 只写了 `serializeConversation()` 会将单条 `toolResult` 截断到 2000 字符，没有展开具体切法。
- 容易混淆的是 [pi-interview.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi-interview.md#L217) 中提到的**差异化截断**（`read` 用 `truncateHead`、`bash` 用 `truncateTail` 保末尾报错栈、MCP 超 20KB 去中间留头尾、按行和 UTF-8/UTF-16 边界切分并落盘）——那是**工具执行返回阶段**（`truncate.ts`）的逻辑，不是摘要前序列化阶段的逻辑。

### 2. Pi 上游源码实现（`packages/coding-agent/src/core/compaction/utils.ts`）
在 `serializeConversation()` 中，对 `toolResult` 的截断非常简单直接：
- 定义了常量 `TOOL_RESULT_MAX_CHARS = 2000`；
- 超过 2000 字符时，直接取前缀 `text.slice(0, 2000)`，并在末尾追加省略标记（如 `\n\n[... N more characters truncated]`）；
- **不做**按工具类型的头/尾差异化处理，也**不做**留头留尾的中间裁剪。

### 3. 为什么这里可以这样简单切？
1. **前置已做过一次智能截断**：原始 `toolResult` 在工具执行落入上下文前，已经过 `truncate.ts` 的差异化裁剪（例如 `bash` 的报错栈在进入历史时就已优先保留尾部）。
2. **关键实体不靠 `toolResult` 正文保底**：摘要真正怕丢的文件路径是通过独立的 `<read-files>` / `<modified-files>` 追踪逻辑（从 `toolCall` 参数累计提取）持久化到 `CompactionEntry.details` 中的，不需要把完整文件内容或大段日志塞给总结模型。
3. **仅作用于临时摘要输入**：`serializeConversation()` 只影响发给总结模型的纯文本转录，不会改动 JSONL / Durable 里的原始日志；且压缩边界之后最近 `keepRecentTokens`（默认 20000）内的消息会原样保留，不走这里的截断。

如果你希望把这段区别（`truncate.ts` 执行期差异化截断 vs `serializeConversation()` 摘要期直接前缀截断）补充写进 [pi.md](file:///Users/bytedance/how-to-rsi/posts/harness/pi.md)，我可以先出个修改计划给你确认。
