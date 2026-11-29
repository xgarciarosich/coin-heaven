import { cn } from "@/lib/utils";

/** A soft placeholder where something is still loading, so an empty state never flashes first. */
export function Skeleton({ className }: { className?: string | undefined }) {
  return <span aria-hidden className={cn("block animate-pulse rounded bg-surface-hi", className)} />;
}

/** A few placeholder lines, for a list or table that has not arrived yet. */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy className="space-y-2.5 px-5 py-4">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={cn("h-3.5", i % 3 === 2 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}
