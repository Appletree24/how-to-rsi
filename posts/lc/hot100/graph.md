# 图论

## 200. 岛屿数量

dfs，遇到岛屿格就dfs往上下左右变为水

**Go 实现。**

```golang
func numIslands(grid [][]byte) int {
	ans := 0
	for i := 0; i < len(grid); i++ {
		for j := 0; j < len(grid[0]); j++ {
			if grid[i][j] == '1' {
				dfs(grid, i, j)
				ans++
			}
		}
	}
	return ans
}

func dfs(grid [][]byte, i, j int) {
	m, n := len(grid), len(grid[0])
	if i < 0 || i >= m || j < 0 || j >= n {
		return
	}
	if grid[i][j] == '0' {
		return
	}

	grid[i][j] = '0'

	dfs(grid, i+1, j)
	dfs(grid, i-1, j)
	dfs(grid, i, j+1)
	dfs(grid, i, j-1)
}
```

## 994. 腐烂的橘子

多源BFS，一层BFS是一分钟即可

**Go 实现。**

```golang
func orangesRotting(grid [][]int) int {
	m, n := len(grid), len(grid[0])
	fresh := 0
	rottings := make([][2]int, 0)

	for i := 0; i < m; i++ {
		for j := 0; j < n; j++ {
			if grid[i][j] == 1 {
				fresh++
			} else if grid[i][j] == 2 {
				rottings = append(rottings, [2]int{i, j})
			}
		}
	}

	head := 0
	minutes := 0
	directions := [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}}

	for fresh > 0 && head < len(rottings) {
		curEnd := len(rottings)

		for head < curEnd {
			current := rottings[head]
			head++

			for _, direction := range directions {
				curX, curY := current[0]+direction[0], current[1]+direction[1]
				if curX < 0 || curX >= m || curY < 0 || curY >= n {
					continue
				}

				if grid[curX][curY] == 1 {
					grid[curX][curY] = 2
					fresh--
					rottings = append(rottings, [2]int{curX, curY})
				}
			}
		}
		minutes++
	}
	if fresh > 0 {
		return -1
	}
	return minutes
}
```

## 207. 课程表

**先读懂题。** `[a,b]` 表示学 a 前必须先学 b，因此画箭头 `b→a`。判断能否学完全部课程，不要求输出某一种顺序。`0→1→0` 这种循环依赖谁都开不了头。

**把入度翻译成“欠几门前置课”。** indeg[c] 是课程 c 尚未完成的前置课数量。欠 0 门就可以学，先放进队列。每学完一门，把依赖它的课程各减一个欠债；减到 0 就变成新的可选课。

这叫拓扑排序。为什么能检查环？一个环里的每门课都至少还欠环内的前一门，无法有人先减到 0。相反，无环的剩余有限图一定能找到入度为 0 的点，否则不停沿前置课往回找最终会重复，形成环。

**手推一遍。** 依赖为 `[[1,0],[2,0],[3,1],[3,2]]`：

| 学完哪门 | 尚欠数量 [0,1,2,3] | 新解锁 |
| -------- | ------------------ | ------ |
| 初始     | [0,1,1,2]          | 0      |
| 0        | [0,0,0,2]          | 1、2   |
| 1        | [0,0,0,1]          | 无     |
| 2        | [0,0,0,0]          | 3      |
| 3        | 全部完成           | —      |

3 要等 1、2 都完成才入队，不能只减一次就放进来。最后完成数等于课程总数才返回 true。

**Go 实现。**

```golang
func canFinish(numCourses int, prerequisites [][]int) bool {
    indeg := make([]int, numCourses)
    graph := make([][]int, numCourses)
    for _, p := range prerequisites {
        graph[p[1]] = append(graph[p[1]], p[0]) // 先修课 → 依赖它的课
        indeg[p[0]]++
    }
    q := []int{}
    for i := 0; i < numCourses; i++ {
        if indeg[i] == 0 {
            q = append(q, i)
        }
    }
    done := 0
    for len(q) > 0 {
        c := q[0]
        q = q[1:]
        done++
        for _, next := range graph[c] {
            indeg[next]--
            if indeg[next] == 0 {
                q = append(q, next)
            }
        }
    }
    return done == numCourses
}
```

## 208. 实现 Trie（前缀树）

**先读懂题。** 实现 Insert 插入单词、Search 检查完整单词、StartsWith 检查某个前缀是否存在。插入 `"apple"` 后，Search(`"app"`) 是 false，但 StartsWith(`"app"`) 是 true。

**把字母当作岔路口的路标。** 从根出发，每读一个字符就走对应边。公共前缀走同一条路，分歧处才分叉。每个节点用 26 个孩子指针表示 a 到 z，不存在的路是 nil；根本身不代表任何字符。

```text
插入 apple、app、apt 后：
root
└─ a
   └─ p
      ├─ p（app 词尾）
      │  └─ l
      │     └─ e（apple 词尾）
      └─ t（apt 词尾）
```

图中第二个字母 p 的下一步可以选 p 或 t。括号“词尾”是 end 标记：一条路径存在只说明前缀存在，走到带 end 的节点才说明完整单词存在。

**手推操作。** Insert(`"apple"`) 建五条边并标记 e；Search(`"app"`) 能走到第二个 p，但它还没被标为词尾，所以 false。再 Insert(`"app"`) 不用新建边，只把该 p 的 end 改成 true，之后 Search(`"app"`) 就为 true。

find 只负责按字符走到末节点，断路则返回 nil；Search 额外检查 end，StartsWith 只检查没断路，两种查询因此能共享遍历代码。

**Go 实现。** 本题只含小写英文，所以 `ch-'a'` 恰好映射到 0～25。

```golang
type Trie struct {
    children [26]*Trie
    end      bool
}

func Constructor() Trie {
    return Trie{}
}

func (t *Trie) Insert(word string) {
    node := t
    for _, ch := range word {
        c := ch - 'a'
        if node.children[c] == nil {
            node.children[c] = &Trie{}
        }
        node = node.children[c]
    }
    node.end = true // 必须标记整词走完的位置，不是经过的每个节点
}

func (t *Trie) find(word string) *Trie {
    node := t
    for _, ch := range word {
        c := ch - 'a'
        if node.children[c] == nil {
            return nil
        }
        node = node.children[c]
    }
    return node
}

func (t *Trie) Search(word string) bool {
    n := t.find(word)
    return n != nil && n.end
}

func (t *Trie) StartsWith(prefix string) bool {
    return t.find(prefix) != nil
}
```

**复杂度与边界。** 长度 L 的插入、查询都是 O(L)。总共插入 S 个字符，节点数最多 S+1，每节点固定 26 个指针，空间 O(26S)，通常写 O(S)。重复插入不增加新路径，Search 时不能只判断 find 非 nil。

**记忆钩子。** “沿字母走路，路通算前缀，插旗才算单词。”自测：插入 `"a"` 与 `"ab"`，a 节点既能是词尾，也能继续有孩子。
