<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="bilibili-subtitles：把 B 站长视频变成带原片跳转的可读全文，让 AI Agent 帮你搜索、翻收藏夹、下字幕并按需精校">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@fukangz/cli-bilibili-subtitles"><img src="https://img.shields.io/npm/v/@fukangz/cli-bilibili-subtitles?style=flat-square&label=cli%20%2B%20skill&color=52525b" alt="cli version"></a>
  <a href="https://www.npmjs.com/package/@fukangz/pi-bilibili-subtitles"><img src="https://img.shields.io/npm/v/@fukangz/pi-bilibili-subtitles?style=flat-square&label=pi%20plugin&color=fb7299" alt="pi version"></a>
  <a href="https://www.npmjs.com/package/@fukangz/dsh-bilibili-subtitles"><img src="https://img.shields.io/npm/v/@fukangz/dsh-bilibili-subtitles?style=flat-square&label=dsh%20plugin&color=00aeec" alt="dsh version"></a>
</p>

<p align="center">
  <a href="#你能拿到什么从碎台词到可读文章">效果对比</a> ·
  <a href="#你可以这样用它">使用场景</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#为什么这样设计">设计取舍与边界</a> ·
  <a href="#参与开发">参与开发</a>
</p>

**把 B 站硬核长视频，整理成值得细读、可随时跳回原片的 Markdown 全文。**

想快速吸收 B 站上的技术讲解、硬核科普和经验分享，从头看完一支几十分钟的长视频太耗时间；常见的 AI 总结工具只吐出几条干瘪要点，丢失了推导细节；直接看 B 站自带字幕（尤其是语音识别生成的 AI 字幕），又没有章节层次，句子被时间轴切得支离破碎，还夹杂着口水词和同音错字。

**`bilibili-subtitles`** 通过你的 AI Agent（支持 **Claude Code、Cursor、Codex、Pi、DeepSeek Harness** 及终端直接使用）来解决这个问题：**它先下载 B 站视频已有的字幕，再按需将其润色整理成一篇结构清晰、带原片跳转链接的完整 Markdown 文章**，让你通过阅读就能高效吃透视频内容；同时，它还支持让 Agent **翻看你的自建收藏夹或按关键词搜全站**，先帮你筛出值得看的视频，再把讲得最透的那一期整理成文。

具体来说，它围绕这套流程解决了四个关键问题：

- **整理成完整文章，不做缩水摘要**：润色不是把视频压成几条提纲，而是划分多级章节、合拢碎句、清理口头禅并修正同音错字，尽量忠实保留原话细节与论述次序（缺少中文字幕时自动降级外语轨，润色时译为流畅简体中文）。
- **章节自带 `[▶ 分:秒]` 原片跳转**：纯文字承载不了图表、演示或代码时，点击每个章节标题旁的跳转链接即可直达 B 站原片对应时刻核对画面。
- **先零费用挑片，再按需精校**：“搜视频、翻自建收藏夹与下载原始字幕”均不调用润色模型。Agent 可以先批量拉取原始字幕帮你横向对比、排雷，等你选中最值得细读的一期，再单独生成精校文章。
- **长视频不爆对话上下文，扫码免抠 Cookie**：润色由工具直接读盘并另起独立模型调用完成，几万字长视频不会塞爆当前聊天窗口；安装后手机 B 站 App 扫码登录，凭据本地隔离保存，仅发往 B 站、绝不发送给大模型。

---

<a id="你能拿到什么从碎台词到可读文章"></a>

## 效果对比：从碎台词到可读文章

整个过程对应两份本地 Markdown 文件：下载会先保存一份逐行带时间戳的**原始字幕**（`transcript.md`），润色则会基于它生成带概览、二级章节导览与原片跳转链接的**可读全文**（`transcript.polished.md`）。顶部导航是叠加层，下方仍保留完整正文；正文以流畅自然段为主，允许克制的 Markdown 扫读排版与忠于口播的标准 LaTeX 数学公式。下面的片段直观展示了从 B 站 AI 字幕到精校文章的变化：

