# 矩阵

## 73. 矩阵置零

**先读懂题。** 原矩阵中的任意一个 0，会让它所在的整行和整列最终都变成 0。只有“原本的 0”有这个能力，后来被清成 0 的格子不能继续向外传播。

直接边扫描边清零会把新增的 0 误当原始 0，最后可能整张表都清空。最容易想到的正确办法是另外用两个数组记录哪些行、列要清零。为了压到常数额外空间，可以借用矩阵自己的首列、首行作为这两个记录数组。

**借记事本也要保护原数据。** `matrix[i][0]=0` 表示第 i 行要清；`matrix[0][j]=0` 表示第 j 列要清。但标记过程会改动首行、首列，因此先用 row0、col0 保存“它们原本是否含 0”，最后再处理它们。

**手推一遍。** 原矩阵与各阶段：

```text
原始             内部 0 给首行首列打标      清内部、最后清首行首列
1 1 1            1 0 1                    1 0 1
1 0 1     →      0 0 1           →        0 0 0
1 1 1            1 1 1                    1 0 1
```

原首行、首列都没有 0，所以 row0、col0 都是 false。标记后首行出现的 0 只是“第 1 列要清”的通知，不能据此把第 0 行全清。

**Go 实现。** 四个阶段的顺序就是正确性的关键。

```golang
func setZeroes(matrix [][]int) {
    m, n := len(matrix), len(matrix[0])
    row0, col0 := false, false // 先记下首行、首列的原始情况
    for j := 0; j < n; j++ {
        if matrix[0][j] == 0 {
            row0 = true
            break
        }
    }
    for i := 0; i < m; i++ {
        if matrix[i][0] == 0 {
            col0 = true
            break
        }
    }
    // 内部区域的原始 0，写入首行、首列作为标记。
    for i := 1; i < m; i++ {
        for j := 1; j < n; j++ {
            if matrix[i][j] == 0 {
                matrix[i][0] = 0
                matrix[0][j] = 0
            }
        }
    }
    for i := 1; i < m; i++ {
        for j := 1; j < n; j++ {
            if matrix[i][0] == 0 || matrix[0][j] == 0 {
                matrix[i][j] = 0
            }
        }
    }
    if row0 { // 标记全部用完，才允许清掉记事本自身
        for j := 0; j < n; j++ {
            matrix[0][j] = 0
        }
    }
    if col0 {
        for i := 0; i < m; i++ {
            matrix[i][0] = 0
        }
    }
}
```

**复杂度与边界。** 时间 O(mn)，额外空间 O(1)。题目保证非空矩阵。单行、单列时内部循环自然不执行，两个布尔标记仍能正确处理。

**记忆钩子。** “先记原样，再贴通知，清完内部，最后擦通知栏。”自测：为什么不能先清首行？首行中原本为 1 的列标记也会被变成 0，导致无关列被误清。

## 54. 螺旋矩阵

**先读懂题。** 从左上角开始，向右、向下、向左、向上绕圈，把每个元素访问一次。例如 3×3 的 1 到 9，输出 `[1,2,3,6,9,8,7,4,5]`。

把矩阵想成一层层剥掉的洋葱。top、bottom、left、right 围成“还没访问过的矩形”。走完上边就 top++，走完右边就 right--，依次收缩。收缩必须立刻发生，否则角落会被下一条边重复访问。

**手推一遍。**

| 走哪条边     | 读到的值 | 剩余边界变化       |
| ------------ | -------- | ------------------ |
| 上：从左到右 | 1、2、3  | top 从 0 到 1      |
| 右：从上到下 | 6、9     | right 从 2 到 1    |
| 下：从右到左 | 8、7     | bottom 从 2 到 1   |
| 左：从下到上 | 4        | left 从 0 到 1     |
| 下一圈的上边 | 5        | top 变 2，矩形耗尽 |

**只剩一行怎么办？** 走完上边后 top 可能已经超过 bottom，此时不能再走下边，否则同一行重复输出。只剩一列的情况同理，所以后两条边有额外检查。

**Go 实现。**

```golang
func spiralOrder(matrix [][]int) []int {
    m, n := len(matrix), len(matrix[0])
    top, bottom, left, right := 0, m-1, 0, n-1
    res := make([]int, 0, m*n)
    for top <= bottom && left <= right {
        for j := left; j <= right; j++ {
            res = append(res, matrix[top][j])
        }
        top++
        for i := top; i <= bottom; i++ {
            res = append(res, matrix[i][right])
        }
        right--
        if top <= bottom { // 仍有未走过的底行，才向左走
            for j := right; j >= left; j-- {
                res = append(res, matrix[bottom][j])
            }
            bottom--
        }
        if left <= right { // 仍有未走过的左列，才向上走
            for i := bottom; i >= top; i-- {
                res = append(res, matrix[i][left])
            }
            left++
        }
    }
    return res
}
```

**复杂度与边界。** 时间 O(mn)，不计答案额外空间 O(1)。只有一行 `[1,2,3]` 时第一条边就读完全部；只有一列时上边读第一个、右边读剩余，不能再回头重复读。

**记忆钩子。** “走一边，撕一边；回头前，看还有没有边。”自测：2×2 矩阵 `[1,2;3,4]` 的顺序是 `1,2,4,3`。

## 48. 旋转图像

先转置，后反转每一行即可

**Go 实现。**

```golang
func rotate(matrix [][]int) {
	for i := 0; i < len(matrix); i++ {
		for j := i + 1; j < len(matrix[0]); j++ {
			matrix[i][j], matrix[j][i] = matrix[j][i], matrix[i][j]
		}
	}

	for i := 0; i < len(matrix); i++ {
		left := 0
		right := len(matrix) - 1

		for left < right {
			matrix[i][left], matrix[i][right] = matrix[i][right], matrix[i][left]
			left++
			right--
		}
	}
}
```

## 240. 搜索二维矩阵 II

从右上角开始搜，比目标值大，就往左一列，比目标值小，就往下一行

**Go 实现。**

```golang
func searchMatrix(matrix [][]int, target int) bool {
	m, n := len(matrix), len(matrix[0])

	x, y := 0, n-1

	for x >= 0 && x < m && y >= 0 && y < n {
		if matrix[x][y] == target {
			return true
		} else if matrix[x][y] > target {
			y--
		} else {
			x++
		}
	}
	return false
}
```
