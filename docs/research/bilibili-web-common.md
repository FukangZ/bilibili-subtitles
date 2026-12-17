# B 站网页端公共协议约定

| 项目 | 说明 |
| --- | --- |
| 适用范围 | `api.bilibili.com` 业务接口与 `*.hdslb.com` 静态资源的共用协议约定（搜索、收藏夹、字幕协议均引用本文） |
| 性质 | B 站网页端非官方接口约定，不构成官方开放平台规范 |

---

## 1. 主机分类与响应格式

B 站网页端将**业务 API** 与**静态文件 CDN** 部署在不同域名下，两者的响应结构和 Cookie 要求不同：

| 主机类型 | 典型域名 | 外层响应信封 | Cookie 要求 |
| --- | --- | --- | --- |
| 业务 API | `https://api.bilibili.com` | `{ "code": 0, "message": "0", "data": ... }` | 按接口需要携带登录 Cookie |
| 静态资源 CDN | `https://*.hdslb.com` | 无信封，直接返回目标 JSON 或媒体文件 | 不需要登录 Cookie（公开静态资源或 URL 自带签名） |

### 响应信封与异常形态

`api.bilibili.com` 的业务接口正常返回 JSON 对象，包含顶层字段 `code`、`message` 和可选的 `data`；`code === 0` 表示业务成功，非 `0` 表示业务报错。

```ts
interface BilibiliEnvelope<T> {
  code: number;
  message: string;
  data?: T;
}
```

在异常、限流或风控场景下，响应可能表现为以下形态之一：

- HTTP 状态码为非 `2xx`（如 `412`、`429` 或 `5xx`）。
- 响应体为 HTML 页面而非 JSON（常见于风控或网关拦截）。
- JSON 顶层业务码 `code` 不为 `0`，此时 `data` 可能缺失或不含预期载荷。
- `code === 0` 时，`data` 中的列表或统计字段仍可能为 `null` 或缺失。

### 请求头与登录 Cookie

- **常规请求头**：网页端请求 `api.bilibili.com` 时通常携带浏览器 `User-Agent`、`Referer: https://www.bilibili.com`；涉及登录态的请求通常同时携带 `Origin: https://www.bilibili.com` 与 `Accept: application/json, text/plain, */*`。
- **登录态 Cookie**：核心字段为 `SESSDATA`，完整登录态通常还包含 `bili_jct` 与 `DedeUserID`。`DedeUserID` 仅记录账号编号，本身不能证明会话仍然有效。

---

## 2. 公共状态码

| 类型 | 状态码 | 协议含义 |
| --- | --- | --- |
| 业务码 `code` | `0` | 业务请求成功，有效载荷位于 `data` |
| 业务码 `code` | `-101` / `-403` | 未登录、Cookie 过期，或当前账号无权访问该资源 |
| 业务码 `code` | `-400` | 请求参数错误或被服务端拒绝 |
| 业务码 `code` | `-404` | 目标资源不存在、已下架或不可见 |
| 业务码 `code` | `-352` | 触发风控校验，或服务端拒绝了未携带 WBI 签名的请求 |
| 业务码 `code` | `-412` / `-509` | 请求频率过高，触发业务层限流 |
| HTTP 状态码 | `412` | 网关层安全拦截（`Precondition Failed`） |
| HTTP 状态码 | `429` | 请求频次限流（`Too Many Requests`） |
| HTTP 状态码 | `>= 500` | 服务端临时不可用 |

---

## 3. 公共接口：账户状态与 WBI 材料（`/x/web-interface/nav`）

`GET https://api.bilibili.com/x/web-interface/nav` ｜认证：查登录态必需，仅取 WBI 材料可匿名｜签名：无

该接口同时提供当前会话的登录状态（含账号 UID `mid`）以及计算 WBI 签名所需的 `wbi_img` 材料。

### 请求示例

```http
GET https://api.bilibili.com/x/web-interface/nav
Cookie: SESSDATA=<用户会话>
```

### 响应示例（虚构数据，仅保留相关字段）

```json
{
  "code": 0,
  "message": "0",
  "data": {
    "isLogin": true,
    "mid": 12345,
    "wbi_img": {
      "img_url": "https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png",
      "sub_url": "https://i0.hdslb.com/bfs/wbi/fedcba9876543210fedcba9876543210.png"
    }
  }
}
```

