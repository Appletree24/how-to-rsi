# 回溯

## 心法总纲

把回溯想成走岔路：在路口选一条路，走到底，把结果记下来，再退回路口试另一条。`path` 是当前走过的路，递归负责向前，撤销负责恢复现场。**递归返回只会退回函数，不会自动撤销你对共享切片、数组、棋盘的修改。**

写之前先回答三问：这一层选什么？什么情况下算一份完整答案？下一层还允许选谁？

| 题型 | 一层选什么 | 什么时候收答案 | 如何避免重复 |
| --- | --- | --- | --- |
| 全排列 | 下一个位置放哪个数 | 放满 n 个数 | used 记录本条路径用过谁 |
| 子集 | 再加入哪个数 | 每个节点，包括空集 | 只往后选，传 i+1 |
| 组合总和 | 再加哪个候选数 | 剩余目标为 0 | 只往后选，但传 i 允许复用 |
| 分割回文串 | 当前一段在哪里结束 | 整个字符串切完 | start 指向尚未切的首字符 |

`path` 是反复擦写的草稿纸，答案必须保存“照片”：Go 中用 `append([]int{}, path...)` 拷贝。直接保存 `path` 会共享底层数组，后续改草稿可能把之前的答案一起改掉。

## 46. 全排列

**先读懂题。** 输入互不相同的数字，输出所有顺序。例如 `[1,2,3]` 有 6 种排列，`[1,2,3]` 与 `[2,1,3]` 算不同答案，但 `[1,1,2]` 不合法，因为同一位置上的输入数字不能用两次。

**把“排队”拆成逐个填座位。** 第一层填第一个座位，第二层填第二个座位。每层都可以从所有数字里挑，只排除当前路径已经坐下的数字。`used[i]` 表示输入下标 i 是否已经被本轮排列使用，而不是它在所有答案中是否用过。

```text
[]
├─ 选1 → [1]
│  ├─ 选2 → [1,2] → 选3 → [1,2,3]，拍照
│  └─ 选3 → [1,3] → 选2 → [1,3,2]，拍照
├─ 选2 → [2] → 后面还可以选1或3
└─ 选3 → [3] → 后面还可以选1或2
```

从 `[1,2,3]` 返回 `[1,2]` 时，要同时删掉末尾的 3、把它的 used 改回 false。否则下一条路会误以为 3 还被占用。长度达到 n 才是完整排列，中途的 `[1,2]` 不能收。

**Go 实现。**

```golang
func permute(nums []int) [][]int {
    res := [][]int{}
    path := []int{}
    used := make([]bool, len(nums))
    var dfs func()
    dfs = func() {
        if len(path) == len(nums) {
            res = append(res, append([]int{}, path...))
            return
        }
        for i, x := range nums {
            if used[i] {
                continue
            }
            used[i] = true // 做选择：占用这个数
            path = append(path, x)
            dfs() // 让下一层填下一个位置
            path = path[:len(path)-1] // 撤销：回到进入这个分支前
            used[i] = false
        }
    }
    dfs()
    return res
}
```

**复杂度与易错点。** n! 个答案，每个拷贝 n 个数，时间 O(n·n!)；不含输出的辅助空间 O(n)。不能传 start 限制后面只选更大的下标，否则 `[2,1,3]` 会丢失。题目保证数字互不相同；有重复数字的“全排列 II”还需要额外去重规则。

**记忆钩子。** “排列填座位，所有人重看，坐过的人跳过。”自测：从第一大分支 `[1,...]` 回到根时，used 应当全部恢复为 false。

## 78. 子集

**先读懂题。** 从互不相同的数里任意挑一些，顺序不重要。`[1,2]` 和 `[2,1]` 是同一个子集；什么都不选的 `[]` 也算。

**为什么只往后选就够了？** 规定每个子集按输入下标递增的顺序产生。选过下标 i，下一次只能选 i 后面的数，于是 `[1,2]` 会出现，反过来的 `[2,1]` 不会再出现。任何子集都能按下标排出唯一顺序，因此没有漏解。

```text
nums = [1,2,3]，每到一个节点就拍照
[] → [1] → [1,2] → [1,2,3]
         → [1,3]
   → [2] → [2,3]
   → [3]
```

