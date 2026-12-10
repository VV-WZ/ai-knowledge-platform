-- ============================================================================
-- 0001_initial: core schema, indexes, RLS, contract-alignment items
-- Runs as database owner. Application connects as app_rw (no BYPASSRLS).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;

-- ---------------------------------------------------------------------------
-- application role
-- ---------------------------------------------------------------------------
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    EXECUTE format('CREATE ROLE app_rw LOGIN PASSWORD %L', '__APP_DB_PASSWORD__');
  ELSE
    -- Rotate explicitly so an existing role always matches APP_DATABASE_URL.
    EXECUTE format('ALTER ROLE app_rw WITH LOGIN PASSWORD %L', '__APP_DB_PASSWORD__');
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE EXCEPTION
    'app_rw cannot be created or altered by this role; create it once in the Supabase SQL Editor and grant CREATEROLE before running migrations';
END
$role$;

-- ---------------------------------------------------------------------------
-- identity
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  password_hash text,
  display_name text NOT NULL,
  locale text NOT NULL DEFAULT 'zh-CN',
  timezone text NOT NULL DEFAULT 'Asia/Shanghai',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  is_admin boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX ix_users_status ON users (status);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  user_agent text,
  ip inet,
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_sessions_user_expires ON sessions (user_id, expires_at);

CREATE TABLE api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_api_tokens_user ON api_tokens (user_id);

-- ---------------------------------------------------------------------------
-- workspaces
-- ---------------------------------------------------------------------------
CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name text NOT NULL,
  template text NOT NULL DEFAULT 'free'
    CHECK (template IN ('paper', 'textbook', 'product', 'device', 'free', 'custom')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  cover_file_id uuid,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX ix_workspaces_owner_status ON workspaces (owner_id, status);
CREATE INDEX ix_workspaces_last_activity ON workspaces (last_activity_at DESC);

CREATE TABLE workspace_members (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'editor', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX ix_workspace_members_user ON workspace_members (user_id, workspace_id);

-- ---------------------------------------------------------------------------
-- files and sources
-- ---------------------------------------------------------------------------
CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  purpose text NOT NULL DEFAULT 'source'
    CHECK (purpose IN ('source', 'asset', 'export', 'artifact', 'avatar', 'attachment')),
  bucket text NOT NULL DEFAULT 'kb',
  storage_key text NOT NULL,
  dedupe_of_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  original_name text NOT NULL,
  mime text,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  sha256 text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'ready', 'failed', 'deleted')),
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX ix_files_storage_key ON files (storage_key);
CREATE INDEX ix_files_workspace_sha ON files (workspace_id, sha256);
CREATE INDEX ix_files_status ON files (status);

CREATE TABLE sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  type text NOT NULL
    CHECK (type IN ('file', 'paper_url', 'web', 'video', 'audio', 'text', 'ai_conversation', 'cad')),
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'uploading', 'parsing', 'ready', 'partial', 'failed', 'unsupported')),
  current_version_id uuid,
  file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  origin_url text,
  license text,
  language text,
  index_status text NOT NULL DEFAULT 'none'
    CHECK (index_status IN ('none', 'pending', 'indexing', 'ready', 'failed')),
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX ix_sources_workspace_status ON sources (workspace_id, status, created_at DESC);
CREATE INDEX ix_sources_workspace_type ON sources (workspace_id, type);

CREATE TABLE source_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  version_no integer NOT NULL,
  file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  sha256 text,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  parse_status text NOT NULL DEFAULT 'pending'
    CHECK (parse_status IN ('pending', 'parsing', 'ready', 'partial', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, version_no)
);

CREATE TABLE parse_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  source_version_id uuid NOT NULL REFERENCES source_versions(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  parser text NOT NULL,
  parser_version text NOT NULL,
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'ready', 'partial', 'failed')),
  page_count integer,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_version_id, parser, parser_version)
);

