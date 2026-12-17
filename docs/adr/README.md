# 架构决策记录

ADR（Architecture Decision Record，架构决策记录）保存**作出决策时的背景、选择、理由与接受的代价**，供后续理解和追溯架构演变。决策被取代后，记录仍保留；了解当前系统组成请看 [架构总览](../architecture.md)。

以下按主题提供决策记录的阅读入口。

## 一、从视频到文章

| 决策 | 回答的问题 |
| --- | --- |
| [0001 下载与润色分离](0001-separate-download-and-polish.md) | 为什么先收集字幕，再按需生成全文？为什么用可编辑文件衔接？ |
| [0002 两阶段全文润色](0002-two-stage-full-transcript-polishing.md) | 为什么先提取整体结构，再按章节加工正文，而不是一次自由改写或逐章请求？ |
| [0003 保留原片跳转入口](0003-video-links-from-subtitle-boundaries.md) | 为什么文章仍需回到视频？为什么时间由代码计算？ |
| [0014 外语字幕自动降级与跨语成文](0014-foreign-subtitle-fallback-and-chinese-translation.md) | 没有中文字幕时为何自动降级选外语轨？为何用两阶段跨语直出而非先逐条翻译？ |

## 二、跨入口的共享架构

| 决策 | 回答的问题 |
| --- | --- |
| [0004 宿主无关 core](0004-host-independent-core.md) | 为什么支持多个 Agent 入口，而不是只做一个宿主插件？ |
| [0005 monorepo 与独立发布](0005-monorepo-with-independent-packages.md) | 为什么放在同一仓库，却保留四个包和独立版本？ |
| [0006 独立润色模型](0006-independent-polishing-model.md) | 为什么长文本任务不强制绑定主对话模型？ |

## 三、各入口怎样接入宿主

| 决策 | 回答的问题 |
| --- | --- |
| [0007 Pi 复用宿主能力](0007-pi-host-integration.md) | 为什么复用会话模型、认证与终端，而不另建一套运行环境？ |
| [0008 dsh 把能力留在服务端](0008-dsh-server-owned-capabilities.md) | 为什么 Cookie、文件与模型调用都在服务端，浏览器只做展示？ |
| [0009 CLI 独立运行与协议复用](0009-standalone-cli-with-protocol-adapters.md) | 为什么提供通用命令入口，又复用 pi-ai 而不自写协议解析器？ |
| [0015 Pi 视频搜索要求登录（已取代）](0015-authenticated-pi-video-search.md) | 为什么 Pi 搜索最初要求有效登录态？ |
| [0016 所有入口的视频发现统一要求登录](0016-authenticated-video-discovery-across-adapters.md) | 为什么搜索与收藏夹操作在 Pi、dsh 和 CLI 中都要求登录？ |

## 四、跨入口的安全与可靠性

| 决策 | 回答的问题 |
| --- | --- |
| [0010 凭据与普通配置分离](0010-user-scoped-cookie-storage.md) | 为什么不共享 Cookie、不从项目配置取得登录态？ |
| [0011 公共错误与安全诊断](0011-public-errors-and-safe-diagnostics.md) | 为什么统一失败含义，却不直接透传上游异常？ |
| [0012 已报告用量与未知状态](0012-reported-usage-and-unknown-cost.md) | 为什么失败也累计用量，未知又不能解释为零？ |
| [0013 原子非覆盖产物](0013-atomic-non-overwriting-artifacts.md) | 为什么不覆盖文件，保存前还要复核原始输入？ |

## 写作与维护约定

- 一篇围绕一个决策，写清当时的背景、选择、理由与接受的代价，让读者不打开其他文档也能理解这项取舍。篇幅和小标题按实际需要安排，备选方案只记录有依据的比较。
- 决策正文不引用项目或包 README，也不以“具体规则见当前文档”代替关键背景。可以引用相关 ADR 或补充证据；证据的版本会影响结论时，注明版本或链接具体 commit。
- 日期、版本和代码链接按追溯需要补充，不作为每篇固定必填项；补充信息应有可核实的依据。
- 已采纳记录保留原有决定与论证。关键决定或边界变化时，新建 ADR 说明变化原因并链接旧记录，旧记录更新状态并链接新记录。新编号从现有最大值递增，既有编号保持不变。
- 状态使用 `proposed`（待决定）、`accepted`（已采纳且未被取代）、`deprecated`（已废弃）或 `superseded by ADR-NNNN`（被指定记录取代）。
- 错字、排版和不改变含义的修订可原位编辑；影响原始论证的事实纠错、后续发现或补充分析，以带日期的说明追加，区分当时的判断与后来的认识。