这里每个节点都已经是合法子集，无须“填满”。第一次 dfs(0) 拍下空集；走到 `[1]` 时拍下单元素子集，再继续探索它的扩展。`start` 的意思是“这次从哪个下标开始选”，不是路径长度。

**Go 实现。**

```golang
func subsets(nums []int) [][]int {
    res := [][]int{}
    path := []int{}
    var dfs func(start int)
    dfs = func(start int) {
        res = append(res, append([]int{}, path...)) // 当前路径本身就是答案
        for i := start; i < len(nums); i++ {
            path = append(path, nums[i])
            dfs(i + 1) // 下一个数只能来自当前数后面
            path = path[:len(path)-1]
        }
    }
    dfs(0)
    return res
}
```

**复杂度与易错点。** n 个数各有选或不选两种可能，共 2ⁿ 个子集，拷贝总时间 O(n·2ⁿ)，辅助空间 O(n)，输出空间 O(n·2ⁿ)。不能只在叶子收集，否则会漏掉空集、单元素等中途结果。

**记忆钩子。** “子集随时拍，挑数只向后。”自测：输入 `[1,2]` 应恰有 `[]、[1]、[1,2]、[2]` 四份答案。

## 17. 电话号码的字母组合

**先读懂题。** 电话按键 2 对应 abc，3 对应 def。输入 `"23"`，要从 2 中选一个字母，再从 3 中选一个，输出 `ad、ae、af、bd、be、bf、cd、ce、cf`。

**一层只管一个按键。** `dfs(i)` 表示前 i 个按键已经选好字母，现在处理第 i 个。它的候选范围完全由 `digits[i]` 决定，与之前用了哪个字母无关，因此不用 used，也不用 start 去重。

```text
第0层：从 abc 中选
  a → 第1层从 def 中选 → ad、ae、af
  b → 第1层从 def 中选 → bd、be、bf
  c → 第1层从 def 中选 → cd、ce、cf
```

例如 `"22"` 允许 `"aa"`：两个 a 来自两个不同按键位置，不存在重复使用输入元素的问题。只有 i 到达按键总数时才收集，因为每个按键都必须贡献恰好一个字母。

**Go 实现。**

```golang
func letterCombinations(digits string) []string {
    res := []string{}
    if digits == "" {
        return res
    }
    mp := map[byte]string{
        '2': "abc", '3': "def", '4': "ghi", '5': "jkl",
        '6': "mno", '7': "pqrs", '8': "tuv", '9': "wxyz",
    }
    path := []byte{}
    var dfs func(i int)
    dfs = func(i int) {
        if i == len(digits) { // 所有按键各选了一个字母
            res = append(res, string(path))
            return
        }
        for _, ch := range mp[digits[i]] {
            path = append(path, byte(ch))
            dfs(i + 1) // 下一层处理下一个按键
            path = path[:len(path)-1]
        }
    }
    dfs(0)
    return res
}
```

**复杂度与易错点。** 设按键数为 d，每键最多 4 个字母，最坏时间 O(d·4ᵈ)，辅助空间 O(d)，输出空间 O(d·4ᵈ)。题目输入只含 2～9；空输入要求返回空列表，不能让根节点被收成 `[""]`。

**记忆钩子。** “一层一个键，按键之间做乘法。”自测：`"79"` 应有 4×4=16 个组合。

## 39. 组合总和

**先读懂题。** 候选数互不相同且都是正数，每个可以使用无限次，求总和恰好为 target 的所有组合。`[2,3,6,7]`、target=7 的答案是 `[2,2,3]` 和 `[7]`；`[3,2,2]` 不另算一份。

**用“剩余预算”控制递归。** `remain` 表示还差多少。选 x 后传 `remain-x`；为零说明刚好凑齐。用 start 保证只往后选，消掉顺序不同的重复组合。与子集不同，这里可以重复拿当前数字，因此下一层传 i，而不是 i+1。

```text
排序后 [2,3,6,7]，预算7
选2 → 预算5
  再选2 → 预算3
    再选2 → 预算1，最小候选2也放不下，返回
    改选3 → 预算0，收集 [2,2,3]
  改选3 → 预算2，后面只能选3及更大的数，返回
……
选7 → 预算0，收集 [7]
```

排序让剪枝变得可靠：当候选 x 已经大于 remain，它后面的候选更大，这一层可以直接 break。正数保证每次剩余预算严格减少，递归一定会停；若允许 0，这套无限复用写法会有死循环风险。

