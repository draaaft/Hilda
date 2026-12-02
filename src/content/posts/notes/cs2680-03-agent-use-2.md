---
title: CS2680 笔记 03：Multi-agent and Best Practice
description:
pubDate: 2026-11-14
---

讨论怎样用多个 agent 与长任务放大产能，最后回到工程层面：Programming 3.0 的不确定性从哪里来，应当怎样设计防线。讲者为 Juncheng Yang，课程信息见 course.agentic-system.org。


## 1. 模型工作流

![同模型，不同工作流](./cs2680-03-agent-use-2/workflow.jpg)

## 2. Superpowers：把工作流写成技能

安装：`/plugin install superpowers@claude-plugins-official`  
一个软件开发插件，[github.com/obra/superpowers](https://github.com/obra/superpowers)

### 2.1 技能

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


### 2.2 仓库结构与组件

```
superpowers/
├── .claude-plugin/   plugin.json
├── hooks/            hooks.json, session-start
├── skills/           using-superpowers/, brainstorming/,
│                     writing-plans/, test-driven-development/
└── tests/
```


### 2.3 skill 结构

```
skills/brainstorming/
├── SKILL.md
├── visual-companion.md
└── scripts
```

SKILL.md 的 frontmatter 写 `name: brainstorming` 与 `description: Use before creative work.`；正文：

1. Inspect the project
2. Classify the scope
3. Clarify requirements
4. Compare approaches
5. Present a design
6. Wait for user approval
7. Invoke writing-plans

关注第 7 步：一个技能可以在结尾点名下一个技能，流程因此串成链，而不是每次都由模型临时决定下一步。

### 2.4 SKILL.md 的组成部分

| 组成部分 | 作用 |
| --- | --- |
| name | 稳定的标识符 |
| description | 规定技能在什么情况下适用 |
| Instructions | 要遵循的流程 |
| Checkpoints | 继续之前需要的批准 |
| References | 只在需要时展开的细节 |
| Scripts | 确定性的操作 |


一个“流程型技能”还可以规定：入口条件、必需动作、禁止动作、人工审批关卡、验证要求、下一个适用的技能。

### 2.5 强制执行skill

如果要保证startup，clear，compact一定在session开始时触发，解决办法是一个 SessionStart hook：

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

保证：每个 session 都在同一时点触发；在 agent 动手之前跑完；清空与压缩之后重新跑。

### 2.6 session-start 脚本

脚本用 Bash 写成，核心动作是读一个“引导技能”并把它的正文塞进上下文：

```bash
ROOT="$(plugin_root)"
skill="$ROOT/skills/using-superpowers/SKILL.md"
content="$(cat "$skill")"
printf '{"hookSpecificOutput": {
  "hookEventName": "SessionStart",
  "additionalContext": "%s"}}' \
  "$(escape_json "$content")"
```

定位已安装的插件，读取引导 SKILL.md，把 Markdown 转义成 JSON，作为 additionalContext 返回，由 Claude Code 加进上下文。
*

### 2.8 Superpowers中的设计经验

| 设计问题 | 解决方案 |
| --- | --- |
| agent 怎样记得用它们 | 用 session 钩子注入引导技能 |
| 上下文怎样保持可控 | 任务技能只在相关时加载 |
| 各阶段怎样衔接 | 每个技能自己声明关卡与后继 |


## 3. Caveman：token 压缩插件

安装：
先加 marketplace 再装插件：`claude plugin marketplace add JuliusBrussee/caveman`，然后是 `claude plugin install caveman@caveman`。

压缩发生在两个方向

```
agent input（日志、工具结果、diff、文件）
    → 本地 proxy + engine → model
model → response skill（先前已注入上下文）→ 你读到的东西
```



### 3.3 一次运行的七步

1. 钩子记下 ultra 模式；
2. 钩子注入简洁回复的提醒；
3. agent 执行命令（命令来自 LLM）；
4. Caveman 代理压缩嘈杂的测试输出；
5. 模型收到缩减后的上下文；
6. 模型返回简洁诊断；
7. 需要时由 MCP 取回原文。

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


### 3.5 回复技能：让输出不啰嗦

`skills/caveman/SKILL.md` 正文：

- **保留**：术语、命令、路径、代码、错误、数字、单位、否定词；
- **移除**：填充词、重复、客套、含糊措辞；短句，主动语态。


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


`COMMANDS/CAVEMAN.md` 用 `argument-hint: [lite|full|ultra|off]` 声明参数，正文交代未给等级时用 full，给 off 则关闭。

### 3.7 plugin 中的 hook

| hook | 脚本 | 职责 |
| --- | --- | --- |
| SessionStart | caveman-activate.js | 初始化行为。决定本次 session 的模式；安全地保存状态；把规则作为隐藏上下文注入；压缩后恢复规则；清理旧状态并给出状态行 |
| UserPromptSubmit | caveman-mode-tracker.js | 检测会话中途的变化。检查每条用户输入；识别 `/caveman ultra`；识别 “normal mode” 一类说法；更新 session 模式；专注操作后恢复模式 |


### 3.8 MCP 把压缩能力暴露成工具

| 工具 | 作用 |
| --- | --- |
| caveman_compress | 压缩并返回恢复句柄 |
| caveman_retrieve | 按字节精确取回原文 |
| caveman_stats | 压缩统计 |
| caveman_toon_encode | JSON 转 TOON |
| caveman_toon_decode | TOON 转回 JSON |


配置是标准的 `mcpServers` 条目：`"command": "npx"`，`"args": ["-y", "caveman-mcp"]`。一次工具返回长这样：`"compressed": "3 tests fail. Root error: timeout."`，`"ratio": 0.72`，`"recovery_handle": "ccr_abc123"`。压缩比与恢复句柄同时返回。

### 3.9 压缩

链路：coding agent → 本地 Caveman 代理 → 模型提供方。

| 类型 | 保留什么 |
| --- | --- |
| Logs | 错误、栈追踪、头尾 |
| Code | import、签名、类型、函数体 |
| Diffs | 文件与 hunk 头、改动行 |
| JSON | 键、结构、错误子树 |
| Search | 高价值命中、诊断信息 |
| HTML / text | 标题、相关段落 |

PROXY VS MCP ：PROXY拦截每一个请求，MCP 只在被调用时运行；PROXY由 agent 与模型提供方之间穿过，MCP 只在旁边；PROXY 能改变上下文，MCP 不能。

> [!NOTE] 
> hook能在事件上插入内容、阻断动作，却无法透明地改写发给 LLM 的请求。要改变模型实际读到的东西，必须站在 agent 与模型提供方之间用代理；只有自己写 harness 时这一层才可省。

### 3.10 能力拼图

![Caveman 的能力分层](./cs2680-03-agent-use-2/caveman-stack.jpg)

| 层 | 内容 |
| --- | --- |
| PACKAGE | Caveman 插件，一个安装与更新单元 |
| MECHANISMS | skills、commands、hooks、MCP server |
| STATE + ENGINE | session 模式状态、压缩引擎 |
| INTERCEPT | 本地proxy，位于 agent 与模型提供方之间 |

技能管简洁风格与专注流程，命令选模式与请求操作，钩子激活、跟踪、强化模式，MCP 提供压缩、取回、统计与编码，插件打包集成，proxy拦截发往提供方的请求。

## 4. 多 agent：三个方向上的扩容

![三条扩展轴](./cs2680-03-agent-use-2/scaling-axes.jpg)

### 4.2 手工并行

每个任务一个 session，各自在自己的 git worktree 里：`claude -w feature-payments` 在终端一里建功能，`claude -w bugfix-auth` 在终端二里修 bug，两者互不干扰。

worktree 的含义是一个独立的工作目录与分支，但共享同一个仓库历史。三个 worktree 对应三个分支与三个 agent：`../repo-main` 走 main 供 review，`../feat-auth` 走 feature/auth 做实现，`../fix-flaky` 走 fix/flaky-test 做调试。

session一多，人的注意力就不够了，具体问题：
- 计划与几个session的上下文都要记在人脑里
- 合并顺序与冲突人来判断；
- 过程不可重复，没有沉淀下来的文档

### 4.4 子 agent 

子 agent 是一个有独立上下文窗口、独立工具与独立权限的专门助手。

作用：
- **优化上下文**：日志、搜索结果与文件转储留在主对话之外；
- **可复用**：面向某个领域的固定提示词，跨项目与团队共用；
- **并行**：独立的子任务同时跑；
- **控制成本**：把任务路由到更快更便宜的模型。


### 4.6 定义一个子 agent

一个带 YAML frontmatter 的 Markdown 文件，正文成为它的 system prompt。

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

子 agent 要在 `tools` 里出现 `Agent` 才允许派生子 agent；嵌套最多 5 层，2 到 3 层是比较好的。常见的多层形状是：主 agent 持有计划，下挂实现、调试、评审三个子 agent，实现下再挂测试编写，评审下再挂验证。

### 4.8 调用方式

| 方式 | 写法 | 范围 |
| --- | --- | --- |
| 自然语言 | “Use the test-runner subagent to fix tests” | 一次性，模型决定是否委派 |
| @ 提及 | `@agent-code-reviewer look at auth changes` | 单任务，必然执行 |
| 命令行参数 | `claude --agent code-reviewer` | 整场 session 采用其提示词、工具与模型 |


### 4.10 Agent teams

一个 team 是若干个 Claude Code session 协作：一个 lead，若干 teammate。适用场景：
- **评审**：teammate 从不同角度探查，再互相质疑结论；
- **独立模块**：每人负责一块，互不踩脚；
- **调试**：并行验证互相竞争的假设，收敛更快；
- **跨层**：前端、后端与测试各由一人负责。

代价：协调开销与 token 花销随团队规模上升。顺序任务、同一文件的改动、强依赖的场景，应当退回单个 session 或子 agent。该功能是实验性的，默认关闭。

### 4.11 信息流通结构

- **Team lead**：主 session，派生 teammate、协调工作、汇总结果；
- **Teammates**：各自独立的 Claude Code 实例，各有上下文窗口；
- **Task list**：共享的工作项，teammate 自行认领并标记完成；
- **Mailbox**：每个 agent 一个 JSON 收件箱。

teammate 不继承主对话上下文。它们自行加载 CLAUDE.md 与技能，任务细节要写进 prompt。

### 4.12 子 agent 与团队的分工

| 维度 | 子 agent | agent team |
| --- | --- | --- |
| 上下文 | 自有窗口，结果回给调用者 | 自有窗口，彼此独立 |
| 通信 | 只回给调用者 | teammate 之间直接通信 |
| 协调 | lead 管理工作 | 共享任务列表 |
| 适合 | 只要结果的任务 | 需要讨论的工作 |
| token 成本 | 较低 | 较高 |


### 4.13 Dynamic workflow

形式是一段 JavaScript 脚本，在后台编排大量子 agent。

适用条件是一个任务需要的 agent 数量超过一段对话能协调的规模，例如全代码库的 bug 清扫、五百个文件的迁移、交叉核对的研究、从多个角度成型的计划。

两种启动方式：在 prompt 里直接写 `ultracode`，或让 Claude 自己决定，用 `/effort ultracode`。两条路径都会派生出许多子 agent，覆盖计划、设计、实现、评审。

### 4.14 长任务：/goal 与 /loop

`/goal "npm run lint exits with zero errors"` 把可验证的终态交出去，Claude 持续工作直到条件成立。三条性质：

`/loop 5m "check CI, fix whatever broke"` 是按计划重跑同一段 prompt：它是触发器而不是判定器；终止权在你手上，按 Esc 结束；默认 prompt 可以写进 `.claude/loop.md`。

## 5. 案例：十六个 agent 造一个 C 编译器

一个用 Rust 写的 C 编译器，能编译 Linux 内核：16 个 agent，约 2000 个 session，两周完成，消耗 2B 输入 token 与 140M 输出 token，API 成本略低于两万美元。

结果约十万行代码，可在 x86、ARM 与 RISC-V 上编译 Linux 6.9，跑通 QEMU、FFmpeg、Postgres、Redis 与 Doom，主要测试套件通过率约 99%。

### 5.1 协调不靠额外的软件

真正做编排的是朴素的基础设施：容器、Git 与文本文件。
- 每个 agent 一个隔离容器与一份独立的 Git checkout；
- Git 充当协调与整合层；
- 另有专职 agent 负责文档、性能、质量与去重；
- 任务通过简单的锁文件认领；
- 新 session 读进度文档重新获得上下文；
- 自动化测试给 agent 提供进展信号。

### 5.2 Git 本身就是协调层

没有聊天室，也没有管理者 agent，agents 通过共享的 Git 状态协作。

1. 读仓库：克隆、扫描文档与日志；
2. 认领任务：在 `current_tasks/` 里放锁文件；
3. 在自己的容器里实现并测试；
4. 合并、推送、解锁，先拉取其他人的改动。

循环继续，agent 自己挑下一个显而易见的任务，重复认领由 Git 裁定，同一个任务被认领两次时其中一个自行让开；README、进度文档与 CI 失败记录把上下文带给新 session。

### 5.3 局限同样清楚

- 合并冲突频繁；
- 一旦所有 agent 撞上同一个内核失败，并行就停止带来帮助；
- 16 位 x86 的一部分仍然依赖 GCC；
- 生成的代码效率低于 GCC 输出。

这个案例的价值在于它同时给出了协调架构与失败清单。

## 6. Programming 3.0 与不确定性

### 6.1 三代编程

| 代 | 链路 |
| --- | --- |
| 1.0 | 人 → 显式机器指令或汇编 → 硬件 |
| 2.0 | 人 → 编程语言 → 编译器 → 机器指令 → 硬件 |
| 3.0 | 人 → 自然语言 → agent → 编程语言 → 机器指令 → 硬件 |

生产力提高，不确定性同时提高。

### 6.2 Software 3.0

| 范式 | 程序是什么 | 怎样创造 |
| --- | --- | --- |
| 1.0 | 源码 | 写 Python 或 C++ |
| 2.0 | 神经网络权重 | 收集数据并优化 |
| 3.0 | LLM 的 prompt | 用自然语言 |

三条链条并置：人写代码交给计算机；人准备数据交给优化器得到神经网络；人给出语言与上下文，由 LLM 产出行动。

### 6.3 不确定性不是新问题

| 来源 | 2.0 的问题 | 2.0 的解法 | 3.0 新增 |
| --- | --- | --- | --- |
| 硬件 | 32 位与 64 位、字节序 | 定宽类型、交叉编译、虚拟化 | GPU 计算：非确定性的 kernel、浮点差异 |
| 环境 | 并发、不可靠网络 | 内存一致性模型、幂等 API | 生成代码时会与环境交互 |
| 软件 | 编译器版本、依赖漂移 | 升级前跑完整测试 | 编译器与模型：不同 kernel、采样 |


![不确定性的来源](./cs2680-03-agent-use-2/uncertainty-sources.jpg)

## 7. 工程准则

| 组 | 条目 | 要点 |
| --- | --- | --- |
| DEFINE | 先把假设摆出来 | 让模型在动手前确认所有含糊之处 |
| DEFINE | 规定结果而不是 prompt | 给需求、不变量、约束与验收测试 |
| CONTROL | 提议与执行分离 | agent 提出计划，任何提交之前都要校验 |
| CONTROL | 显式管理上下文 | 自己掌握记忆、来源与检索，去除过期信息 |
| VERIFY | 收紧生成与验证的循环 | 便宜而频繁的检查胜过最后一次昂贵的复查 |
| VERIFY | 多测一层 | 写测试、测多个指标、构造你能推理的合成负载 |

不要指望 agent 是确定性的，要让它周围的系统是可靠的。

## 8. 行业证据

### 8.1 从对话到委派

| | 对话式 AI | 智能体式 AI（Codex） |
| --- | --- | --- |
| 起点 | 人提问 | 人委派任务 |
| 中间 | 模型回答，人留在回路里 | agent 规划、调用工具、改文件、跑命令 |
| 结果 | 人执行工作 | 交付工件或动作 |
| 人的角色 | 执行者 | 审阅者与整合者 |

采用率：过去 28 天用过 Codex 的比例，个人场景低于 1%，组织场景 17.3%，OpenAI 员工接近全部；2026 年上半年活跃用户增长超过 5 倍。

### 8.2 被委派的任务在变大

2025 年 12 月到 2026 年 5 月，委派任务中“至少一小时人工量”的占比从 35.4% 升到 70.2%，“至少八小时”的从 2.1% 升到 25.6%，承接整日任务的用户数增长 12 倍。

### 8.3 一个人对应多个 agent

28.6% 的 OpenAI 用户在一周内同时跑过 5 个以上 agent；中位数员工每天约 2.5 agent-hours，99 分位约 71 agent-hours，较四月增长 88%。人的角色转向计划者、委派者、监督者、审阅者与整合者。

### 8.4 另外三个数据点

- 研究者人均 agent 工作日与人类工作日之比升到 3.14 倍，此前长期低于 1；多数研究者同时开着 4 个以上工作流。
- 按活跃贡献者的人均改动行数计，工程师交付速度约为 2025 年前的 8 倍。
- 任务越长，零干预成功率越低：五分钟以内的任务 86% 一次成功、8% 需要介入；64 到 128 小时的任务零干预成功降到 16%，需要介入升到 26%。

### 8.5 委派阶梯

1. 聊天机器人：AI 回答，人干活；
2. 助手：人与 AI 一起做；
3. agent：人委派一整个工作单元；
4. 多 agent 工作者：人协调多个 agent；
5. 系统化工作流：技能与 agent 自己跑流程。

 OpenAI 内部大致位于最底层

<!-- Knowledge note created at 2026-11-14 -->
