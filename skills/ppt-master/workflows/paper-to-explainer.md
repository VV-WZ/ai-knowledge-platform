# 工作流：论文 → 解读（PPT + 网页）

## 1. 适用

单篇论文的 20–30 分钟组会汇报；系统/算法/数据集/评测类论文。
不适用于 5 分钟快报（压到 5–8 页）或综述（改用领域地图结构）。

## 2. 输入

- 论文 PDF / 网页链接 / DOI；
- 可选的作者代码、数据集、项目页；
- 汇报场合（组会/答辩/分享）与听众水平。

## 3. 前置检查

- [ ] PDF 能打开、有文本层（否则 OCR，并在页面注明）；
- [ ] 能确认 venue、页数、章节结构；
- [ ] 能拿到主表/主图（没有就标“未提供”，不猜）；
- [ ] 明确“听众是否需要补基础”。

## 4. 步骤

### 步骤 1：论文体检

按 `references/paper-reading-method.md` 的体检表填写；输出 5 句话摘要。

### 步骤 2：四张清单

背景—问题—动机—价值；Related Work 缺口；方法模块卡；实验证据梯。
每张清单都要有出处（章节/表号/页码）。

### 步骤 3：页面 roster

| 段落 | 页数 | 内容 |
| --- | --- | --- |
| 封面 | 1 | 英文名/中文名/venue/作者 |
| 快速概览 | 0–1 | 3 个数字 + 问题/做法/结果 |
| 基础 | 4–6 | 读懂方法必需的前置概念 |
| 章节页 | 4 | 基础/方法/实验/评价 |
| 方法总览 | 1 | 架构图 + 图例 |
| 模块 | 5–9 | 每模块“输入→做法→输出/代价” |
| 实验 | 6 | 设置、主表、消融、定性/真机 |
| 评价 | 1–3 | 作者边界 + 我的问题 |

每页写：kicker、结论式标题、lead、视觉载体、证据来源。

### 步骤 4：写 deck-spec

以 `templates/deck-spec.example.json` 为骨架：

```json
{
  "meta": {
    "title": "MCOP",
    "zh_title": "多无人机协同占用预测",
    "subtitle": "Multi-UAV Collaborative Occupancy Prediction",
    "venue": "ICCV 2025 · PAPER READING",
    "footer": "MCOP · ICCV 2025 多无人机协同占用预测"
  },
  "slides": [
    {"type": "cover"},
    {"type": "kpi", "kicker": "30 秒概览", "title": "...", "kpis": []},
    {"type": "section", "number": "01", "title": "论文提到的基础知识"},
    {"type": "cards", "kicker": "基础 1 / 4", "title": "...", "cards": []}
  ]
}
```

页面类型：`cover / section / kpi / cards / steps / table / figure / formula / evaluation / list`。

### 步骤 5：生成

```bash
# Windows 推荐使用已安装依赖的 venv
C:\Users\20988\.ppt-master\venv\Scripts\python.exe scripts\build_deck.py ^
  --spec templates\deck-spec.example.json ^
  --out out\MCOP.pptx

C:\Users\20988\.ppt-master\venv\Scripts\python.exe scripts\build_explainer.py ^
  --spec templates\deck-spec.example.json ^
  --out out\MCOP.html
```

### 步骤 6：验收

```bash
python scripts/validate_deck.py --spec deck.json --pptx out/MCOP.pptx
```

阻断门见 `references/quality-standards.md`；人工做投影测试与试讲。

### 步骤 7：导出与交付

```powershell
powershell -File scripts/export_slides.ps1 -Pptx out\MCOP.pptx -OutDir out\MCOP -Format both
```

交付：PPTX、PDF/PNG、HTML、deck-spec、事实核查表、已知限制。

## 5. 页面结构模板

```text
封面
30 秒概览（可选）
01 基础（4–6 页）
02 方法（总览 1 + 模块 5–9）
03 实验（6 页）
04 评价（1–3 页）
```

### 5.1 领域变体

| 论文类型 | 基础页补什么 | 方法页重点 | 实验页重点 |
| --- | --- | --- | --- |
| CV 系统 | 任务定义、表示形式（BEV/体素/点） | 模块与特征流 | 主表、压缩/规模消融、定性 |
| 机器人系统 | 运动学、可见性、编队 | 代价函数、规划分层 | 仿真 + 真机、失败案例 |
| 遥感/建图 | 传感器、尺度、坐标系 | 前端/后端、融合对齐 | 数据集、点云精度、语义 |
| 纯算法/理论 | 符号系统、定义 | 定理/引理、复杂度 | 证明、边界案例、对比实验 |
| 数据集论文 | 任务与标注协议 | 采集/标注流程 | 覆盖度、偏差、基线复现 |

领域只改变“基础页内容”和“实验证据类型”，不改变主骨架。

## 6. 质量门

- 标题是结论，不是论文小节名；
- 每页一个认知动作；
- 主表有 3 条观察；
- 图有“看什么”；
- 公式有符号表；
- 评价区分作者边界与我的问题；
- 页码连续。

## 7. 输出

```text
out/
├─ MCOP.pptx
├─ MCOP.pdf
├─ MCOP.html
├─ slides/slide01.png ...
└─ MCOP.deck.json
```

## 8. 限制

- 没有 PDF 文本层时先 OCR，OCR 错误会在页面标注；
- 论文未给的数字不补；
- 论文图分辨率不足时，优先从 PDF 矢量导出，不放大截图；
- 网页问答只是钩子，需宿主网站实现 `window.ExplainerQA.ask`；
- 原生 PPT 动画/切换不在本工作流范围内（可用上游 ppt-master 的能力补充）。
