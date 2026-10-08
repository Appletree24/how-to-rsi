# 回溯

## 心法总纲

回溯就是 DFS 套壳：**做选择 → 递归 → 撤销选择**。做题先分清两件事：答案在**每个节点**收集（子集、分割）还是只在**叶子**收集（排列、组合定长）；以及每层枚举的是"位置"还是"候选值"，由此决定 start 参数和 used 数组怎么传。切片入答案记得拷贝。

## 46. 全排列

每层枚举还没用过的数字，用 used 数组判重，路径长度等于总数时在叶子收集。排列没有 start 参数，每层都从头扫候选。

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
            used[i] = true
            path = append(path, x)
            dfs()
            path = path[:len(path)-1]
            used[i] = false
        }
    }
    dfs()
    return res
}
```

## 78. 子集

子集题答案在**每个节点**收集——进入递归第一件事就把当前路径放进答案。每层从 start 开始往后选，天然不重不漏。空集也在第一次调用时被收进去。

```golang
func subsets(nums []int) [][]int {
    res := [][]int{}
    path := []int{}
    var dfs func(start int)
    dfs = func(start int) {
        res = append(res, append([]int{}, path...))
        for i := start; i < len(nums); i++ {
            path = append(path, nums[i])
            dfs(i + 1)
            path = path[:len(path)-1]
        }
    }
    dfs(0)
    return res
}
```

## 17. 电话号码的字母组合

每层对应 digits 的一位，枚举该位数字对应的字母，按下标 i 逐层深入，叶子（i 等于长度）收集。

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
        if i == len(digits) {
            res = append(res, string(path))
            return
        }
        for _, ch := range mp[digits[i]] {
            path = append(path, byte(ch))
            dfs(i + 1)
            path = path[:len(path)-1]
        }
    }
    dfs(0)
    return res
}
```

## 39. 组合总和

数字可以**重复选**，所以递归传的还是 i 而不是 i+1。先排序，候选数大于剩余目标时直接 break 剪枝。remain 归零在叶子收集。

```golang
func combinationSum(candidates []int, target int) [][]int {
    sort.Ints(candidates)
    res := [][]int{}
    path := []int{}
    var dfs func(start, remain int)
    dfs = func(start, remain int) {
        if remain == 0 {
            res = append(res, append([]int{}, path...))
            return
        }
        for i := start; i < len(candidates); i++ {
            if candidates[i] > remain {
                break
            }
            path = append(path, candidates[i])
            dfs(i, remain-candidates[i])
            path = path[:len(path)-1]
        }
    }
    dfs(0, target)
    return res
}
```

## 22. 括号生成

不用枚举候选值，按规则生长：左括号没用完就能放左；**已放右括号少于左括号**才能放右（保证任何前缀合法）。长度到 2n 在叶子收集。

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
        if left < n {
            path = append(path, '(')
            dfs(left+1, right)
            path = path[:len(path)-1]
        }
        if right < left {
            path = append(path, ')')
            dfs(left, right+1)
            path = path[:len(path)-1]
        }
    }
    dfs(0, 0)
    return res
}
```

## 79. 单词搜索

从每个格子起跑网格 DFS，用下标 k 对齐 word。访问过的格子临时改成特殊字符做标记，四个方向探完再改回来——省掉一个 visited 数组。

```golang
func exist(board [][]byte, word string) bool {
    m, n := len(board), len(board[0])
    var dfs func(i, j, k int) bool
    dfs = func(i, j, k int) bool {
        if k == len(word) {
            return true
        }
        if i < 0 || i >= m || j < 0 || j >= n || board[i][j] != word[k] {
            return false
        }
        ch := board[i][j]
        board[i][j] = '#'
        found := dfs(i+1, j, k+1) || dfs(i-1, j, k+1) ||
            dfs(i, j+1, k+1) || dfs(i, j-1, k+1)
        board[i][j] = ch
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

## 131. 分割回文串

枚举的是"这一段切到哪"：end 从 start 往后扫，`s[start:end+1]` 是回文才切，递归处理 end+1。start 走到末尾在叶子收集。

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
        if start == len(s) {
            res = append(res, append([]string{}, path...))
            return
        }
        for end := start; end < len(s); end++ {
            if isPal(start, end) {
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
