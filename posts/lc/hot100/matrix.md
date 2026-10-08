# 矩阵

## 心法总纲

矩阵题两类：**按层/按边遍历**（螺旋），和**用矩阵自身当标记空间**（置零、旋转）。后者的心法是"第一行第一列就是免费的记事本"，先用后清，顺序别搞反。

## 73. 矩阵置零

用首行、首列记录该行/列是否该清零；但首行首列自己有没有 0 会被覆盖，所以先拿两个布尔量记下来。顺序：记布尔量 → 内部格子打标记 → 内部清零 → 最后处理首行首列。

```golang
func setZeroes(matrix [][]int) {
    m, n := len(matrix), len(matrix[0])
    row0, col0 := false, false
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
    if row0 {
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

## 54. 螺旋矩阵

四条边各走一遍，走完一边边界收缩。两个 `if` 守卫不能省：上下或左右边界交叉后，底行和左列的扫尾遍历会重复打印。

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
        if top <= bottom {
            for j := right; j >= left; j-- {
                res = append(res, matrix[bottom][j])
            }
            bottom--
        }
        if left <= right {
            for i := bottom; i >= top; i-- {
                res = append(res, matrix[i][left])
            }
            left++
        }
    }
    return res
}
```

## 48. 旋转图像

顺时针旋转 90 度 = 先沿主对角线**转置**（行变列），再把每行左右**翻转**。原地完成。

```golang
func rotateImage(matrix [][]int) {
    n := len(matrix)
    for i := 0; i < n; i++ {
        for j := i + 1; j < n; j++ {
            matrix[i][j], matrix[j][i] = matrix[j][i], matrix[i][j]
        }
    }
    for i := 0; i < n; i++ {
        for l, r := 0, n-1; l < r; l, r = l+1, r-1 {
            matrix[i][l], matrix[i][r] = matrix[i][r], matrix[i][l]
        }
    }
}
```

## 240. 搜索二维矩阵 II

行、列分别递增。从**右上角**出发：当前值比 target 大就往左（整列都更大），比 target 小就往下（整行都更小）。每走一步排除一行或一列，O(m+n)。

```golang
func searchMatrix(matrix [][]int, target int) bool {
    i, j := 0, len(matrix[0])-1
    for i < len(matrix) && j >= 0 {
        if matrix[i][j] == target {
            return true
        }
        if matrix[i][j] > target {
            j--
        } else {
            i++
        }
    }
    return false
}
```
