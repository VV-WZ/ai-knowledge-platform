import { Icon } from "@/components/icons";
import type { Capabilities, Ready } from "@/lib/contracts";
import { StatusBadge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

const LABELS: Record<string, string> = {
  database: "PostgreSQL",
  vector: "pgvector",
  redis: "Redis",
  storage: "对象存储",
  llm: "模型网关",
  embedding: "嵌入模型",
  search: "联网检索",
  sandbox: "仿真沙箱",
};

const ORDER = [
  "database",
  "vector",
  "redis",
  "storage",
  "llm",
  "embedding",
  "search",
  "sandbox",
];

export function readinessMap(ready: Ready | null): Record<string, string> {
  return ready?.components ?? {};
}

export function capabilityMap(capabilities: Capabilities | null): Record<string, string> {
  return Object.fromEntries((capabilities?.items ?? []).map((item) => [item.name, item.status]));
}

export function ReadinessMatrix({
  ready,
  capabilities,
  error,
  compact = false,
}: {
  ready: Ready | null;
  capabilities: Capabilities | null;
  error?: string;
  compact?: boolean;
}) {
  const components = ready?.components ?? {};
  const details = new Map((capabilities?.items ?? []).map((item) => [item.name, item.detail]));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-small text-muted">
          <Icon name="activity" size={16} />
          <span>就绪矩阵</span>
        </div>
        {ready ? (
          <StatusBadge status={ready.status} />
        ) : error ? (
          <StatusBadge status="error" />
        ) : null}
      </div>
      {error ? (
        <p className="mb-3 rounded-sm border border-cinnabar/25 bg-cinnabar/5 px-3 py-2 text-caption text-cinnabar">
          {error}
        </p>
      ) : null}
      <ul className={cn("space-y-2", compact && "space-y-1.5")}>
        {ORDER.map((key) => {
          const status = components[key] ?? "unknown";
          return (
            <li key={key} className="flex items-center justify-between gap-3 text-small">
              <span className="min-w-0 truncate text-muted" title={details.get(key)}>
                {LABELS[key] ?? key}
              </span>
              <StatusBadge status={status} />
            </li>
          );
        })}
      </ul>
      {capabilities ? (
        <p className="mt-3 text-caption text-faint">
          数据来自 /readyz 与 /api/v1/capabilities，未配置项不会被伪装为可用。
        </p>
      ) : null}
    </div>
  );
}
