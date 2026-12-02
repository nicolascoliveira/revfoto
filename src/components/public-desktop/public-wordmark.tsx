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
  const classes = cn("inline-flex items-center gap-2.5 rounded-lg font-bold leading-none",
    tone === "light" ? "text-white" : "text-foreground",
    size === "lg" ? "text-[26px]" : "text-[23px]", className);
  const mark = <><span aria-hidden="true" className={cn("grid size-[34px] place-items-center rounded-[10px] text-[23px]",
    tone === "light" ? "bg-white text-black" : "bg-primary text-primary-foreground")}>f</span>Fotogem</>;
  return href ? <Link href={href} className={classes}>{mark}</Link> : <span className={classes}>{mark}</span>;
}