CREATE TABLE source_spans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  source_version_id uuid NOT NULL REFERENCES source_versions(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL
    CHECK (kind IN ('text', 'figure', 'table', 'equation', 'timestamp', 'bbox', 'page')),
  locator jsonb NOT NULL DEFAULT '{}'::jsonb,
  quote text,
  hash text,
  confidence numeric(5, 4),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_source_spans_version ON source_spans (source_version_id);
CREATE INDEX ix_source_spans_workspace_kind ON source_spans (workspace_id, kind);

-- ---------------------------------------------------------------------------
-- decks and pages
-- ---------------------------------------------------------------------------
CREATE TABLE decks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE SET NULL,
  title text NOT NULL,
  template text NOT NULL DEFAULT 'paper'
    CHECK (template IN ('paper', 'textbook', 'video', 'product', 'device', 'drawing', 'ai_task', 'custom')),
  status text NOT NULL DEFAULT 'generating'
    CHECK (status IN ('generating', 'ready', 'partial', 'failed')),
  version integer NOT NULL DEFAULT 1,
  cover_page_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE deck_sources (
  deck_id uuid NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deck_id, source_id)
);

CREATE TABLE pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deck_id uuid NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  order_index integer NOT NULL DEFAULT 0,
  page_type text NOT NULL DEFAULT 'concept'
    CHECK (page_type IN ('cover', 'problem', 'concept', 'equation', 'structure', 'process',
                         'experiment', 'comparison', 'application', 'limitation', 'summary', 'custom')),
  title text NOT NULL,
  summary text,
  speaker_notes text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ready', 'needs_review')),
  evidence_count integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_pages_deck_order UNIQUE (deck_id, order_index) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX ix_pages_workspace_deck_order ON pages (workspace_id, deck_id, order_index);
-- contract item #2: page favorite lives in pages.meta (documented P0 suggestion)
CREATE INDEX ix_pages_favorite ON pages ((meta ->> 'favorite')) WHERE (meta ->> 'favorite') = 'true';

CREATE TABLE page_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type text NOT NULL
    CHECK (type IN ('text', 'heading', 'equation', 'image', 'chart', 'table',
                    'diagram', 'video', 'quote', 'callout')),
  order_index integer NOT NULL DEFAULT 0,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  layout jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_span_id uuid REFERENCES source_spans(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_page_blocks_page_order ON page_blocks (page_id, order_index);
CREATE INDEX ix_page_blocks_span ON page_blocks (source_span_id);

CREATE TABLE page_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  revision_no integer NOT NULL,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (page_id, revision_no)
);

-- ---------------------------------------------------------------------------
-- QA
-- ---------------------------------------------------------------------------
CREATE TABLE qa_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text,
  scope_type text NOT NULL DEFAULT 'workspace'
    CHECK (scope_type IN ('page', 'source', 'workspace', 'kb')),
  scope_id uuid,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX ix_qa_threads_ws_user_last ON qa_threads (workspace_id, user_id, last_message_at DESC);

