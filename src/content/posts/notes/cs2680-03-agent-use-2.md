---
title: CS2680 笔记 03：Multi-agent and Best Practice
description:
pubDate: 2026-11-14
---

上一讲把 Claude Code 拆成 agentic loop、context、memory、tools 与四种扩展机制。这一讲把这些零件放进两个真实插件里看它们如何组合，再讨论怎样用多个 agent 与长任务放大产能，最后回到工程层面：Programming 3.0 的不确定性从哪里来，人应当怎样设计防线。讲者 Juncheng Yang，页码按课件 PDF 页序标注。*P1*

## 1. 同模型，不同工作流

默认工作流只有三步：提需求，直接开写，靠迭代修错。Superpowers 把它展开成四个阶段、七个步骤：*P6*

| 阶段 | 步骤 |
| --- | --- |
| HUMAN | 0 人写下 prompt |
| PLAN | 1 澄清问题；2 批准设计 |
| BUILD | 3 写详细计划；4 测试驱动地实现；5 复查与验证 |
| SHIP | 6 收尾或合并分支 |

![同模型，不同工作流](./cs2680-03-agent-use-2/workflow.jpg)

对比的关键结论只有一句：两个 agent 共用同一个模型、同一套工具，差别全在指令。*P6*

> [!NOTE] 能力与行为要分开看
> 模型与工具决定 agent 能做什么，指令决定它实际怎么做。改进行为的第一步通常不是换模型，而是把流程写下来。

这一点决定了后面所有内容的形态：本讲的两个插件，本质都是把工作流与约束写成可分发的东西。

## 2. Superpowers：把工作流写成技能

安装方式是一条命令：`/plugin install superpowers@claude-plugins-official`。它是一个软件开发插件，仓库在 github.com/obra/superpowers。*P5*

### 2.1 九个技能及其职责

| 技能 | 职责 |
| --- | --- |
| using-superpowers | 规定如何发现与调用技能 |
| brainstorming | 把一个请求变成获批的设计 |
| writing-plans | 把设计拆成具体任务 |
| using-git-worktrees | 建立隔离的工作区 |
| test-driven-development | 强制 red, green, refactor |
| systematic-debugging | 先找根因，再提修复 |
| requesting-code-review | 按计划审阅实现 |
| verification-before-completion | 报告成功之前必须先有证据 |
| finishing-a-development-branch | 合并、提 PR、保留或清理 |

*P7*

### 2.2 仓库结构与组件

```
superpowers/
├── .claude-plugin/   plugin.json
├── hooks/            hooks.json, session-start
├── skills/           using-superpowers/, brainstorming/,
│                     writing-plans/, test-driven-development/
└── tests/
```

组件关系是一个三层向下汇聚的结构：插件本体提供 Plugin metadata、Session hook 与 Skill library，后两者共同决定 Agent behavior。*P8*

插件只是分发的容器，真正提供行为的是技能与钩子。*P8*

### 2.3 一个技能的解剖

```
skills/brainstorming/
├── SKILL.md
├── visual-companion.md
└── scripts
```

SKILL.md 的 frontmatter 写 `name: brainstorming` 与 `description: Use before creative work.`；正文是一个 `## Workflow` 编号列表：*P9*

1. Inspect the project
2. Classify the scope
3. Clarify requirements
4. Compare approaches
5. Present a design
6. Wait for user approval
7. Invoke writing-plans

> **frontmatter 是元数据，正文是 agent 要执行的流程。** *P9*

第 7 步值得单独记住：一个技能可以在结尾点名下一个技能，流程因此串成链，而不是每次都由模型临时决定下一步。

### 2.4 SKILL.md 的六个组成部分

| 组成部分 | 作用 |
| --- | --- |
| name | 稳定的标识符 |
| description | 规定技能在什么情况下适用 |
| Instructions | 要遵循的流程 |
| Checkpoints | 继续之前需要的批准 |
| References | 只在需要时展开的细节 |
| Scripts | 确定性的操作 |

*P10*

一个“流程型技能”还可以规定六件事：入口条件、必需动作、禁止动作、人工审批关卡、验证要求、下一个适用的技能。*P10*

### 2.5 只有技能并不够

技能装好只是让它“可用”，可用并不等于 agent 会去查它。这是整讲的第一个陷阱。*P11*

解决办法是一个 SessionStart 钩子：*P11*

```json
{
  "hooks": {
    "SessionStart": [{
      "matcher": "startup|clear|compact",
      "hooks": [{ "type": "command",
                  "command": "run-hook.cmd",
                  "async": false }]
    }]
  }
}
```

钩子保证三件事：每个 session 都在同一时点触发；在 agent 动手之前跑完；清空与压缩之后重新跑。*P11*

### 2.6 session-start 脚本做了什么

脚本用 Bash 写成，核心动作是读一个“引导技能”并把它的正文塞进上下文：*P12*