<p align="center">
  <img src="./assets/readme/subtitle-comparison.svg" width="100%" alt="AI 辅助读书合成视频 BV1example 的原始字幕 transcript.md 与润色文章 transcript.polished.md 对比示意图">
</p>

产物默认保存在当前工作目录的 `.subtitles/<BV号>-<视频标题>/` 下（重复运行会自动编号，不会覆盖已有文件）。想看完整的 YAML 元数据头（标题、UP 主、发布时间、播放/点赞快照等）和多章节正文，可以直接点开这两份合成示例文档（`BV1example`、作者、统计与字幕均为虚构）：

- [完整原始字幕示例（`transcript.md`）](docs/examples/transcript.md)
- [完整润色文章示例（`transcript.polished.md`）](docs/examples/transcript.polished.md)

---

## 你可以这样用它

接入 Agent 后无需记忆命令，直接用自然语言提需求即可。常见用法按从单条精读到批量挑片分为三种：

### 1. 把一条长视频整理成精读文章

遇到想啃下来的长视频，直接把链接或 BV 号丢给 Agent：

> *“把 `https://www.bilibili.com/video/BV1example/?p=1` 整理成一篇 Markdown 文章。”*

插件会先下载该视频（或指定分 P）已有的字幕轨道保存为 `transcript.md`，再另起独立模型调用润色为 `transcript.polished.md`——划分多级章节、顺句纠错、尽量保留完整推导过程，并在每个章节旁挂上 **`[▶ 分:秒]`** 原片跳转链接；若原字幕为外语，润色时会自动译为流畅的简体中文。

> **关于费用与上下文**：润色会**额外发起独立的模型调用**（产生相应模型费用），工具直接从本地读取 `transcript.md` 并写出成稿，**默认不把整篇字幕或文章塞进当前 Agent 的对话上下文**，长视频也不会撑爆聊天窗口。

### 2. 让 Agent 翻吃灰收藏夹或搜全站，先零费用挑片再精读

很多时候，比“看长视频慢”更头疼的是**不知道哪一条值得精读**。你可以先让 Agent 替你筛选对比，再决定把哪一期润色成文：

- **翻自建收藏夹**（不含订阅的收藏夹或合集）：
  > *“我最近对 AI 辅助读书很感兴趣，之前收藏了一堆 UP 主的经验分享。帮我翻一下我的自建收藏夹，根据标题和简介挑出相关视频，先只下载原始字幕对比大家的方法，给我一份方案推荐；讲得最透彻的那一期再润色成文章。”*
- **按关键词搜全站补充**：
  > *“再帮我在 B 站搜一下「AI 辅助读书」播放量高或最新发布的相关视频，挑两三条干货多的下字幕补充进来，看看有没有没提到的工作流，把最值得留档的一条精校成文。”*

搜索视频（支持综合、最多播放、最新发布、最多弹幕、最多收藏排序）、翻自建收藏夹和下载原始字幕**均不调用润色模型（零润色费用）**。Agent 会筛出具备可用 BV 号的候选视频，批量下载原始字幕并按需读取原稿做横向对比；等你拍板后，再只对选中的视频触发精校。

### 3. 只下载原始字幕当本地底稿（零模型费用）

如果只想先拿一份带视频元数据的逐行时间轴文本，也可以只运行下载步骤：

> *“帮我下载 `BV1example` 的字幕，先不用润色。”*

这一步只读取视频**已有的字幕轨道**，**不调用大模型、速度快且零费用**；工具默认只将 `transcript.md` 写入本地并返回路径，不会把全文强行塞进当前对话。你可以留作底稿随时核对原话、手动改好专有名词后再润色，或换不同模型重跑对比。

---

## 快速开始

项目提供两类接入方式：**Claude Code、Codex、Cursor 及终端**使用通用的 **CLI + Agent Skill**，**Pi Agent** 与 **DeepSeek Harness（dsh）** 提供开箱即用的原生插件。按你的环境直接跳转：

