# 二叉树

## 心法总纲

二叉树的每个节点最多有两个孩子。`TreeNode` 由题目提供，含 `Val int`、`Left/Right *TreeNode`，nil 表示这边没有节点。

前序是“根、左、右”，中序是“左、根、右”，后序是“左、右、根”，层序则是一层一层看。DFS（深度优先）先走深再回来，通常用递归或栈；BFS（广度优先）先处理同一层，通常用队列。递归不是同时发生的魔法：每次调用都有自己的参数与局部变量，子调用结束后，才继续执行下一行。

## 102. 二叉树的层序遍历

**先读懂题。** 输出每层从左到右的节点值，每层单独一个数组：

```text
    3
   / \
  9  20       输出 [[3],[9,20],[15,7]]
     / \
    15  7
```

**让队列替你排访问顺序。** 队列是先进先出：先发现的孩子先处理。根先入队，弹出节点时把左孩子、右孩子按顺序放到队尾。这样父层一定先于子层，左边一定先于右边。

但只用队列还不知道在哪里分层。每轮开始记录 `n=len(q)`，此时队列里正好是当前层的 n 个节点，只弹这 n 个。期间新加的孩子属于下一层，留给下一轮。

| 层开始的队列 | 本轮固定处理数 | 产出的 level | 本轮结束队列 |
| --- | --- | --- | --- |
| [3] | 1 | [3] | [9,20] |
| [9,20] | 2 | [9,20] | [15,7] |
| [15,7] | 2 | [15,7] | [] |

**Go 实现。**

```golang
func levelOrder(root *TreeNode) [][]int {
    res := [][]int{}
    if root == nil {
        return res
    }
    q := []*TreeNode{root}
    for len(q) > 0 {
        level := []int{}
        n := len(q) // 冻结本层人数，后面入队的孩子本轮不处理
        for i := 0; i < n; i++ {
            node := q[0]
            q = q[1:]
            level = append(level, node.Val)
            if node.Left != nil {
                q = append(q, node.Left)
            }
            if node.Right != nil {
                q = append(q, node.Right)
            }
        }
        res = append(res, level)
    }
    return res
}
```

**复杂度与边界。** 时间 O(n)，队列空间 O(w)，w 是最大层宽，最坏 O(n)；输出另占 O(n)。root=nil 时不入队，直接返回空结果。不能把内循环写成不断检查变化中的 `len(q)`，否则会把不同层混在一起。

**记忆钩子。** “先点本层人数，再依次出队，孩子留到下一轮。”自测：一条只有右孩子的链，输出应是每层一个元素。

## 98. 验证二叉搜索树

**先读懂题。** 二叉搜索树（BST）要求每个节点左子树的**所有**值都比它小，右子树的所有值都比它大，且两边也各自满足这个规则。不能只检查直接孩子。

例如根为 5，右孩子为 6，6 的左孩子为 3：3 虽然小于父亲 6，却处在 5 的右子树里，必须大于 5，所以整棵树不合法。

**把祖先的要求装进一个范围。** 函数 `check(node,lo,hi)` 的约定是：这棵子树所有节点都必须落在开区间 `(lo,hi)`。当前值 v 合法后，左子树只能在 `(lo,v)`，右子树只能在 `(v,hi)`。新范围继承旧边界，祖先要求就不会丢。

**手推刚才的反例。**

| 节点 | 允许范围 | 判断 |
| --- | --- | --- |
| 5 | (-∞,+∞) | 合法 |
| 右孩子 6 | (5,+∞) | 合法 |
| 6 的左孩子 3 | (5,6) | 3≤5，不合法 |

空子树没有任何违规节点，返回 true。只有当前节点和左右两棵子树都合法，整体才合法。

**Go 实现。** 需要 `import "math"`。题目节点值在 int32 范围内，使用 int64 极值作外边界不会排除合法端点。

```golang
func isValidBST(root *TreeNode) bool {
    var check func(node *TreeNode, lo, hi int64) bool
    check = func(node *TreeNode, lo, hi int64) bool {
        if node == nil {
            return true
        }
        v := int64(node.Val)
        if v <= lo || v >= hi {
            return false
        }
        return check(node.Left, lo, v) && check(node.Right, v, hi) // 继承祖先边界
    }
    return check(root, math.MinInt64, math.MaxInt64)
}
```

