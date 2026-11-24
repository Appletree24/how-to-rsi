是，Pi 对每条 `toolResult` 做的是**固定长度的头部截断**。`serializeConversation()` 先把这条结果里的文本块拼起来。长度在 2000 以内就全文保留，超出就只取开头，再追加 `[... N more characters truncated]`。这行提示不占 2000 的额度。[截断实现](/Users/bytedance/pi/packages/coding-agent/src/core/compaction/utils.ts:94) · [调用位置](/Users/bytedance/pi/packages/coding-agent/src/core/compaction/utils.ts:147)

这里的 2000 按 JavaScript 的 **UTF-16 码元**计数。切点如果落在一个 emoji 的代理对中间，`sliceHead()` 会往前退一个码元。除此之外，它不看行、段落或内容重要性。[`sliceHead()` 源码](/Users/bytedance/pi/packages/coding-agent/src/core/tools/truncate.ts:288)

所以，如果一条很长的 `bash` 输出只在最后一行报错，这次摘要模型从这条结果里看到的就只有开头和截断提示，看不到那行报错。截断发生在构造摘要请求时，原始会话记录仍保留这条工具结果。[摘要请求构造](/Users/bytedance/pi/packages/coding-agent/src/core/compaction/compaction.ts:719)
