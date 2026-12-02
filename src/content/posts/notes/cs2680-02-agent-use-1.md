---
title: CS2680 笔记 02：How Claude Code Works
description:
pubDate: 2026-11-13
---

本讲的主线是：先把一次 prompt 拆成 agentic loop，再看循环里被反复读写的上下文（context），接着看它如何跨 session 延续（memory），最后看 agent 怎样获得动手能力与扩展能力（tools 与四种机制）。讲者为 Juncheng Yang，课程信息见 course.agentic-system.org。

## 1. Agentic Loop

### 1.1 一次输入换来的不是一次回答

**一次用户输入会触发多次模型调用与多次工具执行**，而不是一个单一的请求。

**三个参与方**：
- **harness**：Claude Code 本体，负责组织上下文、解析动作、检查权限、执行工具；
- **model**：LLM，只负责按当前上下文生成下一步动作；
- **your machine**：真正执行命令、读写文件的那台机器。

**循环的三步**：
1. **Gather context**：收集 prompt、文件内容与上一轮的工具结果；
2. **Generate action**：模型给出一个工具调用，例如 bash、read、edit；
3. **Run tool**：工具在机器上执行，产生测试输出，模型重新读取状态。

![Agentic Loop](./cs2680-02-agent-use-1/agentic-loop.jpg)

### 1.2 一次 prompt 展开成交替链

一次用户轮次展开为推理与执行交替的链：U（prompt）→ M1（inference）→ T1（tool）→ M2（inference）→ T2（tool）→ Mn（inference）→ A（answer）。

课件给出的真实链是：pytest → read session.py → grep create_session → edit session.py → pytest → all green。其中每一次工具调用的结果都成为下一次推理的输入条件。

> **循环的四个环节**：Prompt + context → Model proposes → Harness executes → Result folds into context，直到任务完成。

### 1.3 Model 提议，Harness 执行

模型只能发出请求，例如 `Bash("pytest")`。harness 拿到请求后负责解析、检查权限并执行，产出 stdout 与 stderr，再由 harness 整理成 **tool_result** 回填进模型的上下文。

模型本身从未直接跑过命令，它只能读 harness 写回上下文的文本。

### 1.4 权限层

工具请求只是一个 proposal，需要你或另一个模型批准。

**四种模式**：Manual、Accept Edits、Bypass permission、Auto（由一个小模型检查）。**三种出口**：allowed（命令执行）、ask（先确认）、denied（什么也不发生）。


## 2. Context

### 2.1 输入第一个字符之前，上下文已有 10k+ tokens

**首次调用上下文组成**：

| 层 | 内容 | 来源 |
| --- | --- | --- |
| SYSTEM | Claude Code 的指令 | harness |
| PROJECT | 环境信息 | harness |
| MEMORY | 持久化的项目与用户笔记，例如 CLAUDE.md | 磁盘文件 |
| TOOLS | Read、Edit、Bash、Glob、Grep、Web、Agent | 工具定义 |
| SKILLS / MCP | 名字与描述 | 技能与外部服务 |
| USER | 你的输入，例如 "Fix the failing auth test" | 你 |

**一次会话的 token 占比示例**：

| 项目 | tokens | 占比 |
| --- | --- | --- |
| System tools | 24.5k | 2.4% |
| System prompt | 10.4k | 1.0% |
| Messages | 7.9k | 0.8% |
| Skills | 4.4k | 0.4% |
| Autocompact buffer | 33k | 3.3% |
| Free space | 919.8k | 92.0% |
| System tools (deferred) | 18.1k | 未计 |

工具定义 24.5k 是最大的固定开销，约是系统提示的两倍。

> [!NOTE] SKILLS 与 MCP 一开始只有名字和描述
> 技能与 MCP 条目在 session 启动时只加载名字与描述，全文要等模型调用时才载入。

### 2.2 不是整个仓库进上下文

仓库留在磁盘上，模型按需取用切片：先判断“我需要什么”，再用 `Grep("authentication")` 搜索，只有少量命中的行返回，这些行才进入上下文。

### 2.3 上下文只增不减，直到被压缩

每次请求都在前一次的基础上追加：模型回复、文件内容、命令输出。尺寸累积到阈值后触发 **compaction**：把旧轨迹摘要，重新注入 CLAUDE.md 与 memory，窗口再回到小尺寸。

