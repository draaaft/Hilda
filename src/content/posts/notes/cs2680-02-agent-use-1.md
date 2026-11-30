---
title: CS2680 笔记 02：How Claude Code Works
description:
pubDate: 2026-11-13
---

本讲的主线是：先把一次 prompt 拆成 agentic loop，再看循环里被反复读写的状态（context），接着看它如何跨 session 延续（memory），最后看 agent 怎样获得动手能力与扩展能力（tools 与四种机制）。这五件事理清了，Claude Code 的行为基本可以还原。讲者为 Juncheng Yang，课程信息见 course.agentic-system.org。*P1*

## 1. Agentic Loop

### 1.1 一次输入换来的不是一次回答

**一次用户输入会触发多次模型调用与多次工具执行**，而不是一个单一的请求。*P6*

**三个参与方**：*P6*
- **harness**：Claude Code 本体，负责组织上下文、解析动作、检查权限、执行工具；
- **model**：Claude，只负责按当前上下文生成下一步动作；
- **your machine**：真正执行命令、读写文件的那台机器。

**循环的三步**：*P6*
1. **Gather context**：收集 prompt、文件内容与上一轮的工具结果；
2. **Generate action**：模型给出一个工具调用，例如 bash、read、edit；
3. **Run tool**：工具在机器上执行，产生测试输出，模型重新读取状态。

三步不断重复，每一步都以“上一轮返回了什么”为条件；退出条件是任务完成，而不是轮数用尽。*P6, P13*

![Agentic Loop](./cs2680-02-agent-use-1/agentic-loop.jpg)

### 1.2 一次 prompt 展开成交替链

一次用户轮次展开为推理与执行交替的链：U（prompt）→ M1（inference）→ T1（tool）→ M2（inference）→ T2（tool）→ Mn（inference）→ A（answer）。*P10*

课件给出的真实链是：pytest → read session.py → grep create_session → edit session.py → pytest → all green。其中每一次工具调用的结果都成为下一次推理的输入条件。*P10*

> **循环的四个环节**：Prompt + context → Model proposes → Harness executes → Result folds into context，直到任务完成。*P13*

### 1.3 Model 提议，Harness 执行

模型只能发出请求，例如 `Bash("pytest")`。harness 拿到请求后负责解析、检查权限并执行；执行发生在你的机器上，产出 stdout 与 stderr，再由 harness 整理成 **tool_result** 回填进模型的上下文。*P9*

> **模型的输出不等于执行结果**：模型从未直接读过文件，也从未直接跑过命令，它读到的永远是 harness 写回上下文的文本。*P9*

### 1.4 权限层：意图与执行之间的关卡

工具请求只是一个 proposal，需要你或另一个模型批准。*P11*

**四种模式**：Manual、Accept Edits、Bypass permission、Auto（由一个小模型检查）。**三种出口**：allowed（命令执行）、ask（先确认）、denied（什么也不发生）。*P11*

课件用 `Bash("rm -rf build/")` 说明同一请求在不同模式下可能被直接执行、被拦下询问、或被拒绝。权限层的位置决定了 agent 的能力边界：它能提议任何事，但只有被允许的事才会发生。*P11*

## 2. Context

### 2.1 输入第一个字符之前，上下文已有 10k+ tokens

**六个组成部分**：*P7*

| 层 | 内容 | 来源 |
| --- | --- | --- |
| SYSTEM | Claude Code 的指令 | harness |
| PROJECT | 环境信息 | harness |
| MEMORY | 持久化的项目与用户笔记，例如 CLAUDE.md | 磁盘文件 |
| TOOLS | Read、Edit、Bash、Glob、Grep、Web、Agent | 工具定义 |
| SKILLS / MCP | 名字与描述 | 技能与外部服务 |
| USER | 你的输入，例如 "Fix the failing auth test" | 你 |

**一次会话的 token 账本**：*P7*

| 项目 | tokens | 占比 |
| --- | --- | --- |
| System tools | 24.5k | 2.4% |
| System prompt | 10.4k | 1.0% |
| Messages | 7.9k | 0.8% |
| Skills | 4.4k | 0.4% |
| Autocompact buffer | 33k | 3.3% |
| Free space | 919.8k | 92.0% |
| System tools (deferred) | 18.1k | 未计 |

