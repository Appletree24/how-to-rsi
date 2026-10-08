# 双指针

## 心法总纲

左右指针夹逼成立的前提是：移动一次指针就能**确定性地排除一批不可能的答案**，而不是两边瞎试。所以双指针题通常伴随有序，或伴随"短板决定上限"这类单调关系。

## 11. 盛最多水的容器

面积 = 短板高度 × 宽度。宽度只会越缩越小，想变大只能指望短板变高，所以每次移动**短板**——移动长板的话短板不变、宽度还小了，面积必死。

```golang
func maxArea(height []int) int {
    l, r := 0, len(height)-1
    ans := 0
    for l < r {
        h := height[l]
        if height[r] < h {
            h = height[r]
        }
        area := h * (r - l)
        if area > ans {
            ans = area
        }
        if height[l] < height[r] {
            l++
        } else {
            r--
        }
    }
    return ans
}
```

## 15. 三数之和

排序后固定第一个数 `i`，剩下的目标就是两数之和，左右夹逼。本题真正的考点是**去重**：i 层跳过重复值，命中 0 后指针连续跨过相同数字。

```golang
func threeSum(nums []int) [][]int {
    sort.Ints(nums)
    res := [][]int{}
    n := len(nums)
    for i := 0; i < n-2; i++ {
        if nums[i] > 0 {
            break // 最小的都大于 0，不可能有解
        }
        if i > 0 && nums[i] == nums[i-1] {
            continue
        }
        l, r := i+1, n-1
        for l < r {
            sum := nums[i] + nums[l] + nums[r]
            if sum == 0 {
                res = append(res, []int{nums[i], nums[l], nums[r]})
                for l < r && nums[l] == nums[l+1] {
                    l++
                }
                for l < r && nums[r] == nums[r-1] {
                    r--
                }
                l++
                r--
            } else if sum < 0 {
                l++
            } else {
                r--
            }
        }
    }
    return res
}
```