CREATE TABLE qa_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES qa_threads(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
  content text,
  content_json jsonb,
  status text NOT NULL DEFAULT 'completed'
    CHECK (status IN ('pending', 'streaming', 'completed', 'failed', 'canceled')),
  model text,
  prompt_tokens integer,
  completion_tokens integer,
  latency_ms integer,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_qa_messages_thread_created ON qa_messages (thread_id, created_at);

CREATE TABLE citations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES qa_messages(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_span_id uuid REFERENCES source_spans(id) ON DELETE SET NULL,
  title text,
  url text,
  quote text,
  confidence numeric(5, 4),
  rank integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_citations_message_rank ON citations (message_id, rank);

-- ---------------------------------------------------------------------------
-- mindmaps
-- ---------------------------------------------------------------------------
CREATE TABLE mindmaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE SET NULL,
  deck_id uuid REFERENCES decks(id) ON DELETE SET NULL,
  title text NOT NULL,
  layout text NOT NULL DEFAULT 'structured' CHECK (layout IN ('structured', 'free')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE mindmap_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  map_id uuid NOT NULL REFERENCES mindmaps(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES mindmap_nodes(id) ON DELETE CASCADE,
  node_type text NOT NULL DEFAULT 'topic'
    CHECK (node_type IN ('center', 'topic', 'subtopic', 'free', 'summary', 'concept',
                         'proposition', 'equation', 'process', 'chart', 'source',
                         'issue', 'finding', 'simulation')),
  title text NOT NULL,
  content text,
  page_id uuid REFERENCES pages(id) ON DELETE SET NULL,
  source_span_id uuid REFERENCES source_spans(id) ON DELETE SET NULL,
  x double precision,
  y double precision,
  style jsonb NOT NULL DEFAULT '{}'::jsonb,
  collapsed boolean NOT NULL DEFAULT false,
  order_index integer NOT NULL DEFAULT 0,
  mastery text NOT NULL DEFAULT 'unread'
    CHECK (mastery IN ('unread', 'fuzzy', 'understood', 'teachable')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_mindmap_nodes_map_parent_order ON mindmap_nodes (map_id, parent_id, order_index);
CREATE INDEX ix_mindmap_nodes_page ON mindmap_nodes (page_id);
CREATE INDEX ix_mindmap_nodes_span ON mindmap_nodes (source_span_id);

CREATE TABLE mindmap_edges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  map_id uuid NOT NULL REFERENCES mindmaps(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  from_node_id uuid NOT NULL REFERENCES mindmap_nodes(id) ON DELETE CASCADE,
  to_node_id uuid NOT NULL REFERENCES mindmap_nodes(id) ON DELETE CASCADE,
  relation_type text NOT NULL
    CHECK (relation_type IN ('contains', 'prerequisite', 'causes', 'contrasts', 'applies_to',
                             'evidence_for', 'contradicts', 'related_to', 'custom')),
  label text,
  style jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_mindmap_edges UNIQUE (map_id, from_node_id, to_node_id, relation_type),
  CONSTRAINT ck_mindmap_edges_no_self CHECK (from_node_id <> to_node_id)
);

CREATE TABLE mindmap_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  map_id uuid NOT NULL REFERENCES mindmaps(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  revision_no integer NOT NULL,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (map_id, revision_no)
);

CREATE TABLE change_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('mindmap', 'notebook', 'page', 'memory')),
  target_id uuid NOT NULL,
  diff jsonb NOT NULL DEFAULT '{}'::jsonb,
  rationale text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'expired')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_change_proposals_ws_status ON change_proposals (workspace_id, status, created_at DESC);

-- ---------------------------------------------------------------------------
-- research
-- ---------------------------------------------------------------------------
CREATE TABLE research_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE SET NULL,
  page_id uuid REFERENCES pages(id) ON DELETE SET NULL,
  question text NOT NULL,
  status text NOT NULL DEFAULT 'none'
    CHECK (status IN ('solved', 'partial', 'related', 'none', 'insufficient', 'outdated')),
  conclusion text,
  confidence numeric(5, 4),
  report jsonb,
  search_keywords text[] NOT NULL DEFAULT '{}',
  last_checked_at timestamptz,
  next_check_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX ix_research_issues_ws_status ON research_issues (workspace_id, status, last_checked_at);
CREATE INDEX ix_research_issues_next_check ON research_issues (next_check_at);

CREATE TABLE research_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid NOT NULL REFERENCES research_issues(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_type text NOT NULL
    CHECK (source_type IN ('paper', 'patent', 'product', 'repo', 'doc', 'news', 'other')),
  title text NOT NULL,
  url text,
  doi text,
  authors text[],
  published_at date,
  method text,
  stance text NOT NULL
    CHECK (stance IN ('supports', 'partially_supports', 'irrelevant', 'contradicts')),
  confidence numeric(5, 4),
  notes text,
  source_span_id uuid REFERENCES source_spans(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_research_evidence_issue_stance ON research_evidence (issue_id, stance);

CREATE TABLE research_search_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid NOT NULL REFERENCES research_issues(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  query text NOT NULL,
  channels jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  result_count integer,
  job_id uuid,
  started_at timestamptz,
  finished_at timestamptz,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE research_update_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid NOT NULL REFERENCES research_issues(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  search_run_id uuid NOT NULL REFERENCES research_search_runs(id) ON DELETE CASCADE,
  proposed_status text NOT NULL,
  summary text,
  evidence_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issue_id, search_run_id)
);

-- ---------------------------------------------------------------------------
-- simulation
-- ---------------------------------------------------------------------------
-- contract item #6: explicit engine capability table
CREATE TABLE simulation_engine_capabilities (
  engine text PRIMARY KEY,
  display_name text NOT NULL,
  available boolean NOT NULL DEFAULT false,
  requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  network_allowed boolean NOT NULL DEFAULT false,
  filesystem_access text NOT NULL DEFAULT 'none',
  notes text
);

CREATE TABLE simulation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE SET NULL,
  title text NOT NULL,
  engine text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  exit_code integer,
  error jsonb,
  job_id uuid,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE run_metrics (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  step bigint NOT NULL,
  name text NOT NULL,
  value double precision NOT NULL,
  unit text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_run_metrics_run_name_step ON run_metrics (run_id, name, step);

CREATE TABLE run_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('log', 'metrics', 'report', 'model', 'figure', 'other')),
  file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE run_logs (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  level text NOT NULL CHECK (level IN ('debug', 'info', 'warn', 'error')),
  message text NOT NULL,
  ts timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, seq)
);

-- ---------------------------------------------------------------------------
-- notebooks
-- ---------------------------------------------------------------------------
CREATE TABLE notebooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE notebook_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notebook_id uuid NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES notebook_pages(id) ON DELETE CASCADE,
  title text NOT NULL,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE note_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notebook_page_id uuid NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  block_type text NOT NULL
    CHECK (block_type IN ('note', 'equation', 'qa', 'conclusion', 'chart', 'simulation',
                          'citation', 'node', 'image', 'divider')),
  order_index integer NOT NULL DEFAULT 0,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  recipe text,
  ref_type text,
  ref_id uuid,
  source_span_id uuid REFERENCES source_spans(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_note_blocks_page_order ON note_blocks (notebook_page_id, order_index);
CREATE INDEX ix_note_blocks_ref ON note_blocks (ref_type, ref_id);

-- ---------------------------------------------------------------------------
-- memory
-- ---------------------------------------------------------------------------
CREATE TABLE memory_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  surface text NOT NULL
    CHECK (surface IN ('qa', 'explain', 'research', 'notebook', 'learning', 'settings')),
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_memory_events_user_time ON memory_events (user_id, occurred_at DESC);

CREATE TABLE memory_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('account', 'workspace')),
  content text NOT NULL,
  content_hash text NOT NULL,
  confidence numeric(5, 4),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  locked boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'superseded', 'deleted')),
  last_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_memory_facts_scope CHECK (
    (scope = 'account' AND workspace_id IS NULL) OR
    (scope = 'workspace' AND workspace_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX uq_memory_fact_active ON memory_facts (
  user_id,
  scope,
  COALESCE(workspace_id, '00000000-0000-0000-0000-000000000000'::uuid),
  content_hash
) WHERE status = 'active';

CREATE TABLE memory_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- retrieval
-- ---------------------------------------------------------------------------
CREATE TABLE embedding_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type text NOT NULL
    CHECK (source_type IN ('source_span', 'page', 'note_block', 'memory_fact', 'research_evidence')),
  source_id uuid NOT NULL,
  source_span_id uuid REFERENCES source_spans(id) ON DELETE SET NULL,
  chunk_index integer NOT NULL DEFAULT 0,
  content text NOT NULL,
  token_count integer,
  content_hash text NOT NULL,
  embedding vector(1024),
  embedding_model text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_embedding_chunk
  ON embedding_chunks (source_type, source_id, chunk_index, embedding_model);
CREATE INDEX ix_embedding_workspace_type ON embedding_chunks (workspace_id, source_type);
CREATE INDEX ix_embedding_hnsw
  ON embedding_chunks USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
-- contract item #7: MVP Chinese retrieval = vector + trigram (no external search engine)
CREATE INDEX ix_embedding_trgm ON embedding_chunks USING gin (content gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- jobs and events
-- ---------------------------------------------------------------------------
CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  type text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  stage text,
  progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  error jsonb,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  idempotency_key text,
  priority smallint NOT NULL DEFAULT 100,
  locked_by text,
  locked_at timestamptz,
  heartbeat_at timestamptz,
  scheduled_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_jobs_idempotency ON jobs (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX ix_jobs_status_priority ON jobs (status, priority, scheduled_at);

CREATE TABLE job_events (
  id bigserial PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, seq)
);

-- ---------------------------------------------------------------------------
-- channels, datasets, audit, notifications, templates
-- ---------------------------------------------------------------------------
CREATE TABLE channel_bindings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel text NOT NULL
    CHECK (channel IN ('feishu', 'wecom', 'telegram', 'discord', 'slack', 'qq_official')),
  external_user_id text NOT NULL,
  external_chat_id text,
  default_workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  -- contract item #4: scope enum documented and constrained at API layer
  scopes jsonb NOT NULL DEFAULT
    '{"qa_read": true, "qa_write": false, "notebook_read": true, "notebook_write": false, "research_trigger": false}'::jsonb,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'disabled', 'error')),
  credentials_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, external_user_id)
);

CREATE TABLE datasets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  provider text,
  homepage_url text,
  download_url text,
  license text,
  modalities text[] NOT NULL DEFAULT '{}',
  task text,
  size text,
  format text,
  quick_experiment boolean NOT NULL DEFAULT false,
  -- contract item #3: distinguish self-built index from external catalog
  is_custom boolean NOT NULL DEFAULT false,
  paper_url text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  meta jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX ix_datasets_filters ON datasets (is_custom, quick_experiment, task);

CREATE TABLE dataset_bookmarks (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dataset_id uuid NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dataset_id)
);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text,
  target_id uuid,
  ip inet,
  user_agent text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_logs_workspace_time ON audit_logs (workspace_id, created_at DESC);