前四项合计约 47.2k，与窗口显示的已用 47.1k 吻合；已用的 47.1k、预留的 33k 与空闲的 919.8k 相加约等于 1M，账面对得上。工具定义 24.5k 是最大的固定开销，约是系统提示的两倍。autocompact buffer 不计入已用，它是为压缩预留的余量。

> [!NOTE] SKILLS 与 MCP 一开始只有名字和描述
> 技能与 MCP 条目在 session 启动时只加载名字与描述，全文要等模型真正伸手去取时才载入。这条懒加载是后面理解 skill 上下文成本的前提。

### 2.2 它不发送你的仓库

仓库留在磁盘上，模型按需取用切片：先判断“我需要什么”，再用 `Grep("authentication")` 搜索，只有少量命中的行返回，这些行才进入上下文。*P8*

因此上下文里有什么，由 harness 的检索动作决定，与仓库的规模无关。把整个代码库塞进窗口的做法在这里是被明确否定的设计。*P8*

### 2.3 上下文只增不减，直到被压缩

每次请求都在前一次的基础上追加：模型回复、文件内容、命令输出。尺寸累积到阈值后触发 **compaction**：把旧轨迹摘要，重新注入 CLAUDE.md 与 memory，窗口再回到小尺寸。*P12*

课件给的量级是：典型上下文窗口 1M tokens，年初常见的是 256K。上下文不免费，prefix-cache 的读取占了成本的大头。上下文管理是 harness 设计的重要组成部分，属于下一讲的内容。*P12*

## 3. Memory

### 3.1 两种记忆的界线

agent 在两次运行之间是无状态的，每个 session 从零开始；实践中的 "memory" 就是 session 启动时被加载进上下文的文件。*P16*

**Context 是工作记忆**：模型此刻能看到的一切，随 session 结束而消失。**Persistent memory 是持久记忆**：活过 session，下次启动时重新加载。*P16*

**每一次创建记忆，都是在决定什么内容会被永久重读。** *P16*

### 3.2 为什么需要记忆：四种失效模式

- **Repeated instructions**：每个 session 都要重新交代同样的环境与约定；
- **Repeated discovery**：agent 反复重读同样的文件，重新摸清目录结构；
- **Lost decisions / assumptions**：窗口压缩后，“为什么这么做”的理由丢了；
- **Inconsistent behavior**：不同 session 做出不同选择。*P17*

**记忆是把指令变成惯例的机制**（Memory is how instruction becomes convention）。*P17*

### 3.3 两套系统：CLAUDE.md 与 auto memory

两套系统都在每次 session 开始时载入上下文，区别在于谁写、写什么、作用范围多大。*P18-19*

| 对照项 | CLAUDE.md files | Auto memory |
| --- | --- | --- |
| 谁写 | 你 | Claude |
| 内容 | 指令与规则 | 学到的东西与模式 |
| 范围 | 项目、用户或组织 | 每个仓库，worktree 之间共享 |
| 载入 | 每个 session | 每个 session，限前 200 行 / 25KB |
| 用途 | 标准、工作流、架构 | 你的偏好、纠正、项目背景 |

### 3.4 CLAUDE.md 的四层加载顺序

文件按作用域从宽到窄加载，最贴近当前目录的文件最后读。*P20*

1. **Managed policy**：`.../ClaudeCode/CLAUDE.md`，组织级，不能排除；
2. **User instructions**：`~/.claude/CLAUDE.md`，你的偏好，对所有项目生效；
3. **Project instructions**：`./CLAUDE.md` 或 `./.claude/CLAUDE.md`，通过版本控制与团队共享；
4. **Local instructions**：`./CLAUDE.local.md`，个人使用，写进 gitignore。

### 3.5 什么该写进 CLAUDE.md

**应当写**：*P21*
- **Commands**：怎么跑测试、构建与 lint；
- **Hard constraints**：不许直接提交 main、不许改动生成的文件；
- **Facts the agent cannot cheaply infer**：目录布局、归属、容易踩的坑。

