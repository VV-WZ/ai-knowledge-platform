export type MemoryCategory =
  | "preference"
  | "goal"
  | "workspace_knowledge"
  | "learning_history"
  | "common_error"
  | "resolved_issue"
  | "unresolved_issue"
  | "saved_highlight"
  | "ai_knowledge"
  | "note";

export interface MemorySource {
  kind: string;
  label: string;
  href: string | null;
  workspace_id: string | null;
  workspace_name: string | null;
  ref_id: string | null;
}

export interface MemoryFact {
  id: string;
  user_id: string;
  workspace_id: string | null;
  workspace_name: string | null;
  scope: "account" | "workspace";
  category: MemoryCategory;
  content: string;
  confidence: number | null;
  locked: boolean;
  origin: "user" | "auto";
  status: string;
  evidence_refs: Record<string, unknown>[];
  sources: MemorySource[];
  last_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MemoryFactList {
  items: MemoryFact[];
  total: number;
  counts: Record<string, number>;
}

export interface MemoryEvent {
  id: string;
  workspace_id: string | null;
  workspace_name: string | null;
  surface: string;
  event_type: string;
  payload: Record<string, unknown>;
  occurred_at: string;
  created_at: string;
  layer: "l1";
  short_term: boolean;
}

export interface MemoryEventList {
  items: MemoryEvent[];
  total: number;
}

export interface MemoryProfile {
  id: string;
  user_id: string;
  content: Record<string, unknown>;
  version: number;
  preferences: string[];
  goals: string[];
  summary: string | null;
  evidence_refs: Record<string, unknown>[];
  updated_at: string;
}

export interface MemoryOverview {
  facts: number;
  locked_facts: number;
  auto_facts: number;
  events: number;
  by_category: Record<string, number>;
  by_scope: Record<string, number>;
  by_workspace: Record<string, number>;
  llm_configured: boolean;
  embedding_configured: boolean;
}

export interface MemorySession {
  items: MemoryEvent[];
  since: string | null;
  note: string;
}

export interface MemoryConsolidationOp {
  op: "merge" | "expire" | "review_required";
  fact_ids: string[];
  result: string | null;
  reason: string;
  similarity: number | null;
  locked_ids: string[];
  facts: MemoryFact[];
  auto_applicable: boolean;
}

export interface MemoryConsolidationPreview {
  preview_id: string;
  operations: MemoryConsolidationOp[];
  requires_confirmation: boolean;
  scope: string | null;
  workspace_id: string | null;
  locked_candidates: number;
}

export interface MemoryConsolidationResult {
  op: string;
  fact_ids: string[];
  merged_fact_id: string | null;
  merged_is_source: boolean;
  status: string;
  message: string;
}

export interface MemoryConsolidationApply {
  preview_id: string;
  applied: number;
  skipped: number;
  results: MemoryConsolidationResult[];
  facts: MemoryFact[];
}

export interface MemoryIngestResult {
  workspace_id: string;
  created: number;
  skipped: number;
  facts: MemoryFact[];
  warnings: string[];
}

export interface MemoryExport {
  filename: string;
  content: string;
  fact_count: number;
  event_count: number;
}

export interface WorkspaceOption {
  id: string;
  name: string;
}

export interface KnowledgeStatus {
  workspace_id: string | null;
  sources: number;
  sources_ready: number;
  pages: number;
  notes: number;
  memory_facts: number;
  duplicate_groups: number;
  embedding_configured: boolean;
  index_status: Record<string, number>;
}

export interface KnowledgeItem {
  id: string;
  kind: "source" | "page" | "note" | "memory";
  ref_id: string;
  workspace_id: string;
  workspace_name: string;
  title: string;
  snippet: string;
  href: string;
  tags: string[];
  updated_at: string;
  source_id: string | null;
  page_id: string | null;
}

export interface KnowledgeDuplicateItem {
  id: string;
  kind: string;
  title: string;
  snippet: string;
}

export interface KnowledgeDuplicateGroup {
  key: string;
  title: string;
  similarity: number;
  suggestion: string;
  items: KnowledgeDuplicateItem[];
}

export interface KnowledgeLink {
  from_id: string;
  to_id: string;
  relation: string;
  reason: string;
}

export interface KnowledgeSearch {
  query: string;
  workspace_id: string | null;
  items: KnowledgeItem[];
  total: number;
  duplicate_groups: KnowledgeDuplicateGroup[];
  status: KnowledgeStatus;
}

export interface KnowledgeGraph {
  items: KnowledgeItem[];
  links: KnowledgeLink[];
  status: KnowledgeStatus;
}

export interface KnowledgeSummary {
  summary: string;
  model: string;
  item_count: number;
}