### 响应 `data` 结构

```ts
interface NavData {
  isLogin?: boolean;
  mid?: number;
  wbi_img?: {
    img_url: string;
    sub_url: string;
  };
}
```

### 响应状态说明

| 响应表现 | 协议含义 |
| --- | --- |
| `code === 0 && data.isLogin === true && typeof data.mid === "number"` | 当前会话有效，`data.mid` 为登录账户 UID |
| `code === -101` 或 `data.isLogin === false` | 未登录或会话已失效 |
| 响应仅含 `data.wbi_img` | 已获得 WBI 签名材料；该字段本身不能证明当前会话已登录 |

---

## 4. WBI 查询参数签名

WBI 是 B 站网页端对部分 GET 查询参数使用的签名机制，会在查询串中附加秒级时间戳 `wts` 和摘要值 `w_rid`。

### 签名步骤

1. **提取密钥片段**：从 `nav` 返回的 `wbi_img.img_url` 与 `wbi_img.sub_url` 路径末尾取出**去掉扩展名的文件名**，分别记为 `img_key` 和 `sub_key`。这两个 URL 指向的图片本身无需下载。
2. **生成 `mixin_key`**：拼接 `orig = img_key + sub_key`，按下面的 0-based 下标表依次取字符，组成长度为 32 的字符串：

   ```text
   46 47 18  2 53  8 23 32 15 50 10 31 58  3 45 35
   27 43  5 49 33  9 42 19 29 28 14 39 12 38 41 13
   ```

3. **准备并排序参数**：移除待签名参数中已有的 `wts` 与 `w_rid`，写入当前 Unix 秒级时间戳 `wts`，按参数名字典序升序排列。
4. **编码并拼接 `query`**：对每个参数名和参数值分别删除 `!'()*` 这 5 个字符，再按 RFC 3986 unreserved 字符集编码（保留 `A-Za-z0-9-_.~`，其余按 UTF-8 字节输出大写百分号编码，空格编码为 `%20`）。用 `=` 连接键值、用 `&` 连接各项，得到规范查询串 `query`。
5. **计算并追加 `w_rid`**：计算 `w_rid = md5_hex_lower(query + mixin_key)`，并在原规范查询串 `query` 末尾追加 `&w_rid=<w_rid>`。

服务端验签比对的是实际传输的原始查询串与签名输入；协议要求空格按 `%20` 参与签名与传输，若传输层将 `%20` 改写为 `+`，签名将无法匹配。

### 验证样本

以下为一组完整的 WBI 签名输入与输出样例：

| 项目 | 值 |
| --- | --- |
| `img_url` | `https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png` |
| `sub_url` | `https://i0.hdslb.com/bfs/wbi/fedcba9876543210fedcba9876543210.png` |
| 原始参数 | `{ search_type: "video", keyword: "Rust (入门)!", page: 1, order: "totalrank" }` |
| 固定 `wts` | `1704110400` |
| 期望 `img_key` | `0123456789abcdef0123456789abcdef` |
| 期望 `sub_key` | `fedcba9876543210fedcba9876543210` |
| 期望 `mixin_key` | `1022a87ffdaf532cb45ee953dce8c96d` |
| 期望 `query` | `keyword=Rust%20%E5%85%A5%E9%97%A8&order=totalrank&page=1&search_type=video&wts=1704110400` |
| 期望 `w_rid` | `9faf06dad190bd65cebd17cd3b732c6d` |
| 最终查询串 | `keyword=Rust%20%E5%85%A5%E9%97%A8&order=totalrank&page=1&search_type=video&wts=1704110400&w_rid=9faf06dad190bd65cebd17cd3b732c6d` |

---

## 5. 已知边界

| 项目 | 已知边界 |
| --- | --- |
| 最小 Cookie 集合 | 示例仅用 `SESSDATA` 占位，未逐项验证 `bili_jct` / `DedeUserID` 等字段是否必需 |
| WBI 搜索签名线上行为 | 2026-12-17 匿名 WBI 视频搜索返回 HTTP 200、JSON `code: 0`；本项目 Pi 工具仍按产品决策要求有效登录态 |
| 风控与拦截响应细节 | 网关返回 HTML 拦截页的触发条件与完整 HTTP 状态码集合随服务端策略变化 |
