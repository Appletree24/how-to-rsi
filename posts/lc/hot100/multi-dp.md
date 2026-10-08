# 多维动态规划

## 心法总纲

两个对象（网格、两个字符串）就画二维表。填表先画第一行第一列的初值，再按行推：两串比对类的题眼永远是"字符相等看**对角**，不相等看左/上"。网格路径类能压一维，字符串比对类涉及对角信息，一般保留二维。

## 62. 不同路径

dp[i][j] 只能从上方或左方走来。第一行第一列全是 1，逐格相加；压成一维后 dp[j] 累加 dp[j-1]。

```golang
func uniquePaths(m, n int) int {
    dp := make([]int, n)
    for i := range dp {
        dp[i] = 1
    }
    for i := 1; i < m; i++ {
        for j := 1; j < n; j++ {
            dp[j] += dp[j-1]
        }
    }
    return dp[n-1]
}
```

## 64. 最小路径和

同样只能从上、从左来，取两者较小加上当前格子值。压一维时注意首行只能从左来、首列只能从上来，单独处理。

```golang
func minPathSum(grid [][]int) int {
    m, n := len(grid), len(grid[0])
    dp := make([]int, n)
    for i := 0; i < m; i++ {
        for j := 0; j < n; j++ {
            switch {
            case i == 0 && j == 0:
                dp[j] = grid[0][0]
            case i == 0:
                dp[j] = dp[j-1] + grid[i][j]
            case j == 0:
                dp[j] = dp[j] + grid[i][j]
            default:
                v := dp[j]
                if dp[j-1] < v {
                    v = dp[j-1]
                }
                dp[j] = v + grid[i][j]
            }
        }
    }
    return dp[n-1]
}
```

## 5. 最长回文子串

邪修不写二维 DP，用**中心扩展**：回文中心有单字符（奇）和双字符（偶）两种，对每个位置各扩一次，扩不动就停，记录覆盖的最长区间。

```golang
func longestPalindrome(s string) string {
    start, maxLen := 0, 0
    var expand func(l, r int)
    expand = func(l, r int) {
        for l >= 0 && r < len(s) && s[l] == s[r] {
            if r-l+1 > maxLen {
                start, maxLen = l, r-l+1
            }
            l--
            r++
        }
    }
    for i := 0; i < len(s); i++ {
        expand(i, i)
        expand(i, i+1)
    }
    return s[start : start+maxLen]
}
```

## 1143. 最长公共子序列

dp[i][j] 表示两串前 i、前 j 个字符的 LCS。字符相等，答案来自对角加一；不等，来自"少一个字符1"和"少一个字符2"的较大者。

```golang
func longestCommonSubsequence(text1, text2 string) int {
    m, n := len(text1), len(text2)
    dp := make([][]int, m+1)
    for i := range dp {
        dp[i] = make([]int, n+1)
    }
    for i := 1; i <= m; i++ {
        for j := 1; j <= n; j++ {
            if text1[i-1] == text2[j-1] {
                dp[i][j] = dp[i-1][j-1] + 1
            } else {
                v := dp[i-1][j]
                if dp[i][j-1] > v {
                    v = dp[i][j-1]
                }
                dp[i][j] = v
            }
        }
    }
    return dp[m][n]
}
```

## 72. 编辑距离

dp[i][j] 表示把 word1 前 i 个字符变成 word2 前 j 个的最少操作。字符相等无需操作，继承对角；不等则在三种操作里取最小：增（看左）、删（看上）、改（看对角），再加 1。首行首列初值即另一串的长度。

```golang
func minDistance(word1, word2 string) int {
    m, n := len(word1), len(word2)
    dp := make([][]int, m+1)
    for i := range dp {
        dp[i] = make([]int, n+1)
        dp[i][0] = i
    }
    for j := 0; j <= n; j++ {
        dp[0][j] = j
    }
    for i := 1; i <= m; i++ {
        for j := 1; j <= n; j++ {
            if word1[i-1] == word2[j-1] {
                dp[i][j] = dp[i-1][j-1]
            } else {
                v := dp[i-1][j-1]
                if dp[i-1][j] < v {
                    v = dp[i-1][j]
                }
                if dp[i][j-1] < v {
                    v = dp[i][j-1]
                }
                dp[i][j] = v + 1
            }
        }
    }
    return dp[m][n]
}
```