CREATE INDEX ix_audit_logs_actor_time ON audit_logs (actor_id, created_at DESC);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('job_failed', 'research_update', 'proposal_pending')),
  title text NOT NULL,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_notifications_user_read_time ON notifications (user_id, read_at, created_at DESC);

-- contract item #5: deck templates become a first-class table; built-ins have null workspace
CREATE TABLE deck_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  source_type text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_builtin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_deck_templates_workspace ON deck_templates (workspace_id);

-- ---------------------------------------------------------------------------
-- deferred circular foreign keys
-- ---------------------------------------------------------------------------
ALTER TABLE workspaces
  ADD CONSTRAINT fk_workspaces_cover_file FOREIGN KEY (cover_file_id)
  REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE sources
  ADD CONSTRAINT fk_sources_current_version FOREIGN KEY (current_version_id)
  REFERENCES source_versions(id) ON DELETE SET NULL;
ALTER TABLE decks
  ADD CONSTRAINT fk_decks_cover_page FOREIGN KEY (cover_page_id)
  REFERENCES pages(id) ON DELETE SET NULL;
ALTER TABLE simulation_runs
  ADD CONSTRAINT fk_simulation_runs_job FOREIGN KEY (job_id)
  REFERENCES jobs(id) ON DELETE SET NULL;
