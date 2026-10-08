# 栈

## 心法总纲

栈处理"配对"和"下一个更大"两类结构。配对题靠后进先出天然对应嵌套关系；单调栈题的心法是：栈里维持单调性，新元素破坏单调性时弹栈，**弹栈的那一刻就是被弹元素等待的答案揭晓的时刻**。

## 155. 最小栈

主栈之外开一个辅助栈，每次 Push 同步压入"当前全局最小值"（新值与辅助栈栈顶取小）。这样任何时刻栈顶都是当前最小值，Pop 两边同步弹。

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
    s.min = append(s.min, m)
}

func (s *MinStack) Pop() {
    s.stack = s.stack[:len(s.stack)-1]
    s.min = s.min[:len(s.min)-1]
}

func (s *MinStack) Top() int {
    return s.stack[len(s.stack)-1]
}

func (s *MinStack) GetMin() int {
    return s.min[len(s.min)-1]
}
```

## 394. 字符串解码

两个栈：数字栈记重复次数，字符串栈记 `[` 之前的外层串。遇 `[` 把当前数字和字符串一起存档清零；遇 `]` 弹出，外层串拼接当前串重复 k 份。

```golang
func decodeString(s string) string {
    numStack := []int{}
    strStack := []string{}
    num := 0
    cur := ""
    for _, ch := range s {
        switch {
        case ch >= '0' && ch <= '9':
            num = num*10 + int(ch-'0')
        case ch == '[':
            numStack = append(numStack, num)
            strStack = append(strStack, cur)
            num, cur = 0, ""
        case ch == ']':
            k := numStack[len(numStack)-1]
            numStack = numStack[:len(numStack)-1]
            prev := strStack[len(strStack)-1]
            strStack = strStack[:len(strStack)-1]
            cur = prev + strings.Repeat(cur, k)
        default:
            cur += string(ch)
        }
    }
    return cur
}
```

坑：多位数要逐位累加 `num*10 + digit`，不能读到数字就当一位数。

## 739. 每日温度

栈存下标、对应温度单调递减。今天温度比栈顶高，栈顶那天的答案就是今天与它的下标差，连续弹到栈顶不小于今天为止；最后没被弹的位置答案保持 0。

```golang
func dailyTemperatures(temperatures []int) []int {
    n := len(temperatures)
    ans := make([]int, n)
    stack := []int{}
    for i, t := range temperatures {
        for len(stack) > 0 && temperatures[stack[len(stack)-1]] < t {
            j := stack[len(stack)-1]
            stack = stack[:len(stack)-1]
            ans[j] = i - j
        }
        stack = append(stack, i)
    }
    return ans
}
```
