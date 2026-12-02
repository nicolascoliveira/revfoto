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
    "inline-flex items-center rounded-lg leading-none",
    href && href !== "#"
      ? "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      : undefined,
    className
  );

  const innerContent = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/images/rev-logo.svg"
      alt="Rev"
      width={326}
      height={156}
      className={cn(
        "block w-auto shrink-0 select-none",
        size === "lg" ? "h-8" : "h-7",
        isLight ? "invert" : "dark:invert"
      )}
    />
  );

  if (!href || href === "#") {
    return <div className={sharedClassName}>{innerContent}</div>;
  }

  return (
    <Link href={href} aria-label="Rev" className={sharedClassName}>
      {innerContent}
    </Link>
  );
}
