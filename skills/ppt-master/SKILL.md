---
name: ppt-master
description: >
  本项目自有的 PPT Master 增强技能：把论文、教材、视频、产品、工程图纸、
  知识记录转化为“组会级”解读 PPT 和可交互网页解读页。基于 12.05 组会三份
  论文解读 PPT 的逆向分析，内置内容组织方法、视觉令牌、页面组件、生成脚本、
  质量门和测试；同时保留对上游 hugohe3/ppt-master 的更新能力。
  当用户要求“做组会 PPT / 论文解读 / 交互式解读页面 / 教程页 / 技术分享页”，
  或提到 ppt-master 时使用。
metadata:
  version: "1.0.0"
  project: "AI 多模态知识解读平台"
  upstream: "hugohe3/ppt-master"
  upstream_installed: "6.10.1"
  upstream_checked: "6.11.0"
  license: "MIT (overlay); upstream MIT"
---

# PPT Master（项目增强版）

## 这个技能是什么

两层结构：

1. **上游引擎**：`hugohe3/ppt-master`，安装在 `~/.trae-cn/skills/ppt-master`，负责复杂的 PPTX 生成、模板、图片、动画等能力。**不要修改它。**
2. **本项目增强层**（本目录）：负责“组会论文解读”的内容方法、视觉规范、页面组件、可复现的生成脚本、质量门、测试，以及网站交互式解读页面。

两层可以独立工作：本目录自带 `build_deck.py` / `build_explainer.py`，不依赖上游也能生成 PPTX 与 HTML；需要上游的高级能力时，再按上游 `SKILL.md` 的路由执行。

## 加载顺序

1. 读本文件。
2. 选择一条工作流（见路由表），只读该工作流及其引用的参考文件。
3. 需要上游能力时，读 `~/.trae-cn/skills/ppt-master/SKILL.md`，并遵守它的执行纪律（包括完整性检查）。
4. 生成前先读 `templates/design-tokens.json` 与 `references/quality-standards.md`。

## 路由表

| 用户请求 | 工作流 | 主要参考 |
| --- | --- | --- |
| 论文/组会解读 | [paper-to-explainer](workflows/paper-to-explainer.md) | paper-reading-method、group-meeting-style-guide |
| 教材/课程/知识点 | [textbook-to-explainer](workflows/textbook-to-explainer.md) | paper-reading-method、equation-explanation |
| 视频/讲座/公开课 | [video-to-explainer](workflows/video-to-explainer.md) | group-meeting-style-guide、diagram-design |
| 产品/说明书 | [product-to-explainer](workflows/product-to-explainer.md) | chart-design、diagram-design |
| 工程图纸/设备 | [drawing-to-explainer](workflows/drawing-to-explainer.md) | diagram-design、quality-standards |
| 知识/对话/任务记录 | [knowledge-to-explainer](workflows/knowledge-to-explainer.md) | paper-reading-method、quality-standards |
| 只要网页交互式解读 | paper-to-explainer 的步骤 4–6 + `build_explainer.py` | quality-standards |
| 做视觉/排版评审 | quality-standards + group-meeting-style-guide | 两者 |
| 更新上游 | `upstream/UPSTREAM.md` + `scripts/check_upstream.py` | — |

## 目录

```text
skills/ppt-master/
├─ SKILL.md
├─ references/
│  ├─ paper-reading-method.md
│  ├─ group-meeting-style-guide.md
│  ├─ diagram-design.md
│  ├─ chart-design.md
│  ├─ equation-explanation.md
│  └─ quality-standards.md
├─ workflows/
│  ├─ paper-to-explainer.md
│  ├─ textbook-to-explainer.md
│  ├─ video-to-explainer.md
│  ├─ product-to-explainer.md
│  ├─ drawing-to-explainer.md
│  └─ knowledge-to-explainer.md
├─ templates/
│  ├─ design-tokens.json
│  ├─ deck-spec.schema.json
│  ├─ deck-spec.example.json
│  ├─ explainer.template.html
│  └─ page-roster.md
├─ scripts/
│  ├─ build_deck.py
│  ├─ build_explainer.py
│  ├─ validate_deck.py
│  ├─ export_slides.ps1
│  └─ check_upstream.py
├─ tests/
│  ├─ fixtures/sample-deck.json
│  ├─ test_build_deck.py
│  ├─ test_build_explainer.py
│  ├─ test_validate_deck.py
│  └─ test_upstream.py
└─ upstream/
   └─ UPSTREAM.md
```