**Go 实现。** 需要 `import "sort"`，排序会修改 candidates。

```golang
func combinationSum(candidates []int, target int) [][]int {
    sort.Ints(candidates)
    res := [][]int{}
    path := []int{}
    var dfs func(start, remain int)
    dfs = func(start, remain int) {
        if remain == 0 { // 预算恰好用完，才是一份完整组合
            res = append(res, append([]int{}, path...))
            return
        }
        for i := start; i < len(candidates); i++ {
            if candidates[i] > remain {
                break // 排序后，后面的候选也一定放不下
            }
            path = append(path, candidates[i])
            dfs(i, remain-candidates[i]) // 传 i：下一层允许继续选当前数
            path = path[:len(path)-1]
        }
    }
    dfs(0, target)
    return res
}
```

**复杂度与易错点。** 设候选数 c、最小候选 a、最大路径长 D=⌊target/a⌋。这是指数枚举，可用 O(c log c + (c+1)ᴰ·D) 作宽松上界，实际受剪枝和答案数量影响很大；辅助空间 O(D+log c)，输出另计。不要把它写成 O(target)：同一个剩余目标下可能存在许多不同路径。

**记忆钩子。** “组合只向后，能复用就传自己，预算归零才拍照。”自测：`[2]`、target=4 若误传 i+1，会漏掉唯一答案 `[2,2]`。

## 22. 括号生成

**先读懂题。** n 对括号必须全部用上，并且任意一个右括号都有之前的左括号与之配对。n=2 只有 `"(())"` 和 `"()()"`；`")("` 虽然左右数量一样，仍不合法。

**不要先造坏串再筛。** 每个合法括号串的任意前缀都满足“右括号数≤左括号数”。把这个条件放进选择规则，就能从源头禁止无效分支。

- `left<n`：左括号还有剩，可以放 `(`。
- `right<left`：前面还有没闭合的左括号，可以放 `)`。

```text
n=2
"" → "("
     ├─ "((" → "(()" → "(())"
     └─ "()" → "()(" → "()()"
```

以 `"()"` 为例，left=right=1，不能再放右括号；以 `"(("` 为例，left=n=2，不能再放左括号。合法性在每一步都保持，到长度 2n 时自然用完 n 对括号，无须额外验证。

**Go 实现。**

```golang
func generateParenthesis(n int) []string {
    res := []string{}
    path := []byte{}
    var dfs func(left, right int)
    dfs = func(left, right int) {
        if len(path) == 2*n {
            res = append(res, string(path))
            return
        }
        if left < n { // 左括号有库存
            path = append(path, '(')
            dfs(left+1, right)
            path = path[:len(path)-1]
        }
        if right < left { // 有尚未配对的左括号，才能闭合
            path = append(path, ')')
            dfs(left, right+1)
            path = path[:len(path)-1]
        }
    }
    dfs(0, 0)
    return res
}
```

**复杂度与易错点。** 合法答案数是第 n 个卡特兰数 Cₙ，时间 O(n·Cₙ)，辅助空间 O(n)，输出空间 O(n·Cₙ)。不记公式也可以给出较松的 O(n·4ⁿ) 上界。两个选择必须是独立的 if，不能写成 if/else，否则有时两条合法分支只走了一条。

**记忆钩子。** “左边看库存，右边看欠账。”自测：在路径 `"(()"` 上，左右两种括号是否都能继续放，取决于 n，而不只是当前最后一个字符。

## 79. 单词搜索

**先读懂题。** 在字符网格里，沿上下左右相邻格子拼出 word。同一条拼词路径不能重复使用一个格子，但不同尝试可以重新使用。不能走对角线。

**把递归问题说成一句话。** `dfs(i,j,k)` 问：“从格子 (i,j) 开始，能否拼出 word 从下标 k 起的剩余部分？”先检查越界和字符是否匹配，再向四个邻居找下一个字符。

```text
A B C E
S F C S
A D E E

找 ABCCED：
(0,0)A → (0,1)B → (0,2)C
                          ↓
                       (1,2)C
                          ↓
            (2,1)D ← (2,2)E
```

走进一个匹配格子后，暂时把它改成 `#`，于是后续递归不可能再次匹配它。四个方向找完后必须恢复原字符，包括已经找到答案的情况：这块棋盘是多个分支共享的。否则一次失败会“烧掉”格子，让下一次正确尝试也失败。

