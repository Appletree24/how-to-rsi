# 矩阵

## 73. 矩阵置零

首先遍历整个矩阵，记录下都哪些行和列需要变为0，然后再遍历一次，原地修改为0即可

**Go 实现。**

```golang
func setZeroes(matrix [][]int) {
	m, n := len(matrix), len(matrix[0])
	row := make(map[int]bool)
	col := make(map[int]bool)

	for i := 0; i < m; i++ {
		for j := 0; j < n; j++ {
			if matrix[i][j] == 0 {
				row[i] = true
				col[j] = true
			}
		}
	}

	for i := 0; i < m; i++ {
		for j := 0; j < n; j++ {
			if row[i] || col[j] {
				matrix[i][j] = 0
			}
		}
	}
}
```

## 54. 螺旋矩阵

模拟，依次为最上面一行，最右边一列，最下边一行，最左边一列，四步每走完一步就立刻收缩边界<br>
同时上和右走完后，可能导致无需继续，所以下和左遍历时，需提前检查是否仍需继续螺旋<br>
其实就是围出一个矩阵，大循环就是判断是否矩阵成立（top <= bottom && left <= right）

**Go 实现。**

```golang
func spiralOrder(matrix [][]int) []int {
	m, n := len(matrix), len(matrix[0])

	top, bottom := 0, m-1
	left, right := 0, n-1

	ans := make([]int,0)

	for top <= bottom && left <= right {
		for i := left; i <= right; i++ {
			ans = append(ans, matrix[top][i])
		}
		top++

		for i := top; i <= bottom; i++ {
			ans = append(ans, matrix[i][right])
		}
		right--

		if top <= bottom {
			for i := right; i >= left; i-- {
				ans = append(ans, matrix[bottom][i])
			}
			bottom--
		}

		if left <= right {
			for i := bottom; i >= top; i-- {
				ans = append(ans, matrix[i][left])
			}
			left++
		}
	}
	return ans
}
```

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
