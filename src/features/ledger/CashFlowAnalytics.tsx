import { useMemo } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { Panel, PanelBody, PanelHead } from "@/components/ui/panel";
import { fmtBps, fmtMajor, fmtMoney, minorToMajor } from "@/lib/money";
import type { CashflowSummary, Category, Matrix, PeriodTotals, PlSummary } from "@/lib/types";
import { InsightFeed } from "./InsightFeed";
import { CategoryBadge } from "@/lib/categoryIcons";
import { CategoryMatrix } from "./CategoryMatrix";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { MonthKeptChart, YearRowsChart } from "./CashFlowCharts";


export function CashFlowAnalytics({
  summary,
  monthly,
  yearly,
  pl,
  matrix,
  categories,
}: {
  categories: Category[];
  summary: CashflowSummary | null;
  monthly: PeriodTotals[];
  yearly: PeriodTotals[];
  pl: PlSummary | null;
  matrix: Matrix | null;
}) {
  const t = useT();
  const monthlyData = useMemo(
    () =>
      monthly.map((m) => ({
        label: t.common.months[Number(m.period.slice(5, 7)) - 1] ?? m.period,
        income: minorToMajor(m.incomeMinor),
        // Charted as a positive height; the axis label says "spent".
        expense: Math.abs(minorToMajor(m.expenseMinor)),
        net: minorToMajor(m.netMinor),
      })),
    [monthly, t],
  );

  const spend = useMemo(
    () =>
      (pl?.lines ?? [])
        .filter((l) => l.netMinor < 0)
        .map((l) => ({
          name: l.categoryId === null ? t.common.uncategorised : l.categoryName,
          value: Math.abs(minorToMajor(l.netMinor)),
          color: l.color ?? "var(--brass)",
          icon: categories.find((c) => c.id === l.categoryId)?.icon ?? null,
        }))
        .sort((a, b) => b.value - a.value),
    [pl, t, categories],
  );
  const icons = useMemo(() => new Map(categories.map((c) => [c.id, c.icon])), [categories]);
  const spentTotal = spend.reduce((a, x) => a + x.value, 0);

  const yearlyData = useMemo(
    () =>
      yearly.map((y) => ({
        label: y.period,
        income: minorToMajor(y.incomeMinor),
        expense: Math.abs(minorToMajor(y.expenseMinor)),
        net: minorToMajor(y.netMinor),
      })),
    [yearly],
  );

  return (
    <div className="space-y-5">
      <InsightFeed />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi
          label={t.ledger.analytics.moneyIn}
          value={summary ? fmtMoney(summary.incomeMinor) : null}
          tone="positive"
        />
        <Kpi
          label={t.ledger.analytics.moneyOut}
          value={summary ? fmtMoney(summary.expenseMinor) : null}
        />
        <Kpi
          label={t.ledger.analytics.kept}
          value={summary ? fmtMoney(summary.netMinor) : null}
          sub={
            !summary
              ? undefined
              : summary.savingsRateBps != null
                ? t.ledger.analytics.keptShare(fmtBps(summary.savingsRateBps, 0))
                : t.ledger.analytics.noIncome
          }
          tone={summary && summary.netMinor < 0 ? "negative" : "positive"}
        />
      </div>

      <CategoryMatrix matrix={matrix} icons={icons} />

      <MonthKeptChart data={monthlyData} />

      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[3fr_2fr]">
        <Panel>
          <PanelHead label={t.ledger.analytics.whereItWent} />
          <PanelBody>
            {spend.length === 0 ? (
              <p className="text-[12px] text-ink-3">{t.ledger.analytics.nothingSpent}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-6">
                <div className="relative h-[190px] w-[190px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={spend}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={74}
                        outerRadius={88}
                        paddingAngle={1.2}
                        cornerRadius={4}
                        stroke="none"
                      >
                        {spend.map((s) => (
                          <Cell key={s.name} fill={s.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        content={({ active, payload }) => {
                          const p = payload?.[0];
                          if (!active || !p) return null;
                          const total = spend.reduce((a, x) => a + x.value, 0);
                          const v = Number(p.value);
                          return (
                            <div className="rounded-lg border border-rule bg-surface px-3 py-2 text-[12px] shadow-card">
                              <p className="flex items-center gap-1.5 text-ink">
                                <span
                                  className="size-2 rounded-full"
                                  style={{ background: String(p.payload?.color ?? "var(--brass)") }}
                                />
                                {String(p.name ?? p.payload?.name ?? "")}
                              </p>
                              <p className="tnum mt-0.5 text-ink-2">
                                {fmtMajor(v)}
                                {total > 0 && ` · ${Math.round((v / total) * 100)} %`}
                              </p>
                            </div>
                          );
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[11px] text-ink-3">{t.ledger.analytics.totalSpent}</span>
                    <span className="tnum mt-0.5 text-[18px] text-ink">{fmtMajor(spentTotal)}</span>
                  </div>
                </div>
                <div className="min-w-[16rem] flex-1 overflow-hidden rounded-[10px] border border-rule">
                  <div className="flex items-center gap-2 bg-surface-hi px-3 py-1.5">
                    <span className="eyebrow flex-1">{t.ledger.analytics.categoriesCount(spend.length)}</span>
                    <span className="eyebrow w-24 text-right">{t.ledger.analytics.value}</span>
                    <span className="eyebrow w-12 text-right">{t.ledger.analytics.weight}</span>
                  </div>
                  <ul className="max-h-[230px] divide-y divide-rule/70 overflow-y-auto">
                    {spend.map((s) => (
                      <li key={s.name} className="flex items-center gap-2.5 px-3 py-2 text-[12px]">
                        <CategoryBadge name={s.name} icon={s.icon} color={s.color} size="sm" />
                        <span className="min-w-0 flex-1 truncate text-ink">{s.name}</span>
                        <span className="tnum w-24 text-right text-ink">{fmtMajor(s.value)}</span>
                        <span className="tnum w-12 text-right text-ink-3">
                          {spentTotal > 0 ? `${((s.value / spentTotal) * 100).toFixed(1)}%` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </PanelBody>
        </Panel>

        <YearRowsChart data={yearlyData} />
      </div>

      {pl && pl.uncategorisedCount > 0 && (
        <p className="text-[11.5px] text-ink-3">
          {t.ledger.analytics.uncategorised(pl.uncategorisedCount)}
        </p>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string | null;
  sub?: string | undefined;
  tone?: "positive" | "negative";
}) {
  return (
    <div className="rounded-[10px] border border-rule bg-surface px-5 py-4">
      <p className="eyebrow">{label}</p>
      <p
        className={cn(
          "tnum mt-2 text-[22px] leading-none text-ink",
          tone === "positive" && "text-positive",
          tone === "negative" && "text-negative",
        )}
      >
        {value ?? <Skeleton className="h-[22px] w-28" />}
      </p>
      {sub && <p className="mt-1.5 text-[11px] text-ink-3">{sub}</p>}
    </div>
  );
}