**Go 实现。** 题目只有英文字母，所以 `#` 可以安全充当访问标记。

```golang
func exist(board [][]byte, word string) bool {
    if len(word) == 0 {
        return true
    }
    if len(board) == 0 || len(board[0]) == 0 {
        return false
    }
    m, n := len(board), len(board[0])
    var dfs func(i, j, k int) bool
    dfs = func(i, j, k int) bool {
        if k == len(word) { // 上一个格子已匹配最后一个字符
            return true
        }
        if i < 0 || i >= m || j < 0 || j >= n || board[i][j] != word[k] {
            return false
        }
        ch := board[i][j]
        board[i][j] = '#' // 只禁止当前路径重复进入
        found := dfs(i+1, j, k+1) || dfs(i-1, j, k+1) ||
            dfs(i, j+1, k+1) || dfs(i, j-1, k+1)
        board[i][j] = ch // 成功和失败都恢复棋盘
        return found
    }
    for i := 0; i < m; i++ {
        for j := 0; j < n; j++ {
            if dfs(i, j, 0) {
                return true
            }
        }
    }
    return false
}
```

**复杂度与易错点。** 设网格 m×n、单词长 L。每个格子尝试起跑，粗略时间上界 O(mn·4ᴸ)；除第一步外不能立刻走回头路，可进一步收紧到 O(mn·3ᴸ)。递归空间 O(min(L,mn))。标记只能针对“当前路径”，不能像统计岛屿那样永久淹掉格子。

**记忆钩子。** “一格配一字，进门挂牌，出门摘牌。”自测：上面网格能找到 ABCCED，却找不到 ABCB，因为最后的 B 需要重用 (0,1)。

## 131. 分割回文串

**先读懂题。** 把整个字符串切成若干连续片段，每段都要正着读、倒着读一样。`"aab"` 可切成 `["a","a","b"]` 或 `["aa","b"]`，不能漏掉字符，也不能改变顺序。

**每一层决定“这一刀切在哪里”。** start 是剩余字符串的开头，枚举 end，把 `s[start:end+1]` 当本次片段。它是回文才允许入 path，然后从 end+1 继续切。

```text
start=0，剩余 aab
├─ 切 a（回文） → 剩余 ab
│  ├─ 切 a → 剩余 b → 切 b → 全部切完，收 [a,a,b]
│  └─ 切 ab（不是回文），跳过
├─ 切 aa（回文）→ 剩余 b → 切 b → 收 [aa,b]
└─ 切 aab（不是回文），跳过
```

判断片段是否回文，用左右指针向中间夹：外面一对不相等即可失败，全都相等才成功。这里只在 start 到达字符串末尾时收答案：`["aa"]` 虽然每段都是回文，但还剩 b，不能算完成。

**Go 实现。**

```golang
func partition(s string) [][]string {
    res := [][]string{}
    path := []string{}
    isPal := func(l, r int) bool {
        for l < r {
            if s[l] != s[r] {
                return false
            }
            l++
            r--
        }
        return true
    }
    var dfs func(start int)
    dfs = func(start int) {
        if start == len(s) { // 每个字符都恰好分配给了某个回文片段
            res = append(res, append([]string{}, path...))
            return
        }
        for end := start; end < len(s); end++ {
            if isPal(start, end) { // 非回文片段直接剪掉
                path = append(path, s[start:end+1])
                dfs(end + 1)
                path = path[:len(path)-1]
            }
        }
    }
    dfs(0)
    return res
}
```

**复杂度与易错点。** 长度 n 的字符串有 n-1 个切缝，每个缝切或不切，最坏答案数 2ⁿ⁻¹。当前逐次检查回文的版本可用 O(n²·2ⁿ) 作宽松时间上界；辅助空间 O(n)，输出最坏 O(n·2ⁿ)。也可以先用 O(n²) 的回文 DP 表预处理，把每次 isPal 查询降为 O(1)，这里先保留更容易手推的双指针版。题目是小写英文字母，按字节下标切片即可。

**记忆钩子。** “先检查这一片，再递归切剩下；整条切完才交卷。”自测：`"aaa"` 有 4 种切法，不能因为片段内容相同就删除其中某种。
