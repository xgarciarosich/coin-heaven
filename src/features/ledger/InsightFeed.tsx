import { useEffect, useState } from "react";
import { AlertTriangle, Lightbulb, Sparkles, X } from "lucide-react";
import { api } from "@/lib/ipc";
import { fmtBps, fmtMoney, fmtMoneyExact } from "@/lib/money";
import type { Insight } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import type { Dict } from "@/locales/en";

/** At most this many at once: a feed that is always full stops being read. */
const SHOWN = 3;

const monthOf = (t: Dict, ym: string) =>
  `${t.common.monthsLong[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`;

const dateOf = (t: Dict, iso: string) =>
  `${Number(iso.slice(8, 10))} ${t.common.months[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;

/** The sentence for a note: written here, from numbers worked out in Rust. */
export function sentence(t: Dict, i: Insight): { title: string; body: string } {
  const s = t.ledger.insights;
  const n = i.numbers;
  const w = i.words;
  switch (i.kind) {
    case "spending_spike":
      return {
        title: s.spikeTitle(w.category ?? "", monthOf(t, w.month ?? "")),
        body: s.spikeBody(fmtMoney(n.spent ?? 0), fmtMoney(n.usual ?? 0), fmtBps(n.overBps ?? 0, 0)),
      };
    case "price_rise":
      return {
        title: s.priceTitle(w.name ?? "", fmtBps(n.changeBps ?? 0, 0)),
        body: s.priceBody(fmtMoneyExact(n.from ?? 0), fmtMoneyExact(n.to ?? 0), dateOf(t, w.on ?? ""), fmtMoney(n.yearlyExtra ?? 0)),
      };
    case "budget_at_risk":
      return {
        title: s.budgetTitle(w.category ?? ""),
        body: s.budgetBody(fmtMoney(n.spent ?? 0), fmtMoney(n.budget ?? 0), fmtMoney(n.projected ?? 0)),
      };
    case "savings_rate":
      return (n.nowBps ?? 0) > (n.beforeBps ?? 0)
        ? { title: s.savingsUpTitle, body: s.savingsBody(fmtBps(n.nowBps ?? 0, 0), fmtBps(n.beforeBps ?? 0, 0)) }
        : { title: s.savingsDownTitle, body: s.savingsBody(fmtBps(n.nowBps ?? 0, 0), fmtBps(n.beforeBps ?? 0, 0)) };
    case "idle_cash":
      return {
        title: s.idleTitle(String(n.monthsCovered ?? 0)),
        body: s.idleBody(fmtMoney(n.liquid ?? 0), fmtMoney(n.monthlySpend ?? 0), String(n.bufferMonths ?? 6), fmtMoney(n.beyond ?? 0)),
      };
  }
}

/**
 * Up to three notes at the top of the overview. "Got it" hides a note until
 * its numbers change; it does not silence the subject.
 */
export function InsightFeed() {
  const t = useT();
  const s = t.ledger.insights;
  const [items, setItems] = useState<Insight[] | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    api
      .insightList()
      .then(setItems)
      .catch(() => setItems([]));
  }, []);

  if (!items || items.length === 0) return null;
  const shown = all ? items : items.slice(0, SHOWN);

  const dismiss = (i: Insight) => {
    setItems((list) => (list ?? []).filter((x) => x !== i));
    void api.insightDismiss(i).catch(() => undefined);
  };

  return (
    <section aria-label={s.title} className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="eyebrow">{s.title}</p>
        {items.length > SHOWN && (
          <button type="button" onClick={() => setAll((v) => !v)} className="text-[11.5px] text-ink-3 hover:text-ink">
            {all ? s.fewer : s.more(items.length - SHOWN)}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {shown.map((i) => {
          const { title, body } = sentence(t, i);
          const Icon = i.severity === "watch" ? AlertTriangle : i.severity === "good" ? Sparkles : Lightbulb;
          return (
            <article
              key={`${i.kind}:${i.subject}`}
              className={cn(
                "relative flex gap-3 rounded-[10px] border bg-surface p-4",
                i.severity === "watch" ? "border-brass/40" : i.severity === "good" ? "border-positive/30" : "border-rule",
              )}
            >
              <span
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full",
                  i.severity === "watch" ? "bg-brass-wash text-brass" : i.severity === "good" ? "bg-positive/10 text-positive" : "bg-surface-hi text-ink-3",
                )}
              >
                <Icon className="size-3.5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1 pr-4">
                <p className="text-[13px] leading-snug text-ink">{title}</p>
                <p className="mt-1 text-[12px] leading-[1.55] text-ink-2">{body}</p>
              </div>
              <button
                type="button"
                onClick={() => dismiss(i)}
                aria-label={s.gotIt}
                title={s.gotItHint}
                className="absolute top-2.5 right-2.5 rounded p-1 text-ink-3 hover:text-ink"
              >
                <X className="size-3" strokeWidth={2} />
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
