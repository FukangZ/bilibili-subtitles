# @fukangz/pi-bilibili-subtitles

![bilibili-subtitles：让 AI Agent 帮你搜索、浏览自建收藏夹、下载并润色 B 站视频字幕](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/hero.svg)

[![npm version](https://img.shields.io/npm/v/@fukangz/pi-bilibili-subtitles?style=flat-square&label=npm&color=fb7299)](https://www.npmjs.com/package/@fukangz/pi-bilibili-subtitles)

B 站上有大量高质量视频——技术讲解、硬核科普、经验分享——但从头到尾看完一支长视频，获取信息的效率太低。直接把字幕下载下来看，B 站自带字幕（尤其是语音识别生成的 AI 字幕）又很难读：没有章节层次，一句话被时间轴切得支离破碎，还夹杂着口头禅和同音错字。

为了解决这些问题，我们面向 **Pi Agent** 开发了这款 B 站字幕扩展。它先为 Pi 赋予了两项核心能力——**下载 B 站原始字幕**和**按需润色成可读全文**：你可以直接让 Pi 零模型费用拉取视频已有字幕，并在需要精读时，把长视频整理成一篇**章节结构清晰、行文流畅、带 `[▶ 分:秒]` 原片跳转链接的简体中文 Markdown 文章**（外语字幕自动译为简体中文），靠阅读快速了解视频内容。

此外，为了让 Pi 更好地利用 B 站上的视频资源，我们还赋予了它**主动探索 B 站**的能力。它可以主动浏览你的自建收藏夹，帮你把收藏已久的视频筛选出来对比阅读、整理成文，也能按关键词在 B 站搜索视频、下载字幕做主题调研。

![AI 辅助读书合成视频 BV1example 的原始字幕 transcript.md 与润色文章 transcript.polished.md 对比示意图](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/subtitle-comparison.svg)

产物默认保存在当前工作目录的 `.subtitles/<BV号>-<视频标题>/` 下，保留原始字幕 `transcript.md` 并按需生成润色文章 `transcript.polished.md`。你可以在[原始字幕（`transcript.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.md) · [润色文章（`transcript.polished.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.polished.md) 查看完整合成示例。

---

## 你可以用它做什么

直接用自然语言告诉 Pi 你想干什么即可，常见用法有四种：

- **把一支长视频整理成可读文章**
  > *“把 `https://www.bilibili.com/video/BV1EXAMPLE01/?p=2` 整理成 Markdown 文章。”*
  >
  > 扩展会先下载该分 P 的原始字幕，再整理为带多级章节、行文流畅的简体中文全文（尽量保留原话细节与推导过程，不做缩水摘要）。当视频提到图表、演示或代码时，点击章节旁的 **`[▶ 分:秒]`** 即可直接跳回 B 站原片对应位置；外语字幕会自动译为简体中文。

- **只下载原始字幕，零开销快速浏览**
  > *“帮我下载 `BV1EXAMPLE01` 的字幕。”*
  >
  > 只获取视频已有的字幕轨道并保存为带视频元数据的 `transcript.md`，不调用大模型、速度快，适合先快速扫一遍内容，或留作本地底稿随时核对、手动微调后再润色。

- **翻自己吃灰的自建收藏夹，做主题调研**
  > *“翻一下我的自建收藏夹，挑出和「AI 辅助读书」相关的视频先只下字幕对比，选讲得最好的一条再润色成文章。”*
  >
  > Pi 可以浏览你的自建收藏夹（不含订阅的收藏夹或合集），先批量下载原始字幕横向对比（不产生润色模型费用），等你选中最值得细读或留档的一期，再按需润色成文。

- **按关键词搜全站视频，补充最新内容**
  > *“在 B 站搜一下「AI 辅助读书」播放量高或最新发布的相关视频，挑两条下载字幕补充对比。”*
  >
  > Pi 可按关键词和排序方式（综合、最多播放、最新发布、最多弹幕或最多收藏）搜索普通视频，把“找视频 → 下字幕 → 挑重点精校”串成完整流程。

---

## 快速开始

1. **安装扩展**

   ```sh
   pi install npm:@fukangz/pi-bilibili-subtitles
   ```

2. **登录 B 站账号**

   获取 B 站 AI 字幕、搜索视频和浏览自建收藏夹都需要有效的 B 站登录态。在 **Pi 交互式终端（TUI）** 运行：

   ```text
   /bilibili-login
   ```

   用手机 B 站 App 扫码确认即可（无需手动复制 Cookie，按 `Esc` / `Ctrl+C` 可取消）。凭据保存后立即生效，无需重启 Pi；后续如需切换账号，重新运行 `/bilibili-login` 即可覆盖。

3. **直接开始对话**

   回到 Pi 对话中，直接把上文想做的事用自然语言发给 Pi 即可。润色默认直接复用你当前 Pi 会话所使用的模型与思考强度（通过 `/model` 与 `/login` 配置），无需另外配置 API Key。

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

## 工作原理

扩展向 Pi 提供了 **5 个工具**（外加 `/bilibili-login` 登录命令），覆盖“找视频 → 下字幕 → 润色成文”的完整链路（日常直接用自然语言对话即可，由 Pi 按需调用）：

| 工具名 | 作用 | 是否调用大模型 |
| :--- | :--- | :--- |
| `bilibili_search_videos` | 按关键词搜索 B 站普通视频，支持排序与分页 | 否 |
| `bilibili_list_favorite_folders` | 列出当前账号的自建收藏夹目录 | 否 |
| `bilibili_list_favorite_videos` | 分页读取指定自建收藏夹内的视频列表 | 否 |
| `bilibili_download_subtitle` | 下载视频已有字幕（缺中文时自动选外语轨），保存为 `transcript.md` | 否 |
| `bilibili_polish_subtitle` | 另起独立模型调用，将原始字幕润色为带章节与原片跳转的 `transcript.polished.md`（外语自动译为简体中文） | 是（独立调用，字幕不进当前对话上下文） |

![发现视频与下载原始字幕零模型开销，可在 transcript.md 直接止步供 Agent 调研；需要精校时再另起独立模型调用润色为 transcript.polished.md，字幕不进入当前对话上下文](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/workflow.svg)

### 为什么把“下载”和“润色”拆成两步？

- **零成本广度调研，按需精校**：下载只获取视频已有字幕（不做音视频下载、语音转写或画面识别），速度快且不花模型费用。让 Pi 翻收藏夹或搜主题时，可以先一口气拉取多条原始字幕快速筛选、对比，只对真正值得细读或留档的视频再润色，兼顾效率与成本。
- **独立模型调用，不污染当前对话上下文**：润色并不是让当前对话里的 Pi 先把整篇字幕读进聊天记录再改写，而是由工具直接从本地读取 `transcript.md`、另起独立的模型请求完成整理并写入 `transcript.polished.md`，只把输出路径和简短结果返回给主会话——长视频字幕既不挤占主对话上下文，也不会把无关的聊天历史带进润色请求。
- **本地底稿可核对、可复用**：原始字幕 `transcript.md` 始终保留在本地。你可以随时对照原话核查、手动改好几个专有名词后再润色，或者换一个模型重新润色，无需重复下载。

更详细的系统架构、选轨与编排设计见 [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)。

---

## 常见问题

- **提示需要登录、登录失效，或想切换 B 站账号**：在 Pi 交互式终端重新运行 `/bilibili-login` 扫码确认即可，新凭据会覆盖旧凭据并立即生效，无需重启 Pi。
- **运行 `/bilibili-login` 提示无法打开界面或窗口太小**：该命令仅支持在 Pi 交互式终端（TUI）中无参数运行；若提示二维码超出尺寸，拉大终端窗口后再试。
- **提示模型未找到、未认证或思考强度不支持**：检查当前 Pi 会话的 `/model`、`models.json` 与 `/login`；若在 `~/.pi/agent/bilibili-subtitles.json` 中固定了润色模型，核对 `polish.provider`、`polish.model` 与 `polish.thinking`（无需重新登录 B 站）。
- **长视频润色超时、超出上下文或输出被截断**：润色为读取完整字幕的全文请求，可临时用 `/model` 切到更大上下文/输出上限的模型，或在 `~/.pi/agent/bilibili-subtitles.json` 中固定润色模型并调大 `polish.timeoutMs`（如 `300000`）。
- **遇到 `NO_SUBTITLE`、不支持 `b23.tv`、仅支持自建收藏夹或触发限流**：属于 B 站字幕轨道与接口本身的通用边界，详见[项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)与 [Core 文档](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)。

---

## 延伸阅读

- [项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)（完整介绍与其他入口：dsh / CLI + Skill）
- [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)（两阶段编排、扩展边界与技术实现细节）
- [安全政策](https://github.com/FukangZ/bilibili-subtitles/blob/main/SECURITY.md)（凭据存储、网络与文件信任边界）
- [Core 核心库与文件格式规范](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)
