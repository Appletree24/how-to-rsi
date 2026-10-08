# 哈希

## 心法总纲

哈希题的本质是把查询/判重从 O(n) 降到 O(1)。难点从来不在用 map，而在 **key 怎么设计**：分组题想清楚"什么东西相同就算一类"，把那个东西规范化成 key（排序、计数串、位运算）即可。

## 49. 字母异位词分组

异位词排序之后长得一模一样，所以把排序结果当 key。邪修不搞 26 位计数串，直接 sort。

```golang
func groupAnagrams(strs []string) [][]string {
    groups := map[string][]string{}
    for _, s := range strs {
        b := []byte(s)
        sort.Slice(b, func(i, j int) bool { return b[i] < b[j] })
        key := string(b)
        groups[key] = append(groups[key], s)
    }
    res := make([][]string, 0, len(groups))
    for _, v := range groups {
        res = append(res, v)
    }
    return res
}
```

坑：`map` 遍历无序，题目也不要求顺序；若要求顺序排序结果即可。

## 128. 最长连续序列

要求 O(n)，排序就输了。全部数字先进集合；只从**序列起点**（`num-1` 不在集合里）开始往后数，其余数字跳过。每个数字最多被数一次，整体 O(n)。

```golang
func longestConsecutive(nums []int) int {
    set := map[int]struct{}{}
    for _, x := range nums {
        set[x] = struct{}{}
    }
    ans := 0
    for x := range set {
        if _, ok := set[x-1]; ok {
            continue // 不是起点，交给起点那次去数
        }
        cur, length := x, 1
        for {
            if _, ok := set[cur+1]; ok {
                cur++
                length++
            } else {
                break
            }
        }
        if length > ans {
            ans = length
        }
    }
    return ans
}
```
