# B 站字幕获取协议

| 项目 | 说明 |
| --- | --- |
| 用途 | 按 `BV 号 + 分 P` 查找现有 CC 字幕轨道（人工字幕与 AI 语音识别字幕，不含弹幕），获取逐行字幕正文 |
| 认证 | 可选；许多 AI 自动生成字幕需要登录 Cookie |
| 签名 | 第 2 步路径含 `wbi`，不附签名目前通常仍可返回，触发风控或强制校验时返回 `-352` |
| 公共约定 | 公共信封、请求头与状态码见 [公共约定](bilibili-web-common.md) |

---

## 1. 协议全貌与关键现象

### 为什么需要三次请求？

B 站没有提供“传 `BV 号` 直接返回字幕正文”的单步接口，而是把数据拆成了三层：

1. **视频稿件层**：一个 `BV 号` 代表整个稿件，下面可能包含多个分 P。每个分 P 都有一个内部内容编号 `cid`。
2. **播放器轨道层**：播放器接口按 `bvid + cid` 查询，返回该分 P 挂载的字幕轨道列表和每条轨道的 CDN 地址 `subtitle_url`。
3. **静态文件层**：逐行字幕正文作为静态 JSON 放在 `*.hdslb.com` CDN 上，需要单独请求 `subtitle_url` 下载。

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant API as api.bilibili.com
    participant CDN as CDN (*.hdslb.com)

    Note over C: 已知 bvid + 分 P (page，默认 1)

    C->>API: GET /x/web-interface/view?bvid=BV1example (可选 Cookie)
    API-->>C: data.pages[] (按 page 匹配目标分 P 的 cid)

    C->>API: GET /x/player/wbi/v2?bvid=BV1example&cid=20001 (AI 字幕常需 Cookie)
    API-->>C: need_login_subtitle + data.subtitle.subtitles[]

    alt subtitles[] 为空且 need_login_subtitle = true
        Note over C: 未登录导致字幕轨道被隐藏
    else 存在可用字幕轨（subtitle_url 补全为 https://）
        C->>CDN: GET https://aisubtitle.hdslb.com/... (无需 Cookie)
        CDN-->>C: 顶层 body[] 逐行台词 JSON (无 code/data 外层包装)
    end
```

### 关键协议现象

- **顶层 `data.cid` 与 `data.pages[]`**：顶层 `data.cid` 通常只是第 1 分 P 的 `cid`。多 P 视频各分 P 的 `cid` 分布在 `data.pages[]` 中，以 `page` 字段区分。
- **空 `subtitles[]` 与 `need_login_subtitle`**：未登录请求带有 AI 字幕的视频时，服务端常把 `subtitles` 返回为 `[]`，同时把 `need_login_subtitle` 设为 `true`，与“视频本身无字幕”的响应区别在于该布尔值。
- **`subtitle_url` 的协议前缀与 CDN 认证**：`subtitle_url` 常见为以 `//` 开头的协议相对地址（如 `//aisubtitle.hdslb.com/...`），指向 `*.hdslb.com` 静态资源；URL 本身已包含访问签名或为公开静态文件，请求无需携带 Cookie。
- **人工字幕与 AI 字幕没有统一枚举字段**：轨道对象没有单个标准枚举字段区分来源，需结合 `lan`、`subtitle_url`、`ai_status`、`ai_type`、`author_mid` 等字段的特征综合判断。
- **`data.stat.*` 为整稿件互动统计快照**：播放、弹幕、评论等计数均为整个视频稿件的汇总值，不按单个分 P 拆分；字段缺失不等同于 `0`。

---

## 2. 接口请求与响应格式

前两步请求访问 `api.bilibili.com`，外层信封与公共状态码见 [公共约定](bilibili-web-common.md)。第三步请求访问静态 CDN，**没有** `{ code, message, data }` 外层信封。以下示例统一使用虚构稿件 `BV1example`（`aid: 10001`，`cid: 20001`）。

### 2.1 获取视频稿件与分 P 列表

`GET https://api.bilibili.com/x/web-interface/view` ｜认证：可选｜签名：无

#### 请求示例与参数

