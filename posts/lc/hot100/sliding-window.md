# 滑动窗口

## 心法总纲

窗口右指针不断扩张，条件被破坏时左指针收缩；关键是维护一份**窗口内状态**（计数、位置映射），让每次进出都能增量更新，而不是每次重算窗口。

## 3. 无重复字符的最长子串

map 记录每个字符**最后出现的位置**。右指针扫到的字符若在窗口内出现过，左边界直接跳到上次位置 +1（跳比 while 收缩更邪修，且等价）。

```golang
func lengthOfLongestSubstring(s string) int {
    last := map[byte]int{}
    left, ans := 0, 0
    for right := 0; right < len(s); right++ {
        if p, ok := last[s[right]]; ok && p >= left {
            left = p + 1
        }
        last[s[right]] = right
        if right-left+1 > ans {
            ans = right - left + 1
        }
    }
    return ans
}
```

坑：必须判断 `p >= left`。map 里可能留着窗口外的旧位置，不判会把左边界拉回去。

## 438. 找到字符串中所有字母异位词

定长窗口（长度等于 p），维护两个 26 位计数数组：右指针进一个、左边界出一个，两数组相等就是异位词。Go 里数组可以直接用 `==` 比较，省掉逐项对比。

```golang
func findAnagrams(s string, p string) []int {
    res := []int{}
    m, n := len(p), len(s)
    if m > n {
        return res
    }
    var cntS, cntP [26]int
    for i := 0; i < m; i++ {
        cntS[s[i]-'a']++
        cntP[p[i]-'a']++
    }
    if cntS == cntP {
        res = append(res, 0)
    }
    for r := m; r < n; r++ {
        cntS[s[r]-'a']++
        cntS[s[r-m]-'a']--
        if cntS == cntP {
            res = append(res, r-m+1)
        }
    }
    return res
}
```