```bash
ROOT="$(plugin_root)"
skill="$ROOT/skills/using-superpowers/SKILL.md"
content="$(cat "$skill")"
printf '{"hookSpecificOutput": {
  "hookEventName": "SessionStart",
  "additionalContext": "%s"}}' \
  "$(escape_json "$content")"
```

五步执行顺序：定位已安装的插件，读取引导 SKILL.md，把 Markdown 转义成 JSON，作为 additionalContext 返回，由 Claude Code 加进上下文。*P12*

这条链路是“确定性注入”的样板：技能选择策略不必指望模型自觉，可以在 session 开始时被强制放进窗口。

### 2.7 一次端到端走查

用户只说了一句 “Add authentication”。*P13*

| 顺序 | 发生了什么 |
| --- | --- |
| 1 | Claude Code 启动 session |
| 2 | 钩子读取引导技能 |
| 3 | agent 拿到技能选择策略 |
| 4 | 用户写下 “Add authentication” |
| 5 | agent 载入 brainstorming 并澄清需求 |
| 6 | 用户批准设计 |
| 7 | agent 载入 writing-plans |

之后依次进入实现计划、隔离工作树、测试驱动构建、代码评审、验证、分支整合。*P13*

### 2.8 设计经验：六个问题与六个答案

| 设计问题 | Superpowers 的答案 |
| --- | --- |
| 复杂行为怎样表示 | 拆成小而可组合的技能 |
| agent 怎样记得用它们 | 用 session 钩子注入引导技能 |
| 上下文怎样保持可控 | 任务技能只在相关时加载 |
| 各阶段怎样衔接 | 每个技能自己声明关卡与后继 |
| 用户怎样安装 | 全部打包成一个插件 |
| 每个插件都需要命令或 MCP 吗 | 不需要，只在确实需要时加 |

*P14*

## 3. Caveman：把 token 压缩做成插件

安装方式是先加 marketplace 再装插件：`claude plugin marketplace add JuliusBrussee/caveman`，然后是 `claude plugin install caveman@caveman`。*P15*

### 3.1 为什么要压缩

三个理由与一个实例：*P16*
- **上下文会满**：日志、diff 与工具输出挤占真正要做的事；
- **每一轮都要付钱**：token 既花时间也花钱；
- **事后压缩会丢细节**：等到上下文将满再裁剪，丢掉的正是不该丢的。

实例是 786 行测试输出被压成一句话。原文里 `npm test` 报 `FAIL src/api/client.test.ts`，`client › retries on 5xx`，`connect ETIMEDOUT 10.0.3.8:443` 指向 `client.ts:88`，末尾还有 776 行噪音；压缩后模型读到的是“3 tests fail: ETIMEDOUT at client.ts:88”。*P16*

处理原则是双向压缩，并且把原文保留下来可随时取回。*P16*

### 3.2 压缩发生在两个方向

```
agent input（日志、工具结果、diff、文件）
    → 本地 proxy + engine → model
model → response skill（先前已注入上下文）→ 你读到的东西
```

技能改变模型怎么写，代理改变模型读到什么。*P17*

课件报告的输出 token 减少 65%，但技能本身会抬高输入 token，因此整场 session 的净节省更低。这是厂商标称数字与真实收益之间的差额来源。*P17*

### 3.3 一次运行的七步

1. 钩子记下 ultra 模式；
2. 钩子注入简洁回复的提醒；
3. agent 执行命令（命令来自 LLM）；
4. Caveman 代理压缩嘈杂的测试输出；
5. 模型收到缩减后的上下文；
6. 模型返回简洁诊断；
7. 需要时由 MCP 取回原文。*P18*

### 3.4 插件打包

```
caveman/
├── .claude-plugin/plugin.json
├── skills/            caveman, -commit, -review, -compress, -stats
├── commands/
├── src/hooks/
├── mcp/
├── proxy/
├── engine/
└── agents/
```

清单里注册两个钩子：SessionStart 跑 `caveman-activate.js`，UserPromptSubmit 跑 `caveman-mode-tracker.js`。*P19*

### 3.5 回复技能：让输出不啰嗦

`skills/caveman/SKILL.md` 的正文只有两条清单：*P20*

- **保留**：术语、命令、路径、代码、错误、数字、单位、否定词；
- **移除**：填充词、重复、客套、含糊措辞；短句，主动语态。

它改变的是 agent 怎么表达，不改变它做什么。*P20*

### 3.6 命令就是用户的控制面

| 命令 | 作用 |
| --- | --- |
| `/caveman` | 启用默认的 full 模式 |
| `/caveman ultra` | 最大压缩 |
| `/caveman off` | 关闭该风格 |
| `/caveman-commit` | 简洁的提交信息 |
| `/caveman-review` | 简洁的评审结论 |
| `/caveman-compress` | 压缩一个记忆文件 |
| `/caveman-stats` | session 的 token 统计 |
| `/caveman-help` | 可用操作 |

