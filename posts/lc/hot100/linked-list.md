# 链表

## 142. 环形链表 II

快慢指针，第一次判断是否相遇，代表是否有环，之后任意指针回到起点，再次相遇代表入口

**Go 实现。**

```golang
func detectCycle(head *ListNode) *ListNode {
    slow,fast := head,head
    for fast != nil && fast.Next != nil{
        slow = slow.Next
        fast = fast.Next.Next

        if slow == fast{
            slow = head
            for slow != fast{
                slow = slow.Next
                fast = fast.Next
            }
            return slow
        }
    }
    return nil
}
```

## 2. 两数相加

当前位由两个链表的值和进位组成，由于可能一个链表长一个链表短，所以需要判断有一个链表非空就继续算

**Go 实现。**

```golang
func addTwoNumbers(l1 *ListNode, l2 *ListNode) *ListNode {
	carry := 0
	dummy := &ListNode{}
	tail := dummy

	for l1 != nil || l2 != nil || carry != 0 {
		cur := 0
		if l1 != nil {
			cur += l1.Val
			l1 = l1.Next
		}

		if l2 != nil {
			cur += l2.Val
			l2 = l2.Next
		}

		cur += carry

		carry = cur / 10
		tail.Next = &ListNode{
			Val: cur % 10,
		}
		tail = tail.Next
	}

	return dummy.Next
}
```

**复杂度与边界。** 两条长度为 m、n，时间 O(max(m,n))；不计新答案额外空间 O(1)，答案最多 max(m,n)+1 个节点。`9 + 1` 会先写 0，下一轮虽然两个输入都结束，但 carry=1，仍会补出 `0→1`。

**记忆钩子。** “本位取余，进位除十；两边没了，进位还算。”自测：`9→9` 加 `1` 得到 `0→0→1`。

## 19. 删除链表的倒数第 N 个结点

快慢指针，快指针先走n个节点，然后快指针走完时，慢指针指向待删节点的前一个，删除即可

**Go 实现。**

```golang
func removeNthFromEnd(head *ListNode, n int) *ListNode {
	dummy := &ListNode{Next: head}
	fast, slow := dummy, dummy
	for i := 0; i < n; i++ {
		fast = fast.Next
	}
	for fast.Next != nil {
		slow = slow.Next
		fast = fast.Next
	}
	slow.Next = slow.Next.Next
	return dummy.Next
}
```

## 24. 两两交换链表中的节点

**先读懂题。** `1→2→3→4→5` 要变成 `2→1→4→3→5`，交换真实节点的位置，不能只交换 Val。最后落单的 5 保持原样。

**每次只处理四个角色。** prev 是已处理部分的尾巴，a、b 是本次要交换的两个节点，rest 是后续。先在纸上画目标，再逐条改线：

```text
改前：prev → a → b → rest
改后：prev → b → a → rest

1. a.Next = b.Next   让 a 接好 rest
2. b.Next = a        让 b 排在 a 前面
3. prev.Next = b     让前面整段接到新的组头
```

第一步必须在覆盖 `b.Next` 前读取 rest，否则容易把后半段弄丢。局部变量 a、b 已经保留了两个节点的地址，中途改线不会让它们“消失”。

交换第一组后，prev 应来到节点 1（原来的 a），因为它现在是这一组的尾巴。接着处理它后面的 3、4。dummy 让第一组前面也有一个可改 Next 的前驱。

**Go 实现。**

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
        prev = a // a 换到后面了，下一组的前驱就是它
    }
    return dummy.Next
}
```

**复杂度与边界。** 时间 O(n)，空间 O(1)。循环必须保证后面有两个节点，空链表、单节点直接返回；奇数长度最后一个节点不会进入交换。

**记忆钩子。** “先接后路，再让 b 拉 a，最后接前路。”自测：交换后 prev 为什么不去 b？b 在本组开头，去它会再次处理已经换过的节点。

## 138. 随机链表的复制

**先读懂题。** 每个节点除 Next 外还有 Random，可以指向任意节点或 nil。深拷贝要求创建全新节点，而且新节点的 Next、Random 都只能指向新链表内部，不能偷偷连回旧链表。

**为什么先造人再牵线？** 扫到 A 时，A.Random 可能指向后面尚未复制的 C。与其当场递归追 Random 并处理环，不如第一遍把所有新节点建好，第二遍再统一接线。

map 的含义是 `旧节点地址 → 对应新节点地址`。如果旧 A 指向旧 C，新 A 就应该指向 `map[旧 C]`。不能用 Val 当 key，因为两个节点可能值相同，却是不同的人。

**手推一遍。**

```text
旧：A(7) → B(7) → C(9) → nil
Random：A→C，B→A，C→C

第一遍：建立 A→A'、B→B'、C→C' 的映射
第二遍：A'.Next=B'，A'.Random=C'
        B'.Next=C'，B'.Random=A'
        C'.Next=nil，C'.Random=C'