```http
GET https://api.bilibili.com/x/web-interface/view?bvid=BV1example
```

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `bvid` | `string` | 必填 | 目标视频稿件的 BV 号 |

#### 响应示例（虚构数据，仅保留相关字段）

```json
{
  "code": 0,
  "message": "0",
  "data": {
    "bvid": "BV1example",
    "aid": 10001,
    "title": "为什么显卡算力没跑满，大模型推理却卡住了？",
    "pubdate": 1704110400,
    "owner": {
      "mid": 12345,
      "name": "硬件科普示例"
    },
    "stat": {
      "view": 123456,
      "danmaku": 1234,
      "reply": 56,
      "favorite": 789,
      "coin": 321,
      "share": 45,
      "like": 6789
    },
    "cid": 20001,
    "pages": [
      {
        "cid": 20001,
        "page": 1,
        "part": "正片",
        "duration": 600
      }
    ]
  }
}
```

#### 响应 `data` 结构

```ts
interface ViewResponseData {
  bvid?: string;
  aid?: number;
  title?: string;
  pubdate?: number; // Unix 秒级时间戳
  owner?: {
    mid?: number;
    name?: string;
  };
  stat?: {
    view?: number;
    danmaku?: number;
    reply?: number;
    favorite?: number;
    coin?: number;
    share?: number;
    like?: number;
  };
  cid?: number; // 顶层默认 cid，通常等于第 1 P
  pages?: Array<{
    cid: number;
    page?: number; // 从 1 开始，对应网页链接中的 ?p=1
    part?: string;
    duration?: number; // 秒
  }>;
}
```

#### 字段说明

- `data.pages[]`：分 P 列表。`page` 为从 `1` 开始的分 P 序号（对应网页链接 `?p=1`），`part` 是该分 P 的子标题，`duration` 单位为秒，`cid` 是该分 P 的唯一内容编号。
- `data.cid`：顶层默认 `cid`，通常等于第 1 分 P 的 `cid`。
- `data.stat.*`：整个稿件的互动统计快照（播放、弹幕、评论、收藏、投币、分享、点赞），不按单个分 P 拆分。

### 2.2 获取播放器字幕轨道

`GET https://api.bilibili.com/x/player/wbi/v2` ｜认证：可选（AI 字幕常必需）｜签名：当前可选（风控时返回 `-352`）

#### 请求示例与参数

```http
GET https://api.bilibili.com/x/player/wbi/v2?bvid=BV1example&cid=20001
```

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `bvid` | `string` | 必填 | 目标视频稿件的 BV 号 |
| `cid` | `number` | 必填 | 目标分 P 的内部内容编号（对应 2.1 的 `data.pages[].cid`） |

> 注：路径虽包含 `wbi`，但在目前的实际表现中，仅传入 `bvid` 和 `cid` 而不附带 `w_rid` / `wts` 签名参数仍常可返回字幕列表；若触发风控或强制签名校验，接口会返回业务码 `-352`。

#### 响应示例（虚构数据，仅保留字幕相关字段）

```json
{
  "code": 0,
  "message": "0",
  "data": {
    "need_login_subtitle": false,
    "subtitle": {
      "subtitles": [
        {
          "id": 123,
          "lan": "ai-zh",
          "lan_doc": "中文（自动生成）",
          "subtitle_url": "//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/example.json",
          "author_mid": 0,
          "ai_type": 1,
          "ai_status": 2
        }
      ]
    }
  }
}
```

#### 响应 `data` 结构

```ts
interface PlayerResponseData {
  need_login_subtitle?: boolean;
  subtitle?: {
    subtitles?: RawSubtitleTrack[];
  };
}

interface RawSubtitleTrack {
  id?: number | string;
  lan?: string;
  lan_doc?: string;
  subtitle_url?: string; // 常为 // 开头的协议相对地址
  author_mid?: number;   // 人工字幕通常 > 0
  ai_type?: number;      // AI 字幕常见为 1
  ai_status?: number;    // AI 字幕常见 > 0
}
```

#### 字段说明