*P21*

`COMMANDS/CAVEMAN.md` 用 `argument-hint: [lite|full|ultra|off]` 声明参数，正文交代未给等级时用 full，给 off 则关闭。*P21*

### 3.7 钩子让一次选择变持久

| 钩子 | 脚本 | 职责 |
| --- | --- | --- |
| SessionStart | caveman-activate.js | 决定本次 session 的模式；安全地保存状态；把规则作为隐藏上下文注入；压缩后恢复规则；清理旧状态并给出状态行 |
| UserPromptSubmit | caveman-mode-tracker.js | 检查每条用户输入；识别 `/caveman ultra`；识别 “normal mode” 一类说法；更新 session 模式；专注操作后恢复模式 |

*P22*

分工可以记成一句话：SessionStart 初始化行为，UserPromptSubmit 检测会话中途的变化。*P22*

### 3.8 MCP 把压缩能力暴露成工具

| 工具 | 作用 |
| --- | --- |
| caveman_compress | 压缩并返回恢复句柄 |
| caveman_retrieve | 按字节精确取回原文 |
| caveman_stats | 压缩统计 |
| caveman_toon_encode | JSON 转 TOON |
| caveman_toon_decode | TOON 转回 JSON |

*P23*

配置是标准的 `mcpServers` 条目：`"command": "npx"`，`"args": ["-y", "caveman-mcp"]`。一次工具返回长这样：`"compressed": "3 tests fail. Root error: timeout."`，`"ratio": 0.72`，`"recovery_handle": "ccr_abc123"`。压缩比与恢复句柄同时返回，是“可逆压缩”能成立的关键。*P23*

### 3.9 代理改变模型读到的东西

链路是：coding agent → 本地 Caveman 代理 → 模型提供方。压缩按类型区别对待。*P24*

| 类型 | 保留什么 |
| --- | --- |
| Logs | 错误、栈追踪、头尾 |
| Code | import、签名、类型、函数体 |
| Diffs | 文件与 hunk 头、改动行 |
| JSON | 键、结构、错误子树 |
| Search | 高价值命中、诊断信息 |
| HTML / text | 标题、相关段落 |

*P24*

代理与 MCP 的三条区别：代理拦截每一个请求，MCP 只在被调用时运行；代理由 agent 与模型提供方之间穿过，MCP 只在旁边；代理能改变上下文，MCP 不能。*P24*

> [!NOTE] 钩子拦得住请求，改不了请求
> 钩子能在事件上插入内容、阻断动作，却无法透明地改写发给 LLM 的请求。要改变模型实际读到的东西，必须站在 agent 与模型提供方之间用代理；只有自己写 harness 时这一层才可省。

这是 Caveman 同时使用钩子与代理的原因，也是判断“某个需求该用 hook 还是 proxy”的依据。*P24*

### 3.10 能力拼图

![Caveman 的能力分层](./cs2680-03-agent-use-2/caveman-stack.jpg)

| 层 | 内容 |
| --- | --- |
| PACKAGE | Caveman 插件，一个安装与更新单元 |
| MECHANISMS | skills、commands、hooks、MCP server |
| STATE + ENGINE | session 模式状态、压缩引擎 |
| INTERCEPT | 本地代理，位于 agent 与模型提供方之间 |

六件事各归其位：技能管简洁风格与专注流程，命令选模式与请求操作，钩子激活、跟踪、强化模式，MCP 提供压缩、取回、统计与编码，插件打包集成，代理拦截发往提供方的请求。*P25*

## 4. 多 agent：三个方向上的扩容

### 4.1 三条扩展轴

| 方式 | 买到什么 |
| --- | --- |
| 并行 agent（手工） | 广度；换来的是吞吐（墙上时间），不是答案质量 |
| 子 agent | 广度与深度；把有界任务交给全新上下文，取回摘要 |
| 长时 agent | 时长；跨多步承担更大工作，买到的是范围 |

*P27*

前两条各自只解决一半问题，agent team 与 dynamic workflow 是把它们合起来的方式。*P27*

![三条扩展轴](./cs2680-03-agent-use-2/scaling-axes.jpg)

### 4.2 手工并行：一个仓库，多个工作目录

每个任务一个 session，各自在自己的 git worktree 里：`claude -w feature-payments` 在终端一里建功能，`claude -w bugfix-auth` 在终端二里修 bug，两者互不干扰。*P28*

worktree 的含义是一个独立的工作目录与分支，但共享同一个仓库历史。三个 worktree 对应三个分支与三个 agent：`../repo-main` 走 main 供 review，`../feat-auth` 走 feature/auth 做实现，`../fix-flaky` 走 fix/flaky-test 做调试。*P29*

