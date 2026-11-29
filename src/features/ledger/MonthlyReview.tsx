import { useEffect, useState } from "react";
import { ArrowLeftRight, ArrowRight, ClipboardCheck, Landmark, Lightbulb, Shapes, X, type LucideIcon } from "lucide-react";
import { api } from "@/lib/ipc";
import { useT } from "@/lib/i18n";

const KEY = (ym: string) => `coinheaven.review.${ym}`;
const thisMonth = () => new Date().toISOString().slice(0, 7);

interface Counts {
  review: number;
  matches: number;
  netWorthDue: boolean;
  insights: number;
}

/**
 * The month's tidy-up, as a short checklist: lines waiting for a category,
 * pairs waiting for a decision, a net worth that is due, notes worth a look.
 * Each item opens the place where it is done. It only shows when there is
 * something to do, and can be put away until next month.
 */
export function MonthlyReview({
  onReview,
  onMatches,
  onNetWorth,
  onInsights,
}: {
  onReview: () => void;
  onMatches: () => void;
  onNetWorth: (() => void) | undefined;
  onInsights: () => void;
}) {
  const t = useT();
  const m = t.ledger.review;
  const [counts, setCounts] = useState<Counts | null>(null);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY(thisMonth())) === "done";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (hidden) return;
    // Each count stands on its own: one that fails is left out, not the card.
    const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
    Promise.all([
      safe(api.txnList({ needsReview: true, limit: 1 }).then((l) => l.total), 0),
      safe(api.matchingPendingTransfers().then((x) => x.length), 0),
      safe(api.matchingPendingSplits().then((x) => x.length), 0),
      safe(api.snapshotPrompt().then((p) => p.due), false),
      safe(api.insightList().then((x) => x.length), 0),
    ]).then(([review, transfers, splits, netWorthDue, insights]) =>
      setCounts({ review, matches: transfers + splits, netWorthDue, insights }),
    );
  }, [hidden]);

  if (hidden || !counts) return null;
  const items = [
    counts.review > 0 && { key: "review", Icon: Shapes, text: m.uncategorised(counts.review), go: onReview },
    counts.matches > 0 && { key: "matches", Icon: ArrowLeftRight, text: m.matches(counts.matches), go: onMatches },
    counts.netWorthDue && onNetWorth && { key: "nw", Icon: Landmark, text: m.netWorth, go: onNetWorth },
    counts.insights > 0 && { key: "insights", Icon: Lightbulb, text: m.insights(counts.insights), go: onInsights },
  ].filter((x): x is { key: string; Icon: LucideIcon; text: string; go: () => void } => !!x);
  if (items.length === 0) return null;

  const month = t.common.monthsLong[new Date().getMonth()] ?? "";
  return (
    <section aria-label={m.title(month)} className="rounded-[10px] border border-rule bg-surface p-4">
      <div className="mb-2.5 flex items-center gap-2.5">
        <span className="grid size-7 place-items-center rounded-full bg-brass-wash text-brass">
          <ClipboardCheck className="size-3.5" strokeWidth={1.75} />
        </span>
        <p className="flex-1 text-[13px] text-ink">{m.title(month)}</p>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(KEY(thisMonth()), "done");
            } catch {
              /* shown again next time; nothing lost */
            }
            setHidden(true);
          }}
          className="flex items-center gap-1 rounded px-1.5 py-1 text-[11.5px] text-ink-3 hover:text-ink"
        >
          <X className="size-3" strokeWidth={2} />
          {m.later}
        </button>
      </div>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.key}>
            <button
              type="button"
              onClick={i.go}
              className="group flex w-full items-center gap-2 rounded-md border border-rule px-3 py-2 text-left text-[12.5px] text-ink-2 transition-colors hover:border-brass/50 hover:text-ink"
            >
              <i.Icon className="size-3.5 shrink-0 text-ink-3 group-hover:text-brass" strokeWidth={1.75} aria-hidden />
              <span className="flex-1">{i.text}</span>
              <ArrowRight className="size-3 text-ink-3 transition-transform group-hover:translate-x-0.5" strokeWidth={1.75} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
