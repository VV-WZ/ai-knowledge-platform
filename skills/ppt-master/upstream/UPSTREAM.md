# 上游 PPT Master 记录

> 本文件记录本项目与上游 `hugohe3/ppt-master` 的关系、实际版本与更新方式。
> 最后核对：2026-12-07（Asia/Shanghai）。

```text
project_overlay_version: 1.0.0
upstream_repo: https://github.com/hugohe3/ppt-master
installed_version: 6.10.1
downloaded_version: 6.11.0
last_checked: 2026-12-07
```

## 1. 事实基线

| 项 | 实际值 |
| --- | --- |
| 上游仓库 | https://github.com/hugohe3/ppt-master |
| 全局技能目录 | `C:\Users\20988\.trae-cn\skills\ppt-master` |
| 全局安装版本 | **6.10.1**（读取其 `SKILL.md` 的 `metadata.version`） |
| 已下载的上游快照 | **6.11.0**（codeload ZIP，解压于临时目录） |
| 文件规模（全局） | 13,099 个文件，40,479,508 字节 |
| 文件规模（快照） | 13,099 个文件，40,085,060 字节 |
| 结论 | 文件数相同但版本不同，**存在可用更新**；未覆盖安装，保持现状 |
| Python 环境 | `C:\Users\20988\.ppt-master\venv`（Python 3.12.4） |
| 依赖验证 | python-pptx 1.0.2、PyMuPDF 2.2、pathops 0.9.2、Pillow、numpy 等可导入 |

> 早期记录曾写“与上游完全一致”，本次按实测版本更正：全局是 6.10.1，快照是 6.11.0。

## 2. 与原技能的关系

- 上游负责：PPTX 路由、SVG/图形、模板、图片、公式、动画、旁白、视频等重型能力。
- 本项目增强层负责：组会论文解读方法、视觉令牌、页面组件、可复现生成脚本、质量门、测试、网页解读。
- **不复制、不修改上游文件**；两套技能的 `name` 都是 `ppt-master`，但目录不同（全局 vs 项目级 `skills/ppt-master`）。调用时用绝对路径，避免混淆。

## 3. 安装/更新命令（人工执行）

```powershell
# 官方方式；需要 Node.js（本项目实测 v22.17.1 可用，但 npx skills 会提示需要 >=22.20）
npx skills add hugohe3/ppt-master -g -y --agent trae-cn --copy

# 如果 GitHub clone 不稳定，可使用 codeload ZIP 后本地安装（本次实际采用）
# 1) 下载 https://codeload.github.com/hugohe3/ppt-master/zip/refs/heads/main
# 2) 解压后执行：
npx skills add <解压目录>\skills\ppt-master -g -y --agent trae-cn --copy
```

注意：
- 不要在项目目录内运行 `npx skills add` 覆盖本项目增强层。
- 安装器写全局 lock 时可能因文件数过多报 `EMFILE`；技能文件若已完整复制，可继续用，但要在进度文档记录“lock 未写入”。
- 更新后重新运行 `scripts/check_upstream.py` 与全部测试。

## 4. 更新后的复核

- [ ] `SKILL.md` 版本号已变化；
- [ ] `scripts/`、`references/`、`templates/` 文件数不少于更新前；
- [ ] `attribution_guard.py` 可运行；
- [ ] 用示例 spec 生成 PPTX 并打开；
- [ ] 用示例 spec 生成 HTML 并检查目录/翻页/图片；
- [ ] 检查是否有破坏性变更（路由文件名、必填字段）。

## 5. 依赖

上游 `requirements.txt` 已安装到独立 venv `C:\Users\20988\.ppt-master\venv`，未污染系统 Python。安装命令：

```powershell
& "C:\Users\20988\AppData\Local\Programs\Python\Python312\python.exe" -m venv "C:\Users\20988\.ppt-master\venv"
& "C:\Users\20988\.ppt-master\venv\Scripts\python.exe" -m pip install -r "C:\Users\20988\.trae-cn\skills\ppt-master\requirements.txt"
```

## 6. 已知限制

- 上游更新可能改变 API/路由；本增强层不自动跟随，需人工回归。
- 全局技能与本项目技能同名，宿主加载顺序可能导致调用到另一个；脚本入口请用绝对路径。
- `npx skills` 的 Node 版本要求（>=22.20）高于系统 Node（22.17.1）；目前仅警告，未阻断。
- 上游重型能力（图像生成、TTS、视频）需要额外 API/模型，本项目尚未配置，不能宣称可用。
