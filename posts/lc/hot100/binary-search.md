# 二分查找

## 74. 搜索二维矩阵

主要就是一维数组转成二维后，下标i对应(i/column_size,i%column_size)

**Go 实现。**

```golang
func searchMatrix(matrix [][]int, target int) bool {
    rowSize := len(matrix)
    columnSize := len(matrix[0])

    if rowSize == 0 || columnSize == 0{
        return false
    }

    left := 0
    right := rowSize * columnSize - 1

    for left <= right {
        mid := left + (right-left)/2
        if matrix[mid/columnSize][mid%columnSize] == target{
            return true
        }else if target > matrix[mid/columnSize][mid%columnSize]{
            left = mid + 1
        }else{
            right = mid - 1
        }
    }

    return false
}
```

## 34. 在排序数组中查找元素的第一个和最后一个位置

```golang

```

## 33. 搜索旋转排序数组

**先读懂题。** 严格递增数组被从某处旋转，例如 `[0,1,2,4,5,6,7]` 变成 `[4,5,6,7,0,1,2]`。数字互不相同，要求 O(log n) 返回目标下标，找不到返回 -1。

**整体乱了，但断点最多只有一个。** 中点把当前区间分成两半，至少一半没有跨过断点，因此是有序的。先找出这半边，再问 target 是否落在它的首尾值之间：

| 判断              | 哪边有序 | target 在该边的条件      | 满足时  |
| ----------------- | -------- | ------------------------ | ------- |
| nums[l]≤nums[mid] | 左边     | nums[l]≤target<nums[mid] | r=mid-1 |
| 否则              | 右边     | nums[mid]<target≤nums[r] | l=mid+1 |

mid 已提前检查是否命中，所以两处靠近 mid 的比较都严格不含 mid。若目标不在有序的半边，它只能在另一半，整块丢弃就有依据。

**手推找 0。** `[4,5,6,7,0,1,2]` 的 mid=3 是 7，左侧 `[4,5,6,7]` 有序，但 0 不在其中，留下 `[4,6]`；mid=5 是 1，左侧 `[0,1]` 有序且包含目标，留下 `[4,4]`，下一轮命中。我们没有先恢复原数组，也没有线性找旋转点。

**Go 实现。**

```golang
func search(nums []int, target int) int {
    l, r := 0, len(nums)-1
    for l <= r {
        mid := l + (r-l)/2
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

**复杂度与易错点。** 时间 O(log n)，空间 O(1)。`nums[l] <= nums[mid]` 的等号不能丢：l 和 mid 重合时左半边只有一个元素，也有序。若允许重复值，首尾相等可能遮住断点，就不是本题这套直接判定了。

**记忆钩子。** “先找有序半边，再看目标是否落在里面。”自测：`[3,1]` 找 1，第一轮 l=mid=0，应正确舍弃左边。

## 153. 寻找旋转排序数组中的最小值

二分

**Go 实现。**

```golang
func findMin(nums []int) int {
	left, right := 0, len(nums)-1

	for left < right {
		mid := left + (right-left)/2
		if nums[mid] > nums[right] {
			left = mid + 1
		} else {
			right = mid
		}
	}
	return nums[left]
}
```
