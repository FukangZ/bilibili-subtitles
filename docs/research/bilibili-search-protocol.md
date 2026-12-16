# B 站视频搜索协议

| 项目 | 说明 |
| --- | --- |
| 用途 | 按关键词分页搜索视频，获取标题、作者、播放量等元数据 |
| 认证 | 普通路径可匿名查询；WBI 路径是否允许匿名未验证，签名与登录彼此独立 |
| 签名 | 普通路径无签名；WBI 路径必需 WBI 签名（算法与验证样本见 [公共约定](bilibili-web-common.md#4-wbi-查询参数签名)） |
| 公共约定 | 公共信封、请求头与状态码见 [公共约定](bilibili-web-common.md) |

---

## 1. 协议全貌与关键现象

### 两条请求路径

视频搜索存在两条独立路径，均访问 `https://api.bilibili.com` 并传 `search_type=video`，每次请求返回一页，响应结构相同：

| 路径 | 端点 | 签名要求 | 说明 |
| --- | --- | --- | --- |
| 普通路径 | `GET /x/web-interface/search/type` | 无 | 单步查询，可匿名调用 |
| WBI 路径 | `GET /x/web-interface/wbi/search/type` | 必需 `wts` + `w_rid` | 需先调 `/x/web-interface/nav` 取 `wbi_img` 再签名 |

签名与登录彼此独立：普通路径可匿名查询，不能据此推断 WBI 路径也允许匿名查询。两条路径均可携带 `User-Agent`、`Referer: https://www.bilibili.com/` 与登录 Cookie。

```mermaid
flowchart TD
    In["输入：keyword + page + 可选 order"]

    In --> Plain["普通路径：GET /x/web-interface/search/type"]
    In --> Nav["WBI 路径 1：GET /x/web-interface/nav 取 wbi_img"]
    Nav --> Sign["计算 wts 与 w_rid 签名"]
    Sign --> Wbi["WBI 路径 2：GET /x/web-interface/wbi/search/type"]

    Plain --> Resp["统一搜索响应 data"]
    Wbi --> Resp

    Resp --> Page["分页字段：page / pagesize / numPages / numResults"]
    Resp --> Items["result[] 原始条目：混排 video 普通视频与 ketang 课程"]
    Items --> Format["字段形态：title 含 HTML 高亮、duration 为时长文本、pic 为 // 相对地址"]
```

### 关键协议现象

- **`search_type=video` 仍会混入课程**：实际响应中存在 `type: "ketang"` 的条目，部分条目可能缺少 `bvid` 但仍带有其他元数据或 `aid`。
- **`title` 含 HTML 高亮与实体**：标题字段常包含 `<em class="keyword">…</em>` 高亮标签以及 HTML 实体（如 `&amp;`）。
- **`duration` 是未补零的时长字符串**：例如 `"12:34"` 甚至 `"1:2"`（各段未必补零），与字幕/收藏夹接口的数字秒数格式不同。
- **`numResults` / `numPages` 基于未过滤的全量条目**：统计包含课程等非普通视频条目，与单页中 `type === "video"` 的条目数不同。
- **`pic` 与 `arcurl` 的格式**：`pic` 可能以 `//` 开头（协议相对地址）；`arcurl` 中的视频链接可能使用数字 `av` 号而非 `BV` 号。
- **条目字段集合不固定**：不同条目可能返回不同字段子集，缺失的统计值不等同于 `0`。

---

## 2. 接口请求与响应格式

### 2.1 按关键词搜索一页视频

- 普通路径：`GET https://api.bilibili.com/x/web-interface/search/type` ｜认证：可选（可匿名查询）｜签名：无
- WBI 路径：`GET https://api.bilibili.com/x/web-interface/wbi/search/type` ｜认证：未知（可附 Cookie）｜签名：必需（见 [公共约定第 4 节](bilibili-web-common.md#4-wbi-查询参数签名)）

#### 请求示例

普通路径（关键词 `Rust`，第 1 页）：

```http
GET https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=Rust&page=1&page_size=20
```

WBI 路径（`wts` 与 `w_rid` 为占位符，生成规则见 [公共约定第 4 节](bilibili-web-common.md#4-wbi-查询参数签名)）：

```http
GET https://api.bilibili.com/x/web-interface/wbi/search/type?keyword=Rust&order=totalrank&page=1&search_type=video&wts=<秒级时间戳>&w_rid=<签名值>
```

#### 参数表

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `search_type` | `string` | 必填 | 视频搜索传 `video`（响应仍可能混入课程） |
| `keyword` | `string` | 必填 | 搜索关键词；中文等非 ASCII 字符按 UTF-8 编码 |
| `page` | `number` | 必填 | 搜索页码，从 `1` 开始，与视频分 P 无关 |
| `page_size` | `number` | 可选 | 请求每页条数；普通路径常见传 `20`，签名路径可省略；实际页大小由响应 `pagesize` 给出 |
| `order` | `string` | 可选 | 已知排序值：`totalrank`（综合）、`click`（最多点击）、`pubdate`（最新发布）、`dm`（最多弹幕）、`stow`（最多收藏） |
| `wts` | `number` | WBI 必填 | Unix 秒级时间戳（参与签名） |
| `w_rid` | `string` | WBI 必填 | 小写十六进制 MD5 签名值（附加在已编码查询串末尾） |

#### 响应示例（虚构数据，展示同页的视频和课程）

```json
{
  "code": 0,
  "message": "OK",
  "data": {
    "page": 1,
    "pagesize": 20,
    "numResults": 2,
    "numPages": 1,
    "result": [
      {
        "type": "video",
        "bvid": "BV1example",
        "aid": 10001,
        "title": "用 <em class=\"keyword\">Rust</em> 写一个解析器",
        "description": "从词法分析到语法树。",
        "author": "编程示例",
        "mid": 12345,
        "duration": "12:34",
        "pubdate": 1704110400,
        "play": 123456,
        "danmaku": 1234,
        "review": 56,
        "like": 6789,
        "favorites": 789,
        "typeid": "122",
        "typename": "野生技术协会",
        "tag": "Rust,编译原理",
        "pic": "//i0.hdslb.com/bfs/archive/example.jpg",
        "arcurl": "http://www.bilibili.com/video/av10001"
      },
      { "type": "ketang", "bvid": "", "title": "Rust 入门课程" }
    ]
  }
}
```

#### 响应 `data` 结构

外层信封见 [公共约定第 1 节](bilibili-web-common.md#1-主机分类与响应格式)。

```ts
interface SearchVideoPageData {
  page: number;
  pagesize: number;
  numResults: number;
  numPages: number;
  next?: number;
  result: SearchResultItem[];
}

interface SearchResultItem {
  type: string;          // "video" 为普通视频，"ketang" 为课程
  bvid?: string;         // 可能为空串或缺失
  aid?: number;
  title?: string;        // 可能含 <em class="keyword"> 高亮和 HTML 实体
  description?: string;
  author?: string;
  mid?: number;          // UP 主 UID
  duration?: string;     // 时长文本，如 "1:2"、"12:34"（未必补零）
  pubdate?: number;      // 发布时间（Unix 秒）
  play?: number;
  danmaku?: number;
  review?: number;       // 评论数
  like?: number;
  favorites?: number;
  typeid?: string;       // 分区编号
  typename?: string;     // 分区名称
  tag?: string;          // 逗号分隔的标签
  pic?: string;          // 封面地址，可能以 // 开头
  arcurl?: string;       // 条目链接，可能使用 av 号
}
```

#### 字段说明

- `data.page` / `data.pagesize`：服务端回报的当前页码与页大小；本页实际返回条目数是 `result.length`。
- `data.numResults` / `data.numPages`：包含未按 `type` 筛选前的全部结果数与总页数。
- `data.next`：部分响应附带的后续页提示，第 1 页常见返回 `2`，末页取值尚未核实。
- `result[].type` 与 `result[].bvid`：`video` 表示普通视频，`ketang` 表示课程；课程条目也可能带有其他元数据或 `aid`。
- `result[].review`：对应评论数（与稿件接口 `stat.reply` 不同名）。
- `result[].favorites`：对应收藏数（与稿件接口 `stat.favorite` 不同名）。

---

## 3. 分页语义与字段格式样例

### 响应状态与分页边界

| 响应表现 | 协议含义 |
| --- | --- |
| HTTP 失败或返回 HTML | 网络错误或风控拦截页，不能视为 `result` 为空 |
| JSON `code != 0` | 业务请求失败，公共状态码含义见 [公共约定第 2 节](bilibili-web-common.md#2-公共状态码) |
| `code === 0`，但 `data.result` 缺失、`null` 或非数组 | 响应结构异常，与空结果数组不同 |
| `code === 0` 且 `data.result` 为 `[]` | 本页没有返回条目 |
| 原始 `result` 非空且 `numPages` 有效、`page < numPages` | 服务端仍存在下一页 `page + 1`（即使按 `type === "video"` 筛选后为空） |
| 原始 `result` 非空但缺少有效 `numPages` | 后续页状态未知 |

### 特殊字段格式样例

| 字段 | 原始样例 | 协议含义 |
| --- | --- | --- |
| `type` / `bvid` | `{ type: "ketang", bvid: "", title: "Rust 入门课程" }` | 课程条目，非普通视频，且 `bvid` 为空 |
| `type` / `bvid` | `{ type: "video", bvid: "BV1example", title: "用 <em class=\"keyword\">Rust</em> 写一个解析器" }` | 普通视频条目，带有有效 `bvid` |
| `title` | `用 <em class="keyword">Rust</em> &amp; Go` | 内嵌 `<em class="keyword">` 搜索词高亮标签与 HTML 实体 `&amp;` |
| `duration` | `"1:2"` | 未补零的 `分:秒` 文本，对应 1 分 2 秒（62 秒） |
| `duration` | `"12:34"` | `分:秒` 文本，对应 12 分 34 秒（754 秒） |
| `duration` | `"1:02:03"` | `时:分:秒` 文本，对应 1 小时 2 分 3 秒（3723 秒） |
| `pic` | `"//i0.hdslb.com/bfs/archive/example.jpg"` | 省略协议头的协议相对 CDN 地址（HTTPS 下对应 `https://i0.hdslb.com/...`） |

---

## 4. 已知边界

| 项目 | 已知边界 |
| --- | --- |
| WBI 路径线上行为与匿名权限 | 未在线验证 |
| 深分页拦截与页数上限 | 深分页可能返回 HTTP 412 与拦截 HTML，触发原因及通用页数上限未知 |
| `data.next` 末页取值 | 第 1 页常见返回 `2`，末页取值未核实 |
