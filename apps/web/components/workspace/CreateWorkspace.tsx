"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import { clientApi } from "@/lib/client-api";
import type { Workspace, WorkspaceTemplate } from "@/lib/contracts";
import { TEMPLATE_LABELS } from "@/lib/format";
import { cn } from "@/lib/cn";

const TEMPLATES: WorkspaceTemplate[] = [
  "paper",
  "textbook",
  "product",
  "device",
  "free",
  "custom",
];

const DESCRIPTIONS: Record<WorkspaceTemplate, string> = {
  paper: "论文精读、证据与问题研究",
  textbook: "教材章节、知识结构与复习",
  product: "产品资料、功能与竞品理解",
  device: "设备说明、参数与操作流程",
  free: "不预设结构，自由组织资料",
  custom: "从空白开始，自定义模板",
};

export function CreateWorkspace({
  defaultTemplate = "paper",
  compact = false,
}: {
  defaultTemplate?: WorkspaceTemplate;
  compact?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<WorkspaceTemplate>(defaultTemplate);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("请填写工作区名称");
      return;
    }
    setPending(true);
    setError(null);
    const result = await clientApi<Workspace>("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: name.trim(), template, settings: {} }),
    });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/w/${result.data.id}/overview`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label
          htmlFor="workspace-name"
          className="mb-1.5 block text-small font-medium text-ink"
        >
          工作区名称
        </label>
        <input
          id="workspace-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={120}
          required
          placeholder="例如：Attention Is All You Need"
          className="h-10 w-full rounded-sm border border-line bg-surface px-3 text-body text-ink outline-none transition-colors placeholder:text-faint focus:border-signal/50 focus:ring-2 focus:ring-signal/15"
        />
      </div>

      <div>
        <p className="mb-1.5 text-small font-medium text-ink">模板</p>
        <div
          className={cn(
            "grid gap-2",
            compact ? "grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3",
          )}
          role="radiogroup"
          aria-label="工作区模板"
        >
          {TEMPLATES.map((item) => {
            const active = template === item;
            return (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTemplate(item)}
                className={cn(
                  "rounded-sm border px-3 py-2 text-left transition-colors duration-120 focus-ring",
                  active
                    ? "border-signal/50 bg-signal/10"
                    : "border-line bg-surface hover:border-line-strong hover:bg-surface-hover",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "text-small font-medium",
                      active ? "text-signal" : "text-ink",
                    )}
                  >
                    {TEMPLATE_LABELS[item]}
                  </span>
                  {active ? <Icon name="check" size={14} className="text-signal" /> : null}
                </span>
                <span className="mt-0.5 block text-micro leading-4 text-muted">
                  {DESCRIPTIONS[item]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <p className="rounded-sm border border-cinnabar/25 bg-cinnabar/5 px-3 py-2 text-small text-cinnabar">
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="primary" disabled={pending} className="w-full sm:w-auto">
        <Icon name="plus" size={16} />
        {pending ? "创建中…" : "创建工作区"}
      </Button>
    </form>
  );
}
