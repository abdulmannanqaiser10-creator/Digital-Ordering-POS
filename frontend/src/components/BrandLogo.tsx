import Image from "next/image";

type BrandLogoProps = {
  size?: "sm" | "md" | "lg" | "hero";
  showWordmark?: boolean;
  onDark?: boolean;
  className?: string;
};

const sizes = {
  sm: { box: "h-9 w-9", img: 36 },
  md: { box: "h-10 w-10", img: 40 },
  lg: { box: "h-14 w-14", img: 56 },
  hero: { box: "h-36 w-36 sm:h-44 sm:w-44", img: 176 },
};

export function BrandLogo({
  size = "md",
  showWordmark = false,
  onDark = false,
  className = "",
}: BrandLogoProps) {
  const s = sizes[size];

  return (
    <div className={`flex flex-col items-center ${className}`}>
      <div
        className={`relative overflow-hidden rounded-2xl border shadow-[var(--shadow)] ${
          onDark
            ? "border-[var(--gold)]/40 bg-[var(--navy)]"
            : "border-[var(--gold)]/35 bg-[var(--navy)]"
        } ${s.box}`}
      >
        <Image
          src="/logo.png"
          alt="Lexcore Solutions"
          width={s.img}
          height={s.img}
          className="h-full w-full object-contain p-1"
          priority
        />
      </div>
      {showWordmark && (
        <>
          <span
            className={`font-display mt-3 text-2xl font-bold tracking-[0.08em] sm:text-3xl ${
              onDark ? "text-[var(--gold-champagne)]" : "gold-text"
            }`}
          >
            LEXCORE
          </span>
          <span
            className={`mt-1 text-[10px] uppercase tracking-[0.35em] ${
              onDark ? "text-white/70" : "text-[var(--text-dim)]"
            }`}
          >
            Solutions
          </span>
        </>
      )}
    </div>
  );
}
