# 链表

## 心法总纲

链表七道中等题全是三个动作的组合：**dummy 节点**消掉头节点特判、**快慢指针**定位（中点、倒数第 n、环入口）、**改指针不动值**。纯板子（反转、找中点、Floyd、归并）见 [链表专项](/#/lc/list)，这里只放 Hot100 中等题。

## 142. 环形链表 II

Floyd 两阶段：快慢相遇后，放一个指针回头节点，与相遇点同速前进，第一次相遇即环入口。数学结论直接背：`2(a+b) = a+b+n(b+c)` => `a = (n-1)(b+c)+c`。

```golang
func detectCycle(head *ListNode) *ListNode {
    slow, fast := head, head
    for fast != nil && fast.Next != nil {
        slow, fast = slow.Next, fast.Next.Next
        if slow == fast {
            p := head
            for p != slow {
                p = p.Next
                slow = slow.Next
            }
            return p
        }
    }
    return nil
}
```

## 2. 两数相加

对齐低位（链表正好是低位在前），逐位相加带进位。循环条件带上 `carry > 0`，最高位的进位自动补一个新节点，不用出循环再特判。

```golang
func addTwoNumbers(l1, l2 *ListNode) *ListNode {
    dummy := &ListNode{}
    cur := dummy
    carry := 0
    for l1 != nil || l2 != nil || carry > 0 {
        v := carry
        if l1 != nil {
            v += l1.Val
            l1 = l1.Next
        }
        if l2 != nil {
            v += l2.Val
            l2 = l2.Next
        }
        carry = v / 10
        cur.Next = &ListNode{Val: v % 10}
        cur = cur.Next
    }
    return dummy.Next
}
```

## 19. 删除链表的倒数第 N 个结点

快指针先走 n 步，再和慢指针一起走，快指针到尾时慢指针正好停在待删节点的前驱。用 dummy 起手，删第一个节点也不用特判。

```golang
func removeNthFromEnd(head *ListNode, n int) *ListNode {
    dummy := &ListNode{Next: head}
    fast, slow := dummy, dummy
    for i := 0; i < n; i++ {
        fast = fast.Next
    }
    for fast.Next != nil {
        fast = fast.Next
        slow = slow.Next
    }
    slow.Next = slow.Next.Next
    return dummy.Next
}
```

## 24. 两两交换链表中的节点

画三个指针：`prev -> a -> b -> 剩余`，换完变成 `prev -> b -> a -> 剩余`，prev 挪到 a 继续。循环条件保证后面至少有两个节点。

```golang
func swapPairs(head *ListNode) *ListNode {
    dummy := &ListNode{Next: head}
    prev := dummy
    for prev.Next != nil && prev.Next.Next != nil {
        a := prev.Next
        b := a.Next
        a.Next = b.Next
        b.Next = a
        prev.Next = b
        prev = a
    }
    return dummy.Next
}
```

## 138. 随机链表的复制

哈希表建旧节点到新节点的映射，分两遍：第一遍造节点，第二遍连 Next 和 Random。访问 `m[p.Next]` 时键为 nil 取到零值 nil，天然安全。

```golang
func copyRandomList(head *Node) *Node {
    if head == nil {
        return nil
    }
    m := map[*Node]*Node{}
    for p := head; p != nil; p = p.Next {
        m[p] = &Node{Val: p.Val}
    }
    for p := head; p != nil; p = p.Next {
        m[p].Next = m[p.Next]
        m[p].Random = m[p.Random]
    }
    return m[head]
}
```

## 148. 排序链表

链表排序的正解是归并：快慢指针找中点（mid 从 slow.Next 取）、断开、递归两半、用合并板子接起来。链表归并不用开辅助数组，改 Next 即可，空间 O(log n) 为递归栈。

```golang
func sortList(head *ListNode) *ListNode {
    if head == nil || head.Next == nil {
        return head
    }
    slow, fast := head, head
    for fast.Next != nil && fast.Next.Next != nil {
        slow = slow.Next
        fast = fast.Next.Next
    }
    mid := slow.Next
    slow.Next = nil // 断开
    return mergeTwo(sortList(head), sortList(mid))
}

func mergeTwo(a, b *ListNode) *ListNode {
    dummy := &ListNode{}
    cur := dummy
    for a != nil && b != nil {
        if a.Val <= b.Val {
            cur.Next = a
            a = a.Next
        } else {
            cur.Next = b
            b = b.Next
        }
        cur = cur.Next
    }
    if a != nil {
        cur.Next = a
    } else {
        cur.Next = b
    }
    return dummy.Next
}
```

## 146. LRU 缓存

哈希表 + 双向链表。map 负责 O(1) 定位节点，双向链表维护访问新旧：每次 Get/Put 把节点摘下来插到最前，容量超了删最后一个并同步删 map。首尾两个 dummy 让插拔不写空指针分支。

```golang
type entry struct {
    key, value int
    prev, next *entry
}

type LRUCache struct {
    cap        int
    m          map[int]*entry
    head, tail *entry
}

func Constructor(capacity int) LRUCache {
    head, tail := &entry{}, &entry{}
    head.next = tail
    tail.prev = head
    return LRUCache{cap: capacity, m: map[int]*entry{}, head: head, tail: tail}
}

func (l *LRUCache) remove(e *entry) {
    e.prev.next = e.next
    e.next.prev = e.prev
}

func (l *LRUCache) addFront(e *entry) {
    e.prev = l.head
    e.next = l.head.next
    l.head.next.prev = e
    l.head.next = e
}

func (l *LRUCache) Get(key int) int {
    e, ok := l.m[key]
    if !ok {
        return -1
    }
    l.remove(e)
    l.addFront(e)
    return e.value
}

func (l *LRUCache) Put(key, value int) {
    if e, ok := l.m[key]; ok {
        e.value = value
        l.remove(e)
        l.addFront(e)
        return
    }
    if len(l.m) == l.cap {
        last := l.tail.prev
        l.remove(last)
        delete(l.m, last.key)
    }
    e := &entry{key: key, value: value}
    l.m[key] = e
    l.addFront(e)
}
```