ALTER TABLE research_search_runs
  ADD CONSTRAINT fk_research_search_runs_job FOREIGN KEY (job_id)
  REFERENCES jobs(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- tenant indexes
-- ---------------------------------------------------------------------------
DO $tenant_indexes$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'files', 'sources', 'source_versions', 'parse_artifacts', 'source_spans',
    'decks', 'pages', 'page_blocks', 'page_revisions',
    'qa_threads', 'qa_messages', 'citations',
    'mindmaps', 'mindmap_nodes', 'mindmap_edges', 'mindmap_revisions',
    'change_proposals', 'research_issues', 'research_evidence', 'research_search_runs',
    'research_update_candidates', 'simulation_runs', 'run_metrics', 'run_artifacts',
    'run_logs', 'notebooks', 'notebook_pages', 'note_blocks', 'jobs', 'embedding_chunks'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON %I (workspace_id, created_at DESC, id DESC)',
      'ix_' || t || '_ws_created', t
    );
  END LOOP;
END
$tenant_indexes$;

-- ---------------------------------------------------------------------------
-- RLS: helper expression is repeated for reviewability
-- ---------------------------------------------------------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_self ON users
  USING (
    id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR NULLIF(current_setting('app.user_id', true), '') IS NULL
  )
  WITH CHECK (true);

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY sessions_self ON sessions
  USING (
    user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR token_hash = decode(NULLIF(current_setting('app.session_token_hash', true), ''), 'hex')
  )
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);

