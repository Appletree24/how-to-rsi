# 前缀和专项

前缀和解决的是"区间和快速查询"的问题。一次预处理 O(n)，之后每次查询 O(1)。差分是它的逆操作，处理区间修改。
主要就是公式`pre[i] = a[0]+...+a[i-1]`代表前i个数的和，于是有：
`sum(i..j) = pre[j+1] - pre[i]` 一般设置`pre[0] = 0`

## 板子

### 和为K的子数组

于是可以拓展有——对于寻找子数组和为K时，即`pre[j] - pre[i] = k` => `pre[i] = pre[j] - k`
当位于下标j时，查询有多少个前缀和为`pre[j] - k`即可知道有多少个和为K的子数组了

```golang
func subarraySum(nums []int, k int) int {
    count, sum:= 0,0
    preCount := map[int]int{0:1} // 和为0出现1次，针对比如一开始就满足的情况
    for _,num:= range nums {
        sum += num // sum 为当前前缀和pre[j]
        count += preCount[sum-k]
        preCount[sum]++
    }
    return count
}
```