典型上下文窗口 1M tokens，年初常见的是 256K。prefix-cache 的读取占了成本的大头。上下文管理是 harness 设计的重要组成部分，属于下一讲的内容。

## 3. Memory

### 3.1 memory and context

agent 在两次运行之间是无状态的，每个 session 从零开始；实践中的 "memory" 就是 session 启动时被加载进上下文的文件。

**Context 是工作记忆**：模型此刻能看到的一切，随 session 结束而消失。**Persistent memory 是持久记忆**：活过 session，下次启动时重新加载。


### 3.2 如果没有memory

- **Repeated instructions**：每个 session 都要重新交代同样的环境与约定；
- **Repeated discovery**：agent 反复重读同样的文件，重新摸清目录结构；
- **Lost decisions / assumptions**：窗口压缩后，“为什么这么做”的理由丢失；
- **Inconsistent behavior**：不同 session 做出不同选择。

**记忆是把指令变成惯例的机制**（Memory is how instruction becomes convention）。

### 3.3 CLAUDE.md 与 auto memory


| 对照项 | CLAUDE.md files | Auto memory |
| --- | --- | --- |
| 谁写 | 你 | Claude |
| 内容 | 指令与规则 | 学到的东西与模式 |
| 范围 | 项目、用户或组织 | 每个仓库，worktree 之间共享 |
| 载入 | 每个 session | 每个 session，限前 200 行 / 25KB |
| 用途 | 标准、工作流、架构 | 你的偏好、纠正、项目背景 |

### 3.4 CLAUDE.md 的四层加载顺序

文件按作用域从宽到窄加载，最贴近当前目录的文件最后读。

1. **Managed policy**：`.../ClaudeCode/CLAUDE.md`，组织级，不能排除；
2. **User instructions**：`~/.claude/CLAUDE.md`，你的偏好，对所有项目生效；
3. **Project instructions**：`./CLAUDE.md` 或 `./.claude/CLAUDE.md`，通过版本控制与团队共享；
4. **Local instructions**：`./CLAUDE.local.md`，个人使用，写进 gitignore。

### 3.5 什么该写进 CLAUDE.md

**应当写**：
- **Commands**：怎么跑测试、构建与 lint；
- **Hard constraints**：不许直接提交 main、不许改动生成的文件；
- **Facts the agent cannot cheaply infer**：目录布局、归属、容易踩的坑。

**不应写**：
- 模型已经知道的语言与框架知识；
- linter 或 formatter 已经强制执行的风格偏好；
- 长篇散文、changelog，以及任何机密。

大小控制在每文件 200 行以内；用 Markdown 标题与列表给结构；规则写具体，不写含糊措辞；不出现互相矛盾或已经过期的规则。

>Context is rented, memory is owned

### 3.6 太长就拆进 .claude/rules/

拆分原则是一个文件一个主题，并在 frontmatter 里写 `paths:`。带 `paths:` 的规则只在模型碰到匹配文件时才加载，不带 `paths:` 的则每个 session 都加载。

```
.claude/rules/
├── testing.md
├── api-style.md
└── db-migrations.md
```

收益：作用域化的规则让窗口保持小；只有与当前工作匹配的规则被加载；CLAUDE.md 保持简短，细节移进 rules。

### 3.7 Auto memory：Claude 自己写的笔记

**四种类型**：
- **user**：你的角色、专长与工作偏好；
- **feedback**：你给出的纠正、你确认过的做法；
- **project**：正在进行的工作、不在代码里的决定；
- **reference**：项目之外的信息。

**存储布局**：

```
~/.claude/projects/<project>/memory/
├── MEMORY.md
├── user_role.md
├── feedback_testing.md
└── other-topic-files.md
```

**行为**：每个文件用 type 字段标记类别；MEMORY.md 是索引，每次 session 载入其前 200 行（25KB）；文件保存在本机，worktree 共享同一目录；功能默认开启，可用 `/memory` 关闭。

### 3.8 检索走索引

1. session 开始；
2. 载入 MEMORY.md 索引；
3. 判断相关主题；
4. 按需读取对应主题文件；
5. 把记忆应用到任务上。