ALTER TABLE api_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY api_tokens_self ON api_tokens
  USING (
    user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR token_hash = decode(NULLIF(current_setting('app.api_token_hash', true), ''), 'hex')
  )
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY workspaces_tenant ON workspaces
  USING (
    owner_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK (
    owner_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_members_self ON workspace_members
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);

DO $tenant_rls$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'sources', 'source_versions', 'parse_artifacts', 'source_spans',
    'decks', 'deck_sources', 'pages', 'page_blocks', 'page_revisions',
    'qa_threads', 'qa_messages', 'citations',
    'mindmaps', 'mindmap_nodes', 'mindmap_edges', 'mindmap_revisions',
    'change_proposals', 'research_issues', 'research_evidence', 'research_search_runs',
    'research_update_candidates', 'simulation_runs', 'run_metrics', 'run_artifacts',
    'run_logs', 'notebooks', 'notebook_pages', 'note_blocks', 'embedding_chunks'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant', t);
    EXECUTE format($fmt$
      CREATE POLICY %I ON %I
      USING (
        workspace_id IN (
          SELECT workspace_id FROM workspace_members
          WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
        )
      )
      WITH CHECK (
        workspace_id IN (
          SELECT workspace_id FROM workspace_members
          WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
        )
      )
    $fmt$, t || '_tenant', t);
  END LOOP;
END
$tenant_rls$;

-- embedding chunks may be workspace scoped or account scoped
ALTER TABLE embedding_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE embedding_chunks FORCE ROW LEVEL SECURITY;
CREATE POLICY embedding_scope ON embedding_chunks
  USING (
    (workspace_id IS NOT NULL AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    ))
    OR (workspace_id IS NULL AND user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  )
  WITH CHECK (
    (workspace_id IS NOT NULL AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    ))
    OR (workspace_id IS NULL AND user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  );

-- files: workspace rows use membership, user-only rows use user_id
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE files FORCE ROW LEVEL SECURITY;
CREATE POLICY files_scope ON files
  USING (
    (workspace_id IS NOT NULL AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    ))
    OR (workspace_id IS NULL AND user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  )
  WITH CHECK (
    (workspace_id IS NOT NULL AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    ))
    OR (workspace_id IS NULL AND user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  );

-- jobs: workspace tasks follow membership, user-only tasks follow user_id
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY jobs_scope ON jobs
  USING (
    user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR (workspace_id IS NOT NULL AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    ))
  )
  WITH CHECK (
    user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR (workspace_id IS NOT NULL AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    ))
  );

ALTER TABLE job_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_events FORCE ROW LEVEL SECURITY;
CREATE POLICY job_events_scope ON job_events
  USING (job_id IN (SELECT id FROM jobs))
  WITH CHECK (job_id IN (SELECT id FROM jobs));

-- user-scoped tables
DO $user_rls$
DECLARE
  t text;
  user_tables text[] := ARRAY[
    'memory_events', 'memory_facts', 'memory_profiles',
    'notifications', 'dataset_bookmarks', 'channel_bindings'
  ];
