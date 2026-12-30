# @fukangz/pi-bilibili-subtitles

![bilibili-subtitles：把 B 站长视频整理成带原片跳转的可读全文，让 AI Agent 帮你搜索、翻收藏夹、下字幕并按需精校](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/hero.svg)

[![npm version](https://img.shields.io/npm/v/@fukangz/pi-bilibili-subtitles?style=flat-square&label=npm&color=fb7299)](https://www.npmjs.com/package/@fukangz/pi-bilibili-subtitles)

[效果对比](#效果对比) · [你可以这样用它](#你可以这样用它) · [快速开始](#快速开始) · [按需配置](#按需配置) · [为什么这样设计](#为什么这样设计) · [常见问题](#常见问题)

**把 B 站硬核长视频，整理成值得细读、可随时跳回原片的 Markdown 全文。**

想快速吸收 B 站上的技术讲解、硬核科普和经验分享，从头看完一支几十分钟的长视频太耗时间；常见的 AI 总结工具只吐出几条干瘪要点，丢失了推导细节；直接看 B 站自带字幕（尤其是语音识别生成的 AI 字幕），又没有章节层次，句子被时间轴切得支离破碎，还夹杂着口水词和同音错字。

**`@fukangz/pi-bilibili-subtitles`** 是面向 **Pi Agent** 的原生扩展：**它让 Pi 先下载 B 站视频已有的字幕，再按需将其润色整理成一篇结构清晰、带原片跳转链接的完整 Markdown 文章**，让你通过阅读就能高效吃透视频内容；同时支持让 Pi **翻看你的自建收藏夹或按关键词搜全站**，先帮你筛出值得看的视频，再把讲得最透的那一期整理成文。

具体来说，它围绕这套流程解决了四个关键问题：

- **整理成完整文章，不做缩水摘要**：润色不是把视频压成几条提纲，而是划分多级章节、合拢碎句、清理口头禅并修正同音错字，尽量忠实保留原话细节与论述次序（缺少中文字幕时自动降级外语轨，润色时译为流畅简体中文）。
- **章节自带 `[▶ 分:秒]` 原片跳转**：纯文字承载不了图表、演示或代码时，点击每个章节标题旁的跳转链接即可直达 B 站原片对应时刻核对画面。
- **先零费用挑片，再按需精校**：“搜视频、翻自建收藏夹与下载原始字幕”均不调用润色模型。Pi 可以先批量拉取原始字幕帮你横向对比、排雷，等你选中最值得细读的一期，再单独生成精校文章。
- **开箱复用 Pi 会话模型，不爆上下文，终端扫码免抠 Cookie**：润色默认直接复用你当前 Pi 会话的 `/model`、认证与思考强度（无需另配 API Key），且由工具读盘另起独立模型调用，几万字长视频不会塞爆主对话；运行 `/bilibili-login` 即可扫码登录，凭据独立保存在用户级文件中，绝不发给大模型。

---

## 效果对比

整个过程对应两份本地 Markdown 文件：下载会先保存一份逐行带时间戳的**原始字幕**（`transcript.md`），润色则会基于它生成带概览、二级章节导览与原片跳转链接的**可读全文**（`transcript.polished.md`）。顶部导航是叠加层，下方仍保留完整正文。下面的片段直观展示了从 B 站 AI 字幕到精校文章的变化：

![AI 辅助读书合成视频 BV1example 的原始字幕 transcript.md 与润色文章 transcript.polished.md 对比示意图](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/subtitle-comparison.svg)

产物默认保存在当前工作目录的 `.subtitles/<BV号>-<视频标题>/` 下（重复运行会自动编号，不会覆盖已有文件）。想看完整的 YAML 元数据头（标题、UP 主、发布时间、播放/点赞快照等）和多章节正文，可以直接点开这两份合成示例文档（`BV1example`、作者、统计与字幕均为虚构）：

- [完整原始字幕示例（`transcript.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.md)
- [完整润色文章示例（`transcript.polished.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.polished.md)

---

## 你可以这样用它

装好并扫码登录后无需记忆工具名，直接在 Pi 对话中用自然语言提需求即可。常见用法按从单条精读到批量挑片分为三种：

### 1. 把一条长视频整理成精读文章

遇到想啃下来的长视频，直接把链接或 BV 号发给 Pi：

> *“把 `https://www.bilibili.com/video/BV1EXAMPLE01/?p=2` 整理成一篇 Markdown 文章。”*

扩展会先下载该视频（或指定分 P）已有的字幕轨道保存为 `transcript.md`，再另起独立模型调用润色为 `transcript.polished.md`——划分多级章节、顺句纠错、尽量保留完整推导过程，并在每个章节旁挂上 **`[▶ 分:秒]`** 原片跳转链接；若原字幕为外语，润色时会自动译为流畅的简体中文。

> **关于费用与上下文**：润色会**额外发起独立的模型调用**（产生相应模型费用），工具直接从本地读取 `transcript.md` 并写出成稿，**默认不把整篇字幕或文章塞进当前 Pi 对话上下文**，长视频也不会撑爆聊天窗口。

### 2. 让 Pi 翻吃灰收藏夹或搜全站，先零费用挑片再精读

很多时候，比“看长视频慢”更头疼的是**不知道哪一条值得精读**。你可以先让 Pi 替你筛选对比，再决定把哪一期润色成文：

- **翻自建收藏夹**（不含订阅的收藏夹或合集）：
  > *“翻一下我的自建收藏夹，挑出和「AI 辅助读书」相关的视频先只下原始字幕对比各家方案，给我一份推荐；讲得最透彻的那一期再润色成文章。”*
- **按关键词搜全站补充**：
  > *“再在 B 站搜一下「AI 辅助读书」播放量高或最新发布的相关视频，挑两三条干货多的下字幕补充对比，把最值得留档的一条精校成文。”*

搜索视频（支持综合、最多播放、最新发布、最多弹幕、最多收藏排序）、翻自建收藏夹和下载原始字幕**均不调用润色模型（零润色费用）**。Pi 会筛出具备可用 BV 号的候选视频，批量下载原始字幕并按需读取原稿做横向对比；等你拍板后，再只对选中的视频触发精校。

### 3. 只下载原始字幕当本地底稿（零模型费用）

如果只想先拿一份带视频元数据的逐行时间轴文本，也可以只运行下载步骤：

> *“帮我下载 `BV1EXAMPLE01` 的字幕，先不用润色。”*

这一步只读取视频**已有的字幕轨道**，**不调用大模型、速度快且零费用**；工具默认只将 `transcript.md` 写入本地并返回路径，不会把全文强行塞进当前对话。你可以留作底稿随时核对原话、手动改好专有名词后再润色，或换不同模型重跑对比。

---

## 快速开始

> **关于 B 站登录与隐私安全**：获取 B 站 AI 字幕、搜索视频和浏览自建收藏夹都需要有效的 B 站登录态，安装后在 Pi 终端扫码登录一次即可（免去手动复制 Cookie）。凭据单独保存在 `~/.pi/agent/bilibili-subtitles.credentials.json`（`0600` 权限），**仅发往 B 站接口，不写入项目配置，也绝不发送给大模型**。

1. **安装扩展**

   ```sh
   pi install npm:@fukangz/pi-bilibili-subtitles
   ```

2. **登录 B 站账号**

   在 **Pi 交互式终端（TUI）** 运行：

   ```text
   /bilibili-login
   ```

   用手机 B 站 App 扫码确认即可（按 `Esc` / `Ctrl+C` 可取消）。凭据保存后立即生效，无需重启 Pi；后续如需切换账号，重新运行 `/bilibili-login` 即可覆盖。

3. **直接开始对话**

   回到 Pi 对话中，直接用自然语言发给 Pi 即可。润色默认复用你当前 Pi 会话使用的模型与思考强度（通过 `/model` 与 `/login` 配置），无需另外配置 API Key。

---

## 按需配置

开箱即用，通常无需修改任何配置。如果你想为润色单独固定模型（例如对话用主力模型、润色换成更大上下文或更经济的模型）、指定思考强度或延长超时，编辑用户级配置文件 `~/.pi/agent/bilibili-subtitles.json`（若自定义了 Pi 的 agent 目录，则位于该目录下）即可——**扩展只读取用户级配置（忽略项目目录配置），修改后下次调用立即生效，无需重启 Pi 或 `/reload`**：

```json
{
  "polish": {
    "provider": "anthropic",
    "model": "claude-sonnet-4-20250514",
    "thinking": "medium",
    "timeoutMs": 120000
  }
}
```

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `polish.provider` + `polish.model` | 跟随当前 Pi 会话 | 固定润色模型；**两项必须同时填写**，且须已在 Pi 中注册并完成认证（`/model` / `models.json`、`/login`）。 |
| `polish.thinking` | 跟随当前 Pi 会话 | 润色思考强度，可选 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。显式配置不支持的档位会报错；跟随会话超出模型能力时自动降级并提示。 |
| `polish.timeoutMs` | `120000` | 单阶段模型请求超时时间（正整数，单位毫秒，默认 2 分钟）；长视频或深度思考时可适当调高，如 `300000`。 |

> B 站登录凭据由 `/bilibili-login` 单独保存在 `~/.pi/agent/bilibili-subtitles.credentials.json`（`0600` 权限），不属于上述普通配置，请勿手动写入 `bilibili-subtitles.json` 或项目配置；凭据仅用于请求 B 站接口，绝不发送给大模型。

---

## 为什么这样设计

整个工作流刻意拆分为**零模型开销的“发现与下载”**和**按需触发的“独立润色”**两个阶段，整体链路如下：

![发现视频与下载原始字幕零模型开销，可在 transcript.md 直接止步供 Agent 调研；需要精校时再另起独立模型调用润色为 transcript.polished.md，字幕不进入当前对话上下文](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/workflow.svg)

### 为什么把“下载”和“润色”拆成两步？

- **零成本广度挑片，按需精校**：下载只读取视频已有字幕轨道，速度快且不花模型费用。让 Pi 翻收藏夹或搜全站时，可以先拉取多条原始字幕快速筛选对比，只为真正值得细读的视频支付精校费用。
- **独立模型调用，不污染当前对话上下文**：润色不是让当前对话里的 Pi 先把整篇字幕读进聊天记录再改写，而是由工具直接从本地读取 `transcript.md`、另起独立的模型请求写出 `transcript.polished.md`，只把输出路径和简短结果（含已报告用量）返回给主会话——长视频字幕既不挤占主对话上下文，也不会把无关的聊天历史带进润色请求。
- **本地底稿可核对、可复用**：原始字幕 `transcript.md` 始终保留在本地。你可以随时对照原话核查、手动修正专有名词后再润色，或者换一个模型重新润色，无需重复下载。

### 适用前提与边界

- **只读取视频已有字幕轨道**：优先选择中文字幕（同档优先人工轨道，含 B 站 AI 字幕），缺中文时自动降级选择英文或其他外语轨并在润色时译为简体中文；若视频无可用字幕轨道（`NO_SUBTITLE`），会明确提示并跳过，**不做音视频下载、语音转写或画面识别**——以此换取秒级响应与零本地算力批量筛片。
- **支持的链接格式**：支持 BV 号与完整 `bilibili.com/video/BV...` 链接（含指定分 P）；**暂不支持 `b23.tv` 分享短链**。
- **收藏夹范围**：仅支持读取当前登录账号的**自建收藏夹**（含私密），不含订阅的收藏夹或视频合集。
- **忠实润色目标与核对入口**：润色仅在你明确要求时触发，以忠实还原原意与论述次序为目标；受模型能力及字幕本身不含画面信息所限，关键数据、图表或代码建议结合章节旁的 `[▶ 分:秒]` 跳转链接回看原片核对。

### 提供的工具

扩展向 Pi 提供了 **5 个工具**（外加 `/bilibili-login` 登录命令），覆盖“找视频 → 下字幕 → 润色成文”的完整链路（日常直接用自然语言对话即可，由 Pi 按需调用）：

| 工具名 | 作用 | 是否调用大模型 |
| :--- | :--- | :--- |
| `bilibili_search_videos` | 按关键词搜索 B 站普通视频，支持排序与分页 | 否 |
| `bilibili_list_favorite_folders` | 列出当前账号的自建收藏夹目录 | 否 |
| `bilibili_list_favorite_videos` | 分页读取指定自建收藏夹内的视频列表 | 否 |
| `bilibili_download_subtitle` | 下载视频已有字幕（缺中文时自动选外语轨），保存为 `transcript.md` | 否 |
| `bilibili_polish_subtitle` | 另起独立模型调用，将原始字幕润色为带章节与原片跳转的 `transcript.polished.md`（外语自动译为简体中文） | 是（独立调用，字幕不进当前对话上下文） |

更详细的系统架构、选轨与编排设计见 [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)。

---

## 常见问题

- **提示需要登录、登录失效，或想切换 B 站账号**：在 Pi 交互式终端重新运行 `/bilibili-login` 扫码确认即可，新凭据会覆盖旧凭据并立即生效，无需重启 Pi。
- **运行 `/bilibili-login` 提示无法打开界面或窗口太小**：该命令仅支持在 Pi 交互式终端（TUI）中无参数运行；若提示二维码超出尺寸，拉大终端窗口后再试。
- **提示模型未找到、未认证或思考强度不支持**：检查当前 Pi 会话的 `/model`、`models.json` 与 `/login`；若在 `~/.pi/agent/bilibili-subtitles.json` 中固定了润色模型，核对 `polish.provider`、`polish.model` 与 `polish.thinking`（无需重新登录 B 站）。
- **长视频润色超时、超出上下文或输出被截断**：润色为读取完整字幕的全文请求，可临时用 `/model` 切到更大上下文/输出上限的模型，或在 `~/.pi/agent/bilibili-subtitles.json` 中固定润色模型并调大 `polish.timeoutMs`（如 `300000`）。
- **遇到 `NO_SUBTITLE`、不支持 `b23.tv`、仅支持自建收藏夹或触发限流**：属于 B 站字幕轨道与接口本身的通用边界，详见上方 [适用前提与边界](#适用前提与边界) 及 [Core 文档](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)。

---

## 延伸阅读

- [项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)（完整项目介绍与其他入口：dsh / CLI + Skill）
- [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)（两阶段编排、扩展边界与技术实现细节）
- [安全政策](https://github.com/FukangZ/bilibili-subtitles/blob/main/SECURITY.md)（凭据存储、网络与文件信任边界）
- [Core 核心库与文件格式规范](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)