```

两个值为 7 的节点没有混在一起；自指向的 Random 也只需一次查表，不会导致死循环。

**Go 实现。** Node 由题目提供，Next 与 Random 都是 `*Node`。

```golang
func copyRandomList(head *Node) *Node {
    if head == nil {
        return nil
    }
    m := map[*Node]*Node{}
    for p := head; p != nil; p = p.Next {
        m[p] = &Node{Val: p.Val} // 第一遍只分配新节点
    }
    for p := head; p != nil; p = p.Next {
        m[p].Next = m[p.Next]
        m[p].Random = m[p.Random] // 旧目标查出新目标，而非直接复制旧指针
    }
    return m[head]
}
```

**复杂度与边界。** 平均时间 O(n)，辅助 map 空间 O(n)，另有 n 个新节点。map 没有 nil 这个键时读取结果为 nil，故旧 Next/Random 为 nil 会自然复制成 nil。

**记忆钩子。** “每人先造分身，所有关系再查分身表。”自测：写 `new.Random=old.Random` 为什么错？它保留了指向旧链表的引用，不是深拷贝。

## 148. 排序链表

**先读懂题。** 把链表按节点值升序排列，目标时间 O(n log n)。链表不能像数组那样 O(1) 跳到中间位置，但可以顺着 Next 拆成两段、再顺着两段合并，因此适合归并排序。

**递归究竟在做什么？** 约定 `sortList(head)` 返回“这一段排好后的头”。当前层只做三件事：找中间、断成两半；让递归替两半排序；把两条已排序链表合并。空链表或只有一个节点已经有序，直接返回，递归由此停止。

```text
4 → 2 → 1 → 3
    拆成
[4 → 2]     [1 → 3]
   再拆       再拆
[4] [2]     [1] [3]
   合并       合并
[2 → 4]     [1 → 3]
    最后合并：1 → 2 → 3 → 4
```

**中点与断开。** slow、fast 都从 head 出发，fast 每次走两步，slow 走一步。这里让 slow 停在左半段尾部，右半段头是 slow.Next。必须先保存右头，再令 `slow.Next=nil`，否则左半段仍连着右半段，递归规模没有真正缩小。

合并时，两边的头都是各自剩余节点中最小的，取较小头接入答案就不会错过更小值。一边耗尽后，另一边整段已经有序，直接接到尾部。

**Go 实现。**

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
    mid := slow.Next // 保存右半段，随后才能断开左半段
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
        cur = cur.Next // cur 始终是已经合并好的尾节点
    }
    if a != nil {
        cur.Next = a
    } else {
        cur.Next = b
    }
    return dummy.Next
}
```

**复杂度与易错点。** 每层总共扫描 O(n)，均分约 log n 层，时间 O(n log n)。本实现额外空间 **O(log n)**，来自递归栈，不能因为只改 Next 就声称 O(1)。题目进阶若要求常数空间，可改成自底向上的 1、2、4、8 长度分段归并。

**记忆钩子。** “拆到一个自带顺序，两队比头重新牵手。”自测：两节点链表必须拆成各一个；如果某种找中点写法让左半仍是两个，递归会停不下来。

## 146. LRU 缓存

**先读懂题。** 缓存只能放 capacity 个键。Get 读取时算一次使用，Put 新增或更新也算使用；空间满了要淘汰“最长时间没被使用”的键。每次 Get/Put 要平均 O(1)，所以不能每次遍历找最旧项。

**两种结构各做一件事。** map 按 key 找到节点，双向链表按使用时间排队。约定越靠头越新、越靠尾越旧。命中一个节点，就把它从原位置摘下，插到头部；需要淘汰时直接拿尾部节点。

为什么是双向链表？map 已经帮我们拿到节点，但单向链表不知道前驱，删除仍要从头找。双向节点保存 prev、next，能通过 `前驱.next=后继` 与 `后继.prev=前驱` 在原位摘掉。

**手推容量 2。** 表中左新右旧：

| 操作      | 返回值 | 使用顺序 | 原因               |
| --------- | ------ | -------- | ------------------ |
| Put(1,10) | —      | [1]      | 新键放头           |
| Put(2,20) | —      | [2,1]    | 2 更新             |
| Get(1)    | 10     | [1,2]    | 1 被访问，移头     |
| Put(3,30) | —      | [3,1]    | 淘汰最久没用的 2   |
| Get(2)    | -1     | [3,1]    | 未命中不改顺序     |
| Put(1,99) | —      | [1,3]    | 更新已有键，也移头 |

首尾各放一个哨兵：`head ↔ 最新 ↔ … ↔ 最旧 ↔ tail`。哨兵不计入容量，也不进入 map；它们让任何真实节点都有前驱和后继。节点保存 key，是为了淘汰尾节点时还能从 map 删除对应键。

**Go 实现。** 力扣保证 capacity≥1；以下额外兼容容量 0。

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
    // e 插在 head 与原来的第一个节点之间，一共接好四条关系。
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
    if l.cap <= 0 {
        return
    }
    if e, ok := l.m[key]; ok {
        e.value = value
        l.remove(e)
        l.addFront(e)
        return
    }
    if len(l.m) == l.cap {
        last := l.tail.prev
        l.remove(last)
        delete(l.m, last.key) // 链表与 map 必须一起删除
    }
    e := &entry{key: key, value: value}
    l.m[key] = e
    l.addFront(e)
}
```

**复杂度与易错点。** Get/Put 平均时间 O(1)，空间 O(capacity)。更新已有键应先处理，不应因为“当前满了”而淘汰另一个键。Get 命中也必须移动，不能只在 Put 时维护顺序。

**记忆钩子。** “字典找人，双链排队；碰过回头，满了踢尾。”自测：容量 1 连续 Put 同一个 key，缓存长度仍为 1，只更新值和顺序。
