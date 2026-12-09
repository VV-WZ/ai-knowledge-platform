# Swarm-Tracker (27 slides, 13.333x7.5 in)

## P01  shapes=11 img=0 tbl=0
  - IEEE T-RO 2026 · PAPER READING
  - Swarm-Tracker
  - Visibility-Aware Cooperative Tracking With Decentralized LiDAR-Based Aerial Swarms
  - 让机群始终「看得见」

## P02  shapes=29 img=0 tbl=0
  - 30 秒概览
  - 这篇论文做了什么
  - 一句话：四架无人机用激光雷达协同跟踪一个会跑的目标，并且保证「始终至少有一架看得见它」——这件事在密林里极难。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P03  shapes=7 img=0 tbl=0
  - 01
  - 论文中的基础知识
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪
  - 02

## P04  shapes=27 img=0 tbl=0
  - 基础 1 / 5
  - 空中跟踪：要求一直看得见目标
  - tracking 的目标有两个，缺一不可：跟得上（距离合适），看得见（视线不被挡、目标在视场内）。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P05  shapes=9 img=0 tbl=1
  - 基础 2 / 5
  - 论文针对问题定义的三条判据
  - 作者在引言里把问题拆成三个词：可见性、协同、可部署。后面所有设计都在服务这三条。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P06  shapes=15 img=0 tbl=0
  - 基础 3 / 5
  - 视场（FOV）：每种雷达「看得见」的范围不一样
  - 本文用的是异构激光雷达：同一套算法要同时兼容「水平 360°、垂直有限」和「锥形」两类视场。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P07  shapes=25 img=0 tbl=0
  - 基础 4 / 5
  - 目标丢失的四种情况
  - 论文把「丢失」定义得很具体，四种情况任发生一种，这架机就算没在跟踪。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P08  shapes=20 img=0 tbl=0
  - 基础 5 / 5
  - 距离场：把「有没有挡住」变成「差多远才不被挡」
  - 这是全文最关键的技术铺垫。从 SDF 到 ESDF 再到 SSDF，本质是「换一种方式描述空间」。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P09  shapes=12 img=1 tbl=1
  - 基础 5+
  - 编队：为什么不能排成一个平面
  - 四架机围着目标，怎么摆才是最优？2D 平面和 3D 立体的差别。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P10  shapes=7 img=0 tbl=0
  - 02
  - 方法：一个度量、五个代价、两阶段规划
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪
  - 09

## P11  shapes=13 img=1 tbl=0
  - 总体架构
  - 一张图看懂系统怎么跑
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪
  - 10

## P12  shapes=20 img=0 tbl=0
  - 模块 1 — 可见性表示
  - SSDF 怎么把「遮挡」变成一张图
  - 以目标为球心，把空间切成 (θ, φ, r) 三层网格，每个格子里存一个数：到可见边界的角度距离。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P13  shapes=24 img=0 tbl=0
  - 模块 1+ — 实时更新
  - 怎么在 8 ms 内把这套场算完
  - 一次完整重建要遍历所有半径层，太慢。论文用「两阶段扫描 + 按层增量」压到 4 ms 以内。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P14  shapes=19 img=0 tbl=0
  - 代价 1 — 环境遮挡
  - J_vis：进入遮挡区就被罚，梯度指回亮处
  - 这是整篇文章最核心的一个代价，形式却简单得只有一行。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P15  shapes=22 img=0 tbl=0
  - 代价 2 — 视场对齐
  - J_fov：让目标始终落在视场里
  - 分垂直、水平两项，正好对应两类雷达：Mid360 只需管垂直，Avia 还要管机头朝向。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P16  shapes=15 img=0 tbl=0
  - 代价 3 — 机群分布
  - J_frm：让四架机自己散成一个四面体
  - 这是全文最「漂亮」的一处借力：把编队问题写成一个两百年前的物理问题。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P17  shapes=23 img=0 tbl=0
  - 代价 4–6 — 安全与协调
  - 剩下的都在保证「别撞、别挡、别飞不动」
  - 这三项在论文里着墨不多，但缺了任何一条，系统在真机上就跑不起来。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P18  shapes=23 img=0 tbl=0
  - 规划框架
  - 前端找路、后端磨轨迹
  - 两级结构：前端负责「大致往哪走」，后端负责「具体怎么飞、机头朝哪、什么时候到」。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P19  shapes=7 img=0 tbl=0
  - 03
  - 实验：仿真对标、消融、真机飞行
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪
  - 18

## P20  shapes=18 img=0 tbl=1
  - 实验 1 / 5
  - 主结果：四个场景，全部接近满分
  - ϑ_avg 是「平均可见机数」（满分 4），γ_vis 是「全员可见的时间占比」。Zhou 不考虑可见性，Ho、Yin 都考虑。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P21  shapes=32 img=0 tbl=0
  - 实验 2 / 5
  - 消融：三个部件，缺哪个都会掉
  - 五个变体在五档树木密度下跑：从稀疏 1/32 棵·m⁻² 到最密 1/9 棵·m⁻²。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P22  shapes=28 img=0 tbl=0
  - 实验 3 / 5
  - 规模扩展：2 架到 10 架
  - 同一套代价函数，不加任何硬编码规则，机数从 2 变到 10 会怎样？
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P23  shapes=19 img=0 tbl=1
  - 实验 4 / 5
  - 机上算力：一次规划 20–25 ms
  - 这套东西不是跑在服务器上，是每架无人机自己算——这才是「可部署」的硬指标。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P24  shapes=19 img=1 tbl=0
  - 实验 5 / 5（真机）
  - 密林里追一架 3 m/s 的无人机
  - 异构四机：1 架上装 Mid360 + 1 架下装 Mid360 + 2 架 Avia；预测时域 1.8 s，全程无碰撞、无遮挡丢失。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P25  shapes=19 img=1 tbl=0
  - 实验 5 / 5（真机）
  - 追人、过门、进出编队
  - 目标从走路 1 m/s 切到跑步 2.5 m/s；四机在任务中经历「加入 → 掉线 → 再掉线」。
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪

## P26  shapes=7 img=0 tbl=0
  - 04
  - 论文的问题
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪
  - 25

## P27  shapes=30 img=0 tbl=0
  - 论文中的六个问题
  - 这些问题不否定结论，主要考虑结果的可扩展性
  - Swarm-Tracker · IEEE T-RO 2026 机群协同跟踪
  - 27
