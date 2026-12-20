<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="bilibili-subtitles：让 AI Agent 帮你搜索、浏览自建收藏夹、下载并润色 B 站视频字幕">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@fukangz/pi-bilibili-subtitles"><img src="https://img.shields.io/npm/v/@fukangz/pi-bilibili-subtitles?style=flat-square&label=pi%20plugin&color=fb7299" alt="pi version"></a>
  <a href="https://www.npmjs.com/package/@fukangz/dsh-bilibili-subtitles"><img src="https://img.shields.io/npm/v/@fukangz/dsh-bilibili-subtitles?style=flat-square&label=dsh%20plugin&color=00aeec" alt="dsh version"></a>
  <a href="https://www.npmjs.com/package/@fukangz/cli-bilibili-subtitles"><img src="https://img.shields.io/npm/v/@fukangz/cli-bilibili-subtitles?style=flat-square&label=cli%20%2B%20skill&color=52525b" alt="cli version"></a>
</p>

B 站上有大量高质量视频——技术讲解、硬核科普、经验分享——但从头到尾看完一支长视频，获取信息的效率太低。直接把字幕下载下来看，B 站自带字幕（尤其是语音识别生成的 AI 字幕）又很难读：没有章节层次，一句话被时间轴切得支离破碎，还夹杂着口头禅和同音错字。

为了解决这些问题，我们开发了 **`bilibili-subtitles`**。它先为 AI Agent 赋予了两项核心能力——**下载 B 站原始字幕**和**按需润色成可读全文**：你可以让 Agent 把长视频的字幕整理成一篇章节结构清晰、行文流畅、忠实原意的 Markdown 文章，靠阅读快速了解视频内容。

此外，为了让 Agent 更好地利用 B 站上的视频资源，我们还赋予了它**主动探索 B 站**的能力。它可以主动浏览你的收藏夹，帮你把收藏已久的视频筛选出来整理成文，甚至还能按关键词在 B 站搜索视频、下载字幕做主题调研。

---

## 你可以这样用它

### 1. 下载原始字幕

最基础的用法是让 Agent 直接帮你拿字幕，例如：*“帮我下载 `BV1example` 的字幕”*。插件会保存一份 `transcript.md`——由 YAML 视频元数据头（标题、UP 主、发布时间、播放/点赞快照等）和逐行时间戳台词组成，默认存放在当前工作目录的 `.subtitles/<BV号>-<视频标题>/` 下。

这一步只读取视频**已有的字幕轨道**（不做音视频下载、语音转写或画面识别），**不调用大模型，速度快且零模型费用**。如果视频缺少中文字幕，会自动降级抓取英文或其他外语字幕。

<a id="你能拿到什么从碎台词到可读文章"></a>

### 2. 润色成可读文章

原始字幕没有章节层次，断句破碎，还夹杂口水词和语音识别错字，直接读起来很吃力。此时你可以进一步说：*“把这份字幕润色成 Markdown 文章”*。

润色会自动**划分多级章节、合拢碎句、清理口头禅、结合语境修正同音错字**，同时尽量完整保留原话细节与推导过程（不做缩水摘要），生成 `transcript.polished.md`；若原始字幕是外语，润色时会自动译为流畅的简体中文。

考虑到纯文字没法承载画面信息，当视频里提到图表、演示或代码时，你可以点击每个章节标题旁的 **`[▶ 分:秒]`**，直接跳回 B 站原片对应时刻查看画面。

> **关于费用与上下文**：润色会**额外发起独立的模型调用**（产生相应模型费用），直接从本地读取 `transcript.md` 并写出文章。**原始字幕与润色文章默认不进入当前 Agent 的对话上下文**，长视频也不会撑爆聊天窗口。

<p align="center">
  <img src="./assets/readme/subtitle-comparison.svg" width="100%" alt="AI 辅助读书合成视频 BV1example 的原始字幕 transcript.md 与润色文章 transcript.polished.md 对比示意图">
</p>

