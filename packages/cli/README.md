# @fukangz/cli-bilibili-subtitles

![bilibili-subtitles：让 AI Agent 帮你搜索、浏览自建收藏夹、下载并润色 B 站视频字幕](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/hero.svg)

[![npm version](https://img.shields.io/npm/v/@fukangz/cli-bilibili-subtitles?style=flat-square&label=npm&color=52525b)](https://www.npmjs.com/package/@fukangz/cli-bilibili-subtitles)

B 站上有大量高质量视频——技术讲解、硬核科普、经验分享——但从头到尾看完一支长视频，获取信息的效率太低。直接把字幕下载下来看，B 站自带字幕（尤其是语音识别生成的 AI 字幕）又很难读：没有章节层次，一句话被时间轴切得支离破碎，还夹杂着口头禅和同音错字。

为了解决这些问题，我们开发了独立的命令行工具 **`bili-subs`**（随包附带通用 **Agent Skill**），面向 **Claude Code、Codex、Cursor** 等各类 Coding Agent 与终端用户。它先提供了两项核心能力——**下载 B 站原始字幕**和**按需润色成可读全文**：你可以直接在终端执行命令，或通过 Skill 让 Agent 零模型费用拉取视频已有字幕，并在需要精读时，把长视频整理成一篇**章节结构清晰、行文流畅、带 `[▶ 分:秒]` 原片跳转链接的简体中文 Markdown 文章**（外语字幕自动译为简体中文），靠阅读快速了解视频内容。

此外，为了让 Agent 和终端用户更好地利用 B 站上的视频资源，我们还补齐了**主动探索 B 站**的能力。你可以直接浏览自己的自建收藏夹，把收藏已久的视频筛选出来对比阅读、整理成文，也能按关键词在 B 站搜索视频、下载字幕做主题调研。

![AI 辅助读书合成视频 BV1example 的原始字幕 transcript.md 与润色文章 transcript.polished.md 对比示意图](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/subtitle-comparison.svg)

产物默认保存在当前工作目录的 `.subtitles/<BV号>-<视频标题>/` 下，保留原始字幕 `transcript.md` 并按需生成润色文章 `transcript.polished.md`。你可以在[原始字幕（`transcript.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.md) · [润色文章（`transcript.polished.md`）](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/examples/transcript.polished.md) 查看完整合成示例。

---

## 你可以用它做什么

接入随包附带的 `bilibili-subtitles` Skill 后，你可以直接用自然语言让 Claude Code、Codex、Cursor 等 Agent 完成以下任务（也可以直接在终端运行对应命令）：

- **把一支长视频整理成可读文章**
  > *“把 `https://www.bilibili.com/video/BV1EXAMPLE01/?p=2` 整理成 Markdown 文章。”*
  >
  > 先下载该分 P 的原始字幕，再整理为带多级章节、行文流畅的简体中文全文（尽量保留原话细节与推导过程，不做缩水摘要）。当视频提到图表、演示或代码时，点击章节旁的 **`[▶ 分:秒]`** 即可直接跳回 B 站原片对应位置；外语字幕会自动译为简体中文。

- **只下载原始字幕，零开销快速浏览**
  > *“帮我下载 `BV1EXAMPLE01` 的字幕。”*
  >
  > 只获取视频已有的字幕轨道并保存为带视频元数据的 `transcript.md`，不调用大模型、速度快，适合先快速扫一遍内容，或留作本地底稿随时核对、手动微调后再润色。

- **翻自己吃灰的自建收藏夹，做主题调研**
  > *“翻一下我的自建收藏夹，挑出和「AI 辅助读书」相关的视频先只下字幕对比，选讲得最好的一条再润色成文章。”*
  >
  > 可以浏览你的自建收藏夹（不含订阅的收藏夹或合集），先批量下载原始字幕横向对比（不产生润色模型费用），等你选中最值得细读或留档的一期，再按需润色成文。

- **按关键词搜全站视频，补充最新内容**
  > *“在 B 站搜一下「AI 辅助读书」播放量高或最新发布的相关视频，挑两条下载字幕补充对比。”*
  >
  > 可按关键词和排序方式（综合、最多播放、最新发布、最多弹幕或最多收藏）搜索普通视频，把“找视频 → 下字幕 → 挑重点精校”串成完整流程。

---

## 快速开始

环境要求：Node.js 22.19+。

1. **全局安装并登录 B 站账号**

   获取 B 站 AI 字幕、搜索视频和浏览自建收藏夹都需要有效的 B 站登录态。安装后在终端运行 `bili-subs login`，用手机 B 站 App 扫码确认即可（无需手动复制 Cookie）：

   ```sh
   # 全局安装 CLI
   npm install -g @fukangz/cli-bilibili-subtitles

   # 用手机 B 站 App 扫描终端二维码完成登录
   bili-subs login
   ```

2. **按需配置润色模型**

   仅搜视频、翻收藏夹和下载原始字幕可跳过此步。如需润色成文，由于独立 CLI 没有可复用的宿主会话模型，运行交互配置填写模型接口与 API Key（密钥隐藏输入；字段说明见下文[配置模型](#配置模型)）：

   ```sh
   bili-subs config
   ```

3. **接入 Coding Agent，或直接在终端使用**

   - **接入 Claude Code、Codex、Cursor 等 Agent**：把随包附带的 `bilibili-subtitles` Skill 复制到 Agent 的 skills 目录即可直接用自然语言对话，Skill 会自动区分零开销发现/下载与按需计费润色：

     ```sh
     # 通用目录；Claude Code 可改为 ~/.claude/skills/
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

## 工作原理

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

![发现视频与下载原始字幕零模型开销，可在 transcript.md 直接止步供 Agent 调研；需要精校时再另起独立模型调用润色为 transcript.polished.md，字幕不进入当前对话上下文](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/workflow.svg)

### 为什么把“下载”和“润色”拆成两步？

- **零成本广度调研，按需精校**：下载只获取视频已有字幕（不做音视频下载、语音转写或画面识别），速度快且不花模型费用。让 Agent 翻收藏夹或搜主题时，可以先一口气拉取多条原始字幕快速筛选、对比，只对真正值得细读或留档的视频再润色，兼顾效率与成本。
- **独立模型调用，不污染当前对话上下文**：润色并不是让当前对话里的 Agent 先把整篇字幕读进聊天记录再改写，而是由 CLI 直接从本地读取 `transcript.md`、另起独立的模型请求完成整理并写入 `transcript.polished.md`，只把输出路径和简短结果返回给主对话——长视频字幕既不挤占主对话上下文，也不会把无关的聊天历史带进润色请求。
- **本地底稿可核对、可复用**：原始字幕 `transcript.md` 始终保留在本地。你可以随时对照原话核查、手动改好几个专有名词后再润色，或者换一个模型重新润色，无需重复下载。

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
- **遇到 `NO_SUBTITLE`、不支持 `b23.tv`、仅支持自建收藏夹、触发限流，或提示路径被拒绝**：前几项属于 B 站字幕轨道与接口本身的通用边界（详见[项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)与 [Core 文档](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)）；CLI 的路径参数（`--out`、字幕路径）均限定为当前工作目录内的相对路径，不接受绝对路径或目录外路径。

---

## 延伸阅读

- [项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)（完整介绍与其他入口：Pi / dsh）
- [架构与数据流](https://github.com/FukangZ/bilibili-subtitles/blob/main/docs/architecture.md)（两阶段编排、协议适配与技术实现细节）
- [安全政策](https://github.com/FukangZ/bilibili-subtitles/blob/main/SECURITY.md)（凭据存储、网络与文件信任边界）
- [Core 核心库与文件格式规范](https://github.com/FukangZ/bilibili-subtitles/blob/main/packages/core/README.md)