**不应写**：*P21*
- 模型已经知道的语言与框架知识；
- linter 或 formatter 已经强制执行的风格偏好；
- 长篇散文、changelog，以及任何机密。

**四条写作标准**：大小控制在每文件 200 行以内；用 Markdown 标题与列表给结构；规则写具体，不写含糊措辞；不出现互相矛盾或已经过期的规则。*P21*

> **Context 是租来的，memory 是自己的**（Context is rented, memory is owned），所以要审慎决定自己拥有什么。*P21*

### 3.6 太长就拆进 .claude/rules/

拆分原则是一个文件一个主题，并在 frontmatter 里写 `paths:`。带 `paths:` 的规则只在模型碰到匹配文件时才加载，不带 `paths:` 的则每个 session 都加载。*P22*

```
.claude/rules/
├── testing.md
├── api-style.md
└── db-migrations.md
```

收益有三条：作用域化的规则让窗口保持小；只有与当前工作匹配的规则被加载；CLAUDE.md 保持简短，细节移进 rules。*P22*

### 3.7 Auto memory：Claude 自己写的笔记

**四种类型**：*P23*
- **user**：你的角色、专长与工作偏好；
- **feedback**：你给出的纠正、你确认过的做法；
- **project**：正在进行的工作、不在代码里的决定；
- **reference**：项目之外的信息。

**存储布局**：*P23*

```
~/.claude/projects/<project>/memory/
├── MEMORY.md
├── user_role.md
├── feedback_testing.md
└── other-topic-files.md
```

**行为**：每个文件用 type 字段标记类别；MEMORY.md 是索引，每次 session 载入其前 200 行（25KB）；文件保存在本机，worktree 共享同一目录；功能默认开启，可用 `/memory` 关闭。*P23*

### 3.8 检索走索引

1. session 开始；
2. 载入 MEMORY.md 索引；
3. 判断相关主题；
4. 按需读取对应主题文件；
5. 把记忆应用到任务上。*P24*

索引常驻，主题文件按需读取，于是窗口里只留下任务真正需要的那一份。*P24*

### 3.9 四条查看与控制命令

**四条命令**：*P25*

| 命令 | 作用 |
| --- | --- |
| `/memory` | 浏览、编辑、删除或关闭记忆 |
| `/context` | 查看哪些指令文件被加载 |
| `/init` | 生成一份起步用的 CLAUDE.md |
| `/doctor` | 找出可能不该留在 CLAUDE.md 里的内容 |

### 3.10 记忆的代价

约束有两条：上下文长度有限，发往 Anthropic 的每个 token 都要付费。*P26*

- 每个永久 token 都是租金，在每次 session 开始时要付一遍；
- 记忆与任务争抢同一个窗口；
- 过期记忆比没有记忆更糟，它会主动误导；
- 应当把记忆当代码对待：评审它、修剪它、纳入版本控制。*P26*

## 4. Tools

### 4.1 Agent 的组成

agent 由 memory 与负责 reasoning 和 planning 的 LLM 组成；它通过 **Tool / Action** 作用于环境，环境以 **Observation** 返回结果。tools 与 memory 共同决定了 agent 的能力。*P14, P27*

同一件事换一种画法：state（context 与 memory）↔ LLM（无状态）↔ tools（action），三者互为输入输出。*P15*

![State 与 LLM 与 Tools](./cs2680-02-agent-use-1/stateful-loop.jpg)

### 4.2 六类核心工具

**六类工具及各自的关键判断**：*P28*

| 工具 | 作用 | 需要记住的判断 |
| --- | --- | --- |
| Read | 打开文件、查看状态 | 最常用的工具 |
| Search | grep 与 glob，不读全文就能定位 | 先搜索，再阅读 |
| Fetch | 取网页或文档 | 会把不可信文本带进上下文 |
| Edit / Write | 修改文件 | 第一个有后果的工具 |
| Shell | 构建、测试、git | 未沙箱化时拥有整台机器 |
| Delegate | 派生子 agent，取回摘要 | 拿到的是摘要，不是原始轨迹 |

用哪个工具由模型自己决定，不需要你逐步指定；这些工具本身的实现是作业二的内容。*P28*