一个 session 里的改动永远碰不到另一个 session 的文件，既不用 stash，也不用第二份克隆；桌面应用里每个新 session 会自动获得一个 worktree。*P28*

### 4.3 手工并行的天花板

三个 session 是提效，二十个 session 就需要另一个你。四个具体原因：*P30*
- **计划在你脑子里**：每次交接与下一步都靠你记；
- **session 之间互相看不见**：发现只有你搬运才流通；
- **分支由你调和**：合并顺序与冲突你来判断；
- **过程不可重复**：这次怎么跑的没有被记录下来。

### 4.4 子 agent 是什么，为什么要有

子 agent 是一个有独立上下文窗口、独立工具与独立权限的专门助手。*P31*

五条收益：*P31*
- **保住上下文**：日志、搜索结果与文件转储留在主对话之外；
- **收紧约束**：限定它能用哪些工具，以及由哪个模型来跑；
- **可复用**：面向某个领域的固定提示词，跨项目与团队共用；
- **并行**：独立的子任务同时跑，最慢的一个决定总时间；
- **控制成本**：把任务路由到更快更便宜的模型，在 frontmatter 里写 `model: haiku`。

### 4.5 内建的三种子 agent

| 子 agent | 职责 |
| --- | --- |
| Explore | 只读搜索代码库，Write 与 Edit 被禁；彻底程度按次设定 |
| Plan | 计划模式下的调研，让探索留在主窗口之外 |
| General-purpose | 既需探索又需动手的复杂多步工作 |

*P32*

Explore 与 Plan 会跳过 CLAUDE.md 与 git status，以保持快与省。*P32*

### 4.6 定义一个子 agent

一个带 YAML frontmatter 的 Markdown 文件，正文成为它的 system prompt。*P33*

```markdown
---
name: code-reviewer
description: Reviews code for quality
tools: Read, Glob, Grep
model: sonnet
---
You are a code reviewer. Analyze the code and give actionable feedback.
```

放在 `.claude/agents/` 是项目范围，纳入版本控制供团队共享；放在 `~/.claude/agents/` 是用户范围，对所有项目可用。*P33*

### 4.7 嵌套与多层

子 agent 要在 `tools` 里出现 `Agent` 才允许派生子 agent；嵌套最多 5 层，2 到 3 层是甜点。*P34*

常见的多层形状是：主 agent 持有计划，下挂实现、调试、评审三个子 agent，实现下再挂测试编写，评审下再挂验证。每一层都从全新上下文开始，只向上返回摘要。*P35*

### 4.8 三种调用方式

| 方式 | 写法 | 范围 |
| --- | --- | --- |
| 自然语言 | “Use the test-runner subagent to fix tests” | 一次性，模型决定是否委派 |
| @ 提及 | `@agent-code-reviewer look at auth changes` | 单任务，必然执行 |
| 命令行参数 | `claude --agent code-reviewer` | 整场 session 采用其提示词、工具与模型 |

*P36*

控制力从左到右递增。自动委派本来就会发生，只在它没发生时需要显式升级。*P36*

### 4.9 什么时候不要用子 agent

子 agent 从头开始：它看不到历史，还要额外付出收集上下文的延迟。*P37*

| 留在主对话 | 交给子 agent |
| --- | --- |
| 需要来回迭代 | 输出啰嗦且不会复用 |
| 各阶段共享上下文 | 需要限制工具或权限 |
| 快速的小改动 | 自足、只需回传摘要的工作 |
| 延迟敏感 | 可并行、互相独立的工作 |
| （无） | 简单工作可交给小模型 |

*P37*

想要在主上下文里复用一段流程，应当用技能，而不是子 agent。*P37*

### 4.10 Agent teams

一个 team 是若干个 Claude Code session 协作：一个 lead，若干 teammate。四类适用场景：*P38*
- **评审**：teammate 从不同角度探查，再互相质疑结论；
- **独立模块**：每人负责一块，互不踩脚；
- **调试**：并行验证互相竞争的假设，收敛更快；
- **跨层**：前端、后端与测试各由一人负责。

代价写在同一条：协调开销与 token 花销随团队规模上升。顺序任务、同一文件的改动、强依赖的场景，应当退回单个 session 或子 agent。该功能是实验性的，默认关闭。*P38*

### 4.11 团队怎样接线

四个部件：*P39*
- **Team lead**：主 session，派生 teammate、协调工作、汇总结果；
- **Teammates**：各自独立的 Claude Code 实例，各有上下文窗口；
- **Task list**：共享的工作项，teammate 自行认领并标记完成；
- **Mailbox**：每个 agent 一个 JSON 收件箱。

**teammate 不继承你的对话。** 它们自行加载 CLAUDE.md 与技能，任务细节要写进 prompt。*P39*

### 4.12 子 agent 与团队的分工

