import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Panel, PanelBody, PanelHead } from "@/components/ui/panel";
import { Segmented, SelectField } from "@/components/ui/controls";
import { Skeleton, SkeletonRows } from "@/components/ui/skeleton";
import { CategoryBadge } from "@/lib/categoryIcons";
import { api } from "@/lib/ipc";
import { useT } from "@/lib/i18n";
import { fmtBps, fmtDecimal, fmtMoney } from "@/lib/money";
import type { CashflowSummary, Category, PlSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { TxnFocus } from "./TransactionManager";

type Mode = "month" | "year" | "ytd";
interface Period {
  from: string;
  to: string;
  label: string;
}
interface Side {
  sum: CashflowSummary;
  pl: PlSummary;
}

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** "2026-09" shifted by whole months. */
const shift = (ym: string, months: number) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};

/**
 * Two periods side by side: a month against another, a year against another,
 * or this year so far against the same stretch of an earlier one. Every figure
 * comes from the same totals the rest of Cash flow reads, so the two halves
 * here always agree with the overview.
 */
export function CompareView({
  years,
  categories,
  onOpen,
}: {
  years: number[];
  categories: Category[];
  /** Show the transactions behind one category in one of the two periods. */
  onOpen: (focus: TxnFocus) => void;
}) {
  const t = useT();
  const c = t.ledger.compare;
  const now = new Date();
  const thisYear = now.getFullYear();
  const lastFullMonth = shift(`${thisYear}-${pad(now.getMonth() + 1)}`, -1);

  const [mode, setMode] = useState<Mode>("month");
  const [monthA, setMonthA] = useState(lastFullMonth);
  const [monthB, setMonthB] = useState(shift(lastFullMonth, -1));
  const yearList = years.length > 0 ? years : [thisYear, thisYear - 1];
  const [yearA, setYearA] = useState(yearList[0] ?? thisYear);
  const [yearB, setYearB] = useState(yearList[1] ?? (yearList[0] ?? thisYear) - 1);

  const monthLabel = (ym: string) => {
    const [y, m] = ym.split("-").map(Number) as [number, number];
    return `${t.common.monthsLong[m - 1] ?? ""} ${y}`;
  };
  const today = `${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const todayLabel = `${now.getDate()} ${t.common.months[now.getMonth()] ?? ""}`;

  const [a, b] = useMemo((): [Period, Period] => {
    const month = (ym: string): Period => {
      const [y, m] = ym.split("-").map(Number) as [number, number];
      return { from: `${ym}-01`, to: `${ym}-${pad(lastDay(y, m))}`, label: monthLabel(ym) };
    };
    if (mode === "month") return [month(monthA), month(monthB)];
    if (mode === "year")
      return [
        { from: `${yearA}-01-01`, to: `${yearA}-12-31`, label: String(yearA) },
        { from: `${yearB}-01-01`, to: `${yearB}-12-31`, label: String(yearB) },
      ];
    // 29 February only exists some years; the 28th stands in for it.
    const md = (y: number) => (today === "02-29" && lastDay(y, 2) === 28 ? "02-28" : today);
    return [
      { from: `${yearA}-01-01`, to: `${yearA}-${md(yearA)}`, label: String(yearA) },
      { from: `${yearB}-01-01`, to: `${yearB}-${md(yearB)}`, label: String(yearB) },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, monthA, monthB, yearA, yearB, t]);

  const [data, setData] = useState<[Side, Side] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    const side = (p: Period) =>
      Promise.all([api.cashflowSummary(p.from, p.to), api.plSummary(p.from, p.to)]).then(([sum, pl]) => ({ sum, pl }));
    Promise.all([side(a), side(b)])
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setError(String((e as { message?: string })?.message ?? e)));
    return () => {
      live = false;
    };
  }, [a, b]);

  const icons = useMemo(() => new Map(categories.map((x) => [x.id, x.icon])), [categories]);

  const rows = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, { id: number | null; name: string; color: string | null; a: number; b: number }>();
    const add = (side: "a" | "b", pl: PlSummary) => {
      for (const l of pl.lines) {
        const key = String(l.categoryId);
        const r = map.get(key) ?? { id: l.categoryId, name: l.categoryId === null ? t.common.uncategorised : l.categoryName, color: l.color, a: 0, b: 0 };
        r[side] += l.netMinor;
        map.set(key, r);
      }
    };
    add("a", data[0].pl);
    add("b", data[1].pl);
    return [...map.values()].filter((r) => r.a !== 0 || r.b !== 0).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b));
  }, [data, t]);
  const peak = Math.max(1, ...rows.map((r) => Math.abs(r.a - r.b)));

  const picker = (
    <div className="flex flex-wrap items-center gap-2">
      {mode === "month" ? (
        <>
          <MonthInput value={monthA} onChange={setMonthA} />
          <span className="text-[12px] text-ink-3">{c.against}</span>
          <MonthInput value={monthB} onChange={setMonthB} />
          <QuickButton onClick={() => setMonthB(shift(monthA, -1))} active={monthB === shift(monthA, -1)}>
            {c.prevMonth}
          </QuickButton>
          <QuickButton onClick={() => setMonthB(shift(monthA, -12))} active={monthB === shift(monthA, -12)}>
            {c.lastYear}
          </QuickButton>
        </>
      ) : (
        <>
          <YearSelect years={yearList} value={yearA} onChange={setYearA} />
          <span className="text-[12px] text-ink-3">{c.against}</span>
          <YearSelect years={yearList} value={yearB} onChange={setYearB} />
        </>
      )}
    </div>
  );

  const spentA = data ? data[0].sum.expenseMinor : 0;
  const spentB = data ? data[1].sum.expenseMinor : 0;
  // Money out is negative; a larger magnitude is more spent.
  const spentMore = Math.abs(spentA) - Math.abs(spentB);
  const headline = !data
    ? null
    : Math.abs(spentMore) < Math.max(100_00, Math.abs(spentB) * 0.02)
      ? c.same(a.label, b.label)
      : c.sentence(spentMore > 0, fmtMoney(Math.abs(spentMore)), a.label, b.label);

  return (
    <div className="space-y-5">
      <Panel>
        <PanelBody className="flex flex-wrap items-center justify-between gap-3">
          {picker}
          <div className="w-[20rem] max-w-full">
            <Segmented
              options={[
                ["month", c.month],
                ["year", c.year],
                ["ytd", c.ytd],
              ]}
              value={mode}
              onChange={setMode}
            />
          </div>
        </PanelBody>
      </Panel>

      {error && <p className="text-[12px] text-negative">{error}</p>}

      <div>
        <p className="display text-[22px] leading-snug text-ink">{headline ?? <Skeleton className="h-7 w-2/3" />}</p>
        {mode === "ytd" && <p className="mt-1 text-[12px] text-ink-3">{c.ytdNote(todayLabel)}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={c.income} a={data?.[0].sum.incomeMinor} b={data?.[1].sum.incomeMinor} good="up" fmt={fmtMoney} />
        <Kpi label={c.spending} a={data?.[0].sum.expenseMinor} b={data?.[1].sum.expenseMinor} good="up" fmt={fmtMoney} />
        <Kpi label={c.kept} a={data?.[0].sum.netMinor} b={data?.[1].sum.netMinor} good="up" fmt={fmtMoney} />
        <Kpi
          label={c.rate}
          a={data ? data[0].sum.savingsRateBps : undefined}
          b={data ? data[1].sum.savingsRateBps : undefined}
          good="up"
          fmt={(v) => fmtBps(v, 0)}
          diff={(d) => c.points(fmtDecimal(d / 100, 0))}
        />
      </div>

      <Panel>
        <PanelHead label={c.categories} />
        {!data ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <PanelBody>
            <p className="text-[12px] text-ink-3">{c.nothing}</p>
          </PanelBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[12.5px]">
              <thead>
                <tr className="border-b border-rule">
                  <th className="eyebrow px-5 py-2 text-left font-normal">{c.category}</th>
                  <th className="eyebrow w-32 whitespace-nowrap px-3 py-2 text-right font-normal">{a.label}</th>
                  <th className="eyebrow w-32 whitespace-nowrap px-3 py-2 text-right font-normal">{b.label}</th>
                  <th className="eyebrow w-[34%] px-3 py-2 text-center font-normal">{c.change}</th>
                  <th className="w-24 px-5 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-rule/70">
                {rows.map((r) => {
                  const d = r.a - r.b;
                  const width = `${(Math.abs(d) / peak) * 50}%`;
                  const pct = r.b !== 0 ? ((Math.abs(r.a) - Math.abs(r.b)) / Math.abs(r.b)) * 100 : null;
                  return (
                    <tr key={String(r.id)} className="hover:bg-surface-hi/60">
                      <td className="px-5 py-2">
                        <span className="flex items-center gap-2.5">
                          <CategoryBadge name={r.id === null ? null : r.name} icon={r.id === null ? null : (icons.get(r.id) ?? null)} color={r.color} size="sm" />
                          <span className="truncate text-ink">{r.name}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <AmountLink id={r.id} p={a} value={r.a} strong onOpen={onOpen} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <AmountLink id={r.id} p={b} value={r.b} onOpen={onOpen} />
                      </td>
                      <td className="px-3 py-2">
                        {/* Better is green and to the right: more coming in, or less going out. */}
                        <div className="relative h-2.5">
                          <span className="absolute inset-y-0 left-1/2 w-px bg-rule" />
                          {d !== 0 && (
                            <span
                              className={cn("absolute inset-y-0 rounded-full", d > 0 ? "left-1/2 bg-positive/70" : "right-1/2 bg-negative/70")}
                              style={{ width }}
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-2 text-right">
                        {d === 0 ? (
                          <span className="text-ink-3">—</span>
                        ) : (
                          <>
                            <span className={cn("tnum block", d > 0 ? "text-positive" : "text-negative")}>
                              {d > 0 ? "+" : ""}
                              {fmtMoney(d)}
                            </span>
                            <span className="tnum block text-[11px] text-ink-3">
                              {r.b === 0 ? c.noBefore : r.a === 0 ? c.gone : pct !== null ? `${pct > 0 ? "+" : ""}${fmtDecimal(pct, 0)}%` : ""}
                            </span>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function Kpi({
  label,
  a,
  b,
  fmt,
  diff,
}: {
  label: string;
  a: number | null | undefined;
  b: number | null | undefined;
  good: "up";
  fmt: (v: number) => string;
  diff?: (d: number) => string;
}) {
  const t = useT();
  const loading = a === undefined;
  const d = a != null && b != null ? a - b : null;
  return (
    <div className="rounded-[10px] border border-rule bg-surface px-5 py-4">
      <p className="eyebrow">{label}</p>
      <p className="tnum mt-2 text-[22px] leading-none text-ink">
        {loading ? <Skeleton className="h-[22px] w-24" /> : a == null ? "—" : fmt(a)}
      </p>
      {!loading && (
        <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px]">
          {d !== null && d !== 0 && (
            <span className={cn("tnum inline-flex items-center gap-0.5", d > 0 ? "text-positive" : "text-negative")}>
              {d > 0 ? <ArrowUp className="size-3" strokeWidth={2} /> : <ArrowDown className="size-3" strokeWidth={2} />}
              {diff ? diff(Math.abs(d)) : fmt(Math.abs(d))}
            </span>
          )}
          <span className="tnum text-ink-3">{t.ledger.compare.was(b == null ? "—" : fmt(b))}</span>
        </p>
      )}
    </div>
  );
}

function MonthInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="month"
      value={value}
      onChange={(e) => e.currentTarget.value && onChange(e.currentTarget.value)}
      className="tnum rounded-md border border-rule bg-surface px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-brass"
    />
  );
}

function YearSelect({ years, value, onChange }: { years: number[]; value: number; onChange: (v: number) => void }) {
  return (
    <SelectField className="w-24" value={value} onChange={(e) => onChange(Number(e.currentTarget.value))}>
      {years.map((y) => (
        <option key={y} value={y}>
          {y}
        </option>
      ))}
    </SelectField>
  );
}

function QuickButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-2.5 py-1 text-[11.5px] transition-colors",
        active ? "border-brass/50 bg-brass-wash text-ink" : "border-rule text-ink-3 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

/** An amount that opens the transactions behind it. Lines without a category have no filter to open. */
function AmountLink({
  id,
  p,
  value,
  strong,
  onOpen,
}: {
  id: number | null;
  p: Period;
  value: number;
  strong?: boolean;
  onOpen: (f: TxnFocus) => void;
}) {
  const t = useT();
  const cls = cn("tnum", strong ? "text-ink" : "text-ink-3");
  if (id === null || value === 0) return <span className={cls}>{fmtMoney(value)}</span>;
  return (
    <button
      type="button"
      title={t.ledger.compare.open(p.label)}
      onClick={() => onOpen({ categoryId: id, from: p.from, to: p.to, label: p.label })}
      className={cn(cls, "rounded px-1 underline decoration-rule decoration-dotted underline-offset-4 hover:text-brass hover:decoration-brass")}
    >
      {fmtMoney(value)}
    </button>
  );
}
