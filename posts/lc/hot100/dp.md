# 动态规划

## 心法总纲

一维 DP 先定义清楚状态（"以 i 结尾"和"前 i 个元素"是两回事），再写转移。背包问题辨三类：0/1 倒序遍历容量、完全背包正序、求方案数与求极值的初始化不同。能滚动就把数组压成几个变量，代码短还不容易越界。

## 198. 打家劫舍

到第 i 户的最优只有两种：不偷它继承 dp[i-1]，或偷它加上 dp[i-2]。两个变量滚动即可。

```golang
func rob(nums []int) int {
    prev2, prev1 := 0, 0
    for _, x := range nums {
        cur := prev1
        if prev2+x > cur {
            cur = prev2 + x
        }
        prev2, prev1 = prev1, cur
    }
    return prev1
}
```

## 279. 完全平方数

完全背包：物品是所有平方数，代价 1，求装满 n 的最小代价。`dp[i] = 1 + min(dp[i-j*j])`，初值 dp[i]=i（全用 1）。

```golang
func numSquares(n int) int {
    dp := make([]int, n+1)
    for i := 1; i <= n; i++ {
        dp[i] = i
        for j := 1; j*j <= i; j++ {
            if dp[i-j*j]+1 < dp[i] {
                dp[i] = dp[i-j*j] + 1
            }
        }
    }
    return dp[n]
}
```

## 322. 零钱兑换

完全背包求最少硬币数。dp 初始化成 amount+1 表示不可达，逐枚硬币正序扫容量；最后 dp[amount] 还是不可达值则返回 -1。

```golang
func coinChange(coins []int, amount int) int {
    inf := amount + 1
    dp := make([]int, amount+1)
    for i := 1; i <= amount; i++ {
        dp[i] = inf
    }
    for _, c := range coins {
        for x := c; x <= amount; x++ {
            if dp[x-c]+1 < dp[x] {
                dp[x] = dp[x-c] + 1
            }
        }
    }
    if dp[amount] == inf {
        return -1
    }
    return dp[amount]
}
```

## 139. 单词拆分

dp[i] 表示前 i 个字符能否被拼出。枚举最后一个词的切点 j：dp[j] 成立且 s[j:i] 在词典里，则 dp[i] 成立。词典先转 set。

```golang
func wordBreak(s string, wordDict []string) bool {
    set := map[string]bool{}
    for _, w := range wordDict {
        set[w] = true
    }
    dp := make([]bool, len(s)+1)
    dp[0] = true
    for i := 1; i <= len(s); i++ {
        for j := 0; j < i; j++ {
            if dp[j] && set[s[j:i]] {
                dp[i] = true
                break
            }
        }
    }
    return dp[len(s)]
}
```

## 300. 最长递增子序列

贪心加二分：维护 tails，tails[k] 是长度 k+1 的递增子序列末尾能取到的最小值。每个数二分找第一个不小于它的位置替换，比所有尾巴都大就追加；tails 的长度即 LIS 长度。

```golang
func lengthOfLIS(nums []int) int {
    tails := []int{}
    for _, x := range nums {
        l, r := 0, len(tails)
        for l < r {
            mid := (l + r) / 2
            if tails[mid] < x {
                l = mid + 1
            } else {
                r = mid
            }
        }
        if l == len(tails) {
            tails = append(tails, x)
        } else {
            tails[l] = x
        }
    }
    return len(tails)
}
```

坑：tails 不是真实子序列，只能读它的长度，题目若要还原序列得另记前驱。

## 152. 乘积最大子数组

负数会把最大值翻成最小值，所以同时维护以当前结尾的最大积 mx 和最小积 mn。遇负数先交换二者，再分别决定"从头开始"还是"接着乘"。

```golang
func maxProduct(nums []int) int {
    mx, mn, ans := nums[0], nums[0], nums[0]
    for i := 1; i < len(nums); i++ {
        x := nums[i]
        if x < 0 {
            mx, mn = mn, mx
        }
        if x > mx*x {
            mx = x
        } else {
            mx = mx * x
        }
        if x < mn*x {
            mn = x
        } else {
            mn = mn * x
        }
        if mx > ans {
            ans = mx
        }
    }
    return ans
}
```

## 416. 分割等和子集

总和为奇数直接 false；问题转化为 0/1 背包能否恰好凑出 target=sum/2。一维 dp，每种数字只能用一次，容量必须**倒序**遍历。

```golang
func canPartition(nums []int) bool {
    sum := 0
    for _, x := range nums {
        sum += x
    }
    if sum%2 != 0 {
        return false
    }
    target := sum / 2
    dp := make([]bool, target+1)
    dp[0] = true
    for _, x := range nums {
        for j := target; j >= x; j-- {
            dp[j] = dp[j] || dp[j-x]
        }
    }
    return dp[target]
}
```