| 维度 | 子 agent | agent team |
| --- | --- | --- |
| 上下文 | 自有窗口，结果回给调用者 | 自有窗口，彼此独立 |
| 通信 | 只回给调用者 | teammate 之间直接通信 |
| 协调 | lead 管理工作 | 共享任务列表 |
| 适合 | 只要结果的任务 | 需要讨论的工作 |
| token 成本 | 较低 | 较高 |

*P41-42*

团队更贵，只在工作需要讨论时才用。*P41*

### 4.13 Dynamic workflow

形式是一段 JavaScript 脚本，在后台编排大量子 agent。*P43*

适用条件是一个任务需要的 agent 数量超过一段对话能协调的规模，例如全代码库的 bug 清扫、五百个文件的迁移、交叉核对的研究、从多个角度成型的计划。*P43*

两种启动方式：在 prompt 里直接写 `ultracode`，或让 Claude 自己决定，用 `/effort ultracode`。两条路径都会派生出许多子 agent，覆盖计划、设计、实现、评审。*P43*

### 4.14 长任务：/goal 与 /loop

`/goal "npm run lint exits with zero errors"` 把可验证的终态交出去，Claude 持续工作直到条件成立。三条性质：*P44*
- **定义完成**：条件必须是 Claude 能自测的，例如测试通过、lint 零错误；
- **自我检查**：每次尝试后由评估器复核条件，不满足就把 Claude 送回去；
- **自行停止**：条件满足即停，或 `--max-tries` 用尽则停。

可验证是硬门槛：“all integration tests pass” 可以，“refactor the code” 不行。*P44*

`/loop 5m "check CI, fix whatever broke"` 是按计划重跑同一段 prompt：它是触发器而不是判定器；终止权在你手上，按 Esc 结束；默认 prompt 可以写进 `.claude/loop.md`。*P45*

一句话区分：`/goal` 在条件成立时停，`/loop` 在你叫停时停。*P45*

### 4.15 放大方式的清点

| 同时用更多 agent | 让一个 agent 干更久 |
| --- | --- |
| 手工并行：你自己调和 | `/goal`：跑到可验证终态成立 |
| 子 agent：Claude 委派，结果回到它那里 | `/loop`：按计划重跑，直到你叫停 |
| agent team：lead 通过共享列表监督同伴 | （无对应） |
| workflow：脚本持有计划，而非对话 | （无对应） |

*P46*

## 5. 案例：十六个 agent 造一个 C 编译器

一个用 Rust 写的 C 编译器，能编译 Linux 内核：16 个 agent，约 2000 个 session，两周完成，消耗 2B 输入 token 与 140M 输出 token，API 成本略低于两万美元。*P47*

结果约十万行代码，可在 x86、ARM 与 RISC-V 上编译 Linux 6.9，跑通 QEMU、FFmpeg、Postgres、Redis 与 Doom，主要测试套件通过率约 99%。*P47*

### 5.1 协调不靠额外的软件

真正做编排的是朴素的基础设施：容器、Git 与文本文件。*P48*
- 每个 agent 一个隔离容器与一份独立的 Git checkout；
- Git 充当协调与整合层；
- 另有专职 agent 负责文档、性能、质量与去重；
- 任务通过简单的锁文件认领；
- 新 session 读进度文档重新获得上下文；
- 自动化测试给 agent 提供进展信号。

### 5.2 Git 本身就是协调层

没有聊天室，也没有管理者 agent，agents 通过共享的 Git 状态协作。*P49*

1. 读仓库：克隆、扫描文档与日志；
2. 认领任务：在 `current_tasks/` 里放锁文件；
3. 在自己的容器里实现并测试；
4. 合并、推送、解锁，先拉取其他人的改动。

循环继续，agent 自己挑下一个显而易见的任务，重复认领由 Git 裁定，同一个任务被认领两次时其中一个自行让开；README、进度文档与 CI 失败记录把上下文带给新 session。*P49*

### 5.3 局限同样清楚

- 合并冲突频繁；
- 一旦所有 agent 撞上同一个内核失败，并行就停止带来帮助；
- 16 位 x86 的一部分仍然依赖 GCC；
- 生成的代码效率低于 GCC 输出。*P50*

这个案例的价值在于它同时给出了协调架构与失败清单，后者往往比前者更有用。

## 6. Programming 3.0 与不确定性

### 6.1 三代编程

| 代 | 链路 |
| --- | --- |
| 1.0 | 人 → 显式机器指令或汇编 → 硬件 |
| 2.0 | 人 → 编程语言 → 编译器 → 机器指令 → 硬件 |
| 3.0 | 人 → 自然语言 → agent → 编程语言 → 机器指令 → 硬件 |

*P52*

向下走，生产力提高，不确定性同时提高。*P52*

“Programming 3.0” 是讲者自铸的术语，与下一张幻灯片里 Andrej Karpathy 的 Software 3.0 定义不同，不要混用。*P52*

### 6.2 Software 3.0

