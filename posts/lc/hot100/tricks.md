# 技巧

## 心法总纲

"技巧"类题目不给额外数据结构，逼你把**输入数组本身**当作别的东西用：当计数尺（原地哈希）、当双向链表的指针域（Floyd 判圈）。识别出题目对数值范围的暗示（数都在 [1,n]），就能把值映射到下标。

## 75. 颜色分类

荷兰国旗三路划分，一遍排完：p0 左侧全是 0，p2 右侧全是 2，中间剩 1。扫描指针 i 遇 0 和前面换、遇 2 和后面换。换 2 之后 i 不动（换来的值还没检查），换 0 之后 i 前进。

```golang
func sortColors(nums []int) {
    p0, i, p2 := 0, 0, len(nums)-1
    for i <= p2 {
        switch nums[i] {
        case 0:
            nums[p0], nums[i] = nums[i], nums[p0]
            p0++
            i++
        case 2:
            nums[p2], nums[i] = nums[i], nums[p2]
            p2--
        default:
            i++
        }
    }
}
```

## 31. 下一个排列

三步走：从右往左找第一个下降位置 i（i 右侧全是降序）；从右找第一个大于 nums[i] 的位置 j 交换（让增幅最小）；把 i 右侧的降序后缀反转成升序。i 找不到说明整体降序，已是最大排列，直接整体反转回到最小。

```golang
func nextPermutation(nums []int) {
    i := len(nums) - 2
    for i >= 0 && nums[i] >= nums[i+1] {
        i--
    }
    if i >= 0 {
        j := len(nums) - 1
        for nums[j] <= nums[i] {
            j--
        }
        nums[i], nums[j] = nums[j], nums[i]
    }
    for l, r := i+1, len(nums)-1; l < r; l, r = l+1, r-1 {
        nums[l], nums[r] = nums[r], nums[l]
    }
}
```

## 287. 寻找重复数

数都在 [1,n]、数组长度 n+1。把每个下标看成节点、值看成指向下标的指针，重复的数就是有两个节点指向它——即链表环的入口。Floyd 判圈直接搬：慢走一步快走两步，相遇后一个回起点同速走，再遇即答案。不改数组、O(1) 空间。

```golang
func findDuplicate(nums []int) int {
    slow, fast := nums[0], nums[nums[0]]
    for slow != fast {
        slow = nums[slow]
        fast = nums[nums[fast]]
    }
    fast = 0
    for slow != fast {
        slow = nums[slow]
        fast = nums[fast]
    }
    return slow
}
```