## 5. 扩展 Agent 的四种机制

### 5.1 四种机制，四个不同的问题

四种机制解决四类不同的问题，它们不能互相替代。*P30*

| 机制 | 解决的问题 | 一句话概括 |
| --- | --- | --- |
| Skill | agent 该怎样完成一个任务 | 决定 how |
| MCP | agent 能触达哪些外部数据与动作 | 向外够 |
| Hook | 在生命周期事件上自动发生什么 | 强制执行 |
| Plugin | 这些扩展怎样打包与分发 | 分发 |

> [!NOTE] 判断该用哪种机制，只看它属于哪一类问题
> 知识性与流程性的东西归 skill；需要连到模型与本地文件之外的服务归 MCP；需要在某个时点自动发生、必要时可阻断的归 hook；把以上配置整体复用到别处的归 plugin。

### 5.2 挂载点

每个机制挂在循环的不同位置。*P31*

| 阶段 | 挂载 |
| --- | --- |
| 用户请求 | hook 可校验或追加内容 |
| 模型推理 | skill 提供知识与流程 |
| 工具选择 | MCP 提供外部工具 |
| 工具执行 | hook 可检查或阻断 |

hook 能在循环的任意阶段观察、阻断或反应；plugin 把 skills、MCP server 与 hooks 打成一个可安装单元。*P31*

![扩展点](./cs2680-02-agent-use-1/extension-points.jpg)

### 5.3 一个贯穿的例子：发布流程

准备一次发布、校验它、发到 GitHub、通知团队，四件事分别落在四种机制上。*P32*

| 需求 | 机制 |
| --- | --- |
| 遵循发布流程 | Skill |
| 创建 GitHub release | MCP |
| 测试失败时阻止发布 | Hook |
| 把整套设置分享出去 | Plugin |

### 5.4 Skill：可复用的流程

skill 是任务需要时才加载的知识与流程，可以理解为上下文工程（context engineering）的一种形式。*P33*

**一个 skill 承载什么**：领域知识、参考资料、可重复的工作流、可由模型或用户调用、运行时的推理。*P33*

**结构**：*P34*

```
.claude/skills/release/
├── SKILL.md
├── references/
└── scripts/
```

SKILL.md 的 frontmatter 至少两项：`name: release` 与 `description: Prepare a release`。description 控制“被发现”，正文存放流程；辅助文件补充参考资料与脚本；用户也可以直接执行 `/release`。*P34*

**流程示例的五步**：读发布说明 → 确认版本 → 跑测试 → 准备 commit → 发布前询问。*P34*

**两种调用方式与成本**：*P35*
- **Model-invoked**：描述与任务匹配时，模型自己加载；
- **User-invoked**：用户显式执行 `/<skill-name>`。

描述在 session 启动时加载，正文只在 skill 真正运行时加载。有副作用的流程通常应要求显式调用；描述写得清楚且彼此区分，可以减少选错 skill 的情况。*P35*

### 5.5 MCP：外部能力层

MCP 是 Model Context Protocol，通过一套标准协议把 agent 连到外部服务。它存在的理由是集成矩阵问题：没有它，每个 AI 客户端都要为每个服务单独写一份集成（N×M 个实现）。*P36, P45*

> **MCP 的定义**：一个开放的（stateless）协议，让 AI 应用能够发现并使用由外部 server 暴露的能力。*P45*

它覆盖的能力包括读写 GitHub issue、查询数据库、取回监控数据、访问 Figma 设计稿、发 Slack 消息、控制浏览器。这些能力既不在模型里，也不在本地文件里。*P36*

**架构**：*P46*

| 角色 | 职责 |
| --- | --- |
| Host | Claude Code，你直接对话的应用 |
| MCP client | 跑在 host 内，每个 server 一条连接 |
| MCP server | 把某个外部系统的能力暴露为 tools |

两侧通过 MCP protocol 通信，外部系统可以是 GitHub、Slack、PostgreSQL，也可以是本地服务。*P46*

**一次 MCP 工具调用的六步**：*P37*
1. Claude 识别出需要的动作；
2. MCP client 调用相应工具；
3. MCP server 处理连接；
4. 外部服务执行操作；
5. 结构化结果返回给 Claude；
6. Claude 评估结果。

