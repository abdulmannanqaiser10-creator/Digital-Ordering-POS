"use client";

import { useEffect, useRef } from "react";

export function CategoryScroller({ children, label }: { children: React.ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const row: HTMLDivElement = el;
    function onWheel(event: WheelEvent) {
      if (row.scrollWidth <= row.clientWidth) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      row.scrollLeft += event.deltaY;
      event.preventDefault();
    }
    row.addEventListener("wheel", onWheel, { passive: false });
    return () => row.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={ref}
      className="category-row"
      tabIndex={0}
      aria-label={label}
      onKeyDown={(event) => {
        const el = ref.current;
        if (!el) return;
        if (event.key === "ArrowRight") el.scrollLeft += 96;
        if (event.key === "ArrowLeft") el.scrollLeft -= 96;
      }}
    >
      {children}
    </div>
  );
}