- `need_login_subtitle`：标识该分 P 的字幕是否需要登录才能返回。
- `lan`：轨道语言代码。常见中文代码包括 `zh-CN`、`zh-Hans`、`zh-TW`、`zh-Hant`、`zh` 以及 AI 字幕常用的 `ai-zh`。
- `lan_doc`：供网页界面展示的语言名称，如 `"中文（简体）"`、`"中文（自动生成）"`。
- `subtitle_url`：字幕正文 JSON 的 CDN 下载地址，常以 `//` 开头（缺少协议头）。
- `id`：字幕轨道 ID，可能为数字、字符串或缺失。

### 2.3 下载逐行字幕 JSON

`GET https://<subtitle_url>`（`*.hdslb.com`）｜认证：无需 Cookie｜签名：无（URL 自带签名或为公开静态文件）

#### 请求示例

```http
GET https://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/example.json
```

#### 响应示例

```json
{
  "body": [
    {
      "from": 0.25,
      "to": 2.8,
      "content": "哈喽大家好，今天我们聊一个问题。"
    },
    {
      "from": 3.0,
      "to": 5.5,
      "content": "就是为什么显卡算力没跑满？"
    }
  ]
}
```

#### 响应结构

```ts
interface SubtitleBodyResponse {
  body: RawSubtitleCue[];
}

interface RawSubtitleCue {
  from: number;    // 起始时间（秒，通常含小数）
  to: number;      // 结束时间（秒，满足 to >= from）
  content: string; // 单行字幕文本
}
```

#### 字段说明

- 响应**没有** `{ code, message, data }` 外层信封，有效载荷直接位于顶层 `body[]`。
- `body[]` 为按播放时间升序排列的逐行字幕条目数组，`from` 与 `to` 单位均为秒（通常带小数），且满足 `to >= from`。

---

## 3. 响应状态与轨道特征

### 播放器响应状态说明

| 响应表现 | 协议含义 |
| --- | --- |
| 业务码 `code === -352` | 触发风控校验，或服务端拒绝了未携带 WBI 签名的请求 |
| `data.subtitle.subtitles[]` 非空 | 该分 P 返回了至少一条字幕轨道 |
| `subtitles[]` 为空且 `need_login_subtitle === true` | 字幕受登录态限制，当前请求未返回轨道列表 |
| `subtitles[]` 为空且 `need_login_subtitle !== true` | 该分 P 没有可用 CC 字幕轨道 |

### 人工字幕与 AI 字幕的可观测特征

B 站未提供单一枚举字段标记字幕来源，两类轨道在常见字段上的特征如下：

| 常见特征 | 典型对应类别 |
| --- | --- |
| `lan` 以 `ai-` 开头、`subtitle_url` 含 `ai_subtitle` 或 `/ai/`、`ai_type === 1` 或 `ai_status > 0` | AI 语音识别字幕 |
| `author_mid > 0`（无上述 AI 特征） | 人工上传字幕 |
| 未出现上述特征 | 无法仅凭这些字段确认来源 |

#### 典型轨道字段样例

| 轨道关键字段样例 | 对应特征 |
| --- | --- |
| `{ lan: "ai-zh", subtitle_url: "//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/example.json", author_mid: 0, ai_type: 1, ai_status: 2 }` | 具多项 AI 字幕特征 |
| `{ lan: "zh-CN", subtitle_url: "//i0.hdslb.com/bfs/subtitle/example.json", author_mid: 12345, ai_type: 0, ai_status: 0 }` | 具人工上传特征（`author_mid > 0`） |
| `{ lan: "zh-CN", subtitle_url: "//i0.hdslb.com/bfs/subtitle/example.json", author_mid: 0 }` | 无显著 AI 或人工来源特征 |

---

## 4. 已知边界

| 项目 | 已知边界 |
| --- | --- |
| WBI 强制触发条件 | `/x/player/wbi/v2` 在何种风控条件下强制要求签名未知 |
| 语言代码 `lan` 全集 | 服务端可能返回本文未列举的语言代码或前缀 |
| `author_mid` / `ai_type` / `ai_status` 组合 | 非官方枚举，无法保证覆盖所有历史轨道数据 |
