# 图论

## 心法总纲

Hot100 图论就四个模型，背下来即可：网格 DFS **淹岛**（连通分量计数）、多源 BFS **扩散**（层数即时间）、Kahn **拓扑排序**（入度清零）、Trie **前缀树**（路径即字符）。

## 200. 岛屿数量

遇到一块陆地就计数加一，然后 DFS 把与它相连的陆地全部"淹"成水。之后再扫到的陆地必然属于新的岛。

```golang
func numIslands(grid [][]byte) int {
    m, n := len(grid), len(grid[0])
    var dfs func(i, j int)
    dfs = func(i, j int) {
        if i < 0 || i >= m || j < 0 || j >= n || grid[i][j] != '1' {
            return
        }
        grid[i][j] = '0'
        dfs(i+1, j)
        dfs(i-1, j)
        dfs(i, j+1)
        dfs(i, j-1)
    }
    count := 0
    for i := 0; i < m; i++ {
        for j := 0; j < n; j++ {
            if grid[i][j] == '1' {
                count++
                dfs(i, j)
            }
        }
    }
    return count
}
```

## 994. 腐烂的橘子

所有烂橘子**同时**入队做多源 BFS，每扩散一层时间加一。BFS 走完若还有新鲜橘子，说明它谁也碰不到，返回 -1。

```golang
func orangesRotting(grid [][]int) int {
    m, n := len(grid), len(grid[0])
    q := [][2]int{}
    fresh := 0
    for i := 0; i < m; i++ {
        for j := 0; j < n; j++ {
            if grid[i][j] == 2 {
                q = append(q, [2]int{i, j})
            }
            if grid[i][j] == 1 {
                fresh++
            }
        }
    }
    minutes := 0
    dirs := [][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}}
    for fresh > 0 && len(q) > 0 {
        minutes++
        sz := len(q)
        for k := 0; k < sz; k++ {
            cell := q[0]
            q = q[1:]
            for _, d := range dirs {
                x, y := cell[0]+d[0], cell[1]+d[1]
                if x >= 0 && x < m && y >= 0 && y < n && grid[x][y] == 1 {
                    grid[x][y] = 2
                    fresh--
                    q = append(q, [2]int{x, y})
                }
            }
        }
    }
    if fresh > 0 {
        return -1
    }
    return minutes
}
```

坑：没有新鲜橘子时答案是 0 而不是 -1，循环外的返回天然处理了这种情况。

## 207. 课程表

依赖关系构成有向图，能修完等价于图无环。Kahn 拓扑排序：统计每门课入度，入度为 0 的先进队，出队一门就把它后继的入度减一，归零再进队。最后出队课程数等于总数则可行。

```golang
func canFinish(numCourses int, prerequisites [][]int) bool {
    indeg := make([]int, numCourses)
    graph := make([][]int, numCourses)
    for _, p := range prerequisites {
        graph[p[1]] = append(graph[p[1]], p[0])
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

每条边对应一个字符，节点有 26 个孩子和一个"单词结尾"标记。插入顺着字符往下建，查询和前缀匹配共用一个 find 方法，区别只在最后看没看 end 标记。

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
    node.end = true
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
