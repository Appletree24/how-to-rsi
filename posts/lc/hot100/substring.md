# 子串

## 心法总纲

官网这一类里中等题只有一道（其余两道困难：滑动窗口最大值、最小覆盖子串）。子数组/子串"和为某值"的计数问题，因为有负数、滑动窗口失效，一律走**前缀和 + 哈希**：当前前缀和 `sum`，要找的是历史上出现过多少个 `sum - target`。

## 560. 和为 K 的子数组

`pre[j] - pre[i] = k` 等价于 `pre[i] = pre[j] - k`。扫到 j 时查历史前缀和计数即可，注意先把"前缀和 0 出现 1 次"放进 map，处理从头就满足的情况。板子详见 [前缀和专项](/#/lc/prefix-sum)。

```golang
func subarraySum(nums []int, k int) int {
    count, sum := 0, 0
    preCount := map[int]int{0: 1}
    for _, num := range nums {
        sum += num
        count += preCount[sum-k] // 先查询
        preCount[sum]++          // 再登记，顺序不能反
    }
    return count
}
```

坑：必须先查后写，否则 k=0 时会把空子数组（当前前缀和自己）算进去。
