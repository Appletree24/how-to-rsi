# 图论

## 心法总纲

图由“点”和“连接关系”组成，不一定要画成圆圈与箭头：网格每格是点，相邻格能走过去就是边；课程之间的先修关系是有方向的边。DFS 是顺一条路走深再回头，BFS 是把当前距离相同的点处理完再走下一层。前缀树则把共同开头的单词共享在同一条路径上。

## 200. 岛屿数量

**先读懂题。** `'1'` 是陆地，`'0'` 是水，上下左右连通的陆地算同一座岛，斜对角接触不算。返回岛数，不是陆地格子数。

**把数岛变成涂色。** 扫描所有格子，遇到一块没处理的陆地，就发现了一座新岛，计数加一。接着 DFS 从这里向四周探索，把整座岛全部改成水。下一次扫描还能见到的陆地，就必定属于另一座岛。

DFS 的职责是“处理与当前格连通的整片陆地”，所以递归遇到越界或水就停。进入陆地后要先改为水再递归邻居，否则 A 走到 B，B 又走回 A，会无限互相访问。

**手推一遍。**

```text
1 1 0 0
1 0 0 1
0 0 1 1
```

扫描到 `(0,0)`，计数变 1，一次 DFS 淹掉 `(0,0)、(0,1)、(1,0)`。继续到 `(1,3)`，计数变 2，淹掉它与 `(2,3)、(2,2)`。最终所有 1 都被处理，答案为 2。

计数只放在外层发现新岛时，不能每次进入 DFS 都加一，那样会数成陆地面积。

**Go 实现。** 输入为 byte 网格，比较的是字符 `'1'`，不是整数 `1`。

```golang
func numIslands(grid [][]byte) int {
    m, n := len(grid), len(grid[0])
    var dfs func(i, j int)
    dfs = func(i, j int) {
        if i < 0 || i >= m || j < 0 || j >= n || grid[i][j] != '1' {
            return
        }
        grid[i][j] = '0' // 先标记，邻居回头时才不会再次访问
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

**复杂度与边界。** 时间 O(mn)，递归栈最坏 O(mn)，不是 O(1)。一条蛇形陆地可能让调用很深。代码会修改原网格；若必须保留输入，可另建 visited。全水返回 0，斜对角两个 1 算两座岛。

**记忆钩子。** “发现一座就记一座，整座染完再找下一座。”自测：为什么不用回溯恢复成 1？我们要永久标记已数过的岛，恢复会重复计数。

## 994. 腐烂的橘子

**先读懂题。** 0 是空格，1 是新鲜，2 是腐烂。每分钟所有腐烂橘子同时使上下左右的新鲜橘子腐烂。求全部腐烂的最短时间，永远碰不到的鲜橘子存在则返回 -1。

**时间必须一层一层推进。** 一分钟能走一条网格边，BFS 层数正好就是时间。所有初始腐烂橘子都在第 0 分钟开始传播，因此要一起入队，叫“多源 BFS”。不能先让一颗传播完，再开始另一颗。

每轮先固定队列长度 sz，只处理当前这一批。它们感染的新橘子进队尾，等下一分钟才向外传播。感染时立刻把 1 改成 2，避免同一分钟被两个邻居重复入队、重复减鲜果数量。

**手推一遍。** 输入 `[[2,1,1],[1,1,0],[0,1,1]]`：

| 分钟 | 本分钟新腐烂坐标 | 剩余新鲜数 |
| --- | --- | --- |
| 0 | 初始 (0,0) | 6 |
| 1 | (0,1)、(1,0) | 4 |
| 2 | (0,2)、(1,1) | 2 |
| 3 | (2,1) | 1 |
| 4 | (2,2) | 0 |

最后一颗刚被感染时就完成了，不必再给它一轮传播时间。

**Go 实现。**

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
        sz := len(q) // 本分钟只处理当前这一层
        for k := 0; k < sz; k++ {
            cell := q[0]
            q = q[1:]
            for _, d := range dirs {
                x, y := cell[0]+d[0], cell[1]+d[1]
                if x >= 0 && x < m && y >= 0 && y < n && grid[x][y] == 1 {
                    grid[x][y] = 2 // 入队时标记，防止重复感染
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

**复杂度与边界。** 时间 O(mn)，队列空间 O(mn)。一开始没有新鲜橘子返回 0；全是新鲜且没有腐烂源返回 -1；如 `[2,0,1]`，空格阻断传播，也返回 -1。

**记忆钩子。** “所有源头同时点火，一层恰好一分钟。”自测：同一轮新感染的橘子能立刻再感染别人吗？不能，否则一分钟会被算成走了多步。

## 207. 课程表

**先读懂题。** `[a,b]` 表示学 a 前必须先学 b，因此画箭头 `b→a`。判断能否学完全部课程，不要求输出某一种顺序。`0→1→0` 这种循环依赖谁都开不了头。

**把入度翻译成“欠几门前置课”。** indeg[c] 是课程 c 尚未完成的前置课数量。欠 0 门就可以学，先放进队列。每学完一门，把依赖它的课程各减一个欠债；减到 0 就变成新的可选课。

这叫拓扑排序。为什么能检查环？一个环里的每门课都至少还欠环内的前一门，无法有人先减到 0。相反，无环的剩余有限图一定能找到入度为 0 的点，否则不停沿前置课往回找最终会重复，形成环。

**手推一遍。** 依赖为 `[[1,0],[2,0],[3,1],[3,2]]`：

| 学完哪门 | 尚欠数量 [0,1,2,3] | 新解锁 |
| --- | --- | --- |
| 初始 | [0,1,1,2] | 0 |
| 0 | [0,0,0,2] | 1、2 |
| 1 | [0,0,0,1] | 无 |
| 2 | [0,0,0,0] | 3 |
| 3 | 全部完成 | — |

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

**复杂度与边界。** n 门课、e 条依赖，时间和空间都是 O(n+e)。没有依赖的孤立课程也要纳入初始队列。`[[0,1],[1,0]]` 时队列一开始就空，完成数 0，小于总数，返回 false。

**记忆钩子。** “不欠课的先学，学一门就替后课消一笔债。”自测：环外课程都能学完，但环里还剩两门，仍应返回 false。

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
