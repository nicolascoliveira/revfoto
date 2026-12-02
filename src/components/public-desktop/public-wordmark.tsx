import Link from "next/link";
import { cn } from "@/lib/utils";

export function PublicWordmark({
  href = "/",
  tone = "dark",
  size = "md",
  className,
}: {
  href?: string | null;
  tone?: "dark" | "light";
  size?: "md" | "lg";
  className?: string;
}) {
  const classes = cn(
    "inline-flex items-center rounded-lg leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    className
  );
  const imgClass = cn(
    "block w-auto shrink-0 select-none",
    size === "lg" ? "h-8" : "h-7",
    tone === "light" ? "invert" : "dark:invert"
  );
  const mark = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/images/rev-logo.svg"
      alt="Rev"
      width={326}
      height={156}
      className={imgClass}
    />
  );

  return href ? (
    <Link href={href} aria-label="Rev" className={classes}>
      {mark}
    </Link>
  ) : (
    <span className={classes}>{mark}</span>
  );
}
