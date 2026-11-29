import { useCallback, useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { WrappedView } from "@/features/wrapped/WrappedView";
import { CompareView } from "./CompareView";
import { Banner, PageHead, Segmented, SelectField } from "@/components/ui/controls";
import { api } from "@/lib/ipc";
import type {
  Account,
  Batch,
  CashflowSummary,
  Category,
  EventItem,
  Matrix,
  ModuleToggles,
  PeriodTotals,
  PlSummary,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { ImportView } from "@/features/import/ImportView";
import { BudgetsView } from "./BudgetsView";
import { MonthlyPlan } from "./MonthlyPlan";
import { RecurringView } from "./RecurringView";
import { CashFlowAnalytics } from "./CashFlowAnalytics";
import { TransactionManager, type TxnFocus } from "./TransactionManager";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
type SubTab = "overview" | "plan" | "transactions" | "import";
type OverviewView = "happened" | "budget" | "recurring" | "compare";
const VIEW_KEY = "coinheaven.overview.view";

/**
 * Module 2 — everything that happens to a transaction.
 *
 * The page opens on the analytics, because the question someone arrives with
 * is "how is it going", not "what shall I load". Importing is a tab here
 * rather than its own destination in the sidebar: the act of loading a
 * statement sits beside the only screens that show what loading it did.
 */
export function LedgerView({
  modules,
  onOpenWealth,
}: {
  modules: ModuleToggles | null;
  onOpenWealth?: () => void;
}) {
  const t = useT();
  const showImport = modules?.import ?? true;
  const showLedger = modules?.ledger ?? true;
  const [sub, setSubState] = useState<SubTab>(showLedger ? "overview" : "import");
  // Set when another view sends the person to particular transactions;
  // dropped as soon as they move elsewhere.
  const [focus, setFocus] = useState<TxnFocus | null>(null);
  const [wrapped, setWrapped] = useState(false);
  // December and January are when a year in review is wanted.
  const season = [11, 0].includes(new Date().getMonth());
  const setSub = (s: SubTab) => {
    setFocus(null);
    setSubState(s);
  };
  // Both views of the overview are an analysis of a year or a month; which
  // one someone wants is theirs to remember.
  const [view, setViewState] = useState<OverviewView>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      return v === "budget" || v === "recurring" || v === "compare" ? v : "happened";
    } catch {
      return "happened";
    }
  });
  const setView = (v: OverviewView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* a view that is not remembered is still a view */
    }
  };

  const [categories, setCategories] = useState<Category[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState<number>(new Date().getFullYear());

  const [pl, setPl] = useState<PlSummary | null>(null);
  const [summary, setSummary] = useState<CashflowSummary | null>(null);
  const [monthly, setMonthly] = useState<PeriodTotals[]>([]);
  const [yearly, setYearly] = useState<PeriodTotals[]>([]);
  const [matrix, setMatrix] = useState<Matrix | null>(null);

  const range = useMemo(
    () => ({ from: `${year}-01-01`, to: `${year}-12-31` }),
    [year],
  );

  const loadStatic = useCallback(() => {
    Promise.all([
      api.categoryList(),
      api.eventList(),
      api.accountList(),
      api.txnYears(),
      api.importBatches(),
    ])
      .then(([c, e, a, ys, bs]) => {
        setCategories(c);
        setEvents(e);
        setAccounts(a);
        setBatches(bs);
        // The years with data, plus this one: a budget for a year that has
        // only just begun has to be writable before its first statement.
        const now = new Date().getFullYear();
        setYears(ys.includes(now) ? ys : [now, ...ys].sort((a, b) => b - a));
        // Land on a year that actually has data rather than an empty current year.
        if (ys.length > 0 && !ys.includes(year)) setYear(ys[0]!);
      })
      .catch((e: unknown) => setError(msg(e)));
  }, [year]);

  // The analytics; the transaction list loads its own lines.
  const loadData = useCallback(() => {
    const { from, to } = range;
    Promise.all([
      api.plSummary(from, to),
      api.cashflowSummary(from, to),
      api.cashflowMonthly(from, to),
      api.cashflowYearly(),
      api.plMatrix(year),
    ])
      .then(([p, s, m, y, mx]) => {
        setPl(p);
        setSummary(s);
        setMonthly(m);
        setYearly(y);
        setMatrix(mx);
      })
      .catch((e: unknown) => setError(msg(e)));
  }, [range, year]);

  useEffect(loadStatic, [loadStatic]);
  useEffect(() => {
    const t = setTimeout(loadData, 150);
    return () => clearTimeout(t);
  }, [loadData]);

  const refreshAll = () => {
    loadStatic();
    loadData();
  };

  return (
    <div className="min-w-0">
      <PageHead title={t.ledger.title} lede={t.ledger.lede} />

      <div className="space-y-5 px-10 pb-12">
        {error && <Banner tone="bad">{error}</Banner>}

        <div className="flex items-center gap-1 border-b border-rule">
          {(
            [
              ["overview", t.ledger.tabs.overview],
              ["plan", t.ledger.tabs.plan],
              ["transactions", t.ledger.tabs.transactions],
              ["import", t.ledger.tabs.import],
            ] as const
          )
            .filter(([id]) => (id === "import" ? showImport : showLedger))
            .map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSub(id)}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-[12.5px] transition-colors",
                sub === id
                  ? "border-brass text-ink"
                  : "border-transparent text-ink-3 hover:text-ink",
              )}
            >
                {label}
              </button>
            ))}
        </div>

        {sub === "overview" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Recurring payments are read over the whole history, so there
                is no year to pick. */}
            {view !== "recurring" && view !== "compare" ? (
              <div className="flex items-center gap-3">
              <label className="flex items-center gap-2">
                  <span className="eyebrow">{t.ledger.year}</span>
                  <SelectField className="w-28" value={year} onChange={(e) => setYear(Number(e.currentTarget.value))}>
                    {(years.length > 0 ? years : [year]).map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </SelectField>
                </label>
                <button
                  type="button"
                  onClick={() => setWrapped(true)}
                  title={t.wrapped.openHint}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] transition-colors",
                    season
                      ? "bg-ink text-surface hover:bg-ink/85"
                      : "border border-rule text-ink-2 hover:border-brass/50 hover:text-ink",
                  )}
                >
                  <Sparkles className="size-3.5 text-brass" strokeWidth={1.75} />
                  {t.wrapped.open(year)}
                </button>
              </div>
            ) : (
              <span />
            )}
            <div className="w-[34rem] max-w-full">
              <Segmented
                options={[
                  ["happened", t.ledger.views.happened],
                  ["budget", t.ledger.views.budget],
                  ["recurring", t.ledger.views.recurring],
                  ["compare", t.ledger.views.compare],
                ]}
                value={view}
                onChange={setView}
              />
            </div>
          </div>
        )}

        {sub === "import" ? (
          <ImportView embedded onImported={refreshAll} />
        ) : sub === "plan" ? (
          <MonthlyPlan />
        ) : sub === "overview" && view === "compare" ? (
          <CompareView
            years={years}
            categories={categories}
            onOpen={(f) => {
              setSubState("transactions");
              setFocus(f);
            }}
          />
        ) : sub === "overview" && view === "recurring" ? (
          <RecurringView />
        ) : sub === "overview" && view === "budget" ? (
          <BudgetsView year={year} categories={categories} onChanged={refreshAll} />
        ) : sub === "overview" ? (
          <CashFlowAnalytics
            categories={categories}
            summary={summary}
            monthly={monthly}
            yearly={yearly}
            pl={pl}
            matrix={matrix}
          />
        ) : (
          <TransactionManager
            year={year}
            years={years}
            onYear={setYear}
            categories={categories}
            events={events}
            accounts={accounts}
            batches={batches}
            onChanged={refreshAll}
            onImport={() => setSub("import")}
            onOverview={() => {
              setView("happened");
              setSub("overview");
            }}
            onOpenWealth={onOpenWealth}
            focus={focus}
            onClearFocus={() => setFocus(null)}
          />
        )}
      </div>
      {wrapped && <WrappedView year={year} categories={categories} onClose={() => setWrapped(false)} />}
    </div>
  );
}