| 范式 | 程序是什么 | 怎样创造 |
| --- | --- | --- |
| 1.0 | 源码 | 写 Python 或 C++ |
| 2.0 | 神经网络权重 | 收集数据并优化 |
| 3.0 | LLM 的 prompt | 用自然语言 |

三条链条并置：人写代码交给计算机；人准备数据交给优化器得到神经网络；人给出语言与上下文，由 LLM 产出行动。*P53*

在 1.0、2.0 与 3.0 之间把边界画在哪里，本身就是一项工程能力。*P53*

### 6.3 不确定性不是新问题

同一份源码得到不同输出这件事，很久以前就发生过。区别在于 3.0 多加了什么。*P55*

| 来源 | 2.0 的问题 | 2.0 的解法 | 3.0 新增 |
| --- | --- | --- | --- |
| 硬件 | 32 位与 64 位、字节序 | 定宽类型、交叉编译、虚拟化 | GPU 计算：非确定性的 kernel、浮点差异 |
| 环境 | 并发、不可靠网络 | 内存一致性模型、幂等 API | 生成代码时会与环境交互 |
| 软件 | 编译器版本、依赖漂移 | 升级前跑完整测试 | 编译器与模型：不同 kernel、采样 |

*P55*

### 6.4 多出来的一层：从意图到结果

2.0 的链条是：人的需求经过（被忽略但确实存在的）环节到达程序员，程序员带着环境与记忆写出程序，程序经形式验证后得到结果。3.0 的链条里，程序员被 LLM agent 替换，程序仍由 agent 写出。*P56*

差别落在输入端：单个 prompt 天然歧义，需求到实现之间那层原本由人承担的理解工作被压缩成一句话。课件在此处标注“需要更多研究”。*P56*

### 6.5 五处不确定性来源

![不确定性的来源](./cs2680-03-agent-use-2/uncertainty-sources.jpg)

| 环节 | 不确定性 |
| --- | --- |
| 自然语言 | 语义歧义 |
| 检索与上下文 | 检索漂移：索引更新、切块方式、上下文截断 |
| 模型生成 | 概率性波动：采样；软件与硬件非确定性 |
| agent 与工具循环 | 轨迹与环境非确定：工具失败、环境变化 |
| 生成的程序本身 | 生成之后通常是确定的，除非运行时又调用模型或工具 |

*P57*

最后一行的意义在于划界：不确定性的预算集中在生成阶段，落到磁盘的那份程序仍然可以被当作确定性工件来测试与治理。

## 7. 工程准则

### 7.1 六条实践，分三组

| 组 | 条目 | 要点 |
| --- | --- | --- |
| DEFINE | 先把假设摆出来 | 让模型在动手前确认所有含糊之处 |
| DEFINE | 规定结果而不是 prompt | 给需求、不变量、约束与验收测试 |
| CONTROL | 提议与执行分离 | agent 提出计划，任何提交之前都要校验 |
| CONTROL | 显式管理上下文 | 自己掌握记忆、来源与检索，过期信息要让它过期 |
| VERIFY | 收紧生成与验证的循环 | 便宜而频繁的检查胜过最后一次昂贵的复查 |
| VERIFY | 多测一层 | 写测试、测多个指标、构造你能推理的合成负载 |

*P58*

### 7.2 两句话

> **不要指望 agent 是确定性的，要让它周围的系统是可靠的。** *P59*

> **让自主程度与风险相称：自主越多，不确定性与风险越高。** *P59*

## 8. 行业证据

### 8.1 从对话到委派

| | 对话式 AI | 智能体式 AI（Codex） |
| --- | --- | --- |
| 起点 | 人提问 | 人委派任务 |
| 中间 | 模型回答，人留在回路里 | agent 规划、调用工具、改文件、跑命令 |
| 结果 | 人执行工作 | 交付工件或动作 |
| 人的角色 | 执行者 | 审阅者与整合者 |

*P61*

采用率：过去 28 天用过 Codex 的比例，个人场景低于 1%，组织场景 17.3%，OpenAI 员工接近全部；2026 年上半年活跃用户增长超过 5 倍。*P61*

### 8.2 被委派的任务在变大

2025 年 12 月到 2026 年 5 月，委派任务中“至少一小时人工量”的占比从 35.4% 升到 70.2%，“至少八小时”的从 2.1% 升到 25.6%，承接整日任务的用户数增长 12 倍。*P62*

### 8.3 一个人对应多个 agent

28.6% 的 OpenAI 用户在一周内同时跑过 5 个以上 agent；中位数员工每天约 2.5 agent-hours，99 分位约 71 agent-hours，较四月增长 88%。人的角色转向计划者、委派者、监督者、审阅者与整合者。*P63*

### 8.4 另外三个数据点

