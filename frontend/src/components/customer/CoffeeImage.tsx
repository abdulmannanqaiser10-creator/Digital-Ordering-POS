"use client";

import { useState } from "react";
import { COFFEE } from "@/lib/coffee";

export function CoffeeImage({
  src,
  alt,
  className = "",
  priority = false,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const [stage, setStage] = useState(0);
  const [prevSrc, setPrevSrc] = useState(src);
  const candidates = Array.from(new Set([src, COFFEE.fallback].filter((value): value is string => Boolean(value))));

  if (src !== prevSrc) {
    setPrevSrc(src);
    setStage(0);
  }

  if (stage >= candidates.length) {
    return <div className={`bg-[var(--bg-soft)] ${className}`} role="img" aria-label={alt} />;
  }

  return (
    // Menu photos come from the catalogue or a coffee fallback, so a plain image can recover from a broken URL.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={candidates[stage]}
      alt={alt}
      className={className}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      onError={() => setStage((current) => current + 1)}
    />
  );
}
