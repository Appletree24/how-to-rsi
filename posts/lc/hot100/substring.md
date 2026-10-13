# 前缀和

定义为prefixCount[i]表示前i个数的和(prefixCount[0]=0)，于是[left,right+1]区间的和可表示为prefixCount[right+1]-prefixCount[left]<br>
所以为prefixCount[right+1] - prefixCount[left] = k，移项得prefixCount[left] = prefixCount[right+1] - k<br>
所以即遍历到某位置时，当前前缀和 - k在哈希表中出现多少次，就有多少个和为k的子数组

**Go 实现。**

```golang
func subarraySum(nums []int, k int) int {
    // 哈希表存前缀和为x的个数有几个
    prefixCount := map[int]int{0:1}
    res := 0
    cur:=0
    for _,num := range nums{
        cur+=num
        res+=prefixCount[cur-k] // 先用当前前缀和计算结果，最后再修改前缀和数组，算当前的数
        prefixCount[cur]++
    }
    return res
}
```
