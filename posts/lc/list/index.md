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
