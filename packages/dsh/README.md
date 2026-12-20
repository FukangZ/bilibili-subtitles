# @fukangz/dsh-bilibili-subtitles

![bilibili-subtitles：让 AI Agent 帮你搜索、浏览自建收藏夹、下载并润色 B 站视频字幕](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/hero.svg)

[![npm version](https://img.shields.io/npm/v/@fukangz/dsh-bilibili-subtitles?style=flat-square&label=npm&color=00aeec)](https://www.npmjs.com/package/@fukangz/dsh-bilibili-subtitles)

B 站上有大量高质量视频——技术讲解、硬核科普、经验分享——但从头到尾看完一支长视频，获取信息的效率太低。直接把字幕下载下来看，B 站自带字幕（尤其是语音识别生成的 AI 字幕）又很难读：没有章节层次，一句话被时间轴切得支离破碎，还夹杂着口头禅和同音错字。

为了解决这些问题，我们面向 **DeepSeek Harness（dsh）** 开发了这款 B 站字幕插件。它先为 dsh 赋予了两项核心能力——**下载 B 站原始字幕**和**按需润色成可读全文**：你可以直接让 Agent 零模型费用拉取视频已有字幕，并在需要精读时，把长视频整理成一篇**章节结构清晰、行文流畅、带 `[▶ 分:秒]` 原片跳转链接的简体中文 Markdown 文章**（外语字幕自动译为简体中文），靠阅读快速了解视频内容。

此外，为了让 Agent 更好地利用 B 站上的视频资源，我们还赋予了它**主动探索 B 站**的能力。它可以主动浏览你的自建收藏夹，帮你把收藏已久的视频筛选出来对比阅读、整理成文，也能按关键词在 B 站搜索视频、下载字幕做主题调研。

![AI 辅助读书合成视频 BV1example 的原始字幕 transcript.md 与润色文章 transcript.polished.md 对比示意图](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/subtitle-comparison.svg)

产物默认保存在当前会话工作目录的 `.subtitles/<BV号>-<视频标题>/` 下，保留原始字幕 `transcript.md` 并按需生成润色文章 `transcript.polished.md`。你可以在[原始字幕（`transcript.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.md) · [润色文章（`transcript.polished.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.polished.md) 查看完整合成示例。

---

## 你可以用它做什么

直接用自然语言告诉 dsh 你想干什么即可，常见用法有四种：

- **把一支长视频整理成可读文章**
  > *“把 `https://www.bilibili.com/video/BV1EXAMPLE01/?p=2` 整理成 Markdown 文章。”*
  >
  > 插件会先下载该分 P 的原始字幕，再整理为带多级章节、行文流畅的简体中文全文（尽量保留原话细节与推导过程，不做缩水摘要）。当视频提到图表、演示或代码时，点击章节旁的 **`[▶ 分:秒]`** 即可直接跳回 B 站原片对应位置；外语字幕会自动译为简体中文。

- **只下载原始字幕，零开销快速浏览**
  > *“帮我下载 `BV1EXAMPLE01` 的字幕。”*
  >
  > 只获取视频已有的字幕轨道并保存为带视频元数据的 `transcript.md`，不调用大模型、速度快，适合先快速扫一遍内容，或留作本地底稿随时核对、手动微调后再润色。

- **翻自己吃灰的自建收藏夹，做主题调研**
  > *“翻一下我的自建收藏夹，挑出和「AI 辅助读书」相关的视频先只下字幕对比，选讲得最好的一条再润色成文章。”*
  >
  > Agent 可以浏览你的自建收藏夹（不含订阅的收藏夹或合集），先批量下载原始字幕横向对比（不产生润色模型费用），等你选中最值得细读或留档的一期，再按需润色成文。

- **按关键词搜全站视频，补充最新内容**
  > *“在 B 站搜一下「AI 辅助读书」播放量高或最新发布的相关视频，挑两条下载字幕补充对比。”*
  >
  > Agent 可按关键词和排序方式（综合、最多播放、最新发布、最多弹幕或最多收藏）搜索普通视频，把“找视频 → 下字幕 → 挑重点精校”串成完整流程。

---

## 快速开始

环境要求：dsh `>=0.2.2-rc.1 <0.4.0` 或 `>=0.3.0-rc.4 <0.4.0`，Node.js 版本以对应 dsh 宿主的要求为准。dsh `0.3.0-rc.4` 需要 Node.js `^24.22.3 || >=26.13.1`。

1. **安装插件**

   将 `<profile>` 替换为你的 dsh profile 名称并执行：

   ```sh
   dsh plugin --profile <profile> add @fukangz/dsh-bilibili-subtitles
   ```

   安装后重启 dsh 使插件生效。

2. **登录 B 站账号**

   获取 B 站 AI 字幕、搜索视频和浏览自建收藏夹都需要有效的 B 站登录态。打开 **dsh Web 界面的插件设置页**，找到 **B站字幕**，点击 **“扫码登录”**，用手机 B 站 App 扫码确认即可（无需手动复制 Cookie）。

   登录成功后页面会显示当前 `DedeUserID` 并立即生效，无需重启 dsh；后续也可以在同一页面随时 **重新扫码登录** 或 **退出登录**。

3. **直接开始对话**

   回到 dsh 对话框，直接把上文想做的事用自然语言发给 Agent 即可。润色默认直接复用你当前 dsh 会话所使用的模型与认证，无需另外配置 API Key。

---

## 按需配置

开箱即用，通常无需修改任何配置。如果你想为润色单独指定模型（例如对话用主力模型、润色换成更大上下文或更经济的模型）、调整思考强度或延长超时，打开 dsh Web 插件设置页的 **“设置”** 区修改即可——**输入框失焦或按回车会自动保存，清空即恢复默认，立即生效无需重启 dsh**：

| 设置项（字段名） | 默认值 | 说明 |
| :--- | :--- | :--- |
| 润色模型提供方（`provider`） / 润色模型（`model`） | 跟随当前会话 | 覆盖润色使用的模型；**两项必须同时填写**，留空则直接复用当前 dsh 会话模型。 |
| 思考强度（`reasoningEffort`） | 跟随当前会话 / 目标模型默认 | 覆盖润色思考强度（具体可用取值取决于宿主与目标模型）。未指定 `provider`/`model` 时留空跟随当前会话，填写则覆盖；显式覆盖模型时留空使用该模型默认。 |
| 单阶段超时（毫秒）（`timeoutMs`） | `300000` | 单阶段模型请求超时时间（正整数，最小 `1000`，默认 5 分钟）；处理超长视频时可适当调大。 |

> B 站登录凭据由同一页面上方的 **“B 站账号”** 区块扫码维护，由 dsh 统一托管，不写入项目配置，且仅用于请求 B 站接口、绝不发送给大模型。

---

## 工作原理

插件向 Agent 提供了 **5 个工具**，覆盖“找视频 → 下字幕 → 润色成文”的完整链路（日常直接用自然语言对话即可，由 Agent 按需调用）：

| 工具名 | 作用 | 是否调用大模型 |
| :--- | :--- | :--- |
| `bilibili_search_videos` | 按关键词搜索 B 站普通视频，支持排序与分页 | 否 |
| `bilibili_list_favorite_folders` | 列出当前账号的自建收藏夹目录 | 否 |
| `bilibili_list_favorite_videos` | 分页读取指定自建收藏夹内的视频列表 | 否 |
| `bilibili_download_subtitle` | 下载视频已有字幕（缺中文时自动选外语轨），保存为 `transcript.md` | 否 |
| `bilibili_polish_subtitle` | 另起独立模型调用，将原始字幕润色为带章节与原片跳转的 `transcript.polished.md`（外语自动译为简体中文） | 是（独立调用，字幕不进当前对话上下文） |

![发现视频与下载原始字幕零模型开销，可在 transcript.md 直接止步供 Agent 调研；需要精校时再另起独立模型调用润色为 transcript.polished.md，字幕不进入当前对话上下文](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/workflow.svg)

### 为什么把“下载”和“润色”拆成两步？

- **零成本广度调研，按需精校**：下载只获取视频已有字幕（不做音视频下载、语音转写或画面识别），速度快且不花模型费用。让 Agent 翻收藏夹或搜主题时，可以先一口气拉取多条原始字幕快速筛选、对比，只对真正值得细读或留档的视频再润色，兼顾效率与成本。
- **独立模型调用，不污染当前对话上下文**：润色并不是让当前对话里的 Agent 先把整篇字幕读进聊天记录再改写，而是由工具直接从本地读取 `transcript.md`、另起独立的模型请求完成整理并写入 `transcript.polished.md`，只把输出路径和简短结果返回给主 Agent——长视频字幕既不挤占主对话上下文，也不会把无关的聊天历史带进润色请求。
- **本地底稿可核对、可复用**：原始字幕 `transcript.md` 始终保留在本地。你可以随时对照原话核查、手动改好几个专有名词后再润色，或者换一个模型重新润色，无需重复下载。

更详细的系统架构、选轨与编排设计见 [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)。

---

## 常见问题

- **提示需要 B 站登录、登录失效，或想切换/退出账号**：打开 dsh Web 插件设置页，点击 **“重新扫码登录”** 或 **“退出登录”** 即可，立即生效无需重启。
- **安装后看不到插件，或对话里无法调用工具**：确认安装后已重启 dsh，且 dsh 版本满足 `>=0.2.2-rc.1 <0.4.0` 或 `>=0.3.0-rc.4 <0.4.0`、插件处于启用状态。
- **润色提示模型未找到、配置有误、未认证或配额不足**：默认跟随当前会话模型，请检查当前 dsh 会话是否已选模型以及宿主的模型认证与配额；若在插件设置页自定义了润色模型，核对 `provider` 与 `model` 是否成对填写正确（无需重新登录 B 站）。
- **长视频润色超时、超出上下文或输出被截断**：润色为读取完整字幕的全文请求，可在会话中切换或在插件设置页指定更大上下文/输出上限的模型，并适当调大 `timeoutMs`。
- **遇到 `NO_SUBTITLE`、不支持 `b23.tv`、仅支持自建收藏夹、触发限流，或提示路径被拒绝**：前几项属于 B 站字幕轨道与接口本身的通用边界（详见[项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)与 [Core 文档](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)）；路径被拒绝通常是因为传入了当前会话工作目录之外的路径，请改为工作目录内的相对路径。

---

## 延伸阅读

- [项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)（完整介绍与其他入口：Pi / CLI + Skill）
- [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)（两阶段编排、服务端边界与技术实现细节）
- [安全政策](https://github.com/FukangZ/bilibili-subtitles/blob/main/SECURITY.md)（凭据托管、网络与文件信任边界）
- [Core 核心库与文件格式规范](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)
