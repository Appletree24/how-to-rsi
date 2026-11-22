# 链表专项

## 板子

### Dummy + 归并排序

因为链表无法随机访问，所以归并排序是排序链表的合理方式；再就是归并排序本身需要开O(n)的辅助空间，但是链表只改Next指针就行，所以O(1)即可。

```golang
func mergeTwoLists(l1,l2 *ListNode) *ListNode {
    dummy := &ListNode{} // dummy节点来处理一开始选头节点需要特判的问题
    cur := dummy

    for l1 != nil && l2 != nil {
        // 两条链表都没走完
        if l1.Val <= l2.Val {
            cur.Next = l1
            l1 = l1.Next
        } else {
            cur.Next = l2
            l2 = l2.Next
        }
        cur = cur.Next
    }
    if l1 != nil {
        cur.Next = l2
    } else {
        cur.Next = l1
    }
    return dummy.Next
}
```

### 快慢指针找中点

将链表想成一条直线跑道，快慢二者同起点出发，速度比为2:1，当快的人走完整条路线时，慢的人正好为路线的二分之一

```golang
func middleNode(head *ListNode) *ListNode {
    slow,fast := head, head
    for fast.Next != nil && fast.Next.Next != nil {
        slow,fast = slow.Next,fast.Next.Next
    }
    return slow
}
```

### 翻转链表

主要就是以第一个节点和nil的翻转在脑子里想一下就行了

```golang
func reverseList(head *ListNode) *ListNode {
    var prev *ListNode
    cur := head
    for cur != nil {
        next := cur.Next
        cur.Next = prev
        prev = cur
        cur = cur.Next
    }
    return prev // 出循环时cur到nil了，prev正好是最后一个节点（新的头）
}
```

### Floyd 找环

涉及两个部分：判断是否有环，和找环的入口
是否有环可以通过快慢指针，想象链表为一条环形跑道的话，快慢二者同起点出发，如果快的人穿过了慢的人，那么就是一条环形跑道，否则二者永不可能相遇。
通过一系列数学证明——当二者相遇后，将一指针放置头节点，与相遇节点同时继续前进，二者第一次相遇即为环入口

```golang
func detectCycle(head *ListNode) *ListNode {
    slow,fast := head,head
    for fast != nil && fast.Next != nil {
        slow,fast = slow.Next,fast.Next.Next// 若链表无环，则fast可以为nil，此时for退出，正常返回无环
        if slow == fast {
            p:= head
            for p!=slow{
                p = p.Next
                slow = slow.Next
            }
            return p
        }
    }
    return nil
}
```
