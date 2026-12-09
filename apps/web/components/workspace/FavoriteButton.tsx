"use client";

import { useState } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import { clientApi } from "@/lib/client-api";
import type { Page } from "@/lib/contracts";

export function FavoriteButton({
  pageId,
  initialFavorite,
}: {
  pageId: string;
  initialFavorite: boolean;
}) {
  const [favorite, setFavorite] = useState(initialFavorite);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setPending(true);
    setError(null);
    const result = await clientApi<Pick<Page, "favorite">>(
      `/api/v1/pages/${pageId}/favorite`,
      { method: favorite ? "DELETE" : "POST" },
    );
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setFavorite(result.data.favorite);
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant={favorite ? "accent" : "secondary"} size="sm" onClick={toggle} disabled={pending}>
        <Icon name={favorite ? "check" : "plus"} size={14} />
        {favorite ? "已收藏" : "收藏重点页"}
      </Button>
      {error ? <span className="text-caption text-cinnabar">{error}</span> : null}
    </div>
  );
}