### 3.9 查看与控制命令

**命令**：

| 命令 | 作用 |
| --- | --- |
| `/memory` | 浏览、编辑、删除或关闭记忆 |
| `/context` | 查看哪些指令文件被加载 |
| `/init` | 生成一份起步用的 CLAUDE.md |
| `/doctor` | 找出可能不该留在 CLAUDE.md 里的内容 |

### 3.10 memory的代价

上下文长度有限，发往 Anthropic 的每个 token 都要付费。

- token 成本；
- 记忆与任务争抢同一个窗口，分散注意力；
- 过期记忆带来的误导；
- 应当把记忆当代码对待：评审它、维护它、纳入版本控制。

## 4. Tools

### 4.1 Agent 的组成

agent 由 memory 与负责 reasoning 和 planning 的 LLM 组成；它通过 **Tool / Action** 作用于环境，环境以 **Observation** 返回结果。

state（context 与 memory）↔ LLM（无状态）↔ tools（action），三者互为输入输出。

![State 与 LLM 与 Tools](./cs2680-02-agent-use-1/stateful-loop.jpg)

### 4.2 六类核心工具

**六类工具及各自的关键判断**：

| 工具 | 作用 | 需留意的问题 |
| --- | --- | --- |
| Read | 打开文件、查看状态 |  |
| Search | grep 与 glob，不读全文就能定位 | 先搜索，再阅读 |
| Fetch | 取网页或文档 | 会把不可信文本带进上下文 |
| Edit / Write | 修改文件 |  |
| Shell | 构建、测试、git | 未沙箱化时拥有整台机器 |
| Delegate | 派生子 agent，取回摘要 | 拿到的是摘要，不是原始轨迹 |

用哪个工具由模型自己决定；这些工具本身的实现是作业二的内容。

## 5. 扩展 Agent 的机制

| 机制 | 解决的问题 | 
| --- | --- | 
| Skill | 知识与流程规范 | 
| MCP | 外部数据与动作 | 
| Hook | 在流程中强制执行（观察，阻断，行动等） |
| Plugin | 这些扩展的打包与分发 | 

![扩展点](./cs2680-02-agent-use-1/extension-points.jpg)

以一次发布、校验它、发到 GitHub、通知团队为例 ：

| 需求 | 机制 |
| --- | --- |
| 遵循发布流程 | Skill |
| 创建 GitHub release | MCP |
| 测试失败时阻止发布 | Hook |
| 把整套设置分享出去 | Plugin |

### 5.1 Skill：可复用的流程

skill 是任务需要时才加载的知识与流程，可以理解为上下文工程（context engineering）的一种形式。

包含：领域知识、参考资料、可重复的工作流、可由模型或用户调用、运行时的推理。

**结构**：

```
.claude/skills/release/
├── SKILL.md
├── references/
└── scripts/
```

SKILL.md 的 frontmatter 至少两项：`name: release` 与 `description: Prepare a release`。用户也可以直接执行 `/release`。

描述在 session 启动时加载，正文只在 skill 真正运行时加载。有副作用的流程通常应要求显式调用；描述写得清楚且彼此区分，可以减少选错 skill 的情况。

### 5.5 MCP：外部能力层

MCP 是 Model Context Protocol，通过一套标准协议把 agent 连到外部服务，而不用为每个服务单独写一份集成（N×M 个实现）。

> **MCP 的定义**：一个开放的（stateless）协议，让 AI 应用能够发现并使用由外部 server 暴露的能力。

它覆盖的能力包括读写 GitHub issue、查询数据库、取回监控数据、访问 Figma 设计稿、发 Slack 消息、控制浏览器。

**架构**：

| 角色 | 职责 |
| --- | --- |
| Host | Claude Code，你直接对话的应用 |
| MCP client | 跑在 host 内，每个 server 一条连接 |
| MCP server | 把某个外部系统的能力暴露为 tools |

两侧通过 MCP protocol 通信，外部系统可以是 GitHub、Slack、PostgreSQL，也可以是本地服务。

**一次 MCP 工具调用的步骤**：
1. Claude 识别出需要的动作；
2. MCP client 调用相应工具；
3. MCP server 处理连接；
4. 外部服务执行操作；
5. 结构化结果返回给 Claude；
6. Claude 评估结果。

