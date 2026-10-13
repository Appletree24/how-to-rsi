# 滑动窗口

## 3. 无重复字符的最长子串

左右指针滑动窗口（同时从下标0开始，并同时用一个哈希表记录当前窗口中各字符的出现次数）<br>
当新字符导致窗口中有重复字符时，移动左指针**直到窗口中该字符数量为1**，此时更新一次最长长度

```golang
func lengthOfLongestSubstring(s string) int {
	left := 0
	res := 0

	count := make(map[byte]int)
	for right := 0; right < len(s); right++ {
		count[s[right]]++

		for count[s[right]] > 1 {
			count[s[left]]--
			left++
		}

		res = max(res, right-left+1)
	}
	return res
}
```

## 438. 找到字符串中所有字母异位词

滑动窗口 + 哈希表。滑动窗口固定长度（与p同长度），哈希表维护窗口内各字符出现字数<br>
每次窗口大小符合要求时，比较哈希表与p对应的哈希表是否相同，相同则记录left下标位置

**Go 实现。**

```golang
func findAnagrams(s string, p string) []int {
	result := []int{}
	cntS, cntP := [26]int{}, [26]int{}

	for _, ch := range p {
		cntP[ch-'a']++
	}

	left := 0

	for right := 0; right < len(s); right++ {
		cntS[s[right]-'a']++

		if right-left+1 > len(p) {
			cntS[s[left]-'a']--
			left++
		}

		if right-left+1 == len(p) && cntS == cntP {
			result = append(result, left)
		}
	}

	return result
}
```