## 执行纪律

1. **先内容，后排版**：先写 page roster（kicker/结论式标题/lead/载体/证据），再生成页面。
2. **一页一个认知动作**：比较、流程、读数值、看结构不混页。
3. **事实可回溯**：每个数字带表号/页码/章节；没有就写“未提供”。
4. **不替作者补结论**：未做的实验、未解释的异常、缺失的图，如实记录。
5. **阻断门**：`references/quality-standards.md` 的 BLOCKING 项不通过，不得交付。
6. **网页与 PPT 同源**：同一份 `deck-spec.json` 同时生成 PPTX 与 HTML，不维护两套内容。
7. **上游只读**：不修改 `~/.trae-cn/skills/ppt-master`；更新走 `npx skills add`。
8. **报告真实能力**：没有解析成功的格式、没有接通的问答服务、没有验证的字体，必须标注。

## 生成命令

Windows（推荐使用已装依赖的 venv）：

```powershell
$py = "C:\Users\20988\.ppt-master\venv\Scripts\python.exe"
& $py skills\ppt-master\scripts\build_deck.py --spec skills\ppt-master\templates\deck-spec.example.json --out out\demo.pptx
& $py skills\ppt-master\scripts\build_explainer.py --spec skills\ppt-master\templates\deck-spec.example.json --out out\demo.html
& $py skills\ppt-master\scripts\validate_deck.py --spec skills\ppt-master\templates\deck-spec.example.json --pptx out\demo.pptx
```

通用 Python（已安装 python-pptx / Pillow）：

```bash
python scripts/build_deck.py --spec deck.json --out out/deck.pptx
python scripts/build_explainer.py --spec deck.json --out out/deck.html
python scripts/validate_deck.py --spec deck.json --pptx out/deck.pptx
```

导出 PNG/PDF（Windows + PowerPoint）：

```powershell
powershell -File scripts/export_slides.ps1 -Pptx out\deck.pptx -OutDir out\deck -Format both
```

## 输入格式

`templates/deck-spec.schema.json` 定义了完整字段；最小示例：

```json
{
  "meta": {"title": "MCOP", "zh_title": "多无人机协同占用预测", "footer": "MCOP · ICCV 2025"},
  "slides": [
    {"type": "cover"},
    {"type": "section", "number": "01", "title": "基础"},
    {"type": "cards", "kicker": "基础 1 / 4", "title": "结论式标题", "cards": [{"title": "A", "body": "..."}]}
  ]
}
```

页面类型：`cover / section / kpi / cards / steps / table / figure / formula / evaluation / list`。

## 网页交互式解读

`build_explainer.py` 生成单文件 HTML，内置：
- 目录、上下页、键盘方向键、Home/End、全屏；
- 进度条、页码、深链 `#p3`；
- 图片点击放大；
- 本机批注（localStorage）+ 讲稿抽屉；
- 当前页问答钩子：`window.ExplainerQA.ask({slideIndex, slide, question})`，或监听 `explainer:ask` 事件；
- 移动端单栏布局。

**限制**：HTML 本身不包含 LLM/检索能力，问答需要宿主网站接线；批注只存本机，不等于云端知识库。

## 上游更新

本目录记录上游版本与更新方式，见 [upstream/UPSTREAM.md](upstream/UPSTREAM.md)。检查命令：

```powershell
& $py skills\ppt-master\scripts\check_upstream.py --check-remote
```

更新只通过官方 `npx skills add`，不覆盖本项目增强层；更新后重新跑测试与示例。

## 测试

```powershell
& $py -m unittest discover -s skills\ppt-master\tests -v
```

测试覆盖：PPTX 页数/字体/页码、HTML 生成与 JSON 注入、校验器错误检测、上游版本记录。

## 已知限制

- 原生 PPT 动画/切换/旁白视频不在本增强层内，需上游能力；
- 视频转写、CAD 解析、网页搜图等能力依赖外部工具，未接通时不得宣称已完成；
- **自动联网搜图/文献检索未接入**；需要宿主提供搜索工具，并在页面标注来源；
- **事实自动核查未实现**；`validate_deck.py` 只检查结构、密度、字段与字体，不判断内容真伪；
- 领域变体是规则表，不是自动分类器；需要人工选择工作流；
- 微软雅黑跨平台会回退，交付前需在目标机器复核；
- 上游版本可能变化；`check_upstream.py` 只报告，不自动升级。