**复杂度与边界。** 时间 O(n)，递归栈 O(h)，h 是树高，链状树最坏 O(n)。重复值不允许，例如根 2、左孩子 2，应返回 false，边界必须是严格不等式。

**记忆钩子。** “父母给新边界，祖先旧规矩还有效。”自测：根 10 的右子树里出现 8，即使它与直接父亲关系正常，也一定非法。

## 230. 二叉搜索树中第 K 小的元素

**先读懂题。** 已知输入是合法 BST，返回第 k 小的节点值，k 从 1 开始。BST 的中序遍历会按严格升序输出：左边更小的先出，再出自己，最后出更大的右边。

**栈保存“回来还要处理的人”。** 为了先看最小值，一路沿 Left 走，把沿途节点压栈；到 nil 才弹栈访问。弹出的节点左边已经访问完，它就是下一个较小值。处理完它，再对它的右子树重复这一过程。

```text
      3
     / \
    1   4
     \
      2
```

找 k=3：先压入 `[3,1]`（右侧为栈顶）；弹 1，k 变 2；进入 1 的右子树，压 2、弹 2，k 变 1；再弹仍在栈里的 3，k 变 0，答案为 3。

注意“压栈”只是登记待处理，不算已经访问；只有左边处理完后“弹栈”才计数，否则会变成前序。

**Go 实现。**

```golang
func kthSmallest(root *TreeNode, k int) int {
    stack := []*TreeNode{}
    cur := root
    for cur != nil || len(stack) > 0 {
        for cur != nil {
            stack = append(stack, cur)
            cur = cur.Left
        }
        cur = stack[len(stack)-1]
        stack = stack[:len(stack)-1]
        k-- // 真正访问发生在弹栈时，此刻才算第几个
        if k == 0 {
            return cur.Val
        }
        cur = cur.Right
    }
    return -1
}
```

**复杂度与边界。** 时间 O(h+k)，最坏 O(n)，空间 O(h)。题目保证 `1≤k≤节点数`，所以正常不会走到末尾的 -1。即使找 k=1，也可能先沿一条很深的左链走 h 步，不能简单说时间 O(k)。

**记忆钩子。** “一路向左登记，回头出栈报数。”自测：普通二叉树也能按中序取第 k 小吗？不能，必须有 BST 的有序性质。

## 199. 二叉树的右视图

**先读懂题。** 从树的右侧看，每个深度只留下最靠右的那个节点。它不一定沿着根的 Right 一直走：右子树较浅时，左子树更深的节点仍能被看到。

```text
    1
   / \
  2   3
   \
    5          右视图是 [1,3,5]
```

**复用层序遍历。** 队列按“左孩子先入、右孩子后入”，所以每层的队列顺序从左到右。每轮固定处理 n 个节点，只在 `i==n-1` 时记录，恰好留下该层最右边。

手推队列：`[1]` 取 1，生成 `[2,3]`；这一层取最后的 3，生成 `[5]`；下一层取 5。即使 3 没有孩子，来自左子树的 5 也不会丢失。

**Go 实现。**

```golang
func rightSideView(root *TreeNode) []int {
    res := []int{}
    if root == nil {
        return res
    }
    q := []*TreeNode{root}
    for len(q) > 0 {
        n := len(q)
        for i := 0; i < n; i++ {
            node := q[0]
            q = q[1:]
            if i == n-1 { // 按左到右出队，最后一个就是这一层的右视图
                res = append(res, node.Val)
            }
            if node.Left != nil {
                q = append(q, node.Left)
            }
            if node.Right != nil {
                q = append(q, node.Right)
            }
        }
    }
    return res
}
```

**复杂度与边界。** 时间 O(n)，队列空间 O(w)，输出 O(h)。空树返回空数组。若你改成先入右孩子，就必须改取“每层第一个”，顺序和取值位置要对应。

**记忆钩子。** “每层拍合照，只留最右的人。”自测：一条全是左孩子的链，所有节点也都会出现在右视图里。

## 114. 二叉树展开为链表

**先读懂题。** 要按前序“根、左、右”的顺序，把原树接成只通过 Right 前进的链，所有 Left 都为 nil。不能另建一条保存相同数值的链代替原节点。

先把前序节点存进数组再重连很容易，但需要 O(n) 额外空间。若要原地做，就观察前序的块顺序：当前根后面应先接左子树，原右子树要等左子树全处理完才能接上。

