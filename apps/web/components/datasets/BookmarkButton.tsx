"use client";

import { useState } from "react";

import { Icon } from "@/components/icons";
import { Button, type ButtonSize } from "@/components/ui/Button";
import { clientApi } from "@/lib/client-api";

type BookmarkResult = { dataset_id: string; bookmarked: boolean };

export function BookmarkButton({
  datasetId,
  initialBookmarked,
  size = "sm",
}: {
  datasetId: string;
  initialBookmarked: boolean;
  size?: ButtonSize;
}) {
  const [bookmarked, setBookmarked] = useState(initialBookmarked);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setPending(true);
    setError(null);
    const result = await clientApi<BookmarkResult>(
      `/api/v1/datasets/${datasetId}/bookmark`,
      { method: bookmarked ? "DELETE" : "POST" },
    );
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBookmarked(result.data.bookmarked);
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant={bookmarked ? "accent" : "secondary"}
        size={size}
        onClick={toggle}
        disabled={pending}
        aria-pressed={bookmarked}
      >
        <Icon name={bookmarked ? "check" : "plus"} size={14} />
        {bookmarked ? "已收藏" : "收藏"}
      </Button>
      {error ? <span className="text-caption text-cinnabar">{error}</span> : null}
    </div>
  );
}
