# 贪心算法

## 心法总纲

贪心题的代码通常短到可疑，难点在证明"局部最优能推出全局最优"。写法上的共性：维护一个随遍历不断扩张的**边界量**（最远能到、当前段必须结束的位置），走到边界触发一次决策。

## 55. 跳跃游戏

维护从已走过的位置出发最远能到 reach。每个位置 i 若已超出 reach 就是死路；否则用 i+nums[i] 扩张 reach。能遍历完即能到终点。

```golang
func canJump(nums []int) bool {
    reach := 0
    for i, x := range nums {
        if i > reach {
            return false
        }
        if i+x > reach {
            reach = i + x
        }
    }
    return true
}
```

## 45. 跳跃游戏 II

把起跳点想象成分层 BFS：end 是当前这一跳能覆盖的边界，farthest 是下一跳能覆盖的边界。i 走到 end 时必须再跳一次，steps 加一、end 升级。最后一个位置不用跳。

```golang
func jump(nums []int) int {
    end, farthest, steps := 0, 0, 0
    for i := 0; i < len(nums)-1; i++ {
        if i+nums[i] > farthest {
            farthest = i + nums[i]
        }
        if i == end {
            steps++
            end = farthest
        }
    }
    return steps
}
```

坑：循环只到 `len(nums)-2`，到了终点再触发计数会多算一跳。

## 763. 划分字母区间

先记下每个字母最后出现的位置。遍历中当前段的右端点要不断扩张为段内字母最后位置的最大值；i 走到右端点时这一段闭合，切段并记录长度。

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
        if i == end {
            res = append(res, end-start+1)
            start = i + 1
        }
    }
    return res
}
```
