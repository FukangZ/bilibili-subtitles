# B 站收藏夹读取协议

| 项目 | 说明 |
| --- | --- |
| 用途 | 列出当前账户**自建**的收藏夹（不含订阅夹或合集），按收藏夹 ID 分页读取夹内资源 |
| 认证 | 读取自己收藏夹时必需，三步沿用同一登录会话 Cookie |
| 签名 | 目录与资源请求均不附加 WBI 签名 |
| 公共约定 | 公共信封、请求头与状态码见 [公共约定](bilibili-web-common.md) |

---

## 1. 协议全貌与关键现象

### 流程与数据模型

读取当前账户的自建收藏夹由三个接口组成：先通过登录态确认账户 `mid`，再按 `mid` 列出该账户创建的收藏夹目录，最后按选定收藏夹的 `id` 分页读取资源。若已知目标收藏夹的 `media_id`，可直接请求第 3 个接口，访问权限仍由服务端判断。

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant API as api.bilibili.com

    opt 未知目标收藏夹 media_id
        C->>API: GET /x/web-interface/nav (Cookie)
        API-->>C: isLogin = true, data.mid

        C->>API: GET /x/v3/fav/folder/created/list-all?up_mid=mid (Cookie)
        API-->>C: data.list[] (list[].id 对应 media_id，fid 为短 ID)
    end

    loop 按页读取 (pn = 1, 2, ...，由 has_more 指示后续页)
        C->>API: GET /x/v3/fav/resource/list?media_id=id&pn=pn&ps=20 (Cookie)
        API-->>C: data.info + data.medias[] (或 null) + data.has_more
    end
```

下文示例沿用同一套虚构数据：用户 `12345` 创建了收藏夹 `id: 10001`（短 ID `fid: 100`），夹中有一条资源 `id: 20001`（`bvid: "BV1example"`，上传者 `67890`）。

### 关键协议现象

- **三种 ID 的对应关系**：目录响应中的 `list[].id`（如 `10001`）与网页链接 `/favlist?fid=10001` 中的 `fid` 参数值一致，对应资源接口的 `media_id`。目录响应中的 `list[].fid`（如 `100`）是旧式短 ID，与 `media_id` 不是同一个值。
- **`list` 与 `medias` 可为 `[]` 或 `null`**：无目录项或无资源时，服务端可能返回空数组或 `null`，也可能出现 `medias` 为空但 `has_more` 为 `true` 的矛盾形态。
- **`has_more` 描述服务端原始分页状态**：`has_more` 反映的是服务端原始资源列表是否还有下一页，与调用方对 `medias[]` 按类型或有效性筛选后的条数无关。
- **两处 `attr` 字段语义独立**：收藏夹目录 `list[].attr` 中，最低位 `(attr & 1) === 1` 通常表示私密夹（实际访问权限仍由资源接口判断）；资源条目 `medias[].attr` 中失效条目的取值未核实，与目录 `attr` 不是同一套定义。
- **`medias[].page` 与分页及分 P 无关**：收藏夹翻页使用请求参数 `pn`，视频分 P 列表位于稿件详情接口的 `pages[]`；`medias[].page` 是资源条目自身的字段，确切语义未核实。
- **计数和统计值为读取时刻快照**：`info.media_count` 反映读取时刻的资源数量，翻页期间若夹内资源发生增删，按页码读取可能出现重复或遗漏；`cnt_info` 缺失某项统计值不等同于 `0`；`bvid` 缺失时无法仅凭资源 `id` 推算 BV 号。

---

## 2. 接口请求与响应格式

以下接口均访问 `https://api.bilibili.com`，响应信封、请求头与公共状态码见 [公共约定](bilibili-web-common.md)。

### 2.1 确认当前登录账户

`GET https://api.bilibili.com/x/web-interface/nav` ｜认证：必需｜签名：无

