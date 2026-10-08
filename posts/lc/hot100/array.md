# 普通数组

## 心法总纲

数组类中等题的三板斧：**排序**（合并区间）、**反转**（轮转）、**前缀拆后缀**（乘积）。再加一个动态规划入门款 Kadane。共性是尽量 O(1) 额外空间，在原数组上做花活。

## 53. 最大子数组和

Kadane 心法：以当前元素结尾的最优，要么接着前面的和，要么从自己重新开始——前面的和是负数就没有任何继承价值。

```golang
func maxSubArray(nums []int) int {
    cur, ans := nums[0], nums[0]
    for i := 1; i < len(nums); i++ {
        if cur < 0 {
            cur = nums[i]
        } else {
            cur += nums[i]
        }
        if cur > ans {
            ans = cur
        }
    }
    return ans
}
```

## 56. 合并区间

按左端点排序后，区间们只会"挨着"出现。当前区间左端点不超过已有最后区间的右端点就是重叠，右端点取较大者；否则新开一段。

```golang
func merge(intervals [][]int) [][]int {
    sort.Slice(intervals, func(i, j int) bool {
        return intervals[i][0] < intervals[j][0]
    })
    res := [][]int{}
    for _, in := range intervals {
        l, r := in[0], in[1]
        if len(res) == 0 || res[len(res)-1][1] < l {
            res = append(res, []int{l, r})
        } else if r > res[len(res)-1][1] {
            res[len(res)-1][1] = r
        }
    }
    return res
}
```

## 189. 轮转数组

三次反转：整体反转、前 k 个反转、后 n-k 个反转，右移 k 位完成。先 `k %= n` 防爆。

```golang
func rotate(nums []int, k int) {
    n := len(nums)
    k %= n
    reverse := func(l, r int) {
        for l < r {
            nums[l], nums[r] = nums[r], nums[l]
            l++
            r--
        }
    }
    reverse(0, n-1)
    reverse(0, k-1)
    reverse(k, n-1)
}
```

## 238. 除自身以外数组的乘积

不让用除法（有 0 也没法用）。把答案拆成前缀积 × 后缀积：第一遍 `ans[i]` 放前缀积，第二遍从右用一个滚动变量把后缀积乘进去。O(1) 额外空间（答案数组不计）。

```golang
func productExceptSelf(nums []int) []int {
    n := len(nums)
    ans := make([]int, n)
    prefix := 1
    for i, x := range nums {
        ans[i] = prefix
        prefix *= x
    }
    suffix := 1
    for i := n - 1; i >= 0; i-- {
        ans[i] *= suffix
        suffix *= nums[i]
    }
    return ans
}
```
