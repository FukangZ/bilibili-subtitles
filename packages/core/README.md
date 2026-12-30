# @fukangz/core-bilibili-subtitles

[![npm version](https://img.shields.io/npm/v/@fukangz/core-bilibili-subtitles?style=flat-square&label=npm)](https://www.npmjs.com/package/@fukangz/core-bilibili-subtitles)

[安装与入口](#安装与入口) · [公共 API](#公共-api) · [视频搜索](#视频搜索) · [浏览自建收藏夹](#浏览自建收藏夹) · [模型适配](#模型适配) · [原始字幕格式](#原始字幕格式) · [错误码](#错误码)

**宿主无关的 B 站视频发现、字幕下载与两阶段润色核心库。** `@fukangz/cli-bilibili-subtitles`、`@fukangz/pi-bilibili-subtitles` 与 `@fukangz/dsh-bilibili-subtitles` 均基于本库构建；如果你想在自己的 Agent、服务端或脚本中以代码方式集成这套流程，可直接引入本包。

本库与调用方的职责边界如下：

- **本库负责**：B 站普通视频搜索（含 WBI 签名）、自建收藏夹浏览、已有字幕下载与自动选轨降级、两阶段全文润色编排（结构分析、正文润色、格式修复与跨语翻译校验）、带原片跳转链接的 Markdown 渲染、非覆盖原子写盘及脱敏错误码。
- **调用方 / 适配层负责**：安全保存并显式传入 B 站 `CookieConfig`（本库不读写凭据文件）、实现 `StageClient` 接入具体模型 SDK 与认证、控制超时与网络重试策略。

> 如果你只想在终端或 Coding Agent（Claude Code、Cursor、Codex、Pi、dsh）中直接使用，无需编写代码，请直接查看效果示例与安装入口：[项目主 README](https://github.com/FukangZ/bilibili-subtitles/blob/main/README.md)。

## 安装与入口

```bash
npm install @fukangz/core-bilibili-subtitles
```

需要 Node.js 22 或更新版本。包入口是编译后的 ESM JavaScript 与 TypeScript 声明，不依赖宿主加载 TypeScript。公共入口为包根；提示词原文可通过 `@fukangz/core-bilibili-subtitles/prompts/*` 读取。不要依赖内部 `dist/` 路径。

## 公共 API

下表列出包根的全部运行时导出及关联类型；类型请用 `import type` 导入。

| 用途 | 运行时导出 | 关联类型 |
| --- | --- | --- |
| 视频搜索 | `searchVideos`、`VIDEO_SEARCH_PAGE_SIZE`、`VIDEO_SEARCH_ORDERS` | `SearchVideosResult`、`VideoSearchItem`、`VideoSearchOrder`、`CookieConfig` |
| 自建收藏夹 | `listFavoriteFolders`、`listFavoriteFolderResources`、`FAVORITE_PAGE_SIZE` | `FavoriteFolder`、`FavoriteFolderListResult`、`FavoriteFolderResourcesResult`、`FavoriteResource` |
| 下载 | `downloadSubtitle` | `DownloadResult`、`FetchLike` |
| 润色与提示词 | `polishTranscript`、`validateStructure`、`loadPrompts` | `ModelInfo`、`StageClient`、`StageRequest`、`StageResult`、`PolishResult`、`Outline`、`OutlineSection`、`Prompts` |
| 原始字幕 | `parseTranscriptMarkdown`、`renderTranscriptMarkdown` | `Transcript`、`Segment`、`TrackKind` |
| 配置 | `loadConfig`、`updateConfigFile` | `AppConfig`、`ConfigFile`、`ConfigSources`、`LoadConfigOptions`、`PolishConfig` |
| 登录与二维码 | `loginWithQr`、`encodeQrLines`、`encodeQrModules` | `LoginCookie`、`LoginProgress` |
| 错误与脱敏 | `SubtitleError`、`isSubtitleError`、`redact` | `ErrorCode` |
| 用量 | `addUsage`、`zeroUsage`、`usageStatus` | `Usage`、`UsageCost`、`UsageStatus` |
| 文件存储与写入队列 | `passthroughQueue` | `FileStore`、`MutationQueue` |

`encodeQrLines(url)` 返回 `{ lines, width }`；`width` 是终端占用列数（含留白）。`encodeQrModules(url)` 返回 `{ rows, size }`，`rows` 为不含终端留白的 `0` / `1` 方阵，供 Web 等适配器绘制。

`usageStatus(reportedCalls, attemptedCalls)` 返回 `unknown` / `partial` / `complete`：未报告、部分请求报告、全部请求报告（有效全零也属已报告）。

`FileStore` 是可注入存储契约：`readFile(absolutePath, signal?)` 读取，`createIfAbsent(absolutePath, content, signal?)` 必须原子完整且不覆盖，已存在返回 `false`；不能以普通覆盖写入代替。

除上表外不提供其他导入入口；HTTP 请求与响应处理、路径处理、字幕归一化和文章渲染等由 `searchVideos` / `listFavoriteFolders` / `listFavoriteFolderResources` / `downloadSubtitle` / `polishTranscript` 工作流内部完成。

## 视频搜索

`searchVideos` 需要调用方显式传入当前有效的 `CookieConfig`，先访问 `/x/web-interface/nav` 验证 `isLogin` 并取得 WBI key，再对 `/x/web-interface/wbi/search/type` 的查询参数签名。Cookie 只发送给 B 站 API；core 不读取用户凭据文件，也不调用模型。WBI 接口本身可以匿名调用，但各入口产品策略统一要求有效登录。结果中的 `videoCount` 是当前页过滤后、可交给既有视频/字幕流程处理的普通视频数；`totalResults` 是 B 站返回的原始总数，可能包括课程等被过滤结果，两者不能互换。

```ts
import { searchVideos } from "@fukangz/core-bilibili-subtitles";

// 由适配层从独立、安全的用户凭据存储读取；不要硬编码或写入项目配置。
const cookie = await readCookieFromSecureCredentialStore();
const result = await searchVideos({
  keyword: "Rust 入门",
  page: 1,
  order: "click", // 默认值；也可用 totalrank、pubdate、dm、stow
  cookie,
  fetch: globalThis.fetch,
});

for (const video of result.videos) {
  console.log(video.bvid, video.title, video.creator, video.durationSeconds);
}
// result.hasMore / result.nextPage 由服务端有效的总页数推导；缺失或无效时保持 undefined。
```

每页固定为 `VIDEO_SEARCH_PAGE_SIZE`（20）。`keyword` 去除首尾空白，`page` 从 1 开始，排序默认 `click`（最多播放）。搜索结果的标题会移除 B 站高亮 `<em>` 标签，并解码以分号结尾的 HTML 4.01 命名实体（另含 HTML5 的 `apos`）及十进制、十六进制数字字符引用；未知实体名称保留原文。仅保留类型为 `video` 且 BV 号可由既有视频地址解析器接受的条目。标题、简介、作者、封面、时长、发布时间、分类、标签与互动统计按可用字段返回；无法解析的字段省略，不伪造为零。

缺少 Cookie 或 `/nav` 未确认登录时会以 `AUTH_REQUIRED` 拒绝搜索；HTTP 限流、业务风控代码和无效响应也会抛出 `SubtitleError`，不会返回看似成功的空列表。错误消息不透传 B 站响应正文或未知业务码。

## 浏览自建收藏夹

`listFavoriteFolders` 需要调用方显式传入当前有效的 `CookieConfig`，先请求 `/x/web-interface/nav` 验证 `isLogin` 并取得当前账号 `mid`，再请求 `/x/v3/fav/folder/created/list-all` 列出当前账号创建的自建收藏夹（包含空夹和私密夹）。每项返回完整收藏夹 ID `id`、`title`、目录返回时的资源数快照 `mediaCount`，以及按 `attr & 1` 解析的可选 `isPrivate`。

`listFavoriteFolderResources` 按完整收藏夹 ID 请求 `/x/v3/fav/resource/list` 读取单页收藏夹资源条目，`page` 默认为 `1`，每页固定为 `FAVORITE_PAGE_SIZE`（20），不自动翻页。所有条目都会保留；仅 `bvid` 能被既有视频地址解析器接受时将 `eligibleForSubtitleDownload` 设为 `true`，否则省略 `bvid` 并附 `subtitleDownloadUnavailableReason`。同时返回 `hasMore` 与 `emptyPageHasMore`（本页为空但服务端仍报告有后续页）。

```ts
import {
  listFavoriteFolders,
  listFavoriteFolderResources,
} from "@fukangz/core-bilibili-subtitles";

const cookie = await readCookieFromSecureCredentialStore();
const { folders } = await listFavoriteFolders({ cookie, fetch: globalThis.fetch });
if (folders[0]) {
  const page = await listFavoriteFolderResources({
    folderId: folders[0].id,
    page: 1,
    cookie,
    fetch: globalThis.fetch,
  });
  console.log(page.hasMore, page.emptyPageHasMore, page.resources);
}
```

缺少 Cookie 或 `/nav` 未确认登录时会抛出 `AUTH_REQUIRED`；`folderId` 或 `page` 不是正安全整数时抛出 `INVALID_INPUT`；响应结构无效时会抛出 `INVALID_RESPONSE`，不会返回看似成功的空列表。core 不读取用户凭据文件，也不调用模型。

## 下载与轨道降级

`downloadSubtitle` 直接从 B 站播放器接口读取指定分 P 的字幕轨道，在具有合规字幕地址的轨道中按中文（`zh`、`zh-*`、`ai-zh*`）、英文（`en`、`en-*`、`ai-en*`）、其他外语依次自动选轨。同档按 `human > ai > unknown`、固定语言偏好、轨道 ID 字典序比较。源语言、名称、类别和轨道 ID 随原始字幕保存。

成功结果 `DownloadResult` 的 `availableLanguages` 是当前分 P 可用的语言代码，去重后按字典序排列。选中外语时 `fallbackFromChinese` 为 `true`，并附 `notice` 说明降级原因、选中的轨道及跨语润色提示。`transcriptPath` 指向保存好的原始字幕。

## 模型适配

`polishTranscript` 根据原始字幕的 `language` 自动选择提示词。中文轨道（`zh`、`zh-*`、`ai-zh*`）沿用忠实润色，外语轨道在原有两个全文请求中直接译为简体中文并润色。`PolishResult` 返回 `sourceLanguage` 和 `translated`，翻译时附带可向用户展示的 `notice`。

`loadPrompts()` 加载 `structure.md`、`polish.md` 和对应的 `structure-cross-lingual.md`、`polish-cross-lingual.md`。`Prompts` 的 `structure` 和 `polish` 供中文轨道使用。外语轨道使用可选的 `crossLingualStructure` 和 `crossLingualPolish`，缺省的跨语提示词由 core 从包内加载。

core 不解析模型名称、API 密钥或思考强度。适配层实现 `StageClient`，负责认证、流响应、超时、取消和模型错误分类；core 负责结构分析、正文润色、每阶段输出校验与最多一次格式修复，以及非覆盖保存。两阶段均为全文请求，不逐章发起网络请求；core 不重试网络 / 上游失败，是否重试由适配层决定。

跨语结构阶段先检查 `overview` 和每个二级主章节 `summary` 的未翻译回显；短摘要还会汇总统计，避免多条短外语摘要各自低于阈值而漏检。跨语正文通过章节格式校验后，core 按 Unicode 字母统计每节和全文的语言比例。常见 Markdown 代码块、行内代码以及标准 LaTeX 块级（`$$...$$`）和行内公式（`$...$`）不计入比例，数字和标点也不计入。当字母总数达到 40 个且汉字占比低于 20% 时，判定为疑似存在大段未翻译文本。日语源（`ja`、`ja-*`、`ai-ja`、`ai-ja-*`）还在平假名和片假名合计占比达到 25% 时判定失败。首次失败触发对应阶段的单次格式修复，明确要求完整翻译为简体中文。再次失败时返回 `INVALID_MODEL_OUTPUT` 并拒绝保存文章。这些阈值是轻量启发式，可能漏检短外语片段或纯汉字日文，也可能误判术语高度密集的正文。翻译忠实性与完整性仍需读者核对。

```ts
import {
  loadPrompts,
  polishTranscript,
  type StageClient,
} from "@fukangz/core-bilibili-subtitles";

const client: StageClient = {
  async complete({ system, user }, signal) {
    // 在这里接入宿主模型；不要把截断或工具调用当成完整正文。
    return callYourModel({ system, user, signal });
  },
};

const result = await polishTranscript({
  cwd: process.cwd(),
  transcriptPath: ".subtitles/example.md",
  prompts: loadPrompts(),
  client,
  model: { label: "provider/model", warnings: [] },
});
```

`callYourModel` 是需由调用方实现的示意函数，返回 `{ text, usage? }`。`complete(request, signal?)` 的每次调用都会收到取消信号，包括格式修复。`model.thinking` 可选，只用于结果与文章元数据展示。

`StageRequest` 的可选字段 `context: { stage: "structure" | "body"; attempt: 1 | 2 }` 标明当前阶段与尝试次数：首请求为 `1`，格式修复为 `2`。它只供适配层诊断，发给模型的仍只有 `system` 与 `user`。

模型失败时，诊断信息放在 `SubtitleError.details.diagnostic`（没有单独导出的类型），适配层只填写校验过的字段：`stage`（`structure` / `body`）、`attempt`（`1` / `2`）、`operation`（`prepare` / `stream` / `validate`）、`reason`（`timeout` / `upstream` / `invalid_output`）。字段均可缺省；不要借此透出原始异常、任意 `details` 或 `cause`。同一阶段两次输出校验 (JSON、章节或跨语结构/正文校验) 都失败时，core 抛出的 `INVALID_MODEL_OUTPUT` 带有对应 `stage`、`attempt: 2`、`operation: "validate"` 和 `reason: "invalid_output"`。安全要求见 [SECURITY](https://github.com/FukangZ/bilibili-subtitles/blob/main/SECURITY.md)。

`Usage` 的 token 基础字段必填：`input` 是非缓存输入，`cacheRead`/`cacheWrite` 是单列的缓存输入，`output` 包含推理 token，`reasoning` 是其中的可选明细，不应重复相加。`totalTokens` 保留适配层报告的总量。费用等细节可选，未报告的费用保持未知，不伪造为零。`SubtitleError.usage` 包含失败前已报告的用量，包括失败请求和格式修复。宿主需要强制费用字段时，在适配边界转换。`usageStatus` 只反映适配层报告了什么，不能证明供应商的用量报告齐全。

## 配置与文件安全

- `loadConfig({ userFile, projectFile?, projectTrusted, extend? })` 处理普通配置中的 `polish.timeoutMs`；模型字段由适配层的 `extend({ user, project })` 校验。
- 不可信项目文件完全不读取；可信项目文件也不得包含 `cookie`。`CookieConfig` 由适配层传给 `searchVideos`、`listFavoriteFolders`、`listFavoriteFolderResources` 与 `downloadSubtitle`，core 不读取或持久化凭据。输出默认固定为 `.subtitles`，字幕语言轨道采用 core 内置排序。
- `updateConfigFile({ file, label, signal?, update, messages? })` 为宿主普通配置写入提供安全原子更新流程；回调接收现有 JSON 对象（文件不存在时为空对象），必须返回 JSON 对象。可通过 `messages` 定制 `notFile`、`invalidJson`、`invalidObject`、`readFailure` 和 `saveFailure` 文案；并发更新的串行化由调用方负责。
- `downloadSubtitle`、`polishTranscript` 仅接受相对传入 `cwd` 且规范化后无字面越界的输入/输出路径，重复输出自动编号，不覆盖已有文件或原始字幕。默认 Node 实现不防护工作目录内的符号链接逃逸，不构成隔离沙箱；保存前输入复核也不构成跨文件事务。
- 下载请求仅向 B 站 API 发送 Cookie；字幕正文只允许 HTTPS `hdslb.com` 及其子域，重定向逐跳验证且不携带 Cookie。
- `loginWithQr` 提供扫码协议；`encodeQrLines` 提供终端二维码行和列宽，不负责终端交互。适配层应依据错误码补充宿主自己的修复命令。

## 原始字幕格式

原始字幕是 YAML front matter 加逐行时间文本，不是 JSON。润色文章的 `kind` 不同，不能再次当作原始字幕传入。

- `schemaVersion: 1`，`kind: bilibili-subtitle`。
- `sourceUrl` 中的 BV 号、分 P 必须与 `bvid`、`page` 一致。分 P、总分 P、语言、轨道、标题等由下载代码填充；`aid`、`cid` 可选。
- `trackKind` 为 `human`、`ai` 或 `unknown`。`publishedAt`、`statsFetchedAt` 如有则为 ISO 8601 UTC（以 `Z` 结尾）。
- 作者及互动统计可缺省；统计仅在 API 返回非负安全整数时写入，保留 `0`，代表下载时的快照，不会自动刷新。
- 每条非空字幕一行，如 `65:03 台词文本`。分钟为累计分钟数，起始时间向下取整到秒，必须单调不减，允许同秒多条；不保存结束时间。
- 润色输入只接受 `kind: bilibili-subtitle` 的原始字幕。

## 润色文章元数据

Pi、CLI 与 dsh 共用文章渲染器。文章采用 YAML front matter，`schemaVersion: 1`、`kind: bilibili-polished-article`。总标题后由代码渲染作者、字幕末条起始时间估算时长、正文估算字数、来源分 P 链接及跨语源语言；随后展示结构阶段生成的整体概览和仅含二级主章节的导览（摘要、起点跳转与时间轴估算时长），以水平分隔线接回完整 intro 和正文。以上是叠加在忠实全文前的导航层，不修改 front matter 契约。正文仍以流畅自然段为主，同时允许克制使用加粗、斜体、引用块、列表、行内代码与忠于口播的标准 LaTeX 数学公式（`$...$` / `$$...$$`）辅助扫读。

- 记录文章标题 `title`、原视频标题 `videoTitle`、`bvid`、`page`、`pageTitle`、`trackKind`，原始字幕的 `sourceUrl` 在文章中名为 `source`。
- 中文润色沿用原始字幕的 `language`。外语润色写入 `language: zh-CN`、`translated: true`，并用 `sourceLanguage` 和 `sourceLanguageName` 记录源轨道的语言代码和名称。
- 原样继承作者 `authorName`、`authorMid` 和视频发布时间 `publishedAt`，以及 `viewCount`、`danmakuCount`、`replyCount`、`favoriteCount`、`coinCount`、`shareCount`、`likeCount`。字段有值才写入，缺失时省略，数值 `0` 保留；旧字幕无需补齐字段即可润色。
- `statsFetchedAt` 原样继承，说明统计快照的采集时间；润色不刷新统计、不额外请求 B 站，也不以文章生成时间替代采集时间。
- `generatedAt` 是文章渲染时生成的 ISO 8601 UTC 时间（以 `Z` 结尾），与视频发布时间、统计采集时间独立。
- `model` 与可选 `thinking` 记录适配层提供的模型信息；`sourceTranscript` 是原始字幕相对文章所在目录的路径。章节数、输入条数、警告与用量仍只通过工具结果返回。

## 错误码

core 不提供宿主命令建议；适配层按 code 补充登录、认证或配置入口。

| 错误码 | 含义 |
| --- | --- |
| `INVALID_INPUT` | BV/URL/分 P 有误、路径越界，或输入不是合法原始字幕。 |
| `PAGE_NOT_FOUND` | 视频或分 P 不存在。 |
| `AUTH_REQUIRED` | B 站凭证缺失/失效，或未授权时接口未提供可用字幕。 |
| `NO_SUBTITLE` | 当前分 P 没有字幕或正文为空。 |
| `LANGUAGE_NOT_AVAILABLE` | 公共错误码为类型兼容保留。缺少中文字幕时，下载会自动选取已有外语轨道。 |
| `POLISH_LANGUAGE_UNSUPPORTED` | 为兼容既有调用方保留的公共错误码。 |
| `SIGNATURE_REQUIRED` | B 站网关触发安全拦截（如 HTTP 412）或接口返回风险校验 / 签名要求（如业务码 `-352`）。 |
| `RATE_LIMITED` | B 站或模型接口限流。 |
| `NETWORK_ERROR` | B 站请求失败或超时。 |
| `INVALID_RESPONSE` | B 站数据/时间戳不合法，或模型流结构无法识别；无效的模型用量块视为未报告，不影响正文交付。 |
| `INVALID_CONFIG` | JSON/字段无效、项目配置含 Cookie，或保存目标非普通文件。 |
| `LOGIN_EXPIRED` | 扫码二维码超时。 |
| `LOGIN_FAILED` | 登录接口拒绝请求或状态未知。 |
| `MODEL_NOT_FOUND` | 适配层所选模型不存在或不可用。 |
| `MODEL_AUTH_REQUIRED` | 模型认证缺失或接口返回 401/403。 |
| `MODEL_REQUEST_REJECTED` | 模型接口拒绝请求，例如不支持参数；只含固定安全消息和受控诊断，不回显上游错误正文。 |
| `INVALID_MODEL_OUTPUT` | 两次模型响应均未通过 JSON、章节或跨语结构/正文校验，或模型尝试工具调用/拒绝回答。 |
| `OUTPUT_TRUNCATED` | 输出达到上限，或流缺少完整终态。 |
| `INPUT_TOO_LARGE` | 输入超过模型上下文。 |
| `MODEL_ERROR` | 模型服务、网络、超时或其他调用异常。 |
| `CANCELLED` | 用户或信号取消。 |

## 参与开发

本地环境、构建测试与提交约定见 [贡献指南](https://github.com/FukangZ/bilibili-subtitles/blob/main/CONTRIBUTING.md)。
