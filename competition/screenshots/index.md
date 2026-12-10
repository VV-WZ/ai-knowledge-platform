# 线上走查截图索引（2026-12-11，第一轮 14 步）

> 本索引记录第一轮 14 步走查，所用部署为 `dep_6b1ac55d`，结论按当时实际观察保留。
> 第二轮复验（部署 `dep_6b1b078c911779b9bfe50ca1`，2026-12-11 04:29–04:58）的截图与订正见 `live-v2/index.md`：工作区计数已可用、删除资料后不再引用、导入页徽章已不裁切；该轮「打开原始 PDF」实测为 501，属当轮事实。
> 第三轮复验（部署 `dep_6b1b1f55fcb2d78a8062979c`，2026-12-11 06:31–06:33）已修复该下载端点，两个入口均打开真实 PDF，见 `live-v3/index.md`。下文表格与说明里的「501」都按时间标注，不再代表当前状态。

- 站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 部署：`dep_6b1ac55d`（第一轮）
- 浏览器：Chromium（Playwright 1.49，headless），视口 1440×950
- 走查时间：2026-12-11 00:49–01:41（Asia/Shanghai）
- 走查账号：`walk091712@example.com`（一次性测试账号，`example.com` 非真实邮箱）、第二账号 `walk2tail383788@example.com`
- 演示 PDF：[demo-source.pdf](../demo-source.pdf)（4 页、4.3 KB、全合成文本，不含真实个人资料）
- 原始日志：`var/e2e/walkthrough-2026-12-11.log`
- 除 `09-evidence-panel.png` 为视口截图外，其余为整页截图；未做裁剪或美化。

| 文件 | 对应步骤 | 图上可见的关键事实 |
| --- | --- | --- |
| `01-register-filled.png` | 打开 `/register`，填写显示名称、邮箱、密码、确认密码 | 显示名称「公开走查」、邮箱 `walk091712@example.com`、密码为掩码；表单未提交 |
| `02-workspace-overview.png` | 注册成功进入 `/w`，新建工作区「公开走查 2026-12-11」 | 工作区已建立、七个镜头入口；镜头计数显示「—」并标注「统计不可用」（`workspaces/:id/stats` 当时返回 501；第二轮已修复） |
| `03-uploaded-pending.png` | `/import` 选择该工作区，直传 `zhiyan-public-demo.pdf` 并登记 | 状态 `pending_manual`，文件 `zhiyan-public-demo.pdf · 4.3 KB`，证据锚点 0，页面提示「服务端未解析」 |
| `04-parsed-browser.png` | 点击「浏览器提取 PDF 文本（前 10 页）」 | 状态 `parsed_browser`，`4 页 / 1828 字符`，解析器 `browser-pdfjs`，证据锚点 4，`truncated: false` |
| `05-create-deck.png` | 打开「生成 PPT 式解读」面板 | 已预选资料 `zhiyan-public-demo`，面板写明「直接使用解析得到的标题层级、正文、图表、公式与参考文献，不调用模型改写」 |
| `06-reader.png` | 生成解读后进入阅读页 | 目录 4 页、页头「原文 p.1」「结构化解析 · 未调用模型」、阅读进度 25% |
| `07-ask-citation.png` | 在问答页提问「这份资料第 2 页对 scaled dot-product attention 的解释是什么？」 | 顶部「演示数据，未调用真实模型」；引用 1 条，来自 `zhiyan-public-demo`，页码「第 2 页」，摘录包含 `scaled dot-product attention`；检索方式 `keyword_trgm`，耗时 2465 ms，命中 4 个关键词 |
| `08-citation-reader.png` | 点击引用上的「在阅读器查看第 2 页」 | URL 带 `source=…&sourcePage=2&deck=…&page=…`；页头「原文 p.2」，页码 2/4，阅读进度 25% |
| `09-evidence-panel.png` | 在阅读页点击内容块的「原文 p.2」 | 「原文证据」面板显示 `p.2` 与第 2 页真实摘录；页面图像未渲染，显示兜底文案「当前环境无法渲染 PDF 页面图像，可打开原始 PDF 查看第 2 页」，底部有「打开原始 PDF（第 2 页）」。**该按钮结论随时间变化：第二轮（2026-12-11 04:29–04:58，部署 `dep_6b1b078c911779b9bfe50ca1`）实测打开 501 错误页，见 `live-v2/index.md`；第三轮（2026-12-11 06:31–06:33，部署 `dep_6b1b1f55fcb2d78a8062979c`）已修复为真实 PDF（200 / `#page=2` / 阅读器 2/4），见 `live-v3/index.md`** |
| `10-mindmap.png` | `/map` 新建导图「公开走查导图」并打开 | 画布 1 节点、0 关系线，中心节点标题「公开走查导图」；检查器显示「证据与关联：尚未关联 source_span 证据 / 尚未关联解读页」 |
| `11-note-saved.png` | `/notes` 新建笔记本「公开走查笔记本」，新建空白笔记卡并写入标题与正文 | 页面显示「已保存」，正文为「第 2 页用 scaled dot-product attention 说明检索与核对的对应关系。」 |
| `12-note-search.png` | 在笔记本内搜索 `scaled dot-product attention` | 「搜索结果 · 1」，命中条目「页级锚点笔记」，片段包含搜索词 |
| `13-logged-out.png` | `/settings` 点击「退出登录」 | 回到 `/login` 登录页 |
| `14-second-account-404.png` | 注册第二账号后直接访问第一账号的工作区 URL | 页面 HTTP 404，显示「页面不存在或无权访问」「为不暴露资源存在性，跨租户访问统一返回此页面」；接口侧 `GET /workspaces/{id}` 与 `GET /sources/{id}` 同为 404 |

## 说明

- `02` 的计数为「—」不是页面故障：`GET /api/v1/workspaces/{id}/stats` 在该轮部署返回 501，页面按缺口如实展示；第二轮已修复为真实计数。
- `09` 的页面图像未渲染：Next 版路由表没有 `/api/v1/source-spans/:id/image` 的承接实现，图片请求失败后面板使用兜底文案；文字摘录与页码正常。**同一面板的「打开原始 PDF」按钮：第二轮（2026-12-11 04:29–04:58，部署 `dep_6b1b078c911779b9bfe50ca1`）实测返回 501，并非可用跳转；第三轮（2026-12-11 06:31–06:33，部署 `dep_6b1b1f55fcb2d78a8062979c`）已修复，两个入口均打开真实 PDF，见 `live-v3/index.md`。**
- `10` 的导图节点并未关联 `source_span`：本轮只验证了「新建导图 → 中心节点落库」，没有执行节点与原文锚点的关联操作。
- 所有截图均来自本轮真实操作，没有使用本地假数据或旧截图替换。
