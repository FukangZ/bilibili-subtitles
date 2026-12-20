---
status: superseded by ADR-0016
---

# Pi 视频搜索要求当前登录态

## 背景

Pi 的搜索工具最初使用 `/x/web-interface/search/type`，并按匿名搜索设计。2026-12-17 在当前网络中，该端点对同一关键词请求返回 HTTP 200 的 HTML 错误页，而不是 JSON；补齐插件使用的 `Accept`、Chrome User-Agent 和 B 站 Referer 也没有改变结果。WBI 搜索端点 `/x/web-interface/wbi/search/type` 通过 `/x/web-interface/nav` 提供的 key 签名后可以成功搜索，且实测 WBI 签名本身支持匿名请求。

因此，登录并非 WBI 协议的技术前提。但 Pi 扩展中的收藏夹工具已要求当前登录账号，用户也选择让搜索遵循同一认证预期，而不是继续保留一个匿名例外。

## 决定

Pi 视频搜索要求有效的 B 站登录态。Pi 适配器从独立的用户级凭据存储读取 Cookie，并显式传给 core。core 使用该 Cookie 请求 `/nav`，确认 `isLogin === true` 后提取 WBI key、签署搜索参数，再将 Cookie 随 WBI 搜索请求发送。无 Cookie 或登录校验失败时，不执行搜索；Cookie 不从项目配置或主对话读取，也不发往 B 站 API 以外的主机。

这个产品策略不表示 WBI 接口本身拒绝匿名请求。协议能力与 Pi 工具的登录策略分别记录，实测细节见[搜索协议调研](../research/bilibili-search-protocol.md)。

## 理由与代价

统一登录要求减少搜索与收藏夹工具之间的行为差异，也让用户能用同一个 `/bilibili-login` 恢复缺失或过期的凭据。继续匿名搜索看似更方便，但会保留一条不同的认证路径；普通端点当前返回 HTML，使这条路径也无法可靠提供搜索能力。

代价是用户即使只搜索公开视频也必须登录，并且 Cookie 会随账户状态检查与搜索请求发送给 B 站 API。WBI key 需要从 `/nav` 实时读取和验证；接口、登录状态和风控策略仍由 B 站控制，历史实测不构成可用性保证。

## 边界

- core 只接收适配器显式提供的 `CookieConfig`，不读取 Pi/CLI/dsh 凭据文件；各宿主继续拥有各自的凭据管理方式。
- 只有当前 Pi 扩展暴露此搜索工具；其他适配器若将来暴露 core 搜索 API，需自行决定其认证交互，但必须遵守 core 的显式凭据接口。
- 搜索错误不得透出响应正文或未知业务码；认证失败通过 `AUTH_REQUIRED` 交给宿主提示 `/bilibili-login`。

## 后续

本记录原先只决定 Pi 的搜索认证策略。跨入口统一认证的后续决定见 [ADR-0016](0016-authenticated-video-discovery-across-adapters.md)；本记录保留当时的背景与论证。