完整请求、响应示例与 TS 结构见 [公共约定第 3 节](bilibili-web-common.md#3-公共接口账户状态与-wbi-材料xweb-interfacenav)。在收藏夹流程中：

- `code === 0 && data.isLogin === true` 时，`data.mid` 为当前登录账户 UID，对应下一步的 `up_mid`。
- 已知账户 UID 时无需调用此接口；本地 Cookie 中的 `DedeUserID` 仅记录账号编号，无法证明会话仍然有效。

### 2.2 列出自建收藏夹目录

`GET https://api.bilibili.com/x/v3/fav/folder/created/list-all` ｜认证：必需｜签名：无

#### 请求示例与参数

```http
GET https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=12345
Cookie: SESSDATA=<用户会话>
```

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `up_mid` | `number` | 必填 | 收藏夹创建者 UID（查询自己收藏夹时为 2.1 的 `data.mid`） |

> 注：除 `up_mid` 外，部分客户端还会附带 `type` / `rid`（如 `type=2&rid=0` 或 `type=0`），不同写法的返回差异尚未核实。

#### 响应示例（虚构数据）

```json
{
  "code": 0,
  "message": "0",
  "data": {
    "count": 1,
    "list": [
      {
        "id": 10001,
        "fid": 100,
        "mid": 12345,
        "attr": 0,
        "title": "待看的技术视频",
        "media_count": 32
      }
    ]
  }
}
```

#### 响应 `data` 结构

```ts
interface CreatedFolderListData {
  count: number;
  list: CreatedFolder[] | null;
}

interface CreatedFolder {
  id: number;          // 对应资源接口的 media_id
  fid: number;         // 旧式短 ID，与 media_id 不同
  mid: number;         // 收藏夹所属用户 UID
  attr: number;        // 属性位掩码；客户端惯例将 (attr & 1) === 1 解读为私密
  title: string;
  media_count: number; // 资源计数快照，不保证资源均可读或可下载
}
```

#### 字段说明

- `list[].id` vs `list[].fid`：示例中 `10001` 对应资源接口的 `media_id` 以及网页链接 `/favlist?fid=10001` 中的 `fid` 参数；JSON 里的 `fid: 100` 为旧式短 ID。
- `list[].attr`：私密位是客户端的解读惯例，实际访问权限由第 2.3 步资源接口判定。

### 2.3 读取指定收藏夹的一页资源

`GET https://api.bilibili.com/x/v3/fav/resource/list` ｜认证：必需（公开夹权限由服务端判断）｜签名：无

#### 请求示例与参数

```http
GET https://api.bilibili.com/x/v3/fav/resource/list?media_id=10001&pn=1&ps=20&platform=web
Cookie: SESSDATA=<用户会话>
```

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `media_id` | `number` | 必填 | 目标收藏夹的完整 ID（对应 2.2 的 `list[].id`） |
| `pn` | `number` | 必填 | 资源页码，从 `1` 开始 |
| `ps` | `number` | 必填 | 每页条数，常见值为 `20`（服务端上限未核实） |
| `platform` | `string` | 可选 | 网页端标识 `web`，部分客户端省略 |
| `keyword` | `string` | 可选 | 夹内搜索关键词，常见传空串 |
| `order` | `string` | 可选 | 排序方式，常见 `order=mtime` |
| `type` / `tid` | `number` | 可选 | 资源类型与分区筛选参数，部分客户端传 `type=0&tid=0` |

#### 响应示例（虚构数据，第一页仅展示一条资源）

```json
{
  "code": 0,
  "message": "0",
  "data": {
    "info": {
      "id": 10001,
      "fid": 100,
      "mid": 12345,
      "title": "待看的技术视频",
      "media_count": 32
    },
    "medias": [
      {
        "id": 20001,
        "type": 2,
        "bvid": "BV1example",
        "title": "解析器设计讲解",
        "link": "https://www.bilibili.com/video/BV1example",
        "page": 1,
        "duration": 754,
        "upper": { "mid": 67890, "name": "编程示例" },
        "cnt_info": { "play": 34567, "collect": 234, "danmaku": 123 },
        "fav_time": 1704200400,
        "attr": 0
      }
    ],
    "has_more": true
  }
}
```

#### 响应 `data` 结构

```ts
interface FavResourcePageData {
  info: FavFolderInfo;
  medias: FavMediaItem[] | null;
  has_more: boolean;
}

interface FavFolderInfo {
  id: number;
  fid?: number;
  mid?: number;
  title: string;
  media_count: number;
}

interface FavMediaItem {
  id: number;
  type: number;
  bvid?: string;
  title?: string;
  intro?: string;
  link?: string;
  cover?: string;
  page?: number;
  duration?: number; // 视频时长（秒）
  upper?: {
    mid: number;
    name: string;
  };
  cnt_info?: {
    play?: number;
    collect?: number;
    danmaku?: number;
  };
  pubtime?: number;  // 资源发布时间（Unix 秒）
  fav_time?: number; // 加入收藏夹时间（Unix 秒）
  attr?: number;
}
```

#### 字段说明

- `medias[].type`：资源类型编号，完整枚举尚未核实。
- `medias[].bvid`：视频 BV 号，可能缺失或为空；缺失时无法仅凭资源 `id` 确定 BV 号。
- `medias[].page`：条目自身字段，确切语义尚未核实；与翻页参数 `pn` 及稿件详情 `pages[]` 不同。
- `medias[].cnt_info.*`：播放量、收藏数和弹幕数，字段缺失不等同于 `0`。
- `medias[].attr`：资源属性字段；失效条目的属性值未实测，与收藏夹目录 `list[].attr` 的私密位不是同一语义。

---

## 3. 分页语义与响应边界

### 响应状态与分页边界

| 响应表现 | 协议含义 |
| --- | --- |
| HTTP 失败、返回 HTML 或 JSON `code != 0` | 请求失败，不能据此判断收藏夹为空 |
| `code === 0`，目录 `list` 为 `[]` 或 `null` | 当前账户未返回自建收藏夹 |
| `code === 0`，`medias` 为 `[]` 或 `null` 且 `has_more === false` | 本页无资源且已到末页 |
| `code === 0`，`medias` 为 `[]` 或 `null` 且 `has_more === true` | 空页与 `has_more` 相互矛盾（数据不一致） |
| `code === 0`，`medias` 非空且 `has_more === true` | 服务端仍存在下一页 `pn + 1`（与客户端对条目的筛选结果无关） |
| `code === 0`，`medias` 非空且 `has_more === false` | 已到末页 |
| `data`、列表字段或 `has_more` 缺失或类型异常 | 响应结构不符合预期，无法可靠判定当前页或后续页状态 |

### ID 对应关系示例

| 来源位置 | 示例字段与取值 | 是否对应 `media_id` |
| --- | --- | --- |
| 网页链接 | `/favlist?fid=10001` 中的 `fid` | 是（`10001`） |
| 目录接口响应 | `data.list[].id = 10001` | 是（`10001`） |
| 目录接口响应 | `data.list[].fid = 100` | 否（旧式短 ID） |
| 资源接口请求 | `media_id=10001` | 目标参数 |

---

## 4. 已知边界

| 项目 | 已知边界 |
| --- | --- |
| 私密夹可见性、失效资源与末页 | 未在线验证真实账户返回 |
| `list-all` 的 `type` / `rid` 参数差异 | 不同调用写法间的返回差异未核实 |
| `ps` 服务端上限 | 常见值为 `20`，最大允许值未核实 |
| `medias[].type` 完整枚举 | 未核实全部资源类型编号 |
| `medias[].page` 确切语义 | 未核实其表示总分 P 数、收藏时分 P 或其他含义 |
| 最小 Cookie 集合 | 示例仅用 `SESSDATA` 占位，未验证最小必需字段 |