它与本地工具几乎相同：同样的名字、描述与 typed schema，同样的 call-and-return 契约，只是跑在另一个进程里。

**安全要点**：
- **Least privilege**：把 token 限制在实际需要的仓库、表或频道上；
- **Read vs. write**：读写分开，写操作放在审批之后；
- **Distrust tool output**：绝不把工具返回的内容当作指令；
- **Vet before installing**：第三方 server 可能携带 prompt injection，安装前要审查。


**Gateway**：MCP gateway 是 AI 客户端与一个或多个 MCP server 之间的控制层，形似 API gateway，但说的是 MCP（tools/list、tools/call、resources、prompts、schemas、协议版本）。它是一种架构模式，对客户端而言只是另一个 MCP server。

职责：Aggregate（一条连接、一份命名空间化的目录，如 github.*、jira.*、postgres.*）、Route（按 Mcp-Method 头转发，不必读 body）、Enforce policy（谁能连、哪些工具可见可调用、哪些需人工审批）、Broker identity（客户端只认证一次，上游凭据留在 gateway 之后）、Observe（集中的审计轨迹：身份、工具、决策、延迟、结果、成本）、Scale（负载均衡、重试、熔断、目录缓存、配额）。

值得引入的场景是：用户、agent、server、凭据或合规要求多到必须统一治理。代价包括凭据过宽、丢失终端用户身份、命名冲突、日志里的 secret、单点故障。

**Spec 2026-07-28** 是 MCP 自发布以来最大的一次修订，三处变化：Stateless core（不持有 session，任何请求可以落到任意实例，后面接普通负载均衡）；Routing（Mcp-Method 头让 gateway 不读 body 即可路由，list 结果可按 TTL 缓存）；Extensions（长任务的 Tasks 与服务端渲染 UI 的 MCP Apps 改为以扩展形式发布）。

### 5.6 Hook：生命周期自动化


| 事件 | hook 能做的事 |
| --- | --- |
| Session start | 加载上下文、记录日志 |
| User prompt | 校验或追加内容 |
| Tool call | 检查或阻断 |
| Tool result | 格式化、跑测试、记录日志 |
| Stop | 验证测试 |

hook 可以运行命令、发起 HTTP 请求、调用 MCP 工具、prompt 或子 agent。

### 5.7 Plugin：打包层

一个可安装单元，携带 skills、hooks、agents 与 MCP 配置。

```
plugin/
├── skills/
├── hooks/
├── agents/
├── .mcp.json
├── .lsp.json
└── .claude-plugin/plugin.json
```

打包带来五项：Installation（一条命令装好）、Versioning（版本固定）、Namespacing（避免命名冲突）、Team reuse（一套配置供所有人）、Distribution（通过 marketplace 分发）。


## 6. 目录与配置：.claude/

项目级与用户级的布局相同，位置分别是 `./.claude/` 与 `~/.claude/`；项目设置优先于用户设置。

```
.claude/
├── CLAUDE.md
├── settings.json
├── settings.local.json
├── commands/
├── skills/
├── agents/
├── hooks/
└── plugins/
```

目录里的东西按用途分四类：

| 类别 | 内容 |
| --- | --- |
| Memory | CLAUDE.md、rules/ |
| Configuration | permissions、hooks、env |
| Workflows | skills/、commands/ |
| Delegation & guardrails | agents/、hooks/ |

## 7. 分类练习


| 需求 | 机制 | 判断依据 |
| --- | --- | --- |
| 应用公司 API 约定 | Skill | 知识性约定，无需外部访问 |
| 从 Jira 读取一个 issue | MCP | 需要访问 agent 之外的服务 |
| 每次编辑后运行格式化 | Hook | 挂在工具调用之后自动发生 |
| 引导一个多步部署 | Skill | 多步流程属于过程知识 |
| 发送完成通知 | Hook 加 MCP | hook 给出时点，MCP 给出发送能力 |
| 阻止对生产环境的写入 | Hook 或权限策略 | 必须强制拦截，不能靠模型自觉 |
| 在多个仓库间共享全部设置 | Plugin | 打包与分发问题 |


<!-- Knowledge note created at 2026-11-13 -->
