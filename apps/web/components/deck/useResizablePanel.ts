"use client";

import { useCallback, useEffect, useState } from "react";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 桌面端左右栏宽度：拖动分隔条调整，宽度写入 localStorage。
 * 小屏不渲染分隔条，宽度也不参与布局。
 */
export function useResizablePanel(
  storageKey: string,
  initial: number,
  min: number,
  max: number,
  edge: "left" | "right",
) {
  const [width, setWidth] = useState(initial);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const stored = Number(window.localStorage.getItem(storageKey));
    if (Number.isFinite(stored) && stored > 0) {
      setWidth(clamp(stored, min, max));
    }
  }, [storageKey, min, max]);

  useEffect(() => {
    if (dragging) return;
    window.localStorage.setItem(storageKey, String(Math.round(width)));
  }, [dragging, storageKey, width]);

  const onHandlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      setDragging(true);

      function onMove(moveEvent: PointerEvent) {
        const delta =
          edge === "left" ? moveEvent.clientX - startX : startX - moveEvent.clientX;
        setWidth(clamp(startWidth + delta, min, max));
      }
      function onUp() {
        setDragging(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      }
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [edge, max, min, width],
  );

  return { width, dragging, onHandlePointerDown };
}
