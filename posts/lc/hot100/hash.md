# 哈希表

## 49. 字母异位词分组

为字符串数组中的每个字符串分组，最后把每个组输出就行，具体分组规则如下：
计算每个字符串中每个字符的数量（用一个大小为26的整型数组存储），然后放到哈希表中
同样分组的字符串都会属于哈希表的同一个key，于是可以O(1)查找到了，最后整体遍历一遍输出就行

**Go 实现。**

```golang
func groupAnagrams(strs []string) [][]string {
	groups := make(map[[26]int][]string)
	for _, str := range strs {
		curGroup := [26]int{}
		for _, ch := range str {
			curGroup[ch-'a']++
		}
		groups[curGroup] = append(groups[curGroup], str)
	}
	result := make([][]string, 0, len(strs))
	for _, group := range groups {
		result = append(result, group)
	}
	return result
}
```

## 128. 最长连续序列

只关心数组中某个数是否是起点，以及当前数+1对应的数字是否存在，存在代表可以继续变长
于是用哈希表存数组中出现的数字（同时可以去重），再次遍历此哈希表，判断当前数字是否为起点（数字-1是否存在）
若是起点才处理，for循环直到此数字开始的序列断掉，更新一次最大长度即可

**Go 实现。**

```golang
func longestConsecutive(nums []int) int {
	hashSet := make(map[int]bool)
	for _, num := range nums {
		hashSet[num] = true
	}
	res := 0
	for num := range hashSet {
		if hashSet[num-1] {
			continue
		}
		curLen := 1

		for hashSet[num+1] {
			num++
			curLen++
		}

		res = max(res, curLen)
	}

	return res
}
```
