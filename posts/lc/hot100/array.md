# 普通数组

## 53. 最大子数组和
可以用DP解决，定义dp[i]为到下标i时最大子数组的和，于是状态转移方程为dp[i] = max(nums[i],dp[i-1]+nums[i])<br>
最后返回整个dpTable最大值即可（可能中间某个下标结尾是最大和）


**Go 实现。**

```golang
func maxSubArray(nums []int) int {
    dpTable := make(map[int]int)
    res := nums[0]
    dpTable[0] = nums[0]

    for i:=1;i<len(nums);i++{
        dpTable[i] = max(dpTable[i-1]+nums[i],nums[i])
        res = max(res,dpTable[i])
    }
    return res
}
```


## 56. 合并区间

将数组中所有区间按左端点升序排序，然后遍历判断当前区间与下一个区间的终点与起点大小<br>
若当前区间终点<=下一个区间起点，则两区间可以合并，左端点为当前区间起点（已排序），右端点取两区间右端点最大值<br>
最后返回结果数组即可

**Go 实现。** 

```golang
func merge(intervals [][]int) [][]int {
	res := make([][]int, 0, len(intervals))
	sort.Slice(intervals, func(i, j int) bool {
		return intervals[i][0] < intervals[j][0]
	})

	for _, interval := range intervals {
		if len(res) == 0 {
			res = append(res, interval)
		}
		start, end := interval[0], res[len(res)-1][1]

		if end >= start {
			res[len(res)-1] = []int{res[len(res)-1][0], max(interval[1], end)}
		} else {
			res = append(res, interval)
		}
	}
	return res
}
```

## 189. 轮转数组

长度为n的数组轮转n次会复原，所以首先令k对长度取余，算出真实轮转位置数<br>
三次轮转即可（首先整体翻转一次，再从起点到k-1翻转一次，最后从k到结尾翻转一次即可）
**Go 实现。**

```golang
func rotate(nums []int, k int) {
	k %= len(nums)

	if k == 0 {
		return
	}

	reverse(nums, 0, len(nums)-1)
	reverse(nums, 0, k-1)
	reverse(nums, k, len(nums)-1)
}

func reverse(nums []int, left, right int) {
	for left < right {
		nums[left], nums[right] = nums[right], nums[left]
		left++
		right--
	}
}
```

## 238. 除自身以外数组的乘积

用两遍乘法，一次循环从左往右乘，一次从右往左；首次计算时，每个下标对应结果都为1

**Go 实现。**

```golang
func productExceptSelf(nums []int) []int {
    res := make([]int,len(nums))

    left := 1
    for i:=0;i<len(nums);i++{
        res[i] = left
        left *= nums[i]
    }

    right := 1
    for i:=len(nums)-1;i>=0;i--{
        res[i] *= right
        right *= nums[i]
    }

    return res
}
```