| 你使用的环境 | 接入方式 | 润色模型配置 |
| :--- | :--- | :--- |
| **Claude Code、Codex、Cursor 或终端** | [通用 CLI + Agent Skill](#cli-skill) | 独立配置模型接口（仅下载可跳过） |
| **Pi Agent** | [Pi 原生扩展](#pi-agent) | 默认复用当前 Pi 会话模型 |
| **DeepSeek Harness（dsh）** | [dsh 原生插件](#dsh-plugin) | 默认复用当前 dsh 会话模型 |

> **关于 B 站登录与隐私安全**：获取 B 站 AI 字幕、搜索视频和浏览自建收藏夹都需要登录态，安装后需用手机 B 站 App 扫码登录一次（免去手动复制 Cookie）。三个入口各自将凭据保存在独立的用户级文件中（`0600` 权限），**仅发往 B 站接口，不写入项目目录、不跨入口共享，也绝不发送给大模型**。

<a id="cli-skill"></a>

### 1. Claude Code、Codex、Cursor 或终端（CLI + Skill）

需要 Node.js 22.19+。先全局安装命令行工具，完成扫码登录与按需模型配置：

```sh
# 1. 全局安装 CLI
npm install -g @fukangz/cli-bilibili-subtitles

# 2. 手机 B 站 App 扫码登录
bili-subs login

# 3. 配置润色模型接口（仅搜视频、翻收藏夹和下载原始字幕可跳过）
bili-subs config
```

再把随包附带的 `bilibili-subtitles` Skill 复制到你所用 Agent 的 skills 目录（以下为 macOS / Linux 示例，以 `~/.agents/skills/` 为例，Claude Code 可改为 `~/.claude/skills/`；Windows 用户可先运行 `npm root -g` 找到全局安装目录后手动复制该文件夹）：

```sh
mkdir -p ~/.agents/skills
cp -R "$(npm root -g)/@fukangz/cli-bilibili-subtitles/skills/bilibili-subtitles" ~/.agents/skills/
```

装好后直接用自然语言让 Coding Agent 找视频、读字幕或润色成文即可。在终端手动使用时，也可直接组合 `bili-subs search`、`bili-subs favorites list` / `videos`、`bili-subs download <BV号>` 与 `bili-subs polish <字幕路径>`。详细说明见 [CLI 与 Skill 文档](packages/cli/README.md)。

<a id="pi-agent"></a>

### 2. Pi Agent

```sh
pi install npm:@fukangz/pi-bilibili-subtitles
```

安装后在 Pi 终端运行 `/bilibili-login` 扫码登录，即可按上文方式在对话中使用；润色默认复用当前 Pi 会话模型。详细说明见 [Pi 扩展文档](packages/pi/README.md)。

<a id="dsh-plugin"></a>

### 3. DeepSeek Harness（dsh）

```sh
dsh plugin --profile <profile> add @fukangz/dsh-bilibili-subtitles
```

安装后重启 dsh，在 Web 插件设置页点击扫码登录，即可按上文方式在对话中使用；润色默认复用当前 dsh 会话模型。详细说明见 [dsh 插件文档](packages/dsh/README.md)。

### 进阶配置

默认开箱即用；如需按习惯微调，可参考上方各入口文档：

- **自定义润色模型、思考强度与超时**：Pi 和 dsh 默认复用当前会话模型，也支持单独固定更经济或更大上下文的润色模型；CLI 没有可复用的会话模型，润色时需通过 `bili-subs config` 单独配置。
- **输出目录与防覆盖**：默认保存在当前工作目录的 `.subtitles/` 下，也可指定工作目录内的相对输出目录；重复运行会自动编号，不会覆盖已有文件。

---

## 为什么这样设计

整个工作流刻意拆分为**零模型开销的“发现与下载”**和**按需触发的“独立润色”**两个阶段，整体链路如下：

<p align="center">
  <img src="./assets/readme/workflow.svg" width="100%" alt="发现视频与下载原始字幕零模型开销，可在 transcript.md 直接止步供 Agent 调研；需要精校时再另起独立模型调用润色为 transcript.polished.md，字幕不进入当前对话上下文">
</p>

### 为什么把“下载”和“润色”拆成两步？

- **零成本广度挑片，按需精校**：下载只读取视频已有字幕轨道，速度快且不花模型费用。让 Agent 翻收藏夹或搜全站时，可以先拉取多条原始字幕快速筛选对比，只为真正值得细读的视频支付精校费用。
- **独立模型调用，不污染当前对话上下文**：润色不是让当前对话里的 Agent 先把整篇字幕读进聊天记录再改写，而是由工具直接读取本地 `transcript.md`、另起独立的模型请求写出 `transcript.polished.md`，只把输出路径和简短结果（含已报告用量）返回给主 Agent——长视频字幕既不挤占主对话上下文，也不会把无关的聊天历史带进润色请求。
- **本地底稿可核对、可复用**：原始字幕 `transcript.md` 始终保留在本地。你可以随时对照原话核查、手动修正专有名词后再润色，或者换一个模型重新润色，无需重复下载。

### 适用前提与边界

- **只读取视频已有字幕轨道**：优先选择中文字幕（同档优先人工轨道，含 B 站 AI 字幕），缺中文时自动降级选择英文或其他外语轨并在润色时译为简体中文；若视频无可用字幕轨道（`NO_SUBTITLE`），会明确提示并跳过，**不做音视频下载、语音转写或画面识别**——以此换取秒级响应与零本地算力批量筛片。
- **支持的链接格式**：支持 BV 号与完整 `bilibili.com/video/BV...` 链接（含指定分 P）；**暂不支持 `b23.tv` 分享短链**。
- **收藏夹范围**：仅支持读取当前登录账号的**自建收藏夹**（含私密），不含订阅的收藏夹或视频合集。
- **忠实润色目标与核对入口**：润色仅在你明确要求时触发，以忠实还原原意与论述次序为目标；受模型能力及字幕本身不含画面信息所限，关键数据、图表或代码建议结合章节旁的 `[▶ 分:秒]` 跳转链接回看原片核对。

<details>
<summary>查看插件提供的 5 个工具与对应 CLI 子命令</summary>

| 工具名（Pi / dsh） | 对应 CLI 命令 | 作用 | 是否调用大模型 |
| :--- | :--- | :--- | :--- |
| `bilibili_search_videos` | `bili-subs search` | 按关键词搜索 B 站普通视频，支持排序与分页 | 否 |
| `bilibili_list_favorite_folders` | `bili-subs favorites list` | 列出当前账号的自建收藏夹目录 | 否 |
| `bilibili_list_favorite_videos` | `bili-subs favorites videos` | 分页读取指定自建收藏夹内的视频列表 | 否 |
| `bilibili_download_subtitle` | `bili-subs download` | 下载视频已有字幕（缺中文时自动选外语轨），保存为 `transcript.md` | 否 |
| `bilibili_polish_subtitle` | `bili-subs polish` | 另起独立模型调用，将原始字幕润色为带章节与原片跳转的 `transcript.polished.md`（外语自动译为简体中文） | 是（独立调用，字幕不进当前对话上下文） |

</details>

更详细的系统架构、选轨规则与两阶段编排设计见 [架构与数据流](docs/architecture.md)。

---

## 参与开发

本仓库是 npm workspaces monorepo：除面向用户的 `cli`、`pi`、`dsh` 外，还包含宿主无关的核心库 [`@fukangz/core-bilibili-subtitles`](packages/core/README.md)，可用于二次集成。

- 本地环境、构建测试与提交约定：[贡献指南](CONTRIBUTING.md)
- 架构、设计决策与维护文档：[文档导航](docs/README.md)
- [安全政策](SECURITY.md) · [MIT 许可证](LICENSE)

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="200" alt="README made with beautify-github-readme"></a>
</p>
