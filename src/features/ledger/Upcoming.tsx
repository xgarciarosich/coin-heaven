import { useEffect, useMemo, useState } from "react";
import { CalendarClock } from "lucide-react";
import { PanelBody } from "@/components/ui/panel";
import { Empty } from "@/components/ui/controls";
import { api } from "@/lib/ipc";
import { fmtMoneyExact } from "@/lib/money";
import type { Category, Recurring } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

/** How far ahead the list looks. */
export const HORIZON_DAYS = 60;

const MONTHS: Record<Recurring["every"], number> = {
  weekly: 0,
  fortnightly: 0,
  monthly: 1,
  quarterly: 3,
  "half-yearly": 6,
  yearly: 12,
};

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export interface Due {
  on: string;
  item: Recurring;
  overdue: boolean;
}

/**
 * Every payment the recurring ones say is coming, from today up to the
 * horizon. A payment whose expected day passed in the last two weeks without
 * a statement line is kept, marked late: it is usually only late.
 */
export function upcoming(items: Recurring[], today: Date, horizonDays = HORIZON_DAYS): Due[] {
  const todayIso = iso(today);
  const end = new Date(today);
  end.setDate(end.getDate() + horizonDays);
  const endIso = iso(end);
  // Late by more than a fortnight is not late, it has most likely stopped.
  const grace = new Date(today);
  grace.setDate(grace.getDate() - 14);
  const graceIso = iso(grace);
  const out: Due[] = [];
  for (const item of items) {
    if (!item.active) continue;
    const [y, m, d] = item.nextOn.split("-").map(Number) as [number, number, number];
    let k = 0;
    for (;;) {
      const at =
        MONTHS[item.every] === 0
          ? new Date(y, m - 1, d + k * (item.every === "weekly" ? 7 : 14))
          : // Same day of the month, clamped to the month's length.
            new Date(y, m - 1 + k * MONTHS[item.every], Math.min(d, new Date(y, m + k * MONTHS[item.every], 0).getDate()));
      const on = iso(at);
      if (on > endIso) break;
      if (on >= graceIso) out.push({ on, item, overdue: on < todayIso });
      k++;
      if (k > 60) break;
    }
  }
  return out.sort((a, b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}

export function UpcomingList({ categories }: { categories: Category[] }) {
  const t = useT();
  const m = t.ledger.manager;
  const [items, setItems] = useState<Recurring[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .recurringList()
      .then((r) => setItems(r.items))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const dues = useMemo(() => (items ? upcoming(items, new Date()) : []), [items]);
  const colour = useMemo(() => {
    const map = new Map(categories.map((c) => [c.name, c.color]));
    return (name: string | null) => (name ? (map.get(name) ?? null) : null);
  }, [categories]);
  const total = dues.reduce((n, d) => n + d.item.typicalMinor, 0);

  const days = useMemo(() => {
    const map = new Map<string, Due[]>();
    for (const d of dues) map.set(d.on, [...(map.get(d.on) ?? []), d]);
    return [...map.entries()];
  }, [dues]);

  if (error) return <PanelBody className="text-[12px] text-negative">{error}</PanelBody>;
  if (items === null) return <div className="h-40" />;
  if (dues.length === 0)
    return (
      <PanelBody>
        <Empty title={m.upcomingEmpty} body={m.upcomingEmptyBody} />
      </PanelBody>
    );

  return (
    <div className="space-y-3 px-3 pt-3 pb-3">
      <p className="px-1 text-[12px] text-ink-2">{m.upcomingLede(fmtMoneyExact(total), HORIZON_DAYS)}</p>
      {days.map(([on, list]) => (
        <section key={on} className="overflow-hidden rounded-[10px] border border-rule">
          <header className="flex items-center gap-3 bg-surface-hi px-3 py-2">
            <span className="eyebrow flex-1">
              {m.day(Number(on.slice(8, 10)), t.common.monthsLong[Number(on.slice(5, 7)) - 1] ?? "", on.slice(0, 4))}{" "}
              <span className="tnum">· {list.length}</span>
            </span>
            <span className="tnum pr-1 text-[12px] text-ink-2">
              {fmtMoneyExact(-list.reduce((n, d) => n + d.item.typicalMinor, 0))}
            </span>
          </header>
          <div className="divide-y divide-rule/70 bg-surface">
            {list.map((d) => {
              const tint = colour(d.item.categoryName) ?? "var(--ink-3)";
              return (
                <div key={d.item.key + d.on} className="flex items-center gap-3 px-3 py-2.5">
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full text-[12px] font-medium"
                    style={{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }}
                  >
                    {d.item.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] text-ink">{d.item.name}</span>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px]",
                          d.overdue ? "border-negative/40 text-negative" : "border-rule text-ink-3",
                        )}
                      >
                        <CalendarClock className="size-3" strokeWidth={1.75} />
                        {d.overdue ? m.overdue : m.scheduled}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-ink-3">
                      {t.ledger.recurring.rhythm[d.item.every] ?? d.item.every}
                      {d.item.varies && ` · ${t.ledger.recurring.varies}`}
                    </div>
                  </div>
                  <span className="hidden w-44 text-[11.5px] text-ink-2 md:block">
                    {d.item.categoryName ?? t.common.uncategorised}
                  </span>
                  <span className="tnum w-28 text-right text-[13px] text-ink">
                    {d.item.varies ? "≈ " : ""}
                    {fmtMoneyExact(-d.item.typicalMinor)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <p className="px-1 text-[11px] text-ink-3">{m.upcomingNote}</p>
    </div>
  );
}
