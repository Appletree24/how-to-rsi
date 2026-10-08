# 二叉树

## 心法总纲

树的递归定义就是为递归算法准备的：处理当前节点 + 递归左右子树。做题先问自己三件事——**遍历顺序**（前中后层）是不是题眼、子问题返回的信息够不够（一个值还是多个值）、信息往上传还是全局攒。涉及 BST 先想中序递增这个隐藏性质。

## 102. 二叉树的层序遍历

BFS 标准板子：队列每次只处理"当前层长度"个节点，处理一个进两个孩子。每层产出一个切片。

```golang
func levelOrder(root *TreeNode) [][]int {
    res := [][]int{}
    if root == nil {
        return res
    }
    q := []*TreeNode{root}
    for len(q) > 0 {
        level := []int{}
        n := len(q)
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

## 98. 验证二叉搜索树

BST 的中序遍历严格递增。递归带着上下界走更直接：左子树继承上界为当前值，右子树继承下界为当前值。用 int64 极值避开节点值边界。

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
        return check(node.Left, lo, v) && check(node.Right, v, hi)
    }
    return check(root, math.MinInt64, math.MaxInt64)
}
```

坑：是严格小于/大于，不能只和父节点比，要和整棵子树的界比。

## 230. 二叉搜索树中第 K 小的元素

中序序列的第 k 个。用显式栈做迭代中序，弹一个节点 k 减一，k 归零时即为答案，不必遍历完整棵树。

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
        k--
        if k == 0 {
            return cur.Val
        }
        cur = cur.Right
    }
    return -1
}
```

## 199. 二叉树的右视图

层序遍历，每层最后一个节点进答案。DFS 邪修写法：按根-右-左的顺序，每层第一个被访问到的就是最右节点。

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
            if i == n-1 {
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

## 114. 二叉树展开为链表

原地展开，Morris 式操作：对每个有左子树的节点，找到左子树最右节点，把原右子树挂到它后面，再把左子树挪到右边、左置空，然后沿右边继续。

```golang
func flatten(root *TreeNode) {
    cur := root
    for cur != nil {
        if cur.Left != nil {
            p := cur.Left
            for p.Right != nil {
                p = p.Right
            }
            p.Right = cur.Right
            cur.Right = cur.Left
            cur.Left = nil
        }
        cur = cur.Right
    }
}
```

## 105. 从前序与中序遍历序列构造二叉树

前序首元素是根，在中序里定位根，左边是左子树、右边是右子树，递归构造。哈希表存中序的值到下标映射，定位 O(1)；用前序下标区间加左子树大小传递，不用切切片。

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
        leftSize := k - il
        return &TreeNode{
            Val:   rootVal,
            Left:  build(pl+1, pl+leftSize, il, k-1),
            Right: build(pl+leftSize+1, pr, k+1, ir),
        }
    }
    return build(0, len(preorder)-1, 0, len(inorder)-1)
}
```

## 437. 路径总和 III

路径必须自上而下但不必从根开始。把数组那套前缀和搬到树上：DFS 维护根到当前节点的前缀和计数，当前前缀和 `sum` 查 `sum-target` 的历史个数。回溯离开节点时计数减一。

```golang
func pathSum(root *TreeNode, targetSum int) int {
    pre := map[int]int{0: 1}
    ans := 0
    var dfs func(node *TreeNode, sum int)
    dfs = func(node *TreeNode, sum int) {
        if node == nil {
            return
        }
        sum += node.Val
        ans += pre[sum-targetSum]
        pre[sum]++
        dfs(node.Left, sum)
        dfs(node.Right, sum)
        pre[sum]--
    }
    dfs(root, 0)
    return ans
}
```

## 236. 二叉树的最近公共祖先

后序向上传信息：左右子树各找 p/q。两边都找到了，当前节点就是分叉点即 LCA；只在一边找到就把那一边的结果继续往上抛；自己是 p 或 q 直接返回自己。

```golang
func lowestCommonAncestor(root, p, q *TreeNode) *TreeNode {
    if root == nil || root == p || root == q {
        return root
    }
    l := lowestCommonAncestor(root.Left, p, q)
    r := lowestCommonAncestor(root.Right, p, q)
    if l != nil && r != nil {
        return root
    }
    if l != nil {
        return l
    }
    return r
}
```