- 研究者人均 agent 工作日与人类工作日之比升到 3.14 倍，此前长期低于 1；多数研究者同时开着 4 个以上工作流。*P64*
- 按活跃贡献者的人均改动行数计，工程师交付速度约为 2025 年前的 8 倍。*P65*
- 任务越长，零干预成功率越低：五分钟以内的任务 86% 一次成功、8% 需要介入；64 到 128 小时的任务零干预成功降到 16%，需要介入升到 26%。*P66*

### 8.5 委派阶梯

1. 聊天机器人：AI 回答，人干活；
2. 助手：人与 AI 一起做；
3. agent：人委派一整个工作单元；
4. 多 agent 工作者：人协调多个 agent；
5. 系统化工作流：技能与 agent 自己跑流程。

课件在此处判断 OpenAI 内部大致还在阶梯的靠下位置。*P68*

### 8.6 CLI agent 版图与五条差异轴

四类实现：模型实验室自带 harness（Claude Code、Codex CLI、Antigravity CLI、Grok Build、Mistral Vibe、Kimi Code、Qwen Code）；平台自带 CLI（Copilot CLI、Cursor CLI、Amp、Auggie、Droid、Junie CLI、Qoder、CodeBuddy）；开源自带密钥（OpenCode、Crush、Goose、Aider、Cline、Kilo、Continue、OpenHands、Reasonix、Codebuff）；极简内核（Deepseek Harness、Pi、oh-my-pi、mini-SWE-agent、gptme、Open Interpreter）。*P71*

| 轴 | 两端 |
| --- | --- |
| 开放与闭源 | 开源：Codex CLI、OpenCode、Goose、Cline、Pi；闭源：Claude Code、Copilot CLI、Cursor、Droid、Junie |
| 锁定与自带密钥 | 单一厂商：Claude Code、Antigravity CLI、Grok Build；任意端点：OpenCode 支持 75 家以上提供方，Kilo 支持 500 个以上模型 |
| 沙箱与提示框 | 操作系统沙箱：Codex CLI、Copilot CLI、OpenHands 容器；权限提示：Claude Code 与多数实现 |
| 本地与云端 | 本地优先且无遥测：Goose、Nanocoder、gptme；云端接管：Copilot CLI、Codex、Mistral Vibe 的远程 agent |
| 全量与极简 | 全都要：Omp、Claude Code；只有四个工具：Pi、mini-SWE-agent（约一百行 Python） |

*P72*

---

## 自测题

### A. 关于工作流与技能

### **A1.** Superpowers 的改造为什么能成立？它换掉了什么，没换什么？
#### 答案
没换模型与工具，换的是指令。工作流被写成技能与钩子，于是同一套能力下行为不同。

### **A2.** 为什么“装了技能”不等于“agent 会用技能”？
#### 答案
安装只让它可用。是否被查找取决于 agent 当时的判断，因此 Superpowers 用 SessionStart 钩子把引导技能注入上下文。

### **A3.** session-start 钩子为什么要在压缩之后重跑？
#### 答案
压缩会把旧轨迹摘要，注入的规则可能被裁掉；重跑保证规则在每个 session 与每次清空、压缩之后都回到上下文。

### **A4.** 一个流程型技能可以规定哪六件事？
#### 答案
入口条件、必需动作、禁止动作、人工审批关卡、验证要求、下一个适用的技能。

### **A5.** 为什么 Superpowers 坚持“小而可组合”的技能，而不是一个大技能？
#### 答案
技能正文只在被选中时加载，小技能让上下文窗口可控；同时每个技能能声明自己的关卡与后继，阶段衔接不必由模型临时决定。

### B. 关于 Caveman 与压缩

### **B1.** Caveman 为什么需要本地代理，只靠钩子不行？
#### 答案
钩子能拦截请求，但无法透明改写发给 LLM 的请求内容。要在 agent 与模型提供方之间改动上下文，必须有代理。

### **B2.** 代理与 MCP 在链路上的位置有何不同？
#### 答案
代理穿过 agent 与提供方之间，拦截每个请求；MCP 在 agent 旁边，只在被调用时运行，且不能改变上下文。

### **B3.** 压缩比与恢复句柄为什么要同时返回？
#### 答案
压缩是可逆的：模型看到浓缩结果，需要细节时凭 recovery_handle 用 caveman_retrieve 取回按字节一致的原文。

### **B4.** 课件报告的 65% 输出 token 减少，为什么整场节省更低？
#### 答案
回复技能本身要作为输入注入上下文，抬高了输入 token；输出减少与输入增加相抵，净收益小于单看输出。

### **B5.** 按类型压缩时，日志与 diff 分别保留什么？
#### 答案
日志保留错误、栈追踪与头尾；diff 保留文件与 hunk 头以及改动行。

### C. 关于多 agent

### **C1.** 手工并行的上限由什么决定？
#### 答案
由你本人决定：计划在你脑子里，session 互不可见，分支由你调和，过程不可重复。超过三五个 session，协调成本会吃掉收益。

