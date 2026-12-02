---
title: CS2680 笔记 04：Context Management and Tool Design
description:
pubDate: 2026-11-15
---
## 1. Agent 循环

![ReAct 循环](./cs2680-04-agent-design-1/react-loop.jpg)

### 1.2 循环的最小实现

```python
messages = [
    {"role": "system", "content": "Solve the task using the tools."},
    {"role": "user", "content": user_request},
]
for step in range(MAX_STEPS):
    response = call_model(messages, tools)
    messages.append(response.message)
    if response.final_answer:
        return response.final_answer
    for call in response.tool_calls:
        args = validate(call.arguments)
        result = execute_tool(call.name, args)
        messages.append({
            "role": "tool",
            "tool_call_id": call.id,
            "content": serialize(result),
        })
raise RuntimeError("Agent exceeded its step limit")
```

## 2. 工具设计

要提供的工具分四类：搜索与阅读、编辑与写入、执行、其他。agent 应当怎样找到相关代码呢？

![search-and-read](./cs2680-04-agent-design-1/search-and-read.jpg)

### 2.6 编辑的四种方式

![编辑方式的取舍](./cs2680-04-agent-design-1/edit-tradeoff.jpg)

### 2.8 执行：本质是一个 shell

隔离（代码在哪跑、能碰到什么）、失败信号（错误要让 agent 能据以行动）、输出（够用但不过量）、时长（长任务与后台进程）、预算（什么时候停止重试并把控制权交回）。

### 2.9 另外五类常用工具

- **记忆与笔记**
- **子 agent 与委派**
- **网页搜索与抓取**
- **浏览器与视觉反馈**
- **询问用户**

### 2.10 工具设计的五条实践

1. **少而正交**：重叠的工具会让模型在两者之间犹疑；
2. **专用而非通用**：`search_orders(customer_id)` 胜过裸的 `run_sql`；
3. **输出省 token**：截断、分页、摘要，工具设计就是上下文设计；
4. **报错要有启发性**：返回修复提示，而不是一句 “invalid argument”；
5. **idempotent**：尽量能安全重试。

> [!NOTE] 工具设计就是上下文设计
> 工具的返回值直接进入上下文窗口，所以输出长度、错误措辞、是否分页，都是上下文预算的一部分。设计工具时省下的每个 token，都会在后续每一轮里再省一次。

## 3. prompt工程

总得来说，就是尽量准确有条理。适当的时候配点带批注的图效率比较高。

## 4. 上下文工程

> “上下文工程是一门精巧的技艺与科学：用恰好合适的信息填满上下文窗口，供下一步使用。” 引自 Andrej Karpathy，X（2025）。

上下文的成本：
- **成本**：每一步都要重发整个窗口，每一轮再付一次；
- **延迟**：prompt 越大，prefill 与 decode 越慢，每一轮都更慢；
- **注意力**：窗口填满后召回衰减，中间的内容容易被漏掉，所以更多上下文不等于更好的答案。

一个上下文窗口的典型构成：

单轮 agent 的示意预算：系统提示约 2K，工具定义约 6K，检索到的上下文约 25K，项目环境约 8K，消息历史约 80K 且在增长。

### 4.6 管理上下文的四种手段

![四种上下文策略](./cs2680-04-agent-design-1/context-strategies.jpg)

### 4.7 Admission：

- **定向检索**：窄查询，取字段而不是整篇文档；
- **塑造工具输出**：丢掉 DOM，只留抽取结果；
- **隔离**：把原始载荷交给子 agent。

### 4.8 Offloading：

- **渐进式工具定义**：按需加载 schema；
- **工具检索**：留索引，按需取；
- **工具输出外置**：返回句柄，要时再取；
- **外部任务清单**：把计划写在磁盘上；
- **持久记忆**：笔记写出去，窗口里只留小索引。


### 4.9 Transformation：
*
- **去重**：每个对象只保留最新状态；
- **观测遮蔽**：剥掉 N 步之前的工具结果；
- **滑动窗口**：只留最近若干轮加开头。

### 4.10 Compaction：

滚动摘要（边跑边把旧工具结果摘要）、全量摘要（到上限时重写整段历史）、自动记忆（把关键事实存到窗口之外）。

### 4.11 上下文失效的情形

- **中毒**：一个幻觉进了窗口，之后被当作事实引用；
- **分心**：历史太长，agent 开始模仿自己过去的动作；
- **混淆**：无关的工具与文档把答案带偏；
- **冲突**：新信息与旧信息矛盾，两者都未被解决；
- **漂移**：真正的目标被埋住，换成了一个附近的子目标。

Name the failure and the fix become obvious.

### 4.13 补充：ReAct 之外

四种循环结构，区别在于“什么时候回到开头”：
- **ReAct**：每步都循环，Thought、Act、Observe；
- **Reflexion**：失败后才循环，Attempt、Evaluate、Critique、Retry；
- **Plan-and-execute**：发生偏离才循环，Plan、Execute steps、Re-plan；
- **Tree search**：不循环，一次宽搜，从 State 分叉出 A、B、C，只留下最好的一个。

---