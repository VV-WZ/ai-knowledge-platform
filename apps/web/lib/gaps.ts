import type { LensSlug } from "@/lib/nav";

export type GapSpec = {
  title: string;
  description: string;
  endpoints: string[];
  fields?: string[];
  note?: string;
};

export const LENS_GAPS: Record<Exclude<LensSlug, "overview" | "sim" | "explain">, GapSpec> = {
  sources: {
    title: "资料列表接口尚未提供",
    description:
      "后端已有 sources / source_versions / parse_artifacts 数据模型，但当前 OpenAPI 没有暴露工作区资料列表、上传与解析产物查询端点，因此本页不展示任何示例资料。",
    endpoints: [
      "GET /api/v1/workspaces/{workspace_id}/sources",
      "POST /api/v1/sources",
      "GET /api/v1/source-versions/{version_id}/artifact",
      "GET /api/v1/jobs/{job_id}",
    ],
    fields: ["解析进度需要 jobs.stage + jobs.progress 的真实事件流"],
  },
  map: {
    title: "导图读取接口尚未提供",
    description:
      "导图节点、边、版本与提案已有数据模型，但当前 OpenAPI 未暴露导图列表或图数据端点；本页不做静态示意图。",
    endpoints: [
      "GET /api/v1/workspaces/{workspace_id}/mindmaps",
      "GET /api/v1/mindmaps/{mindmap_id}/graph",
      "POST /api/v1/mindmaps/{mindmap_id}/edges",
    ],
  },
  ask: {
    title: "问答线程列表接口尚未提供",
    description:
      "问答线程、消息与引用已有数据模型，但当前 OpenAPI 仅规划了流式消息端点，缺少线程列表与消息历史端点。",
    endpoints: [
      "GET /api/v1/workspaces/{workspace_id}/qa/threads",
      "GET /api/v1/qa/threads/{thread_id}/messages",
      "POST /api/v1/qa/threads/{thread_id}/messages (SSE)",
    ],
  },
  research: {
    title: "研究问题账本接口尚未提供",
    description:
      "research_issues / research_evidence / research_update_candidates 已建模，但当前 OpenAPI 没有暴露问题列表、证据矩阵与更新候选端点。",
    endpoints: [
      "GET /api/v1/workspaces/{workspace_id}/research/issues",
      "POST /api/v1/research/issues",
      "GET /api/v1/research/issues/{issue_id}/evidence",
      "GET /api/v1/research/issues/{issue_id}/updates",
    ],
  },
  notes: {
    title: "笔记本接口尚未提供",
    description:
      "notebooks / notebook_pages / note_blocks 已建模，但当前 OpenAPI 没有暴露笔记本列表、块编辑、搜索与导出端点。",
    endpoints: [
      "GET /api/v1/workspaces/{workspace_id}/notebooks",
      "POST /api/v1/notebooks/{notebook_id}/collect",
      "GET /api/v1/notebooks/{notebook_id}/search?q=",
      "POST /api/v1/notebooks/{notebook_id}/export",
    ],
  },
};

export const GLOBAL_GAPS = {
  kb: {
    title: "个人知识库接口尚未提供",
    description:
      "知识库状态依赖 embedding_chunks 与 sources.index_status，但当前 OpenAPI 没有暴露知识库状态、重建索引与检索评估端点。",
    endpoints: [
      "GET /api/v1/workspaces/{workspace_id}/knowledge/status",
      "POST /api/v1/sources/{source_id}/index",
      "GET /api/v1/workspaces/{workspace_id}/knowledge/eval",
    ],
  },
  notebooks: {
    title: "跨工作区笔记聚合尚未提供",
    description:
      "工作区内的笔记本尚未有列表端点，个人笔记本的跨工作区聚合端点也尚未提供。",
    endpoints: [
      "GET /api/v1/workspaces/{workspace_id}/notebooks",
      "GET /api/v1/notebooks",
      "GET /api/v1/notebooks/{notebook_id}/backlinks",
    ],
  },
  memory: {
    title: "长期记忆接口尚未提供",
    description:
      "memory_events / memory_facts / memory_profiles 已建模，但当前 OpenAPI 没有暴露三层记忆的读取、锁定与整理预览端点。",
    endpoints: [
      "GET /api/v1/memory/events",
      "GET /api/v1/memory/facts",
      "GET /api/v1/memory/profile",
      "POST /api/v1/memory/consolidate/preview",
    ],
  },
  learnMath: {
    title: "学习中心仍在 P2 范围",
    description:
      "数学分步推导与公式联系图需要 learning_items 等表，当前数据模型明确标注为 P2，本轮不提供接口，也不做演示数据。",
    endpoints: [
      "GET /api/v1/learn/math/items",
      "GET /api/v1/learn/math/derivations/{item_id}",
    ],
  },
  learnLang: {
    title: "外语学习闭环仍在 P2 范围",
    description:
      "单词、语法、阅读、翻译、听力、口语与间隔复习尚在 P2 规划中，本页不伪造学习进度。",
    endpoints: ["GET /api/v1/learn/lang/decks", "POST /api/v1/learn/lang/reviews"],
  },
};
