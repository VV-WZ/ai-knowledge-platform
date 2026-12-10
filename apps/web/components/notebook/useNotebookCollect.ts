"use client";

import { useCallback, useState } from "react";
import type { DragEvent } from "react";

import { clientApi } from "@/lib/client-api";
import type { Notebook, NotebookCollectResult } from "@/lib/contracts";
import { NOTE_DRAG_MIME, type NotebookDragPayload } from "@/lib/notebook";

type CollectOptions = {
  notebookId?: string | null;
  position?: "end" | "new_section" | "after_block" | "replace_block";
  pageId?: string | null;
  anchorBlockId?: string | null;
  newPageTitle?: string | null;
};

export function useNotebookCollect(workspaceId: string, initialNotebooks: Notebook[]) {
  const [notebooks, setNotebooks] = useState<Notebook[]>(initialNotebooks);
  const [notebookId, setNotebookId] = useState<string | null>(
    initialNotebooks[0]?.id ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const createNotebook = useCallback(
    async (title = "快速收集笔记本") => {
      // Creating a notebook crosses regions and can take seconds. Flip a
      // pending flag before the request so the dock stops claiming "尚未创建"
      // while the row is being written.
      setCreating(true);
      try {
        const response = await clientApi<Notebook>(
          `/api/v1/workspaces/${workspaceId}/notebooks`,
          {
            method: "POST",
            body: JSON.stringify({ title, first_page_title: "收集" }),
          },
        );
        if (!response.ok) {
          setError(response.error);
          return null;
        }
        setNotebooks((items) => [response.data, ...items]);
        setNotebookId(response.data.id);
        return response.data;
      } finally {
        setCreating(false);
      }
    },
    [workspaceId],
  );

  const collect = useCallback(
    async (payload: NotebookDragPayload, options: CollectOptions = {}) => {
      const targetId = options.notebookId ?? notebookId;
      setBusy(true);
      setError("");
      let activeId = targetId;
      if (!activeId) {
        const created = await createNotebook();
        activeId = created?.id ?? null;
      }
      if (!activeId) {
        setBusy(false);
        return null;
      }
      const response = await clientApi<NotebookCollectResult>(
        `/api/v1/notebooks/${activeId}/collect`,
        {
          method: "POST",
          body: JSON.stringify({
            target: {
              page_id: options.pageId ?? null,
              position: options.position ?? "end",
              anchor_block_id: options.anchorBlockId ?? null,
              new_page_title: options.newPageTitle ?? null,
            },
            items: [payload],
            auto_layout: true,
          }),
        },
      );
      setBusy(false);
      if (!response.ok) {
        setError(response.error);
        return null;
      }
      const count = response.data.created_blocks.length;
      setNotice(
        count > 0
          ? `已收藏 ${count} 条到笔记本，并自动套用排版`
          : response.data.warnings?.[0] ?? "没有可收藏的内容",
      );
      setNotebooks((items) =>
        items.map((item) =>
          item.id === activeId
            ? { ...item, entry_count: item.entry_count + count }
            : item,
        ),
      );
      setNotebookId(activeId);
      window.setTimeout(() => setNotice(""), 3200);
      return response.data;
    },
    [createNotebook, notebookId],
  );

  const readDrop = useCallback(
    (event: DragEvent<HTMLElement>): NotebookDragPayload | null => {
      const raw = event.dataTransfer.getData(NOTE_DRAG_MIME);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as NotebookDragPayload;
      } catch {
        return null;
      }
    },
    [],
  );

  const dropHandlers = {
    onDragEnter: (event: DragEvent<HTMLElement>) => {
      if (event.dataTransfer.types.includes(NOTE_DRAG_MIME)) {
        event.preventDefault();
        setDragActive(true);
      }
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (event.dataTransfer.types.includes(NOTE_DRAG_MIME)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragActive(true);
      }
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setDragActive(false);
    },
    onDrop: async (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setDragActive(false);
      const payload = readDrop(event);
      if (payload) await collect(payload);
    },
  };

  return {
    notebooks,
    notebookId,
    setNotebookId,
    busy,
    creating,
    dragActive,
    notice,
    error,
    collect,
    createNotebook,
    dropHandlers,
    setNotice,
  };
}
