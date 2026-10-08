# 堆

## 心法总纲

TopK 问题三条邪路：大小为 k 的堆、快速选择（Quickselect）、桶排序。Go 手写 container/heap 代码量大，面试时第 k 大选快速选择、按频次选桶，代码最短。

## 215. 数组中的第 K 个最大元素

快速选择：partition 一次就确定一个元素的最终下标 p。第 k 大等于升序下标 `n-k`，p 小了往右找、p 大了往左找，平均 O(n)。枢轴取最右，扫一遍小区间换过去。

```golang
func findKthLargest(nums []int, k int) int {
    k = len(nums) - k
    l, r := 0, len(nums)-1
    for l < r {
        p := partition(nums, l, r)
        if p == k {
            return nums[p]
        }
        if p < k {
            l = p + 1
        } else {
            r = p - 1
        }
    }
    return nums[l]
}

func partition(nums []int, l, r int) int {
    pivot := nums[r]
    i := l
    for j := l; j < r; j++ {
        if nums[j] <= pivot {
            nums[i], nums[j] = nums[j], nums[i]
            i++
        }
    }
    nums[i], nums[r] = nums[r], nums[i]
    return i
}
```

坑：极端情况（已有序）快速选择退化 O(n^2)；求稳可随机选枢轴，面试先说平均复杂度。

## 347. 前 K 个高频元素

先哈希计数，再按频率**桶排序**：频率最大不超过 n，开 n+1 个桶，同频数字放同桶，从高频桶往低频桶取满 k 个。O(n)。

```golang
func topKFrequent(nums []int, k int) []int {
    freq := map[int]int{}
    for _, x := range nums {
        freq[x]++
    }
    buckets := make([][]int, len(nums)+1)
    for v, c := range freq {
        buckets[c] = append(buckets[c], v)
    }
    res := []int{}
    for i := len(buckets) - 1; i >= 0 && len(res) < k; i-- {
        res = append(res, buckets[i]...)
    }
    return res
}
```
