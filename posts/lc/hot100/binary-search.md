# 二分查找

## 心法总纲

能用二分的唯一前提是答案具有**单调性**：mid 一旦判定，半边可以整体丢弃。写二分别背模板套细节，先想清楚这轮找的是"任意命中点"还是"边界"，以及右边界是闭区间还是开区间，全程保持一致。旋转数组的心法：二分之后必有一半是有序的，判断 target 落在哪半边。

## 74. 搜索二维矩阵

矩阵每行首尾相接后整体有序。把它当一维数组二分，下标 mid 对应的真实位置是 `matrix[mid/n][mid%n]`。

```golang
func searchMatrix2(matrix [][]int, target int) bool {
    m, n := len(matrix), len(matrix[0])
    l, r := 0, m*n-1
    for l <= r {
        mid := l + (r-l)/2
        v := matrix[mid/n][mid%n]
        if v == target {
            return true
        }
        if v < target {
            l = mid + 1
        } else {
            r = mid - 1
        }
    }
    return false
}
```

## 34. 在排序数组中查找元素的第一个和最后一个位置

找左边界用开右端写法（`r` 取 n，`nums[mid] >= target` 时 r=mid），命中后从左边界向右扫到连续段尾。找不到目标统一返回 [-1,-1]。

```golang
func searchRange(nums []int, target int) []int {
    lower := func() int {
        l, r := 0, len(nums)
        for l < r {
            mid := (l + r) / 2
            if nums[mid] >= target {
                r = mid
            } else {
                l = mid + 1
            }
        }
        return l
    }
    lo := lower()
    if lo == len(nums) || nums[lo] != target {
        return []int{-1, -1}
    }
    hi := lo
    for hi+1 < len(nums) && nums[hi+1] == target {
        hi++
    }
    return []int{lo, hi}
}
```

## 33. 搜索旋转排序数组

mid 切下去，左右必有一半完全有序。先认出哪半边有序（`nums[l] <= nums[mid]`），再判断 target 在不在这个有序区间里，从而决定往哪边缩。

```golang
func searchRotated(nums []int, target int) int {
    l, r := 0, len(nums)-1
    for l <= r {
        mid := (l + r) / 2
        if nums[mid] == target {
            return mid
        }
        if nums[l] <= nums[mid] { // 左半边有序
            if nums[l] <= target && target < nums[mid] {
                r = mid - 1
            } else {
                l = mid + 1
            }
        } else { // 右半边有序
            if nums[mid] < target && target <= nums[r] {
                l = mid + 1
            } else {
                r = mid - 1
            }
        }
    }
    return -1
}
```

坑：`nums[l] <= nums[mid]` 的等号不能丢，l 和 mid 重合时左半边（单个元素）也算有序。

## 153. 寻找旋转排序数组中的最小值

拿 mid 和**右端点**比：`nums[mid] > nums[r]` 说明拐点在右半边，l=mid+1；否则最小值在左半边且可能就是 mid，r=mid。收敛到 l==r 即为答案。

```golang
func findMin(nums []int) int {
    l, r := 0, len(nums)-1
    for l < r {
        mid := (l + r) / 2
        if nums[mid] > nums[r] {
            l = mid + 1
        } else {
            r = mid
        }
    }
    return nums[l]
}
```
