# 栈

## 心法总纲

栈像一摞盘子：最后放上去的最先拿出来，叫“后进先出”。Go 可以用切片实现：`append` 入栈，`stack[len(stack)-1]` 看栈顶，`stack=stack[:len(stack)-1]` 出栈。

本章三种用途分别是保存历史快照、保存嵌套现场、保存尚未得到答案的位置。单调栈额外要求栈内值保持某种大小顺序；新元素让某个旧元素出栈时，往往就是旧元素等待的答案出现了。

## 155. 最小栈

**先读懂题。** 普通栈能压入、弹出、读取栈顶；现在还要随时读取栈内最小值，而且不能每次扫描整个栈。

**为什么只记一个 min 不够？** 依次压入 3、1、2，min=1；弹出 2 后还是 1，再弹出 1 后应该恢复为 3。单个变量只记住当前最小值，没有留下“上一刻是多少”。

给每一层配一份最小值快照。主栈存原始值，辅助栈第 i 项存主栈从底部到第 i 层的最小值，两栈长度始终相同。

| 操作 | 主栈（左边是底） | 最小值快照栈 | GetMin |
| --- | --- | --- | --- |
| Push(3) | [3] | [3] | 3 |
| Push(1) | [3,1] | [3,1] | 1 |
| Push(2) | [3,1,2] | [3,1,1] | 1 |
| Pop() | [3,1] | [3,1] | 1 |
| Pop() | [3] | [3] | 3 |

入栈时新快照是 min(新值,旧快照)，出栈时两边一起删除最上层，历史最小值自然恢复。重复的最小值也要照常保存：两个 1 入栈再弹掉一个，另一个 1 仍然在。

**Go 实现。**

```golang
type MinStack struct {
    stack []int
    min   []int
}

func Constructor() MinStack {
    return MinStack{}
}

func (s *MinStack) Push(x int) {
    s.stack = append(s.stack, x)
    m := x
    if len(s.min) > 0 && s.min[len(s.min)-1] < m {
        m = s.min[len(s.min)-1]
    }
    s.min = append(s.min, m) // 每层都保存快照，包括重复最小值
}

func (s *MinStack) Pop() {
    s.stack = s.stack[:len(s.stack)-1]
    s.min = s.min[:len(s.min)-1] // 同步回到上一层的最小值
}

func (s *MinStack) Top() int {
    return s.stack[len(s.stack)-1]
}

func (s *MinStack) GetMin() int {
    return s.min[len(s.min)-1]
}
```

**复杂度与边界。** 每次操作逻辑为 O(1)，Go 切片扩容使 Push 的严格表述是均摊 O(1)；总空间 O(n)。题目保证 Pop、Top、GetMin 在非空时调用，所以代码不额外定义空栈行为。

**记忆钩子。** “值栈记现在，min 栈记每一层的历史。”自测：Push(1)、Push(1)、Pop() 后 GetMin 仍应为 1。

## 394. 字符串解码

**先读懂题。** `k[内容]` 表示把内容重复 k 次，而且可以嵌套。`"3[a2[c]]"` 先把内层变成 cc，再把 acc 重复三遍，得到 `"accaccacc"`。

**进括号就把外层暂停。** 用 cur 存当前这一层已经解出的内容，num 存最近读到的重复次数。遇到 `[`，把“外层前缀、重复次数”分别压栈，然后清空 cur 和 num，开始处理内层。遇到 `]`，内层已经完整，弹出最近保存的外层，计算“外层前缀 + 内层内容重复 k 次”。

| 读到 | 当前 cur | 保存的外层前缀栈 | 次数栈 |
| --- | --- | --- | --- |
| `3[` | 空 | [空] | [3] |
| `a` | a | [空] | [3] |
| `2[` | 空 | [空,a] | [3,2] |
| `c` | c | [空,a] | [3,2] |
| 内层 `]` | acc | [空] | [3] |
| 外层 `]` | accaccacc | [] | [] |

