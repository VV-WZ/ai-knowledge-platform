# 第二轮线上复验截图索引（live-v2，2026-12-11）

> **后续已修复：** 本文件记录的 `12-download-501.png`（「打开原始 PDF」返回 501）在第三轮部署 `dep_6b1b1f55fcb2d78a8062979c` 中已修复，2026-12-11 06:31–06:33 线上实测为真实 PDF；修复后证据见 `../live-v3/index.md`。本文件其余内容保持第二轮实测原样，作为历史证据。

- 站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 本轮部署：`dep_6b1b078c911779b9bfe50ca1`（上一轮为 `dep_6b1ac55d`）
- 浏览器：Edge（Chromium）headless，Playwright 1.49，主视口 1440×950
- 复验时间：2026-12-11 04:29–04:58（Asia/Shanghai）
- 复验账号：`livev2-1796934585174@example.com`（一次性 `example.com` 邮箱）
- 演示 PDF：[demo-source.pdf](../demo-source.pdf)（4 页、4.3 KB、全合成文本）
- 原始记录：`var/e2e/live-v2-2026-12-11.json`、`var/e2e/live-v2-stability-2026-12-11.json`
- 上一轮 14 步截图仍保留在 `competition/screenshots/` 根目录，未覆盖；本目录只放本轮截图。
- 除 `11-evidence-panel.png`、`12-download-501.png`、`18-first-screen.png` 为视口截图外，其余为整页截图，未做裁剪或美化。

| 文件 | 对应操作 | 图上可见的关键事实 |
| --- | --- | --- |
| `01-registered-empty-workspace.png` | 新账号注册成功后进入 `/w` | 已自动登录（右上角「线上复验二号」），显示「从第一份资料开始」与创建工作区表单；七个镜头入口可见 |
| `02-upload-pending.png` | `/import` 选择该工作区，直传 `demo-source.pdf` 到私有 Storage 并登记 | 状态 `pending_manual`，`demo-source.pdf · 4.3 KB`；提示服务端未解析 |
| `03-import-parsed-1440.png` | 点击「浏览器提取 PDF 文本（前 10 页）」，1440 宽 | 状态 `parsed_browser · 4 页 / 1828 字符`，解析器 `browser-pdfjs`，证据锚点 4；`pages_extracted / characters / page_total / truncated / extractor` 徽章完整显示 |
| `04-import-parsed-1280.png` | 同一页面切到 1280×900 | 同上；`documentElement.scrollWidth = 1280 = innerWidth`，无横向溢出，徽章无裁切 |
| `05-import-parsed-390.png` | 同一页面切到 390×844 | 徽章换行完整显示，无裁切；`scrollWidth = 390 = innerWidth`，无横向溢出 |
| `06-deck-create-panel.png` | 打开解读页的生成面板 | 预选 `zhiyan-public-demo`，写明「直接使用解析得到的标题层级、正文、图表、公式与参考文献，不调用模型改写」 |
| `07-reader-page1.png` | 点击「生成解读」后进入阅读页 | 页头「原文 p.1」、`结构化解析 · 未调用模型`、目录 4 页、阅读进度 25% |
| `08-reader-page2.png` | 阅读页翻到第 2 页 | 页头「原文 p.2」，页码 2/4 |
| `09-ask-citation.png` | 提问「这份资料第 2 页对 scaled dot-product attention 的解释是什么？关键结论是什么？」 | 1 条引用，来源 `zhiyan-public-demo`，页码「第 2 页」，摘录含 `scaled dot-product attention`；检索方式 `keyword_trgm`，耗时 2036 ms，命中 4 个关键词；顶部「演示数据，未调用真实模型」 |
| `10-citation-jump.png` | 点击引用里的「在阅读器查看第 2 页」 | URL 带 `source=…&sourcePage=2&deck=…&page=…`；页头「原文 p.2」，页码 2/4 |
| `11-evidence-panel.png` | 在阅读页点击内容块「原文 p.2」 | 「原文证据」面板显示 `p.2` 与第 2 页真实摘录、bbox/置信度；页面图像未渲染显示兜底文案；底部有「打开原始 PDF（第 2 页）」按钮 |
| `12-download-501.png` | 点击「打开原始 PDF（第 2 页）」后新标签页 | 新标签页地址为 `/api/backend/api/v1/sources/{id}/download#page=2`，页面内容是 `{"error":{"code":"capability_unavailable","message":"该模块比赛版尚未迁移",…}}`，即 **HTTP 501**，没有打开 PDF |
| `13-note-collected.png` | 点击内容块右上角「收藏」收进笔记本 | 阅读页仍显示「尚未创建笔记本」（dock 未即时刷新），但随后 `stats` 与笔记页确认已自动创建笔记本并写入 1 条来源为解读页内容块的记录 |
| `14-overview-counts-before-delete.png` | 删除资料前打开工作区总览 | 右上角「统计已加载」；资料 1、解读集 1、解读页 4、导图节点 0、问答线程 0、研究问题 0、笔记本 1，均为真实数字，无「—」 |
| `15-ask-after-delete.png` | 删除资料后用同一问题再问 | 「0 份资料可选」；引用区显示「没有检索到引用」，命中 0 条，未再返回被删除资料的引用 |
| `16-note-deleted-badge.png` | 删除后打开历史笔记 | 来源芯片显示「来源已删除：原资料已删除」，卡片正文正常，页面不白屏 |
| `17-overview-counts-after-delete.png` | 删除后刷新总览 | 资料 0（真实下降）；解读集 1、解读页 4、笔记本 1 保留（删除资料不级联删解读页，页面如实展示） |
| `18-first-screen.png` | 稳定性观察期间登录后打开 `/w` 首屏 | 服务端渲染完成，页面非空；同一轮 5 次加载 DOM 完成 8.0–8.5 秒，`readyz` 15 次全部 200（292–676 ms），未出现 30 秒假死 |

## 说明

- 本轮只验证「修复后在线上生效」，不重复上一轮 14 步的全部细节。
- 证据面板页面图像仍未实现（`/api/v1/source-spans/:id/image` 未在 Next 版承接），与本轮修复无关。
- 页面没有删除资料的 UI 入口；本轮删除通过同源接口 `DELETE /api/backend/api/v1/sources/{id}` 完成，返回 204。
- `12-download-501.png` 是本轮最重要的订正证据：上一轮记录里「打开原始 PDF 可用」的表述不成立。
