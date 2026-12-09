# 12.05 组会 PPT 分析原始观察记录

> 本文件是分析中间材料，供撰写 4 份正式文档使用。数据来自实际文件解析与 PowerPoint 导出截图。
>
> **2026-12-07 补记**：三篇论文 PDF 已用 `pdftotext -layout` 成功提取正文（10/18/20 页），用于章节对照；全局 `ppt-master` 技能实测版本为 **6.10.1**，下载的上游快照为 **6.11.0**，二者文件数相同但版本不同，早期“完全一致”的说法已按实测更正。正式结论见 `12.05组会资料清单.md`。

## 0. 环境与安装事实（2026-12-07）

- Node.js：v22.17.1（D:\nodejs），npm 10.9.2，registry = https://registry.npmmirror.com/
- Python 3.12.4（C:\Users\20988\AppData\Local\Programs\Python\Python312\python.exe，有 pip 24.0）
- 另：Anaconda Python 3.12.7（D:\Anaconda3）；PATH 中 `python` 实际指向 E:\Inkscape\bin\python.exe（无 pip），不能直接用 `python` 安装依赖。
- Trae CN 技能目录：`C:\Users\20988\.trae-cn\skills`（全局，marketplace 管理）；项目级技能目录 `.trae/skills`。
- Trae CN MCP：`%APPDATA%\Trae CN\User\mcp.json`（本次新建；官方路径未在文档中明确，REA 文档称 Trae 的注册加载"尚未验证"）。
- GitHub HTTPS 访问不稳定：`git clone github.com` 多次 Connection reset；`codeload.github.com` ZIP 下载正常；AtomGit 镜像 `https://atomgit.com/hugohe3/ppt-master.git` clone 成功。
- `npx skills@latest` 需要 Node >=22.20.0（当前 22.17.1 仅 EBADENGINE 警告，可运行）。
- `rea-agents@7.0.0` 需要 Node ^22.23.4 || ^24.22.1 || >=26.12.1；当前 22.17.1 被明确拒绝。
  - 解决：下载便携版 Node v26.14.0 到 `C:\Users\20988\.local\node-v26.14.0`（未覆盖系统 Node），专供 REA 使用。
- ppt-master 技能安装：`C:\Users\20988\.trae-cn\skills\ppt-master`，13099 个文件，40,479,508 字节，与安装时使用的本地 checkout（6.10.1）一致；后续下载的上游快照为 6.11.0（13,099 文件、40,085,060 字节），**版本不同，更新未应用**。
  - 安装命令实际用了本地上游 checkout：`npx skills add C:\Users\20988\AppData\Local\Temp\gt2\ppt-master -g -y --agent trae-cn --copy`。
  - 直接 `npx skills add hugohe3/ppt-master` 因 GitHub clone 失败而未成功；CLI 在最后写全局 lock 时 EMFILE（图标文件过多），但技能文件已完整复制，未写入 lock。
- ppt-master 依赖：venv `C:\Users\20988\.ppt-master\venv`（Python 3.12.4），`pip install -r requirements.txt` 成功；已验证 python-pptx 1.0.2、PyMuPDF 2.2、PyYAML、XlsxWriter、skia-pathops(pathops 0.9.2)、uharfbuzz、edge-tts、Flask、Pillow、numpy、requests、bs4、mammoth、markdownify、ebooklib、openpyxl 可导入。
- REA 技能安装：`C:\Users\20988\.trae-cn\skills\reverse-engineer-anything`（SKILL.md + 8 个 references，完整）。
- REA setup：`npx rea-agents@7.0.0 setup --client trae --yes` 成功，写入 `%APPDATA%\Trae\User\mcp.json`，并把技能复制到 `C:\Users\20988\.trae\skills\reverse-engineer-anything`（REA 只认 `~/.trae`，不识别 `~/.trae-cn`）。
- Trae CN 手动注册：`%APPDATA%\Trae CN\User\mcp.json`，server 命令为 node26 + `C:\Users\20988\.local\rea\node_modules\rea-agents\scripts\rea.mjs mcp`。
- REA MCP 实测：stdio initialize + tools/list 成功，返回 274 个工具；catalog：217 CLI、274 MCP tools、6 prompts；skill version 63 对齐。
- REA doctor：Node/host 健康；分析引擎缺失：Hopper 未安装、Ghidra 未配置（GHIDRA_INSTALL_DIR 未设）、IDA 未注册、jadx 未配置（REA_JADX_MCP_JAR 未设）、Kuna 未配置。即：原生二进制/Android 深度分析尚不可用；JS/Electron/网站等工具链可用但未逐一实测。
- 沙箱内 jadx native self-test 曾报 "Private object requires a present protected DACL / 拒绝访问"；关闭沙箱后 doctor 显示 jadx 未配置（未再自测）。该错误属于环境权限限制，需如实记录。
- 会话重启：Trae 需要重启/重载窗口后才会加载新 MCP 与技能；未重启前不能宣称已在 IDE 内接通。

## 1. 资料清单（实际）

