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
  hero: { box: "h-28 w-36 sm:h-32 sm:w-40", img: 160 },
};

export function BrandLogo({
  size = "md",
  showWordmark = false,
  onDark: _onDark = false,
  className = "",
}: BrandLogoProps) {
  void _onDark;
  const s = sizes[size];
  const darkPlate = size === "hero" || size === "lg";

  return (
    <div className={`flex flex-col items-center ${className}`}>
      <div
        className={`relative overflow-hidden rounded-xl border border-[var(--gold)]/40 shadow-[var(--shadow)] ${
          darkPlate ? "bg-[var(--navy-deep)]" : "bg-[var(--navy)]"
        } ${s.box}`}
      >
        <Image
          src="/logo.png"
          alt="Cafe Foodizo"
          width={s.img}
          height={s.img}
          className="h-full w-full object-contain p-1"
          priority
        />
      </div>
      {showWordmark && (
        <>
          <span className="font-display mt-3 text-3xl text-[var(--gold-bright)]">
            Cafe Foodizo
          </span>
          <span className="mt-1 text-xs uppercase tracking-[0.25em] text-[var(--text-dim)]">
            We Cook With Passion
          </span>
        </>
      )}
    </div>
  );
}