它与本地工具几乎相同：同样的名字、描述与 typed schema，同样的 call-and-return 契约，区别只是跑在另一个进程里。协议只负责搬运调用，是否调用仍由 agent 决定。*P37*

**三个原语**：*P47*

| 原语 | 含义 | 例子 |
| --- | --- | --- |
| Tools | Claude 可调用的动作 | `create_issue(...)` |
| Resources | 可读数据，例如一个 issue、一份 schema | `github://issues/123` |
| Prompts | server 暴露的可复用提示模板 | `triage_issue(...)` |

prompt 返回的是指令，例如：查看 issue #123、判断是否可复现、按高严重度评估、给出负责人与下一步。prompts 由用户控制，应用可以把它们呈现为命令或菜单项，在 Claude Code 里就是带命名空间的斜杠命令，如 `/mcp__github__triage_issue 123 high`。*P47*

三者协作的一个例子：用户说 "Triage issue #123 and assign it if it is a critical authentication bug"，prompt 给出组织的分诊流程，resource 给出 issue 内容，tool（`get_related_errors`）取回诊断信息。*P48*

**四条安全要点**：*P49*
- **Least privilege**：把 token 限制在实际需要的仓库、表或频道上；
- **Read vs. write**：读写分开，写操作放在审批之后；
- **Distrust tool output**：绝不把工具返回的内容当作指令；
- **Vet before installing**：第三方 server 可能携带 prompt injection，安装前要审查。

**连接前先问：这个 server 能读什么，能改什么。** *P49*

**Gateway**：MCP gateway 是 AI 客户端与一个或多个 MCP server 之间的控制层，形似 API gateway，但说的是 MCP（tools/list、tools/call、resources、prompts、schemas、协议版本）。它是一种架构模式，对客户端而言只是另一个 MCP server。*P50*

六项职责：Aggregate（一条连接、一份命名空间化的目录，如 github.*、jira.*、postgres.*）、Route（按 Mcp-Method 头转发，不必读 body）、Enforce policy（谁能连、哪些工具可见可调用、哪些需人工审批）、Broker identity（客户端只认证一次，上游凭据留在 gateway 之后）、Observe（集中的审计轨迹：身份、工具、决策、延迟、结果、成本）、Scale（负载均衡、重试、熔断、目录缓存、配额）。*P51*

值得引入的场景是：用户、agent、server、凭据或合规要求多到必须统一治理。它同时是一条新的信任边界，代价包括凭据过宽、丢失终端用户身份、命名冲突、日志里的 secret、单点故障。*P51*

**Spec 2026-07-28** 是 MCP 自发布以来最大的一次修订，三处变化：Stateless core（不持有 session，任何请求可以落到任意实例，后面接普通负载均衡）；Routing（Mcp-Method 头让 gateway 不读 body 即可路由，list 结果可按 TTL 缓存）；Extensions（长任务的 Tasks 与服务端渲染 UI 的 MCP Apps 改为以扩展形式发布）。*P52*

### 5.6 Hook：生命周期自动化

一次 session 从左向右推进，hook 挂在被标出的每个事件上。*P38*

| 事件 | hook 能做的事 |
| --- | --- |
| Session start | 加载上下文、记录日志 |
| User prompt | 校验或追加内容 |
| Tool call | 检查或阻断 |
| Tool result | 格式化、跑测试、记录日志 |
| Stop | 验证测试 |

模型推理不是事件，不能挂 hook。hook 可以运行命令、发起 HTTP 请求、调用 MCP 工具、prompt 或子 agent。*P38*

### 5.7 Plugin：打包层

一个可安装单元，携带 skills、hooks、agents 与 MCP 配置。*P39*

```
plugin/
├── skills/
├── hooks/
├── agents/
├── .mcp.json
├── .lsp.json
└── .claude-plugin/plugin.json
```

打包带来五项：Installation（一条命令装好）、Versioning（版本固定）、Namespacing（避免命名冲突）、Team reuse（一套配置供所有人）、Distribution（通过 marketplace 分发）。plugin 是把一套能用的配置变成别人能装的东西。*P39*