### **C2.** 子 agent 的五条收益是什么？
#### 答案
保住主上下文、收紧工具与模型约束、跨项目复用、并行化、控制成本。

### **C3.** 子 agent 要能派生子 agent，前提是什么？
#### 答案
它的 frontmatter 里 `tools` 必须包含 `Agent`。嵌套最多五层，两到三层最合适。

### **C4.** 三种调用方式的范围差别？
#### 答案
自然语言是模型决定的一次性委派；@ 提及是必定执行的单任务；`--agent` 让整场 session 采用该子 agent 的提示词、工具与模型。

### **C5.** 子 agent 与 agent team 的通信差别？
#### 答案
子 agent 只把结果回给调用者；team 里 teammate 之间可以互相通信，并通过共享任务列表协调。

### **C6.** `/goal` 与 `/loop` 的停止条件有何不同？
#### 答案
`/goal` 在可验证的条件成立时自行停止，或用尽 `--max-tries`；`/loop` 只是按计划重跑，直到你按 Esc 叫停。

### **C7.** 为什么 “refactor the code” 不适合做 `/goal` 的条件？
#### 答案
它不可验证。条件必须是 Claude 自己能测的东西，例如测试通过、lint 零错误。

### D. 关于 Programming 3.0

### **D1.** Programming 3.0 相比 2.0 在链路上多了谁，少了谁？
#### 答案
多了 agent（自然语言到编程语言之间），少了独立的人类程序员环节。硬件与编译器仍在链条末端。

### **D2.** 五处不确定性来源分别是什么？
#### 答案
自然语言的语义歧义、检索漂移、模型生成的采样与软硬件非确定性、agent 与工具循环的轨迹与环境非确定、以及生成程序本身（除非运行时再调模型或工具）。

### **D3.** “不确定性不是新问题”的论据是什么？
#### 答案
2.0 时代同一份源码也不保证同一结果：硬件架构与字节序、并发与网络、编译器版本与依赖漂移都会造成差异。3.0 是在这些之上又加了一层。

### **D4.** 为什么说把边界画在 1.0、2.0、3.0 之间是工程能力？
#### 答案
三者的成本、可验证性与失败模式不同。哪些逻辑该写成确定性代码，哪些交给模型判断，直接决定系统的可靠性与可测性。

### E. 关于工程准则与数据

### **E1.** 六条实践分哪三组，各解决什么？
#### 答案
DEFINE 解决需求含糊：先摆假设、给验收标准。CONTROL 解决失控：提议与执行分离、显式管理上下文。VERIFY 解决验证不足：收紧生成验证循环、多测一层。

### **E2.** “便宜而频繁的检查胜过最后一次昂贵的复查”对应哪一条实践？
#### 答案
收紧生成与验证的循环。

### **E3.** 委派任务在变大，用什么数据说明？
#### 答案
至少一小时人工量的委派占比从 35.4% 升到 70.2%，至少八小时的从 2.1% 升到 25.6%，整日任务用户数增长 12 倍。

### **E4.** 任务越长，成功率怎样变化？
#### 答案
零干预成功率下降：五分钟以内 86%，64 至 128 小时降到 16%，同时需要至少一次人工介入的比例升到 26%。

### **E5.** 十六个 agent 案例中，协调靠的是什么？
#### 答案
容器、Git 与文本文件。任务用锁文件认领，Git 作为协调与整合层，进度文档与自动化测试充当上下文与进展信号。

---

## 存疑内容

1. 页脚编号与 PDF 页序不一致，且有 10 页未进入本 PDF：页脚 21、37、46 各缺一页，页脚 54 至 60 缺七页。可对照之处：PDF 第 21 页页脚为 22，第 36 页页脚为 38，第 44 页页脚为 47，第 51 页页脚为 61。本笔记页码一律按 PDF 页序标注。
2. 第 23 页的 TOON 编码只在工具名里出现（`caveman_toon_encode` / `caveman_toon_decode`），课件未解释 TOON 的格式与用途，笔记未作补充。
3. 第 17 页“输出 token 减少 65%”是插件方的报告值，课件自己也提示整场 session 的净节省更低，此处按原文记录。
4. 第 41 页只有表头与右侧示意图，完整的对照表在第 42 页，应为分步动画所致。
5. 第 52 页的 “Programming 3.0” 由讲者自铸，与第 53 页 Karpathy 的 Software 3.0 不是同一套定义，正文已按此区分。
6. 第 68 页判断“OpenAI 内部大致在阶梯靠下位置”，与前面 17.3% 组织采用率、人均 2.5 agent-hours 并不矛盾，但课件未说明“靠下”指第几级，按原文记录。
7. 第 66 页的柱状图为堆叠占比，部分分段数字在图中未标注，笔记只引用可读的“零干预”与“需要介入”两组。

<!-- Knowledge note created at 2026-11-14 -->
