# 设计基线快照（design-baseline）

在接入设计工具（Hallmark / Impeccable / Taste / Open Design）之前，对当前已上线 UI 做的一次性只读快照，用于后续改版的视觉与令牌回归对照。

## 对应版本

| 项 | 值 |
| --- | --- |
| 线上部署 | `dep_6b1cb1418fef9537bf7f57ff` |
| 站点 | https://37oui8aeb5r2kwugzn9.traesite.cn |
| 部署分支 | `ui-redesign` |
| 部署提交 | `c5808b9`（Merge branch 'fix/audit-round1' into ui-redesign） |
| 快照分支 | `design-skills-integration`（自 `ui-redesign` 切出，未改动 `main` / `trae-contest-zero-cost` / 线上分支） |
| 快照方式 | 复制现有线上验收截图，未重新跑浏览器 |

## 目录内容

| 文件 | 说明 |
| --- | --- |
| `*.png`（28 张） | 复制自 `../post-redesign/`，即部署 `dep_6b1cb1418…` 的线上实拍（工作台、总览、资料、解读、阅读器、问答、笔记、导图、搜索筛选、1440/1024 响应式） |
| `tailwind.config.snapshot.ts` | `apps/web/tailwind.config.ts` 原文快照（颜色令牌、字号、圆角、阴影、动效） |
| `globals.snapshot.css` | `apps/web/app/globals.css` 原文快照（`--*-rgb` CSS 变量定义与基础层） |
| `routes.txt` | 页面路由清单快照 |

## 说明

- 截图是线上部署版本的画面，与工作树中未提交的改动（`ask`/`explain`/`sources` 等）不完全一致；本快照只作为「接入工具前的既有状态」留存。
- 本快照不修改任何页面代码，也不作为设计规范的最终版本（本轮不产出 `DESIGN.md`）。