目录 `C:\Users\20988\Desktop\12.05组会`：
- 三个最终 PPT（在 `工作\`）：
  - `MCOP_多无人机协同占用预测.pptx` 1,997,616 B，23 页，2026-12-05 08:04
  - `MSRS-SLAM_多无人机实时稠密建图.pptx` 9,927,012 B，28 页，2026-12-05 12:08
  - `Swarm-Tracker_机群可见性协同跟踪.pptx` 7,710,863 B，27 页，2026-12-05 16:06
- 三个论文 PDF（同目录）：Lin_MCOP_...ICCV_2025_paper.pdf 4.06MB；MSRS-SLAM.pdf 9.57MB；Visibility-Aware Cooperative Tracking...pdf 13.10MB。**本轮未解析 PDF 正文**，仅用 PPT 内容与文件存在性。
- 构建脚本：build_deck.py 56,331 B、build_msrs.py 57,121 B、build_vis.py 59,603 B；patch_deck*.py、repage*.py、trimfig*.py。
- 文本中间产物：paper.txt、msrs.txt、vis.txt、toc.txt、toc2.txt、page6.txt、page22.txt、pages_dump.txt、figcap_vis.txt、figs_msrs.txt、main_pdf_dump.txt、style_probe.txt、verify.txt、tail.txt。
- 图片素材：figs/（8 张）、figs_msrs/（10 张，含 _ 前缀大图）、figs_vis/（14 张，含页面截图 page13/15/17/18）。
- 历史备份：MCOP `.bak-before-p22` / `.bak-before-p6p12` / `.bak-before-repage`；MSRS `.bak-before-fix` / `.bak-before-insert` / `.bak-before-tweak`。
- 所有 PPT 均能正常打开并成功导出 1600×900 PNG；无缺字体（仅用微软雅黑，系统内置）；无损坏文件。
- 导出结果：`docs/reference-analysis/_slides/{MCOP,MSRS-SLAM,Swarm-Tracker}/幻灯片N.PNG`，共 78 张。
- 结构化数据：`docs/reference-analysis/_data/{MCOP,MSRS-SLAM,Swarm-Tracker}.json`、`summary.json`、`*_outline.md`。

## 2. 设计令牌（从 build_*.py 直接读取，三份一致）

```python
INK    = #0E2A47   # 标题/深底
INK3   = #274E74
ACC    = #C9762B   # 主强调（橙）
ACC_W  = #FCF3E8   # 橙浅底
ACC_L  = #EFC6A0
TEAL   = #2F7A86   # 次强调（青）
TEAL_W = #EEF5F6
TEAL_L = #B7D4D9
GRAY   = #536373   # 正文
GRAY2  = #7B8A99   # 次级文字
GRAY3  = #6F8293   # 注释
WHITE  = #FFFFFF
BG     = #F4F6F8   # 卡片底
LINE   = #DAE1E7   # 分隔线
OFFW   = #E8EEF3   # 浅冷底
FONT   = "微软雅黑"
TOP    = 1.98      # 正文区起始 y（英寸）
X0, CW = 0.85, 11.63  # 左边距、内容宽（画布 13.333 宽）
```

- 页面：16:9，13.333 × 7.5 in；全部使用空白版式（slide_layouts[6]），无母版继承。
- 文本颜色统计（按字符数）三份高度一致：正文 #536373 占绝对多数；标题 #0E2A47；次级 #6F8293 / #7B8A99；强调 #C9762B；青色 #2F7A86 少量。
- 字号统计：正文 9.0–12.8pt 为主（9.0、10.4、10.6、10.8、11.0、11.2、12.8 最高频）；页面标题 29pt；封面主标题 38–54pt；超大装饰数字 102pt；kicker 10.5pt。
- 字体：三份 100% 微软雅黑，无混排字体。
- 无演讲者备注（notes_present 为空）；无原生图表（charts 全 0）；表格 0–1 个/页；图片 0–1 张/页，多数页面为原生形状拼装图示。
- 页脚：左侧 `DECK · VENUE YEAR 中文副标题`（9pt，GRAY2），右侧两位页码 `01`…（9pt bold，右对齐）。
- 版式 helper：`page(kicker,title,lead)`、`section(num,title,lead)`、`card(...)`、`kpi(...)`、`table(...)`、`picture(...)`、`rect(...)`、`line_h(...)`、`footer(...)`。
- 正文区固定从 y=1.98in 开始；标题在上方约 1.18–1.84in；kicker 10.5pt 加粗；标题 29pt 加粗；标题下有一条细线（LINE）。

## 3. 视觉观察（PowerPoint 实际渲染，代表页）

- 封面 P01：深海军蓝满版底（INK），左侧 0.10–0.12in 宽橙色竖条；左上 kicker `ICCV 2025 · PAPER READING`（橙色 10.5pt）；主标题为英文缩写（白、超大、加粗）；英文全称浅蓝灰；橙色短横线；中文标题白粗体；底部作者/单位/汇报说明为低对比灰蓝；右侧 3–4 个细线圆环（低透明度）作几何装饰。无图片。
- 目录/章节页 P02：深底，左侧大号 `01`（橙色或白色超大数字），右侧章节标题与一句话导语；页脚反白。用于 4 个一级段落（基础/方法/实验/评价）。
- 内容页 P06：白底；顶部橙色小方块 + kicker `基础 4 / 4`；29pt 深蓝标题；标题下一句 12.8–14.5pt 灰色 lead；标题下方细分隔线；主体为 2 列卡片（左"标准注意力"、右"可变注意力"），每卡片浅灰底 + 左侧/顶部色条（青/橙）；公式区单独浅灰面板，公式用 Cambria Math 风格文本；公式下 1 行解释；底部 01–05 五张小卡片横排；最下方两列对比（VIA/CVA），青色竖线标记。信息密度高但分区清晰。
- 模块页 P09：左侧编号步骤列表（橙色圆点 + 加粗步骤名 + 2 行解释），右侧 1 个橙色顶边的"输出"面板，底部留白；步骤间用细竖线连接。典型"左流程、右结果"。
- 流水线页 MSRS P10：左侧 3 张步骤卡（① ② ③，浅灰底），右侧上下两张说明卡（"数据是怎么走的"用橙色箭头式文本链、"成为关键帧所要满足的条件"用项目符号）；底部一行"注意："注释。整页无大图，用卡片表达流程。
- 实验表格页 MCOP P16 / Swarm P20：深蓝表头、白字；行间浅灰/白交替；最佳值用橙色文字（非满格高亮）；表格右侧固定"三条观察"栏，三个橙色小标题 + 2–3 行解释；表格下方一条浅灰说明条（如"对比通信量…"）；页脚小字补充基线说明。表格列宽经过压缩，字号 11–12pt。
- 章节页数字：目录页用 `01` `02` `03` `04` 大号数字；页脚页码与章节号不同步（章节页显示其占总页序号）。
- 整体节奏：封面 → 目录 → 基础（3–5 页，每页 1 个概念）→ 方法章节页 → 总架构 1 页 → 每模块 1–2 页 → 实验章节页 → 实验设置 1 页 → 主结果 1 页 → 消融 3–5 页 → 定性 1 页 → 评价章节页 → 贡献/问题 2–3 页。每个一级段落前必有深色章节页。
- 三份 PPT 的页面骨架、配色、页脚、字号完全一致，说明是同一套可复用模板/生成脚本产出。

## 4. 内容组织观察

- 三份 deck 都先补"零基础"概念，再讲方法，再讲实验，最后给"我的判断"。MCOP：基础 4 页、方法 4 模块、实验 5 页、评价 2 页；MSRS：基础 5+1 页、方法 6 模块、实验 6 页、评价 2 页；Swarm：基础 5 页、方法 3 模块、实验 5 页、评价 2 页。
- 每页标题不是论文小节名，而是"结论式标题"：如"主结果：精度更高，代价低两个数量级""消融一：压缩方式决定成败""它到底「看得更好」在哪""我的判断：好在哪，哪里还虚"。
- 每页都有 kicker 标注角色与进度：`基础 1 / 4`、`模块 1 — SAFE`、`实验 2 / 5`、`评价 1 / 3`。
- lead 句回答"这一页为什么存在/一句话结论"，正文再展开证据。
- 方法页固定"问题 → 做法 → 输出/代价"三段式；实验页固定"设置 → 主表 → 三条观察 → 注意事项/基线说明"。
- 评价页区分"作者承认的边界"与"我提出的问题"（MCOP P22/P23），用编号列表。
- 公式页：公式单独成块，变量逐个解释，配"参考点/偏移量/采样点"这类小卡片；不追求推导，而是解释每个符号的物理含义。
- 图示优先用原生形状（矩形、箭头、连接线、圆点、CUBE 等）拼装，而非截图；只有论文原图（架构图、定性结果）用图片，且多用 trim 脚本裁掉白边。
- 表格用于对比/消融；图用于定性结果/架构；卡片用于概念拆解；编号列表用于步骤；公式块用于原理。几乎不出现纯大段文字页。

## 5. 已知限制/未完成

- 未解析 3 篇 PDF 正文（仅记录存在与大小）；未逐页读取全部 78 张截图的每一张，视觉结论基于 8 张代表页 + 全量结构化数据。
- PPT 无演讲者备注，无法分析口头讲稿；页面切换/动画信息未提取（导出 PNG 不含动画）。
- `MCOP` 最后一页为"评价 2 / 3"，缺"评价 3 / 3"，可能是刻意收敛或未完成，需在资料清单中如实标注。
- 字体仅微软雅黑，未发现缺字体；如换机打开需确认系统有该字体，否则会回退。
- Trae CN 是否真正加载 `%APPDATA%\Trae CN\User\mcp.json` 需重启后验证；REA 官方文档明确 Trae 注册加载"未验证"。
- 原生二进制分析引擎（Ghidra/IDA/Hopper/jadx/Kuna）均未配置，REA 目前只能做其工具链覆盖的部分（JS/网页/运行时等），不能宣称"完整逆向能力已接通"。
