# 贪心算法

## 55. 跳跃游戏

每次看当前下标最远可以跳到的位置，判断下是否能跳到终点即可；如果当前下标跳不到，提前返回false

**Go 实现。**

```golang
func canJump(nums []int) bool {
	maxReach := 0
	for i := 0; i < len(nums); i++ {
		if i > maxReach {
			return false
		}

		maxReach = max(maxReach, i+nums[i])
		if maxReach >= len(nums)-1 {
			return true
		}
	}
	return true
}
```

**复杂度与易错点。** 时间 O(n)，空间 O(1)。等于 reach 的位置仍可达，所以失败条件是 `i>reach`。单元素 `[0]` 已经站在终点，应返回 true；遇到 0 也不代表失败，之前的跳跃可能跨过它。

**记忆钩子。** “先看够不够得着，再用它伸长边界。”自测：`[2,0,0]` 是 true，`[1,0,1]` 是 false。

## 45. 跳跃游戏 II

**Go 实现。**

```golang
func jump(nums []int) int {
    end, farthest, steps := 0, 0, 0
    for i := 0; i < len(nums)-1; i++ { // 不从终点再起跳
        if i+nums[i] > farthest {
            farthest = i + nums[i]
        }
        if i == end { // 本层看完，统一扩展到下一层
            steps++
            end = farthest
        }
    }
    return steps
}
```

**复杂度与易错点。** 时间 O(n)，空间 O(1)。循环只到 len(nums)-2，否则到了终点还会再算一跳。单元素数组循环不执行，答案为 0。这个版本依赖“保证可达”；如果输入可能不可达，应额外检查边界能否继续扩展，不能直接照搬返回值。

**记忆钩子。** “一层看完才加跳，下一层取最远。”自测：`[2,1]` 只需一次，不能因为最大步长越过终点就判失败。

## 763. 划分字母区间

**先读懂题。** 把字符串切成尽可能多段，要求一种字母只能出现在其中一段，返回各段长度。经典例子 `"ababcbacadefegdehijhklij"` 切成 `"ababcbaca"、"defegde"、"hijhklij"`，长度为 `[9,7,8]`。

**一个字母会“拉住”切刀。** 先记录每个字母最后出现的下标 last。某一段包含字母 a，就必须延伸到 last[a]，否则后面另一段还会出现 a。向右扫描途中又遇到 b、c，也要把它们的最后位置纳入要求。

用更小的 `"abac"` 手推：

| 下标 | 字母 | 该字母最后位置 | 当前段必须到达的 end | 能切吗           |
| ---- | ---- | -------------- | -------------------- | ---------------- |
| 0    | a    | 2              | 2                    | 不能，后面还有 a |
| 1    | b    | 1              | 2                    | 不能，还欠一个 a |
| 2    | a    | 2              | 2                    | 能，切出 aba     |
| 3    | c    | 3              | 3                    | 能，切出 c       |

**为什么一闭合就切最优？** i<end 时切一定会把某个字母分到两段，不合法；i=end 时这段所有字母都已结束，立即切不会约束剩余后缀。再拖延只会合并本来能分开的段，不可能增加段数。

**Go 实现。** 题目限定小写英文字母，用长度 26 的数组记录最后位置。

```golang
func partitionLabels(s string) []int {
    last := [26]int{}
    for i, ch := range s {
        last[ch-'a'] = i
    }
    res := []int{}
    start, end := 0, 0
    for i, ch := range s {
        if last[ch-'a'] > end {
            end = last[ch-'a']
        }
        if i == end { // 本段所有字母的最后一次出现都已覆盖
            res = append(res, end-start+1)
            start = i + 1
        }
    }
    return res
}
```

**复杂度与易错点。** 两遍扫描时间 O(n)，辅助空间 O(26)=O(1)，输出另计。end 要取遇到的 last 的最大值，不能直接被后来较小的 last 覆盖；长度为 end-start+1，因为两个端点都包含。

**记忆钩子。** “字母拉长边界，欠账清完立刻切。”自测：`"eccbbbbdec"` 所有约束连在一起，只能切成长度 10 的一段。
