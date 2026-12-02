import Link from "next/link";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  href?: string | null;
  tone?: "light" | "dark";
  size?: "md" | "lg";
  className?: string;
}

export function BrandLogo({
  href = "/",
  tone = "dark",
  size = "md",
  className,
}: BrandLogoProps) {
  const isLight = tone === "light";
  const sharedClassName = cn(
    "inline-flex items-center gap-2.5 rounded-full",
    href && href !== "#"
      ? "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      : undefined,
    className
  );

  const innerContent = (
    <>
      <span
        className={cn(
          "inline-flex items-center justify-center shrink-0 border transition-colors",
          isLight
            ? "border-white/20 bg-fg-cream text-fg-darkroom"
            : "border-transparent bg-primary text-primary-foreground",
          size === "lg" ? "h-10 w-10 rounded-[11px]" : "h-9 w-9 rounded-[10px]"
        )}
      >
        <svg
          width={size === "lg" ? 24 : 21}
          height={size === "lg" ? 24 : 21}
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M8.5 20.5V8.5H20.5M43.5 8.5H55.5V20.5M55.5 43.5V55.5H43.5M20.5 55.5H8.5V43.5"
            stroke="currentColor"
            strokeWidth="4.2"
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <path
            d="M20 18H44V22.2H24.2V29.9H37.2V34.1H24.2V41.8H44V46H20V18Z"
            fill="currentColor"
          />
          <circle cx="41.9" cy="32" r="2.1" fill="currentColor" />
        </svg>
      </span>
      <span
        className={cn(
          "font-serif font-medium tracking-[-0.03em] leading-none",
          size === "lg" ? "text-[1.7rem]" : "text-[1.4rem]",
          isLight ? "text-fg-cream" : "text-foreground"
        )}
      >
        Enquadra
      </span>
    </>
  );

  if (!href || href === "#") {
    return <div className={sharedClassName}>{innerContent}</div>;
  }

  return (
    <Link href={href} className={sharedClassName}>
      {innerContent}
    </Link>
  );
}