BEGIN
  FOREACH t IN ARRAY user_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_self', t);
    EXECUTE format($fmt$
      CREATE POLICY %I ON %I
      USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
      WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
    $fmt$, t || '_self', t);
  END LOOP;
END
$user_rls$;

-- global read-only catalogs
ALTER TABLE datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE datasets FORCE ROW LEVEL SECURITY;
CREATE POLICY datasets_read ON datasets FOR SELECT
  USING (NULLIF(current_setting('app.user_id', true), '') IS NOT NULL);

ALTER TABLE simulation_engine_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulation_engine_capabilities FORCE ROW LEVEL SECURITY;
CREATE POLICY engine_capabilities_read ON simulation_engine_capabilities FOR SELECT
  USING (NULLIF(current_setting('app.user_id', true), '') IS NOT NULL);

-- deck templates: built-ins readable by all authenticated users
ALTER TABLE deck_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE deck_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY deck_templates_scope ON deck_templates
  USING (
    workspace_id IS NULL
    OR workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK (
    workspace_id IS NOT NULL
    AND workspace_id IN (
      SELECT workspace_id FROM workspace_members
      WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

-- audit logs: append-only for the app role, never readable by normal users
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_append ON audit_logs FOR INSERT WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- grants
-- ---------------------------------------------------------------------------
DO $grant_connect$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO app_rw', current_database());
EXCEPTION WHEN insufficient_privilege THEN
  -- Supabase grants CONNECT to PUBLIC by default, so this is safe to skip.
  RAISE NOTICE 'skip GRANT CONNECT ON DATABASE for app_rw: insufficient privilege';
END
$grant_connect$;
GRANT USAGE ON SCHEMA public TO app_rw;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_rw;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_rw;

-- ---------------------------------------------------------------------------
-- seed: built-in deck templates
-- ---------------------------------------------------------------------------
INSERT INTO deck_templates (name, source_type, config, is_builtin) VALUES
  ('论文解读', 'paper', '{"sections": ["problem", "concept", "structure", "experiment", "limitation", "summary"]}', true),
  ('教材解读', 'textbook', '{"sections": ["concept", "equation", "process", "application", "summary"]}', true),
  ('视频解读', 'video', '{"sections": ["timeline", "concept", "summary"]}', true),
  ('产品解读', 'product', '{"sections": ["problem", "structure", "application", "comparison"]}', true),
  ('设备说明', 'device', '{"sections": ["structure", "process", "application"]}', true),
  ('图纸解读', 'drawing', '{"sections": ["structure", "process", "limitation"]}', true),
  ('AI 任务复盘', 'ai_task', '{"sections": ["problem", "process", "experiment", "summary"]}', true),
  ('自由模板', 'free', '{"sections": []}', true);

-- ---------------------------------------------------------------------------
-- seed: simulation engine capabilities (honest availability)
-- ---------------------------------------------------------------------------
INSERT INTO simulation_engine_capabilities
  (engine, display_name, available, requirements, network_allowed, filesystem_access, notes)
VALUES
  ('python', 'Python 受限子进程', false,
   '{"runtime": "python3.12", "sandbox": "restricted-subprocess", "needs": ["resource-limits", "no-network"]}',
   false, 'read-only', 'runner_not_implemented'),
  ('notebook', 'Jupyter Notebook', false,
   '{"runtime": "python3.12", "sandbox": "restricted-subprocess", "needs": ["jupyter", "resource-limits"]}',
   false, 'read-only', 'runner_not_implemented'),
  ('container', 'Docker 容器沙箱', false,
   '{"runtime": "docker", "sandbox": "container", "needs": ["docker", "wsl2", "virtualization"]}',
   false, 'isolated', 'docker_unavailable'),
  ('threejs', 'Three.js 前端渲染', true,
   '{"runtime": "browser", "sandbox": "client-side", "needs": []}',
   false, 'none', 'client_side_only');
