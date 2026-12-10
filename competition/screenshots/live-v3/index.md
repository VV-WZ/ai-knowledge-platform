# 第三轮复验截图索引（live-v3，2026-12-11）

- 站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 本轮部署：`dep_6b1b1f55fcb2d78a8062979c`（上一轮 `dep_6b1b078c911779b9bfe50ca1`）
- 浏览器：Chromium headless（Playwright 1.49），视口 1440×950
- 线上复验时间：2026-12-11 06:31–06:33（Asia/Shanghai）
- 线上复验账号：`docktest-1796939729087@example.com`（一次性 `example.com` 邮箱）
- 工作区 `e288cef3-cb8c-4ce2-b282-5c4987526266`；资料 `13322dea-5267-4360-9c73-f2fa4f247f35`；解读 `13eaa83b-d4fc-4545-b097-7cf73c4ee7a0`；第 2 页 `fee58a2f-56d2-4297-91d7-8aeee2b98351`
- 演示 PDF：[demo-source.pdf](../demo-source.pdf)（4 页、4.3 KB、全合成文本）
- 本目录 12 张：`01`–`06` 为同一构建的本地生产模式截图；`live-01`–`live-06` 为线上截图，未做裁剪或美化。
- 截图中的 Storage 直链为短时效预签名地址（300 秒），复现时请重新点入口，不要复用截图里的地址。

## 本地生产模式（`next start` + 真实 Supabase）

| 文件 | 对应操作 | 图上可见的关键事实 |
| --- | --- | --- |
| `01-reader-page2.png` | 阅读页停在第 2 页 | 页头「原文 p.2」、目录 4 页、正文为第 2 页解析内容 |
| `02-evidence-panel.png` | 点击内容块「原文 p.2」 | 「原文证据」面板显示 `p.2`、第 2 页摘录与 bbox；底部「打开原始 PDF」；页面图像仍为兜底文案 |
| `03-pdf-popup.png` | 点击「打开原始 PDF」后的新标签页 | 浏览器 PDF 阅读器打开真实 PDF（非 JSON 错误），工具栏 **2 / 4**，落在第 2 页 |
| `04-dock-after-collect.png` | 点击内容块「收藏」后 | 右侧 dock 立即显示「正在创建笔记本…」，随后变为已创建的笔记本，未刷新页面 |
| `05-ask-answer.png` | 提问第 2 页 scaled dot-product attention 相关问题 | 引用列表带「第 2 页」，回答标注「演示数据，未调用真实模型」 |
| `06-citation-pdf-popup.png` | 点击问答引用里的「打开原始 PDF」 | 新标签页为真实 PDF，工具栏 **2 / 4** |

## 线上（部署 `dep_6b1b1f55fcb2d78a8062979c`）

| 文件 | 对应操作 | 图上可见的关键事实 |
| --- | --- | --- |
| `live-01-reader-page2.png` | 打开线上阅读页第 2 页 | 页头「原文 p.2」，页码 2/4，正文为第 2 页内容 |
| `live-02-evidence-panel.png` | 点击内容块「原文 p.2」 | 证据面板显示 `p.2` 与第 2 页真实摘录，底部「打开原始 PDF（第 2 页）」 |
| `live-03-evidence-pdf-page2.png` | 点击该按钮后的新标签页 | 真实 PDF：HTTP 200、`application/pdf`、首字节 `%PDF-`、4352 字节，地址保留 `#page=2`，阅读器 **2 / 4** |
| `live-04-dock-after-collect.png` | 关闭证据面板后点击内容块「收藏」 | dock 由「尚未创建笔记本」变为「快速收集笔记本」（8 秒内），未刷新页面；时间线 0s/1s/4s 显示「正在创建笔记本…」 |
| `live-05-ask-answer.png` | 在线上问答页提同一个问题 | 1 条引用、页码「第 2 页」；顶部「演示数据，未调用真实模型」 |
| `live-06-citation-pdf-page2.png` | 点击问答引用「打开原始 PDF」 | 同 `live-03`：真实 PDF、`#page=2`、阅读器 **2 / 4**，正文为「2 Method: Scaled Dot-Product Attention」 |

## 说明

- 本轮只验证「原始 PDF 下载端点已实现」与「收藏后 dock 即时刷新」两处修复，不重复前两轮 14 步走查的全部细节。
- 越权与软删的 404、未登录 401 在本地生产构建上用同源接口验证（owner 302、匿名 401、他人账号 404 `source_not_found`、删除后 404），未单独截图。
- 本轮仍未改变：证据面板页面图像（`/api/v1/source-spans/:id/image` 仍 501，控制台可见一条该请求的 501）。
- 上一轮的 501 证据保留在 `../live-v2/12-download-501.png`，与本轮修复后的证据并列，便于对照。
