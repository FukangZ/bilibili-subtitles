# @fukangz/cli-bilibili-subtitles

![bilibili-subtitles：把 B 站长视频整理成带原片跳转的可读全文，让 AI Agent 帮你搜索、翻收藏夹、下字幕并按需精校](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/hero.svg)

[![npm version](https://img.shields.io/npm/v/@fukangz/cli-bilibili-subtitles?style=flat-square&label=npm&color=52525b)](https://www.npmjs.com/package/@fukangz/cli-bilibili-subtitles)

[效果对比](#效果对比) · [你可以这样用它](#你可以这样用它) · [快速开始](#快速开始) · [配置模型](#配置模型) · [为什么这样设计](#为什么这样设计) · [常见问题](#常见问题)

**把 B 站硬核长视频，整理成值得细读、可随时跳回原片的 Markdown 全文。**

想快速吸收 B 站上的技术讲解、硬核科普和经验分享，从头看完一支几十分钟的长视频太耗时间；常见的 AI 总结工具只吐出几条干瘪要点，丢失了推导细节；直接看 B 站自带字幕（尤其是语音识别生成的 AI 字幕），又没有章节层次，句子被时间轴切得支离破碎，还夹杂着口水词和同音错字。

**`@fukangz/cli-bilibili-subtitles`** 提供独立的命令行工具 **`bili-subs`** 与随包附带的通用 **Agent Skill**，面向 **Claude Code、Cursor、Codex** 等各类 Coding Agent 与终端用户：**它先下载 B 站视频已有的字幕，再按需将其润色整理成一篇结构清晰、带原片跳转链接的完整 Markdown 文章**，让你通过阅读就能高效吃透视频内容；同时支持**翻看你的自建收藏夹或按关键词搜全站**，先帮你筛出值得看的视频，再把讲得最透的那一期整理成文。

具体来说，它围绕这套流程解决了四个关键问题：

- **整理成完整文章，不做缩水摘要**：润色不是把视频压成几条提纲，而是划分多级章节、合拢碎句、清理口头禅并修正同音错字，尽量忠实保留原话细节与论述次序（缺少中文字幕时自动降级外语轨，润色时译为流畅简体中文）。
- **章节自带 `[▶ 分:秒]` 原片跳转**：纯文字承载不了图表、演示或代码时，点击每个章节标题旁的跳转链接即可直达 B 站原片对应时刻核对画面。
- **先零费用挑片，再按需精校**：“搜视频、翻自建收藏夹与下载原始字幕”均不调用润色模型。你可以直接或通过 Agent 先批量拉取原始字幕横向对比、排雷，等你选中最值得细读的一期，再单独生成精校文章。
- **不绑定特定宿主，长视频不爆上下文，扫码免抠 Cookie**：随包提供通用 Agent Skill，可在各类 Coding Agent 对话中直接触发，也可在终端独立运行；润色由 CLI 直接读盘并另起独立模型调用完成，不挤占主对话窗口；`bili-subs login` 终端扫码登录，凭据独立保存在用户级目录，绝不发送给大模型。

---

## 效果对比

整个过程对应两份本地 Markdown 文件：下载会先保存一份逐行带时间戳的**原始字幕**（`transcript.md`），润色则会基于它生成带概览、二级章节导览与原片跳转链接的**可读全文**（`transcript.polished.md`）。顶部导航是叠加层，下方仍保留完整正文。下面的片段直观展示了从 B 站 AI 字幕到精校文章的变化：

![AI 辅助读书合成视频 BV1example 的原始字幕 transcript.md 与润色文章 transcript.polished.md 对比示意图](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/subtitle-comparison.svg)

产物默认保存在当前工作目录的 `.subtitles/<BV号>-<视频标题>/` 下（重复运行会自动编号，不会覆盖已有文件）。想看完整的 YAML 元数据头（标题、UP 主、发布时间、播放/点赞快照等）和多章节正文，可以直接点开这两份合成示例文档（`BV1example`、作者、统计与字幕均为虚构）：

- [完整原始字幕示例（`transcript.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.md)
- [完整润色文章示例（`transcript.polished.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.polished.md)

---

## 你可以这样用它

接入随包附带的 `bilibili-subtitles` Skill 后，你可以直接用自然语言让 Claude Code、Cursor、Codex 等 Agent 完成任务（也可以在终端直接运行对应命令）。常见用法按从单条精读到批量挑片分为三种：

### 1. 把一条长视频整理成精读文章

遇到想啃下来的长视频，直接把链接或 BV 号丢给 Agent：

> *“把 `https://www.bilibili.com/video/BV1EXAMPLE01/?p=2` 整理成一篇 Markdown 文章。”*

CLI 会先下载该视频（或指定分 P）已有的字幕轨道保存为 `transcript.md`，再另起独立模型调用润色为 `transcript.polished.md`——划分多级章节、顺句纠错、尽量保留完整推导过程，并在每个章节旁挂上 **`[▶ 分:秒]`** 原片跳转链接；若原字幕为外语，润色时会自动译为流畅的简体中文。

> **关于费用与上下文**：润色会**额外发起独立的模型调用**（产生相应模型费用），直接从本地读取 `transcript.md` 并写出成稿，**默认不把整篇字幕或文章塞进当前 Agent 的对话上下文**，长视频也不会撑爆聊天窗口。

### 2. 翻吃灰收藏夹或搜全站，先零费用挑片再精读

很多时候，比“看长视频慢”更头疼的是**不知道哪一条值得精读**。你可以先让 Agent 替你筛选对比，再决定把哪一期润色成文：

- **翻自建收藏夹**（不含订阅的收藏夹或合集）：
  > *“翻一下我的自建收藏夹，挑出和「AI 辅助读书」相关的视频先只下原始字幕对比各家方案，给我一份推荐；讲得最透彻的那一期再润色成文章。”*
- **按关键词搜全站补充**：
  > *“再在 B 站搜一下「AI 辅助读书」播放量高或最新发布的相关视频，挑两三条干货多的下字幕补充对比，把最值得留档的一条精校成文。”*

搜索视频（支持综合、最多播放、最新发布、最多弹幕、最多收藏排序）、翻自建收藏夹和下载原始字幕**均不调用润色模型（零润色费用）**。Agent 会筛出具备可用 BV 号的候选视频，批量下载原始字幕并按需读取原稿做横向对比；等你拍板后，再只对选中的视频触发精校。

### 3. 只下载原始字幕当本地底稿（零模型费用）

如果只想先拿一份带视频元数据的逐行时间轴文本，也可以只运行下载步骤：

> *“帮我下载 `BV1EXAMPLE01` 的字幕，先不用润色。”*

这一步只读取视频**已有的字幕轨道**，**不调用大模型、速度快且零费用**；工具默认只将 `transcript.md` 写入本地并返回路径，不会把全文强行塞进当前对话。你可以留作底稿随时核对原话、手动改好专有名词后再润色，或换不同模型重跑对比。

---

## 快速开始

环境要求：Node.js 22.19+。

> **关于 B 站登录与隐私安全**：获取 B 站 AI 字幕、搜索视频和浏览自建收藏夹都需要有效的 B 站登录态，安装后在终端扫码登录一次即可（免去手动复制 Cookie）。凭据单独保存在用户级配置目录的 `credentials.json`（`0600` 权限），**仅发往 B 站接口，不写入项目目录、不与 Pi 或 dsh 共享，也绝不发送给大模型**。

1. **全局安装并登录 B 站账号**

   ```sh
   # 全局安装 CLI
   npm install -g @fukangz/cli-bilibili-subtitles

   # 用手机 B 站 App 扫描终端二维码完成登录
   bili-subs login
   ```

2. **按需配置润色模型**

   仅搜视频、翻收藏夹和下载原始字幕可跳过此步。如需润色成文，由于独立 CLI 没有可复用的宿主会话模型，运行交互配置填写模型接口与 API Key（密钥隐藏输入；字段说明见下文 [配置模型](#配置模型)）：

   ```sh
   bili-subs config
   ```

3. **接入 Coding Agent，或直接在终端使用**

   - **接入 Claude Code、Codex、Cursor 等 Agent**：把随包附带的 `bilibili-subtitles` Skill 复制到 Agent 的 skills 目录即可直接用自然语言对话，Skill 会自动区分零开销发现/下载与按需计费润色（以下为 macOS / Linux 示例，Claude Code 可改为 `~/.claude/skills/`；Windows 用户可先运行 `npm root -g` 找到全局安装目录后手动复制该文件夹）：

     ```sh
     mkdir -p ~/.agents/skills
     cp -R "$(npm root -g)/@fukangz/cli-bilibili-subtitles/skills/bilibili-subtitles" ~/.agents/skills/
     ```

   - **直接在终端使用**：

     ```sh
     # 1. 搜索普通视频，或浏览当前账号自建收藏夹（每页固定 20 条）
     bili-subs search "Rust 教程" --order click --page 1
     bili-subs favorites list
     bili-subs favorites videos 123456 --page 1

     # 2. 下载原始字幕（零模型费用）；默认写入 .subtitles/<BV号>-<视频标题>/transcript.md
     bili-subs download BV1EXAMPLE01
     bili-subs download "https://www.bilibili.com/video/BV1EXAMPLE01/" --page 2 --out notes

     # 3. 按需润色成文（默认输出 transcript.polished.md）
     bili-subs config test   # 可选：发送最小请求检查模型连通性，会产生少量费用
     bili-subs polish ".subtitles/<视频目录>/transcript.md"
     ```

---

## 配置模型

仅润色成文时需要配置模型。推荐运行 `bili-subs config` 交互填写（API Key 隐藏终端输入），也可以直接编辑用户级配置文件 `$XDG_CONFIG_HOME/bili-subs/config.json`（默认 `~/.config/bili-subs/config.json`）：

```json
{
  "polish": {
    "api": "openai-completions",
    "baseUrl": "https://api.deepseek.com",
    "model": "deepseek-v4.1-flash",
    "apiKey": "sk-...",
    "contextWindow": 1000000,
    "maxTokens": 384000,
    "timeoutMs": 300000
  }
}
```

| 字段 | 必填 | 说明 |
| :--- | :--- | :--- |
| `polish.api` | 是 | 接口协议：`openai-completions`、`openai-responses` 或 `anthropic-messages`，见下表。 |
| `polish.baseUrl` | 是 | 服务商基础地址，不含接口路径；须为 HTTPS（本机 `localhost` / `127.0.0.1` / `[::1]` 允许 HTTP）。 |
| `polish.model` | 是 | 服务商的模型名称。 |
| `polish.apiKey` | 是 | 模型 API Key；仅从此文件读取，不读环境变量。 |
| `polish.contextWindow` | 是 | 模型上下文窗口（正整数 token 数），按服务商文档填写。 |
| `polish.maxTokens` | 是 | 单次最大输出 token 数（正整数，不能大于 `contextWindow`）；长视频全文润色需留足上限。 |
| `polish.reasoningEffort` | 否 | 思考强度：`minimal`、`low`、`medium`、`high`、`xhigh` 或 `max`；可用档位取决于模型。 |
| `polish.timeoutMs` | 否 | 单阶段模型请求超时时间（正整数，单位毫秒），默认 `120000`。 |

`baseUrl` 只需填到接口路径之前，CLI 会按 `api` 自动补全路径：

| `api` | 适用接口 | `baseUrl` 示例 | 实际请求地址 |
| :--- | :--- | :--- | :--- |
| `openai-completions` | OpenAI Chat Completions 及兼容服务（如 DeepSeek） | `https://api.deepseek.com` | `<baseUrl>/chat/completions` |
| `openai-responses` | OpenAI Responses | `https://api.openai.com/v1` | `<baseUrl>/responses` |
| `anthropic-messages` | Anthropic Messages | `https://api.anthropic.com` | `<baseUrl>/v1/messages` |

> 配置与凭据均为纯用户级存储（忽略项目目录配置，也不读取环境变量 API Key、不支持自定义 headers / UA）：B 站登录凭据由 `bili-subs login` 单独保存在同目录 `credentials.json`（`0600` 权限），不属于上述模型配置，请勿手动写入 `config.json`；凭据仅用于请求 B 站接口，绝不发送给大模型，也不与 Pi 或 dsh 共享。

---

## 为什么这样设计

整个工作流刻意拆分为**零模型开销的“发现与下载”**和**按需触发的“独立润色”**两个阶段，整体链路如下：

![发现视频与下载原始字幕零模型开销，可在 transcript.md 直接止步供 Agent 调研；需要精校时再另起独立模型调用润色为 transcript.polished.md，字幕不进入当前对话上下文](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/workflow.svg)

### 为什么把“下载”和“润色”拆成两步？

- **零成本广度挑片，按需精校**：下载只读取视频已有字幕轨道，速度快且不花模型费用。让 Agent 翻收藏夹或搜全站时，可以先拉取多条原始字幕快速筛选对比，只为真正值得细读的视频支付精校费用。
- **独立模型调用，不污染当前对话上下文**：润色不是让当前对话里的 Agent 先把整篇字幕读进聊天记录再改写，而是由 CLI 直接从本地读取 `transcript.md`、另起独立的模型请求写出 `transcript.polished.md`，只把输出路径和简短结果（含已报告用量）返回给主对话——长视频字幕既不挤占主对话上下文，也不会把无关的聊天历史带进润色请求。
- **本地底稿可核对、可复用**：原始字幕 `transcript.md` 始终保留在本地。你可以随时对照原话核查、手动修正专有名词后再润色，或者换一个模型重新润色，无需重复下载。

### 适用前提与边界

- **只读取视频已有字幕轨道**：优先选择中文字幕（同档优先人工轨道，含 B 站 AI 字幕），缺中文时自动降级选择英文或其他外语轨并在润色时译为简体中文；若视频无可用字幕轨道（`NO_SUBTITLE`），会明确提示并跳过，**不做音视频下载、语音转写或画面识别**——以此换取秒级响应与零本地算力批量筛片。
- **支持的链接格式**：支持 BV 号与完整 `bilibili.com/video/BV...` 链接（含指定分 P）；**暂不支持 `b23.tv` 分享短链**。
- **收藏夹范围**：仅支持读取当前登录账号的**自建收藏夹**（含私密），不含订阅的收藏夹或视频合集。
- **路径与防覆盖边界**：CLI 的路径参数（`--out`、字幕路径）均限定为当前工作目录内的相对路径，不接受绝对路径或目录外路径；重复输出会自动编号，不会覆盖已有文件。
- **忠实润色目标与核对入口**：润色仅在你明确要求时触发，以忠实还原原意与论述次序为目标；受模型能力及字幕本身不含画面信息所限，关键数据、图表或代码建议结合章节旁的 `[▶ 分:秒]` 跳转链接回看原片核对。

### 命令一览

`bili-subs` 提供了覆盖“找视频 → 下字幕 → 润色成文”的完整命令链路（外加登录与配置子命令；接入 Skill 后由 Agent 按意图自动调用）：

| 命令 | 作用 | 是否调用大模型 |
| :--- | :--- | :--- |
| `bili-subs search <关键词> [--page N] [--order ORDER]` | 按关键词搜索 B 站普通视频，支持排序（`totalrank` / `click` 默认 / `pubdate` / `dm` / `stow`）与分页 | 否 |
| `bili-subs favorites list` | 列出当前账号的自建收藏夹目录 | 否 |
| `bili-subs favorites videos <完整收藏夹ID> [--page N]` | 按目录返回的完整 ID 分页读取指定自建收藏夹内的视频列表 | 否 |
| `bili-subs download <BV号或链接> [--page N] [--out DIR]` | 下载视频已有字幕（缺中文时自动选外语轨），保存为 `transcript.md` | 否 |
| `bili-subs polish <字幕路径> [--out FILE]` | 另起独立模型调用，将原始字幕润色为带章节与原片跳转的 `transcript.polished.md`（外语自动译为简体中文） | 是（独立调用，字幕不进当前对话上下文） |
| `bili-subs login` | 终端扫码登录并保存用户级 B 站凭据 | 否 |
| `bili-subs config` / `config show` / `config test` | 交互配置模型、查看脱敏配置，或发送最小请求测试连通性 | 仅 `config test`（少量费用） |

### 输出流与退出码

命令结果以可读纯文本输出到 `stdout`，进度、警告与错误信息输出到 `stderr`（如需程序化结构结果，可直接使用 [Core 核心库](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)）：

| 退出码 | 含义 |
| :--- | :--- |
| `0` | 成功（包括显示帮助 `--help`） |
| `2` | 参数、输入文件或配置有误，B 站未登录或登录失效，扫码超时，模型认证失败，或模型不存在、拒绝请求 |
| `1` | 其他失败，包括分 P 无可用字幕、网络错误、限流、超时、输出被截断、模型输出校验失败或任务被取消 |

更详细的系统架构、选轨与编排设计见 [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)。

---

## 常见问题

- **提示需要登录、登录失效，或想切换 B 站账号**：在终端重新运行 `bili-subs login` 扫码覆盖即可。
- **模型未配置、认证失败或请求失败**：用 `bili-subs config show` 检查脱敏配置，用 `bili-subs config` 更新 `api`、`baseUrl`、`model` 与密钥，再用 `bili-subs config test` 验证连通性（无需重新登录 B 站）。
- **提示字幕超出上下文或输出被截断**：换用上下文更大的模型并将 `contextWindow` 改为实际值；输出截断时在模型允许范围内调大 `maxTokens` 或换用输出上限更高的模型。
- **长视频请求超时**：在 `config.json` 中调大 `polish.timeoutMs`（例如设为 `300000`）。
- **遇到 `NO_SUBTITLE`、不支持 `b23.tv`、仅支持自建收藏夹、触发限流，或提示路径被拒绝**：通用接口与轨道限制见上方 [适用前提与边界](#适用前提与边界) 及 [Core 文档](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)；路径被拒绝时，请确认传入的是当前工作目录内的相对路径。

---

## 延伸阅读

- [项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)（完整项目介绍与其他原生入口：Pi / dsh）
- [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)（两阶段编排、协议适配与技术实现细节）
- [安全政策](https://github.com/FukangZ/bilibili-subtitles/blob/main/SECURITY.md)（凭据存储、网络与文件信任边界）
- [Core 核心库与文件格式规范](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)