### 5.8 四者如何协作

skill 提供知识与流程，交给 Claude 做推理与工具调用；Claude 通过 MCP 触达 GitHub、Slack、数据库；hook 在每次工具调用前后触发；plugin 把 skill、MCP 配置与 hooks 打包，供别处安装。*P40*

## 6. 目录与配置：.claude/

项目级与用户级的布局相同，位置分别是 `./.claude/` 与 `~/.claude/`；项目设置优先于用户设置。*P41*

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

目录里的东西按用途分四类：*P41*

| 类别 | 内容 |
| --- | --- |
| Memory | CLAUDE.md、rules/ |
| Configuration | permissions、hooks、env |
| Workflows | skills/、commands/ |
| Delegation & guardrails | agents/、hooks/ |

## 7. 分类练习

课件给了一组需求，要求逐条判断该落到哪种机制，并说明为什么其余机制不合适。*P42*

| 需求 | 机制 | 判断依据 |
| --- | --- | --- |
| 应用公司 API 约定 | Skill | 知识性约定，无需外部访问 |
| 从 Jira 读取一个 issue | MCP | 需要访问 agent 之外的服务 |
| 每次编辑后运行格式化 | Hook | 挂在工具调用之后自动发生 |
| 引导一个多步部署 | Skill | 多步流程属于过程知识 |
| 发送完成通知 | Hook 加 MCP | hook 给出时点，MCP 给出发送能力 |
| 阻止对生产环境的写入 | Hook 或权限策略 | 必须强制拦截，不能靠模型自觉 |
| 在多个仓库间共享全部设置 | Plugin | 属于打包与分发问题 |

一句话索引：skill 管知识与流程，MCP 管外部访问，hook 管事件自动化，plugin 管打包与分发。*P42*

---

## 自测题

### A. 关于 Agentic Loop

### **A1.** 一次用户输入对应几次模型推理？中间还发生什么？
#### 答案
可能有很多次。每次推理产出一次工具调用，工具结果回到上下文后再推理一次，如此交替直到任务完成，最后那次推理产出回答。

### **A2.** 模型输出 `Bash("rm -rf build/")` 之后，到命令真正执行，中间经过哪几个环节？
#### 答案
harness 解析请求并检查权限，权限层给出 allowed、ask 或 denied；allowed 才上机执行，stdout 与 stderr 作为 tool_result 回填上下文。

### **A3.** 为什么“模型读了你的仓库”这个说法不准确？
#### 答案
模型只看到 harness 写进上下文的文本。读文件由 Read、Grep 等工具执行，结果以文本形式返回，仓库本身始终留在磁盘上。

### **A4.** 循环的退出条件是什么？
#### 答案
任务完成。循环按“上一轮返回什么”推进，不按固定轮数推进。

### B. 关于 Context

### **B1.** 输入第一个字符之前，上下文里有哪六类内容？
#### 答案
系统指令、项目环境、记忆（如 CLAUDE.md）、工具定义、技能与 MCP 的名字和描述、以及用户输入。

### **B2.** 这套 token 账本里最大的固定开销是哪一项？为什么值得注意？
#### 答案
System tools，24.5k，约是 System prompt（10.4k）的两倍。它说明工具定义本身就很贵，工具数量与 schema 长度直接影响可用窗口。

### **B3.** 技能与 MCP 条目在 session 启动时载入多少内容？什么时候补全？
#### 答案
只有名字与描述；模型真正取用某个技能或工具时才载入全文。

### **B4.** compaction 做了什么？为什么说它是 harness 设计的重要部分？
#### 答案
把旧轨迹摘要，重新注入 CLAUDE.md 与 memory，让窗口回到小尺寸。上下文不断增长且计费，管理它直接决定成本与可用上下文，因此属于 harness 的核心设计。

### **B5.** 上下文成本的主要来源是什么？
#### 答案
课件表述为 prefix-cache 的读取占成本的大头；此外每个 token 在每次 session 都要重付。

### C. 关于 Memory

### **C1.** 工作记忆与持久记忆的界线在哪里？
#### 答案
是否活过 session。context 随 session 结束消失，persistent memory 下次启动重新加载。

