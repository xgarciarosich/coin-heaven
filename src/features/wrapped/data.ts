import { api } from "@/lib/ipc";
import type { Minor } from "@/lib/money";
import type { Category } from "@/lib/types";

/** Everything the year's cards say, worked out from the same data as the rest of the app. */
export interface Wrapped {
  year: number;
  income: Minor;
  spent: Minor; // positive
  kept: Minor;
  rateBps: number | null;
  txnCount: number;
  categorisedShare: number | null; // 0..1
  prev: { spent: Minor; kept: Minor; rateBps: number | null } | null;
  topCategory: { id: number | null; name: string; color: string | null; icon: string | null; spent: Minor; share: number } | null;
  categories: { name: string; color: string | null; icon: string | null; spent: Minor }[];
  topMerchant: { name: string; visits: number; spent: Minor } | null;
  months: { period: string; spent: Minor; kept: Minor }[];
  priciest: { period: string; spent: Minor } | null;
  calmest: { period: string; spent: Minor } | null;
  recurringYearly: Minor;
  topSubscription: { name: string; yearly: Minor } | null;
  netWorth: { from: Minor; to: Minor; fromOn: string; toOn: string } | null;
  goalsReached: string[];
}

const settled = <T,>(p: Promise<T>) => p.then((v) => v as T | null).catch(() => null);

/** Turn "COMPRA TARJETA 5487 MERCADONA VALENCIA" style names into something readable. */
export const tidyName = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase())
    .trim();

export async function loadWrapped(year: number, categories: Category[]): Promise<Wrapped> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const [sum, prevSum, pl, monthly, ledger, recurring, goals, snaps] = await Promise.all([
    api.cashflowSummary(from, to),
    settled(api.cashflowSummary(`${year - 1}-01-01`, `${year - 1}-12-31`)),
    api.plSummary(from, to),
    api.cashflowMonthly(from, to),
    settled(api.txnList({ from, to, limit: 5000 })),
    settled(api.recurringList()),
    settled(api.goalList()),
    settled(api.snapshotList()),
  ]);

  const byId = new Map(categories.map((c) => [c.id, c]));
  const spentLines = pl.lines
    .filter((l) => l.netMinor < 0 && l.categoryId !== null)
    .map((l) => ({ id: l.categoryId, name: l.categoryName, color: l.color, icon: byId.get(l.categoryId as number)?.icon ?? null, spent: -l.netMinor }))
    .sort((a, b) => b.spent - a.spent);
  const spentAll = spentLines.reduce((a, l) => a + l.spent, 0);
  const top = spentLines[0];

  // Shops: money out, moves between your own accounts left out. Bills that
  // come round on their own (power, rent, subscriptions) are not a place you
  // chose to go, so the recurring ones are left out too.
  const fold = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const billNames = (recurring?.items ?? []).map((r) => fold(r.name)).filter((n) => n.length >= 3);
  const isBill = (merchant: string) => {
    const m = fold(merchant);
    return billNames.some((n) => m.includes(n) || n.includes(m));
  };
  const shops = new Map<string, { visits: number; spent: number; months: Set<string> }>();
  let categorised = 0;
  const rows = ledger?.rows ?? [];
  for (const r of rows) {
    if (r.categoryId !== null || r.splitCount > 0) categorised++;
    if (r.isNeutralTransfer || r.amountMinor >= 0 || !r.merchant || isBill(r.merchant)) continue;
    const s = shops.get(r.merchant) ?? { visits: 0, spent: 0, months: new Set<string>() };
    s.visits++;
    s.months.add(r.bookedOn.slice(0, 7));
    s.spent += -r.amountMinor;
    shops.set(r.merchant, s);
  }
  // A regular is somewhere gone to more than once in some month: once a
  // month, every month, is how a bill behaves, whatever its name.
  const shop = [...shops.entries()]
    .filter(([, v]) => v.visits >= 3 && v.months.size < v.visits)
    .sort((a, b) => b[1].visits - a[1].visits || b[1].spent - a[1].spent)[0];

  const months = monthly.map((m) => ({ period: m.period, spent: -m.expenseMinor, kept: m.netMinor }));
  const active = months.filter((m) => m.spent > 0);
  const priciest = active.length ? active.reduce((a, b) => (b.spent > a.spent ? b : a)) : null;
  const calmest = active.length > 1 ? active.reduce((a, b) => (b.spent < a.spent ? b : a)) : null;

  const subs = (recurring?.items ?? []).filter((r) => r.active).sort((a, b) => b.yearlyMinor - a.yearlyMinor);

  // Net worth across the year: the last update on or before the year began,
  // else the first one inside it, to the last one inside it.
  const list = (snaps ?? []).slice().sort((a, b) => a.takenOn.localeCompare(b.takenOn));
  const start = [...list].reverse().find((s) => s.takenOn < from) ?? list.find((s) => s.takenOn >= from && s.takenOn <= to);
  const end = [...list].reverse().find((s) => s.takenOn <= to && s.takenOn >= from);
  const netWorth = start && end && start !== end ? { from: start.netWorthMinor, to: end.netWorthMinor, fromOn: start.takenOn, toOn: end.takenOn } : null;

  const reached = (goals?.goals ?? []).filter((g) => g.status === "done" || (g.status === "active" && g.progressBps >= 10_000)).map((g) => g.name);

  return {
    year,
    income: sum.incomeMinor,
    spent: -sum.expenseMinor,
    kept: sum.netMinor,
    rateBps: sum.savingsRateBps,
    txnCount: sum.transactionCount,
    categorisedShare: rows.length ? categorised / rows.length : null,
    prev: prevSum && (prevSum.incomeMinor !== 0 || prevSum.expenseMinor !== 0) ? { spent: -prevSum.expenseMinor, kept: prevSum.netMinor, rateBps: prevSum.savingsRateBps } : null,
    topCategory: top ? { ...top, share: spentAll > 0 ? top.spent / spentAll : 0 } : null,
    categories: spentLines.slice(0, 5),
    topMerchant: shop ? { name: tidyName(shop[0]), visits: shop[1].visits, spent: shop[1].spent } : null,
    months,
    priciest,
    calmest,
    recurringYearly: recurring?.yearlyMinor ?? 0,
    topSubscription: subs[0] ? { name: tidyName(subs[0].name), yearly: subs[0].yearlyMinor } : null,
    netWorth,
    goalsReached: reached,
  };
}