**怎样暂存原右子树？** 从左孩子开始，一直沿 Right 找到最右节点 p，把原右子树挂到 p.Right。然后把整个左子树搬到当前根的右侧，Left 清空。p 的 Left 可能还没处理，但那部分之后也会被搬到 p 与原右子树之间，因此前序顺序仍然正确；不必把 p 误认成“左子树前序的最后一个节点”。

**手推一遍。**

```text
      1
     / \
    2   5
   / \   \
  3   4   6

处理 1：左子树最右节点是 4，接 4.Right=5；
        1.Right=2，1.Left=nil。
处理 2：左子树最右节点是 3，接 3.Right=4；
        2.Right=3，2.Left=nil。
最后沿 Right 走：1 → 2 → 3 → 4 → 5 → 6。
```

**Go 实现。** 先保住原右子树，再覆盖当前 Right，顺序不能反。

```golang
func flatten(root *TreeNode) {
    cur := root
    for cur != nil {
        if cur.Left != nil {
            p := cur.Left
            for p.Right != nil {
                p = p.Right
            }
            p.Right = cur.Right // 先把后半段寄存在左子树右边界
            cur.Right = cur.Left
            cur.Left = nil
        }
        cur = cur.Right
    }
}
```

**复杂度与边界。** 时间 O(n)，空间 O(1)。内层沿不同左子树的右边界找连接点，这些搜索合计是线性的，并非每个节点都重扫整棵子树。空树不操作；没有左孩子的节点直接沿 Right 继续。

**记忆钩子。** “右边先寄存，左边搬上来，左指针擦掉。”自测：如果先 `cur.Right=cur.Left` 再保存旧右边，会丢掉原右子树。

## 105. 从前序与中序遍历序列构造二叉树

**先读懂题。** 给同一棵树的前序数组和中序数组，恢复结构；题目保证节点值互不相同且输入合法。前序告诉你谁是根，中序告诉你根左右各有哪些节点，两者互补。

**每层只切三块。** 前序形状是 `[根 | 左子树 | 右子树]`，中序形状是 `[左子树 | 根 | 右子树]`。前序第一个值就是根，在中序中找到根的位置 k，就能算出左子树有 `leftSize=k-il` 个节点。再用这个数量去切前序，两个子问题就都确定了。

**手推一遍。**

```text
前序：[3 | 9 | 20,15,7]
中序：[9 | 3 | 15,20,7]
根是 3，左边 1 个节点，所以左子树就是 9。

右子树的前序：[20 | 15 | 7]
右子树的中序：[15 | 20 | 7]
根是 20，左孩子 15，右孩子 7。
```

函数参数 pl、pr 是前序闭区间，il、ir 是中序闭区间。左子树前序范围从 `pl+1` 到 `pl+leftSize`；右子树紧随其后。空区间 `pl>pr` 返回 nil。

先用 map 记录每个值在中序的位置，避免每层都扫描中序找根，否则链状树可能退化到 O(n²)。

**Go 实现。**

```golang
func buildTree(preorder, inorder []int) *TreeNode {
    idx := map[int]int{}
    for i, v := range inorder {
        idx[v] = i
    }
    var build func(pl, pr, il, ir int) *TreeNode
    build = func(pl, pr, il, ir int) *TreeNode {
        if pl > pr {
            return nil
        }
        rootVal := preorder[pl]
        k := idx[rootVal]
        leftSize := k - il // 中序根左边有多少节点，前序左块就有多长
        return &TreeNode{
            Val:   rootVal,
            Left:  build(pl+1, pl+leftSize, il, k-1),
            Right: build(pl+leftSize+1, pr, k+1, ir),
        }
    }
    return build(0, len(preorder)-1, 0, len(inorder)-1)
}
```

**复杂度与边界。** 平均时间 O(n)，额外空间 O(n)，包含位置 map 与最坏 O(n) 递归栈；新树另占 O(n)。值重复时无法这样用单个下标映射，本题保证无重复。

**记忆钩子。** “前序认根，中序分家，数清左家再切前序。”自测：根在中序第一个位置时，leftSize=0，左递归收到空区间，正好没有左子树。

## 437. 路径总和 III

**先读懂题。** 数有多少条向下的连续路径，其节点值之和等于 target。可以从任意节点开始、在任意后代结束，但不能从左孩子往上再拐到右孩子，也不要求结束于叶子。

