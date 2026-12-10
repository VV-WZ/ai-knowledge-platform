"use client";

import { FormEvent, useState } from "react";

import { Icon } from "@/components/icons";
import { clientApi } from "@/lib/client-api";
import type { Deck, SourceSummary } from "@/lib/contracts";

export function DeckCreatePanel({
  workspaceId,
  sources,
  initialSourceId = null,
  onCreated,
  compact = false,
}: {
  workspaceId: string;
  sources: SourceSummary[];
  initialSourceId?: string | null;
  onCreated: (deck: Deck) => void;
  compact?: boolean;
}) {
  const readySources = sources.filter(
    (source) =>
      source.current_version_id &&
      ["ready", "partial", "parsed_browser"].includes(source.status),
  );
  const preselected =
    initialSourceId && readySources.some((source) => source.id === initialSourceId)
      ? initialSourceId
      : readySources[0]?.id ?? "";
  const [sourceId, setSourceId] = useState(preselected);
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!sourceId || loading) return;
    setLoading(true);
    const result = await clientApi<Deck>(`/api/v1/workspaces/${workspaceId}/decks`, {
      method: "POST",
      body: JSON.stringify({
        source_id: sourceId,
        title: title.trim() || undefined,
      }),
    });
    if (result.ok) {
      setError(null);
      onCreated(result.data);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }

  if (readySources.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-line bg-surface px-6 py-8 text-center">
        <Icon name="presentation" size={26} className="mx-auto text-faint" />
        <h2 className="mt-3 font-display text-lg font-semibold text-ink">还没有可生成的资料</h2>
        <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-6 text-muted">
          先在资料库上传并解析 PDF，解析完成后即可基于真实章节、图表、公式与参考文献生成 PPT
          式解读。
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      className={`rounded-lg border border-line bg-surface shadow-sm ${
        compact ? "px-4 py-4" : "px-6 py-6"
      }`}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-signal/10 text-signal">
          <Icon name="sparkles" size={17} />
        </span>
        <div>
          <h2 className="font-display text-lg font-semibold text-ink">从已解析资料生成解读</h2>
          <p className="mt-1 text-[12px] leading-5 text-muted">
            直接使用解析得到的标题层级、正文、图表、公式与参考文献，不调用模型改写。
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3">
        <label className="grid gap-1.5">
          <span className="text-[11px] font-medium text-muted">选择资料</span>
          <select
            value={sourceId}
            onChange={(event) => setSourceId(event.target.value)}
            className="h-10 rounded-sm border border-line bg-surface px-3 text-[13px] text-ink outline-none focus:border-signal/50 focus:ring-2 focus:ring-signal/15"
          >
            {readySources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.title}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="text-[11px] font-medium text-muted">解读标题（可选）</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="默认使用资料标题 + 解读"
            className="h-10 rounded-sm border border-line bg-surface px-3 text-[13px] text-ink outline-none placeholder:text-faint focus:border-signal/50 focus:ring-2 focus:ring-signal/15"
          />
        </label>
      </div>

      {error ? <p className="mt-3 text-[12px] text-cinnabar">{error}</p> : null}

      <button
        type="submit"
        disabled={loading || !sourceId}
        className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm bg-signal px-4 text-[13px] font-medium text-white transition hover:bg-signal/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Icon name="presentation" size={15} />
        {loading ? "正在结构化生成…" : "生成解读"}
      </button>
    </form>
  );
}
