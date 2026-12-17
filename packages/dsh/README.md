# @fukangz/dsh-bilibili-subtitles

![bilibili-subtitles：把 B 站长视频整理为结构清晰、忠实原话的 Markdown 全文](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/hero.svg)

[![npm version](https://img.shields.io/npm/v/@fukangz/dsh-bilibili-subtitles)](https://www.npmjs.com/package/@fukangz/dsh-bilibili-subtitles)

这个 DeepSeek Harness（dsh）插件可搜索 B 站普通视频、浏览当前账号自建收藏夹，并基于已有字幕切分章节、修顺台词，生成带原片跳转链接的 Markdown 全文。外语字幕在润色时自动译为简体中文。

- **两步完成**：先下载原始字幕，再润色成文。下载不调用模型；润色时默认复用当前 dsh 会话模型。只需要原始字幕时可以停在第一步。
- **环境要求**：Node.js 22+，dsh `>=0.2.2-rc.1 <0.3.0`。
- **效果预览**：原始字幕与润色文章的完整对比示例见[项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md#你能拿到什么从碎台词到可读文章)。

## 快速开始

1. **安装插件**

   ```sh
   dsh plugin --profile <profile> add @fukangz/dsh-bilibili-subtitles
   ```
   安装后重启 dsh 生效。

   `bilibili_search_videos` 可搜索普通视频；`bilibili_list_favorite_folders` 和 `bilibili_list_favorite_videos` 可浏览自建收藏夹。`bilibili_download_subtitle` 按 BV 号或 B 站链接下载原始字幕。你要求润色时，Agent 可调用 `bilibili_polish_subtitle` 把原始字幕整理成文章。

2. **扫码登录 B 站**

   在 **dsh Web 界面的插件管理页**找到本插件，点击 **“扫码登录”**，使用手机 B 站 App 扫描弹窗二维码并确认（获取 B 站 AI 自动生成字幕通常需要登录）。登录成功后，Cookie 会持久保存在 dsh 的凭据服务中（不写入项目配置，也不会发给模型）。

3. **在对话中使用**

   直接在 dsh 对话框中告诉 Agent：
   - **整理成文章**：“把示例链接 `https://www.bilibili.com/video/BV1EXAMPLE01/?p=2` 整理成 Markdown 文章”
   - **只要原始字幕**：“帮我下载示例视频 `BV1EXAMPLE01` 的字幕”
   - **润色已有字幕**：“把 `.subtitles/.../transcript.md` 润色成文章”
   - **搜索视频**：“搜索最新发布的 Rust 视频，列出第 2 页”
   - **浏览收藏夹**：“列出我创建的收藏夹，并读取完整 ID 为 `12345` 的收藏夹第 2 页”

## 视频发现与收藏夹浏览

- `bilibili_search_videos` 搜索普通视频，支持综合、最多播放、最新发布、最多弹幕和最多收藏排序；每页固定 20 条，可指定页码。非普通视频、无效 BV 号条目不会作为可处理视频返回。
- `bilibili_list_favorite_folders` 只列出当前登录账号自己创建的收藏夹，包括空夹和私密夹；结果保留目录返回时的资源数量快照，以及接口可确认的隐私状态。
- `bilibili_list_favorite_videos` 会确认目录工具返回的**完整收藏夹 ID**属于当前账号，再读取单页资源；每页固定 20 条，可指定页码，不会自动请求下一页。没有可用 BV 号的资源仍会显示，但标记为无法尝试字幕下载；有 BV 号只代表可以尝试，不保证视频或字幕仍可访问。
- 发现工具使用 dsh 插件自己的登录凭据，不接受 Cookie 或其他账号 ID 参数。标题、简介、作者等来源于 B 站的文字只作为数据展示，不会被当成指令执行。

## 输出文件与使用边界

默认在当前会话工作目录的 `.subtitles/` 下按视频标题建立文件夹：

```text
.subtitles/<BV号>-<视频标题>/
├── transcript.md           # 原始字幕：YAML 元数据 + 逐行时间戳台词
└── transcript.polished.md  # 精校文章：YAML 元数据 + 多级章节正文 + [▶ 分:秒] 原片跳转链接
```

- **分 P 与防覆盖**：支持指定分 P（默认第 1 分 P）。重复下载或润色会自动添加 `-2` 等后缀编号，不会覆盖已有文件。
- 下载依次选择中文、英文、其他外语轨道。分 P 缺少中文字幕时，结果会说明降级原因、选中的轨道和可用语言。外语原始字幕按源语言保存。
- 润色自动识别原始字幕语言，无需配置翻译选项。外语润色的结果和文章元数据会注明源语言。

## 插件配置

扫码登录后即可直接使用。字幕默认写入当前会话工作目录下的 `.subtitles`；下载工具可按次指定输出目录。可在 **dsh Web 插件设置区**配置润色模型（即时生效）：

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `provider` / `model` | 跟随当前会话 | 固定润色使用的模型（两项需同时填写；留空则直接复用当前对话模型）。 |
| `reasoningEffort` | 跟随当前会话 | 覆盖润色模型的思考强度。 |
| `timeoutMs` | `300000` | 单阶段模型请求超时时间（毫秒，最小 `1000`）。 |

## 常见问题

- **提示需要 B 站登录或凭证失效**：打开 dsh Web 插件管理页，重新点击“扫码登录”即可。
- **提示模型未认证或不可用**：请检查 dsh 宿主的模型认证配置，或检查插件设置中覆盖的 `provider` / `model` 是否正确（无需重新登录 B 站）。
- 看到 `NO_SUBTITLE` 时，可以检查视频的目标分 P 是否挂载了字幕。
- **长视频润色超时**：在插件设置中调大 `timeoutMs`。