想看完整的 YAML 元数据头和多章节正文？可以直接点开这两份合成示例文档（`BV1example`、作者、统计与字幕均为虚构）：

- [完整原始字幕示例（`transcript.md`）](docs/examples/transcript.md)
- [完整润色文章示例（`transcript.polished.md`）](docs/examples/transcript.polished.md)

### 3. 浏览自建收藏夹

平时顺手收藏了一堆视频，想找时间集中消化？可以直接让 Agent 翻你的**自建收藏夹**（不含订阅的收藏夹或合集）：

> *“我最近对 AI 辅助读书很感兴趣，之前收藏了一堆 UP 主的经验分享和教程视频。帮我翻一下我的自建收藏夹，根据标题和简介挑出相关视频，下载字幕看看大家都在用什么方法，给我整理一份方案推荐。”*

Agent 会列出你的自建收藏夹并读取其中的视频信息，筛选出相关且具备可用 BV 号的候选视频，先**只下载原始字幕**（零润色模型费用，适合多视频横向调研）读完对比各家方案与适用场景；等你挑中讲得最透彻的一期，再顺口让它润色成文章留档。

### 4. 主动搜索 B 站视频

如果收藏夹里还不够全面，或者想看看最近有没有新的工具和实践，还可以让 Agent 直接去 B 站搜索：

> *“帮我在 B 站搜一下「AI 辅助读书」播放量高或最新发布的相关视频，挑两三条干货多的下载字幕补充进来，看看有没有刚才没提到的工具或工作流，把讲得最好的一条润色成文章。”*

Agent 会按关键词和排序方式（综合、最多播放、最新发布、最多弹幕或最多收藏）搜索普通视频，结合标题、UP 主与播放量挑选候选，继续拉取字幕补充调研，再按需精校留档。

---

## 快速开始

针对不同的使用环境，项目提供两种接入方式：**Pi Agent** 与 **DeepSeek Harness（dsh）** 提供原生扩展 / 插件（安装后直接复用当前会话模型）；**Claude Code、Codex、Cursor** 等其他 Coding Agent 以及终端直接使用，则提供通用的 **CLI + Agent Skill**。由于获取 B 站 AI 字幕、搜索视频和浏览自建收藏夹都需要登录态，安装后需先用手机 B 站 App 扫码登录一次（免去手动复制 Cookie）。

### 1. Pi Agent

```sh
pi install npm:@fukangz/pi-bilibili-subtitles
```

安装后在 Pi 终端运行 `/bilibili-login` 扫码登录，即可按上文方式在对话中使用；润色默认复用当前 Pi 会话模型。详细说明见 [Pi 扩展文档](packages/pi/README.md)。

### 2. DeepSeek Harness（dsh）

```sh
dsh plugin --profile <profile> add @fukangz/dsh-bilibili-subtitles
```

安装后重启 dsh，在 Web 插件设置页点击扫码登录，即可按上文方式在对话中使用；润色默认复用当前 dsh 会话模型。详细说明见 [dsh 插件文档](packages/dsh/README.md)。

### 3. 通用 CLI + Skill（Claude Code、Codex、Cursor 或终端）

需要 Node.js 22.19+。先全局安装命令行工具，完成扫码登录与模型配置：

```sh
# 1. 全局安装 CLI
npm install -g @fukangz/cli-bilibili-subtitles

# 2. 手机 B 站 App 扫码登录
bili-subs login

# 3. 配置润色模型接口（仅下载原始字幕可跳过）
bili-subs config
```

再把随包附带的 `bilibili-subtitles` Skill 复制到你所用 Agent 的 skills 目录（以 `~/.agents/skills/` 为例；Claude Code 可改为 `~/.claude/skills/`）：

```sh
mkdir -p ~/.agents/skills
cp -R "$(npm root -g)/@fukangz/cli-bilibili-subtitles/skills/bilibili-subtitles" ~/.agents/skills/
```

