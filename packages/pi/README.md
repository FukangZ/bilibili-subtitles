# @fukangz/pi-bilibili-subtitles

![bilibili-subtitles：把 B 站长视频整理为结构清晰、忠实原话的 Markdown 全文](https://cdn.jsdelivr.net/gh/FukangZ/bilibili-subtitles@main/assets/readme/hero.svg)

[![npm version](https://img.shields.io/npm/v/@fukangz/pi-bilibili-subtitles)](https://www.npmjs.com/package/@fukangz/pi-bilibili-subtitles)

这个 Pi 扩展可用当前登录账号搜索哔哩哔哩（B 站）普通视频、浏览自建收藏夹，也可基于视频已有的字幕切分章节、修顺台词，生成带原片跳转链接的 Markdown 全文。外语字幕在润色时自动译为简体中文。

- **两步完成**：先下载原始字幕，再润色成文。下载不调用模型；润色时调用当前 Pi 会话模型（或你指定的模型）。只需要原始字幕时可以停在第一步。
- **登录态视频搜索**：`bilibili_search_videos` 要求当前 B 站登录有效，按关键词返回可处理的 BV 号、视频元数据与分页状态；使用 WBI 签名，Cookie 只发送给 B 站 API，不调用模型。
- **浏览自建收藏夹**：`bilibili_list_favorite_folders` 列出当前账号创建的收藏夹；`bilibili_list_favorite_videos` 按完整收藏夹 ID 读取单页资源，每页 20 条，不自动翻页。没有可用 BV 号的条目仍会显示，但不能尝试下载字幕。
- **效果预览**：原始字幕与润色文章的完整对比示例见[项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md#你能拿到什么从碎台词到可读文章)。

## 快速开始

1. **安装扩展**

   ```bash
   pi install npm:@fukangz/pi-bilibili-subtitles
   ```

   `bilibili_download_subtitle` 按 BV 号或 B 站链接下载原始字幕。你要求润色时，Agent 可调用 `bilibili_polish_subtitle` 把原始字幕整理成文章。

2. **扫码登录 B 站**

   搜索和浏览自建收藏夹需要有效登录；下载 B 站 AI 自动生成字幕时通常也需要登录。在 Pi 交互式终端运行 `/bilibili-login`，用手机 B 站 App 扫描终端二维码并确认。登录状态保存在 `~/.pi/agent/bilibili-subtitles.credentials.json`，与普通配置分开，立即生效，无需重启 Pi。

3. **在对话中使用**

   直接用自然语言告诉 Pi 你的需求：
   - **整理成文章**：“把示例链接 `https://www.bilibili.com/video/BV1EXAMPLE01/?p=2` 整理成 Markdown 文章”
   - **只要原始字幕**：“帮我下载示例视频 `BV1EXAMPLE01` 的字幕”
   - **润色已有字幕**：“把 `.subtitles/.../transcript.md` 润色成文章”
   - **搜索视频**：“搜索 Rust 入门视频，按最新发布显示第 2 页”
   - **浏览收藏夹**：“列出我的自建收藏夹，再读取 ID 为 `10001` 的第 2 页视频”

## 输出文件与使用边界

默认在当前工作目录的 `.subtitles/` 下按视频标题建立文件夹：

```text
.subtitles/<BV号>-<视频标题>/
├── transcript.md           # 原始字幕：YAML 元数据 + 逐行时间戳台词
└── transcript.polished.md  # 精校文章：YAML 元数据 + 多级章节正文 + [▶ 分:秒] 原片跳转链接
```

- **分 P 与防覆盖**：可通过视频链接中的 `?p=2` 或在对话中指定分 P（默认第 1 分 P，多分 P 目录带 `-p1`、`-p2` 后缀）。重复下载或润色会自动编号（如 `transcript-2.md`），不会覆盖已有文件。
- 下载依次选择中文、英文、其他外语轨道。分 P 缺少中文字幕时，结果会说明降级原因、选中的轨道和可用语言。外语原始字幕按源语言保存。
- 润色自动识别原始字幕语言，无需配置翻译选项。外语润色的结果和文章元数据会注明源语言。

## 按需配置

安装后即可使用，**通常无需手动修改普通配置**（润色默认跟随当前 Pi 会话的模型与思考强度）。搜索、浏览收藏夹或下载需要登录时，运行 `/bilibili-login`。默认输出目录为工作目录下的 `.subtitles`；下载工具仍可按次指定 `outputDir`。

如需固定润色模型，可编辑用户级配置 `~/.pi/agent/bilibili-subtitles.json`：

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
| `polish.provider` + `polish.model` | 跟随当前 Pi 会话 | 固定润色使用的模型，须同时填写且已在 Pi 中注册认证。 |
| `polish.thinking` | 跟随当前 Pi 会话 | 润色思考强度：可选 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。 |
| `polish.timeoutMs` | `120000` | 单阶段模型请求超时时间（毫秒）。长视频或使用深度思考模型时可适当调高。 |

`Cookie` 由 `/bilibili-login` 写入独立的用户级凭据文件，不属于上述普通配置。

## 常见问题

- **提示需要登录或凭证过期**：在 Pi 终端重新运行 `/bilibili-login` 扫码确认即可。
- 看到 `NO_SUBTITLE` 时，可以检查视频的目标分 P 是否挂载了字幕。
- **提示模型未找到或未认证**：检查 Pi 当前是否已通过 `/model` 选择可用模型，或检查用户配置中的 `polish.provider` 与 `polish.model` 是否填写正确。
- **长视频润色超时**：在配置文件中调大 `polish.timeoutMs`（例如设为 `300000`）。