沿一条根到当前节点的路线看，节点值就是一条数组，可以用 [第 560 题的前缀和计数](#/lc/hot100/substring)。当前累计和 sum，减掉某个祖先之前的累计和，就得到那之后到当前节点的路径和。

**树比数组多了“离开分支时撤销”。** pre 只能保存当前根到父节点这条路线上的历史前缀。进入节点时先查 `sum-target`，再登记 sum；左右孩子都处理完后，必须把 sum 的次数减回去。否则左子树的前缀会跑去给右子树配对，产生跨分支的假路径。

**手推一棵小树，target=1。**

```text
    1
   / \
  0   1
```

初始 `{0:1}`。到根 sum=1，查 0 得 1，计路径 `[根1]`，登记 `{1:1}`。到左 0，sum 仍是 1，查 0 又得 1，计 `[根1,左0]`；登记 1 的次数变 2，退出左节点时减回 1。到右 1，sum=2，查 1 得 1，只计 `[右1]`。总共 3 条。

如果左分支退出时忘记减一，到右节点会查到两个前缀和 1，错误地多算一条。使用 int64 累计和，是因为许多节点值相加可能超出 32 位整数。

**Go 实现。**

```golang
func pathSum(root *TreeNode, targetSum int) int {
    pre := map[int64]int{0: 1} // 空前缀让路径可以从根开始
    ans := 0
    var dfs func(node *TreeNode, sum int64)
    dfs = func(node *TreeNode, sum int64) {
        if node == nil {
            return
        }
        sum += int64(node.Val)
        ans += pre[sum-int64(targetSum)] // 先查祖先前缀，不计空路径
        pre[sum]++
        dfs(node.Left, sum)
        dfs(node.Right, sum)
        pre[sum]-- // 离开当前路线，撤销登记，避免污染兄弟分支
        if pre[sum] == 0 {
            delete(pre, sum)
        }
    }
    dfs(root, 0)
    return ans
}
```

**复杂度与边界。** 平均时间 O(n)，额外空间 O(h)，包含当前路径的 map 与递归栈，最坏 O(n)。删除零计数键后，map 只保存当前路径的前缀。全 0 的树、target=0 时，同一个前缀和可能出现多次，必须存计数而不是集合。

**记忆钩子。** “进门查旧账、登记自己；出门销账，不串隔壁。”自测：节点值都为正才适用吗？负数也适用，因为只依赖前缀相减。

## 236. 二叉树的最近公共祖先

**先读懂题。** 返回同时包含 p、q 的最深祖先节点。一个节点可以是自己的祖先；题目保证两个目标都在树中，且是不同节点。

**给递归返回值约定含义。** 搜一棵子树：没发现任何目标就返回 nil；只发现一个就返回那个目标；两者都在里面，就返回它们已经找到的最近公共祖先。当前层不需要知道全部搜索过程，只需接住左右返回的信息。

| 左结果 | 右结果 | 当前层怎么返回 |
| --- | --- | --- |
| nil | nil | nil，这里没有目标 |
| 非 nil | nil | 返回左结果，信息往上传 |
| nil | 非 nil | 返回右结果 |
| 非 nil | 非 nil | 返回当前根，两边第一次在此汇合 |

当前节点自己就是 p 或 q 时可立即返回它：若另一个目标在它下面，它自己就是公共祖先；若另一个在别处，上层会负责汇合。这个结论依赖“两目标确实存在”的题目保证。

**手推一遍。** 树为根 3、左孩子 5、右孩子 1。找 p=5、q=1，左调用返回 5，右调用返回 1，根 3 同时收到两边消息，返回 3。若 p=5、q 是 5 下方的节点，搜到 5 就返回 5，另一侧没目标，上层一路传回 5。

**Go 实现。**

```golang
func lowestCommonAncestor(root, p, q *TreeNode) *TreeNode {
    if root == nil || root == p || root == q {
        return root
    }
    l := lowestCommonAncestor(root.Left, p, q)
    r := lowestCommonAncestor(root.Right, p, q)
    if l != nil && r != nil { // 两个目标在当前节点左右分家
        return root
    }
    if l != nil {
        return l
    }
    return r
}
```

**复杂度与易错点。** 时间 O(n)，递归栈 O(h)。比较 `root==p` 是节点身份，不能把值相等一概当成同一节点。不要套 BST 的大小比较，这道题是普通二叉树。

**记忆钩子。** “单边有信往上传，两边来信在此汇合。”自测：两目标都在左子树时，根会返回左边已经算好的祖先，而不是自己。