装好后直接用自然语言让 Coding Agent 找视频、读字幕或润色成文即可。在终端手动使用时，也可直接组合 `bili-subs search`、`bili-subs favorites list` / `videos`、`bili-subs download <BV号>` 与 `bili-subs polish <字幕路径>`。详细说明见 [CLI 与 Skill 文档](packages/cli/README.md)。

### 进阶配置

默认开箱即用；如需按习惯调整，可参考上方各入口文档：

- **自定义润色模型、思考强度与超时**：Pi 和 dsh 默认复用当前会话模型，也支持单独指定润色模型；CLI 没有可复用的会话模型，润色时必须单独配置模型。具体配置方式见上方各入口文档。
- **输出目录**：默认保存在当前工作目录的 `.subtitles/` 下，也可指定相对输出目录；重复运行会自动编号，不会覆盖已有文件。
- **账号与凭证隔离**：三个入口各自将 Cookie 保存在独立的用户级凭证文件中，仅发往 B 站 API，不写入项目配置、不跨入口共享，也不会发送给大模型。

---

## 工作原理

插件向 Agent 提供了 **5 个工具**（CLI 也对应同名子命令），覆盖“找视频 → 下字幕 → 润色成文”的完整链路：

| 工具名（Pi / dsh） | 对应 CLI 命令 | 作用 | 是否调用大模型 |
| :--- | :--- | :--- | :--- |
| `bilibili_search_videos` | `bili-subs search` | 按关键词搜索 B 站普通视频，支持排序与分页 | 否 |
| `bilibili_list_favorite_folders` | `bili-subs favorites list` | 列出当前账号的自建收藏夹目录 | 否 |
| `bilibili_list_favorite_videos` | `bili-subs favorites videos` | 分页读取指定自建收藏夹内的视频列表 | 否 |
| `bilibili_download_subtitle` | `bili-subs download` | 下载视频已有字幕（缺中文时自动选外语轨），保存为 `transcript.md` | 否 |
| `bilibili_polish_subtitle` | `bili-subs polish` | 另起独立模型调用，将原始字幕润色为带章节与原片跳转的 `transcript.polished.md`（外语自动译为简体中文） | 是（独立调用，字幕不进当前对话上下文） |

<p align="center">
  <img src="./assets/readme/workflow.svg" width="100%" alt="发现视频与下载原始字幕零模型开销，可在 transcript.md 直接止步供 Agent 调研；需要精校时再另起独立模型调用润色为 transcript.polished.md，字幕不进入当前对话上下文">
</p>

### 为什么把“下载”和“润色”拆成两步？

- **零成本广度调研，按需精校**：下载只获取视频已有字幕，速度快且不花模型费用。让 Agent 翻收藏夹或搜主题时，可以先一口气拉取多条原始字幕快速筛选、对比，只对真正值得细读或留档的视频再润色，兼顾效率与成本。
- **独立模型调用，不污染当前对话上下文**：润色并不是让当前对话里的 Agent 先把整篇字幕读进聊天记录再改写，而是由工具直接从本地读取 `transcript.md`、另起独立的模型请求完成整理并写入 `transcript.polished.md`，只把输出路径和简短结果返回给主 Agent——长视频字幕既不挤占主对话上下文，也不会把无关的聊天历史带进润色请求。
- **本地底稿可核对、可复用**：原始字幕 `transcript.md` 始终保留在本地。你可以随时对照原话核查、手动改好几个专有名词后再润色，或者换一个模型重新润色，无需重复下载。

更详细的系统架构、选轨与编排设计见 [架构与数据流](docs/architecture.md)。

---

## 参与开发

本仓库是 npm workspaces monorepo：除面向用户的 `pi`、`dsh`、`cli` 外，还包含宿主无关的核心库 [`@fukangz/core-bilibili-subtitles`](packages/core/README.md)，可用于二次集成。

- 本地环境、构建测试与提交约定：[贡献指南](CONTRIBUTING.md)
- 架构、设计决策与维护文档：[文档导航](docs/README.md)
- [安全政策](SECURITY.md) · [MIT 许可证](LICENSE)

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="300" alt="README made with beautify-github-readme"></a>
</p>