最内层括号最先结束，恰好对应栈的后进先出。数字可能不止一位，读 `"12"` 时先得到 1，再用 `1*10+2` 得到 12。

**Go 实现。** 用可追加的字节切片保存每层内容，避免逐字母拼接不可变 string 时反复复制已有前缀。

```golang
func decodeString(s string) string {
    numStack := []int{}
    strStack := [][]byte{}
    num := 0
    cur := []byte{}
    for i := 0; i < len(s); i++ {
        ch := s[i]
        switch {
        case ch >= '0' && ch <= '9':
            num = num*10 + int(ch-'0')
        case ch == '[':
            numStack = append(numStack, num)
            strStack = append(strStack, cur)
            num, cur = 0, nil // 外层存档，开始一个全新的内层
        case ch == ']':
            k := numStack[len(numStack)-1]
            numStack = numStack[:len(numStack)-1]
            prev := strStack[len(strStack)-1]
            strStack = strStack[:len(strStack)-1]
            block := cur // 已经解码的内层，重复时不再解析
            cur = prev
            for j := 0; j < k; j++ {
                cur = append(cur, block...)
            }
        default:
            cur = append(cur, ch)
        }
    }
    return string(cur)
}
```

**复杂度与易错点。** 设输入长 N、最终输出长 L、最大嵌套深度 d。解析输入 O(N)，展开还要计入每层复制的字符，可用 O(N+(d+1)L) 作上界，不能只写 O(N)；空间 O(N+L)。题目保证表达式合法且重复次数为正。遇到 `[` 后忘记清零 num，会把相邻两段的次数串起来。

**记忆钩子。** “左括号存档，右括号读档；里面做完再交给外面。”自测：`"2[ab]3[c]"` 的第二段不能继续使用第一段的 num，结果应为 `"ababccc"`。

## 739. 每日温度

**先读懂题。** 对每一天，求还要等几天才遇到严格更高的温度，没有就填 0。例如 `[73,74,75,71,69,72,76,73]` 的答案是 `[1,1,4,2,1,1,0,0]`。

**把没等到升温的日子放进栈。** 栈存下标，因为最后要计算天数差；对应温度从底到顶单调不增。遇到今天的温度 t，只要它比栈顶那天高，就替栈顶结算答案并出栈，然后继续看更下面的日子。

| 今天（下标,温度） | 发生什么 | 等待栈里的下标 |
| --- | --- | --- |
| (0,73) | 无人可结算，入栈 | [0] |
| (1,74) | 第0天等到升温，答案1 | [1] |
| (2,75) | 第1天答案1 | [2] |
| (3,71)、(4,69) | 都比栈顶冷，继续等 | [2,3,4] |
| (5,72) | 先结算第4天=1，再结算第3天=2 | [2,5] |
| (6,76) | 第5天=1，第2天=4 | [6] |

**为什么今天是“第一次”升温？** 若更早就出现过比某天高的温度，那一天早已把它弹出；现在它还在栈里，就说明一直没等到。因此弹栈时直接确定答案，不必回头验证。

**Go 实现。**

```golang
func dailyTemperatures(temperatures []int) []int {
    n := len(temperatures)
    ans := make([]int, n)
    stack := []int{}
    for i, t := range temperatures {
        for len(stack) > 0 && temperatures[stack[len(stack)-1]] < t {
            j := stack[len(stack)-1]
            stack = stack[:len(stack)-1]
            ans[j] = i - j // 第 j 天第一次等到更暖的第 i 天
        }
        stack = append(stack, i)
    }
    return ans
}
```

**复杂度与易错点。** 时间 O(n)，辅助空间 O(n)。虽然有内外两层循环，每个下标只入栈一次、出栈至多一次，总操作数仍是线性的。比较必须用严格小于，相同温度不能结算；最后留在栈里的天数从未等到升温，答案保留初值 0。

**记忆钩子。** “冷天排队等，暖天来结账；栈里存日期，出栈算距离。”自测：`[70,70,71]` 的答案是 `[2,1,0]`，不是 `[1,1,0]`。