### **C2.** 四种需要记忆的失效模式是什么？
#### 答案
重复交代指令、重复探索目录、决定与假设丢失、行为不一致。

### **C3.** CLAUDE.md 的四层加载顺序是哪四层？哪一层不能排除？
#### 答案
Managed policy、User instructions、Project instructions、Local instructions。Managed policy 是组织级，不能排除。加载从宽到窄，最贴近目录的读得最晚。

### **C4.** 哪三类内容不该写进 CLAUDE.md？
#### 答案
模型已经知道的语言与框架知识、linter 或 formatter 已强制的风格、长篇散文与 changelog 与任何机密。

### **C5.** `.claude/rules/` 里 `paths:` frontmatter 改变了什么？
#### 答案
改变加载时机。带 `paths:` 的规则只在模型碰到匹配文件时加载；不带 `paths:` 的仍是每个 session 加载。

### **C6.** auto memory 有哪四类？MEMORY.md 的角色和载入上限是什么？
#### 答案
user、feedback、project、reference。MEMORY.md 是索引，每次 session 载入前 200 行（25KB）。

### D. 关于工具与扩展机制

### **D1.** 六类核心工具中，哪一个被称为“第一个有后果的工具”？为什么？
#### 答案
Edit / Write。读、搜、取都只影响上下文，写文件才第一次改变外部世界。

### **D2.** Fetch 与 Delegate 各自的隐患是什么？
#### 答案
Fetch 会把不可信文本带进上下文；Delegate 返回的是摘要，原始轨迹不会进入上下文。

### **D3.** 判断下列需求该用哪种机制。
- 把团队的分支命名规范固化下来
- 每次修改文件后跑 formatter
- 读取 Linear 上的 ticket
- 让其他仓库复用整套设置
#### 答案
Skill；Hook；MCP；Plugin。

### **D4.** MCP 的 tools、resources、prompts 三者区别？
#### 答案
tools 是可调用的动作；resources 是可读数据，如某个 issue 或 schema；prompts 是 server 暴露的可复用提示模板，由用户控制触发。

### **D5.** MCP 工具与本地工具在调用契约上有差别吗？
#### 答案
几乎没有。名字、描述、typed schema 与 call-and-return 契约都相同，区别只在它跑在另一个进程里。

### **D6.** 为什么模型推理不能挂 hook？
#### 答案
它不是 session 生命周期上的可观测事件。hook 的事件是 session start、user prompt、tool call、tool result、stop。

### **D7.** skill 的 description 与正文各自承担什么，成本如何分布？
#### 答案
description 控制发现，session 启动时加载；正文是流程，只在 skill 真正运行时加载。

### **D8.** MCP gateway 的六项职责是什么？引入它的代价是什么？
#### 答案
Aggregate、Route、Enforce policy、Broker identity、Observe、Scale。代价是新增一条信任边界：凭据过宽、丢失终端用户身份、命名冲突、日志里的 secret、单点故障。

### **D9.** 连接一个第三方 MCP server 之前，应该先问哪两个问题？
#### 答案
这个 server 能读什么，能改什么。

---

## 存疑内容

1. 页脚编号与 PDF 页序不一致：PDF 第 13 页页脚为 16，第 27 页页脚为 31，第 40 页页脚为 45，第 42 页页脚为 49。据此推算，有 7 页未进入这份 PDF（对应页脚 13 至 15、30、44、47 至 48），这些内容无法核对。本笔记的页码一律按 PDF 页序标注。
2. 第 12 页把典型上下文窗口写作 1M tokens，并列举 "Sonnet / Opus / Fable, GPT 5.6"，其中 Fable 与 GPT 5.6 不是公开可查的型号，按课件原文记录，未作核实。
3. 第 18 页只显示了 auto memory 对照表的表头，完整内容在第 19 页，应为分步动画的缘故。
4. 第 44 页起为 optional slides，第 51、52 页带 OPTIONAL 标记。MCP gateway 与 2026-07-28 规范属于选学内容，正文已按选学处理。

<!-- Knowledge note created at 2026-11-13 -->
