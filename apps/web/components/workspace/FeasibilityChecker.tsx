"use client";

import { useState } from "react";

import { Icon } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { clientApi } from "@/lib/client-api";
import type { Feasibility, SimulationCapability, SimulationRun } from "@/lib/contracts";
import { cn } from "@/lib/cn";

export function FeasibilityChecker({
  workspaceId,
  engines,
}: {
  workspaceId: string;
  engines: SimulationCapability[];
}) {
  const [engine, setEngine] = useState(engines[0]?.engine ?? "python");
  const [result, setResult] = useState<Feasibility | null>(null);
  const [run, setRun] = useState<SimulationRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"check" | "create" | null>(null);

  const active = engines.find((item) => item.engine === engine);

  async function check() {
    setPending("check");
    setError(null);
    setRun(null);
    const response = await clientApi<Feasibility>(
      `/api/v1/workspaces/${workspaceId}/simulations/feasibility`,
      {
        method: "POST",
        body: JSON.stringify({ engine, limits: {} }),
      },
    );
    setPending(null);
    if (!response.ok) {
      setError(response.error);
      setResult(null);
      return;
    }
    setResult(response.data);
  }

  async function createRun() {
    setPending("create");
    setError(null);
    const response = await clientApi<SimulationRun>(
      `/api/v1/workspaces/${workspaceId}/simulations`,
      {
        method: "POST",
        body: JSON.stringify({
          title: "快速实验",
          engine,
          config: {},
          limits: {},
        }),
      },
    );
    setPending(null);
    if (!response.ok) {
      setError(response.error);
      setRun(null);
      return;
    }
    setRun(response.data);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="仿真引擎">
        {engines.map((item) => {
          const selected = item.engine === engine;
          return (
            <button
              key={item.engine}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                setEngine(item.engine);
                setResult(null);
                setRun(null);
                setError(null);
              }}
              className={cn(
                "rounded-sm border px-3 py-2 text-left transition-colors focus-ring",
                selected
                  ? "border-signal/40 bg-signal/10"
                  : "border-line bg-surface hover:bg-surface-hover",
              )}
            >
              <span className="flex items-center gap-2 text-small font-medium text-ink">
                {item.display_name}
                <StatusBadge status={item.available ? "ok" : "unavailable"} />
              </span>
              <span className="mono mt-0.5 block text-[10px] text-faint">{item.engine}</span>
            </button>
          );
        })}
      </div>

      {active ? (
        <div className="rounded-sm border border-line bg-paper/60 px-3 py-2 text-caption text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="shield" size={13} />
            网络 {active.network_allowed ? "允许" : "关闭"}
          </span>
          <span className="mx-2 text-line">·</span>
          文件访问 {active.filesystem_access}
          {active.notes ? (
            <>
              <span className="mx-2 text-line">·</span>
              {active.notes}
            </>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={check} disabled={pending !== null}>
          <Icon name="activity" size={15} />
          {pending === "check" ? "检查中…" : "检查可行性"}
        </Button>
        <Button variant="secondary" onClick={createRun} disabled={pending !== null}>
          <Icon name="flask" size={15} />
          {pending === "create" ? "创建中…" : "尝试创建运行"}
        </Button>
      </div>

      {error ? (
        <div className="rounded-sm border border-cinnabar/25 bg-cinnabar/5 px-3 py-2 text-small text-cinnabar">
          {error}
        </div>
      ) : null}

      {result ? (
        <div
          className={cn(
            "rounded-sm border px-3 py-3",
            result.feasible
              ? "border-signal/25 bg-signal/5"
              : "border-amber/30 bg-amber/5",
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={result.feasible ? "signal" : "amber"} dot>
              {result.feasible ? "可行" : "当前不可行"}
            </Badge>
            <StatusBadge status={result.available ? "ok" : "unavailable"} />
            <span className="mono text-caption text-faint">{result.engine}</span>
          </div>
          {result.reasons.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-caption text-muted">
              {result.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-caption text-muted">可行性检查未返回阻塞原因。</p>
          )}
          <details className="mt-2 text-caption text-muted">
            <summary className="cursor-pointer text-faint">查看 requirements / limits</summary>
            <pre className="mono mt-2 overflow-x-auto rounded-xs bg-surface p-2 text-[11px] text-muted">
              {JSON.stringify(
                { requirements: result.requirements, limits: result.limits },
                null,
                2,
              )}
            </pre>
          </details>
        </div>
      ) : null}

      {run ? (
        <div className="rounded-sm border border-signal/25 bg-signal/5 px-3 py-2 text-small text-ink">
          已创建运行{" "}
          <span className="mono text-caption text-muted">{run.id}</span> · 状态 {run.status}
        </div>
      ) : null}
    </div>
  );
}
