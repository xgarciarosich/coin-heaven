import { cn } from "@/lib/utils";

export interface Part {
  key: string;
  name: string;
  value: number;
  color: string;
}

/**
 * A whole, as one thin bar cut into its parts, with a legend of shares
 * underneath: how much of what you own is cash, funds, property. Parts too
 * small to see still get their place in the legend.
 */
export function CompositionBar({
  title,
  total,
  parts,
  format,
  className,
}: {
  title: string;
  total: string;
  parts: Part[];
  format: (v: number) => string;
  className?: string | undefined;
}) {
  const sum = parts.reduce((a, p) => a + p.value, 0);
  if (sum <= 0) return null;
  const pct = (v: number) => {
    const p = (v / sum) * 100;
    return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
  };
  return (
    <div className={cn("space-y-2.5", className)}>
      <p className="text-[13px] text-ink">
        {title} <span className="tnum text-ink-3">· {total}</span>
      </p>
      <div className="flex h-2 w-full gap-[3px]" role="img" aria-label={parts.map((p) => `${p.name} ${pct(p.value)}`).join(", ")}>
        {parts.map((p) => (
          <div
            key={p.key}
            title={`${p.name} · ${format(p.value)} · ${pct(p.value)}`}
            className="h-full min-w-[3px] rounded-full transition-[flex-grow] duration-500"
            style={{ flexGrow: p.value, flexBasis: 0, background: p.color }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5 text-[11.5px] text-ink-3" title={format(p.value)}>
            <span className="size-2 rounded-full" style={{ background: p.color }} />
            {p.name}
            <span className="tnum text-ink-2">{pct(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
