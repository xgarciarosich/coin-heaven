import { useState } from "react";
import { Panel, PanelBody, PanelHead } from "@/components/ui/panel";
import { fmtAxis, fmtMajor } from "@/lib/money";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type PeriodRow = { label: string; income: number; expense: number; net: number };

const W = 760;

/**
 * Month by month, led by what was kept: one brass bar per month (red when the
 * month spent more than came in), the average as a dashed line, and money in
 * and out written underneath like a small table. Hand-drawn SVG so the labels
 * sit exactly under their bars.
 */
export function MonthKeptChart({ data }: { data: PeriodRow[] }) {
  const t = useT();
  const a = t.ledger.analytics;
  const [hover, setHover] = useState<number | null>(null);
  const peak = Math.max(1, ...data.map((d) => Math.abs(d.net)));
  const negPeak = Math.max(0, ...data.map((d) => -d.net));
  const tall = 130;
  const k = tall / peak;
  const zero = 22 + Math.max(0, ...data.map((d) => d.net)) * k;
  const below = zero + negPeak * k + (negPeak > 0 ? 18 : 0);
  const H = below + 64;
  const slot = (W - 20) / Math.max(1, data.length);
  const bw = Math.min(34, slot * 0.6);
  const avg = data.reduce((s, d) => s + d.net, 0) / Math.max(1, data.length);

  return (
    <Panel>
      <PanelHead label={a.monthByMonth} />
      <PanelBody className="pt-3">
        <p className="mb-2 text-[11.5px] text-ink-3">{a.keptNote(fmtMajor(avg))}</p>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={a.monthByMonth}>
          <line x1={10} x2={W - 10} y1={zero} y2={zero} stroke="var(--rule)" />
          {data.map((d, i) => {
            const cx = 10 + i * slot + slot / 2;
            const x = cx - bw / 2;
            const h = Math.max(2, Math.abs(d.net) * k);
            const neg = d.net < 0;
            const on = hover === i;
            return (
              <g
                key={i}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                opacity={hover === null || on ? 1 : 0.5}
              >
                <title>{`${d.label} · ${a.in} ${fmtMajor(d.income)} · ${a.out} ${fmtMajor(d.expense)} · ${a.kept} ${fmtMajor(d.net)}`}</title>
                <rect x={10 + i * slot} y={0} width={slot} height={H} rx={6} fill={on ? "var(--surface-hi)" : "transparent"} />
                <path d={bar(x, zero, bw, h, neg)} fill={neg ? "var(--negative)" : "var(--brass)"} />
                <text
                  x={cx}
                  y={neg ? zero + h + 13 : zero - h - 6}
                  textAnchor="middle"
                  className={cn("tnum text-[10.5px]", neg ? "fill-negative" : "fill-ink")}
                >
                  {on ? fmtMajor(d.net) : fmtAxis(d.net)}
                </text>
                <text x={cx} y={below + 20} textAnchor="middle" className={cn("text-[11px]", on ? "fill-ink font-semibold" : "fill-ink-2")}>
                  {d.label}
                </text>
                <text x={cx} y={below + 38} textAnchor="middle" className="tnum fill-positive text-[10.5px]">
                  {fmtAxis(d.income)}
                </text>
                <text x={cx} y={below + 54} textAnchor="middle" className="tnum fill-ink-3 text-[10.5px]">
                  {fmtAxis(d.expense)}
                </text>
              </g>
            );
          })}
          {data.length > 1 && (
            <line
              x1={10}
              x2={W - 10}
              y1={zero - avg * k}
              y2={zero - avg * k}
              stroke="var(--brass)"
              strokeDasharray="4 4"
              opacity={0.6}
              pointerEvents="none"
            />
          )}
        </svg>
        <div className="mt-1 flex justify-end gap-4 pb-1 text-[11px] text-ink-3">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-brass" />{a.kept}</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-positive" />{a.in}</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-ink-3" />{a.out}</span>
        </div>
      </PanelBody>
    </Panel>
  );
}

/**
 * Year on year as a scoreboard: a row per year with thin bars for in and out,
 * a tick at last year's level, the change in percent, and what was kept.
 */
export function YearRowsChart({ data }: { data: PeriodRow[] }) {
  const t = useT();
  const a = t.ledger.analytics;
  const peak = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  return (
    <Panel>
      <PanelHead
        label={a.yearOnYear}
        aside={<span className="text-[11px] text-ink-3">{data.length < 2 ? a.oneYear : a.lastYearMark}</span>}
      />
      <PanelBody className="space-y-5 pt-4">
        {[...data].reverse().map((d) => {
          const prev = data[data.indexOf(d) - 1];
          const rate = d.income > 0 ? d.net / d.income : null;
          return (
            <div key={d.label} className="grid grid-cols-[56px_1fr_150px] items-center gap-4">
              <span className="font-serif text-[22px] leading-none text-ink">{d.label}</span>
              <div className="min-w-0 space-y-1.5">
                <HBar label={a.in} v={d.income} peak={peak} color="var(--positive)" prev={prev?.income} />
                <HBar label={a.out} v={d.expense} peak={peak} color="var(--ink-3)" prev={prev?.expense} invert />
              </div>
              <div className="text-right">
                <p className="eyebrow">{a.kept}</p>
                <p className={cn("tnum mt-0.5 text-[18px] leading-tight", d.net < 0 ? "text-negative" : "text-ink")}>
                  {fmtMajor(d.net)}
                </p>
                <p className="text-[11px] text-ink-3">
                  {rate !== null && a.ofIncome(`${Math.round(rate * 100)}%`)}
                  {prev && (
                    <>
                      {" · "}
                      <Delta now={d.net} was={prev.net} />
                    </>
                  )}
                </p>
              </div>
            </div>
          );
        })}
      </PanelBody>
    </Panel>
  );
}

function HBar({
  label,
  v,
  peak,
  color,
  prev,
  invert,
}: {
  label: string;
  v: number;
  peak: number;
  color: string;
  prev?: number | undefined;
  invert?: boolean;
}) {
  return (
    <div className="flex items-center gap-2" title={label}>
      <span className="w-7 text-[10.5px] text-ink-3">{label}</span>
      <div className="relative h-2 flex-1 rounded-full bg-surface-hi">
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(v / peak) * 100}%`, background: color }} />
        {prev !== undefined && (
          <div className="absolute -inset-y-1 w-[2px] rounded-full bg-ink-2" style={{ left: `${(prev / peak) * 100}%` }} />
        )}
      </div>
      <span className="tnum w-20 text-right text-[11.5px] text-ink-2">{fmtMajor(v)}</span>
      <span className="tnum w-11 text-right text-[11px]">
        {prev !== undefined && <Delta now={v} was={prev} invert={invert} />}
      </span>
    </div>
  );
}

function Delta({ now, was, invert }: { now: number; was: number; invert?: boolean | undefined }) {
  if (!was) return null;
  const d = Math.round(((now - was) / Math.abs(was)) * 100);
  const good = invert ? d < 0 : d > 0;
  return (
    <span className={d === 0 ? "text-ink-3" : good ? "text-positive" : "text-negative"}>
      {d > 0 ? "+" : d < 0 ? "−" : ""}
      {Math.abs(d)}%
    </span>
  );
}

/** A bar with 4px rounded ends away from the baseline. */
function bar(x: number, base: number, w: number, h: number, down: boolean) {
  const r = Math.min(4, h / 2, w / 2);
  const s = down ? 1 : -1;
  const tip = base + s * h;
  return `M${x},${base} V${tip - s * r} Q${x},${tip} ${x + r},${tip} H${x + w - r} Q${x + w},${tip} ${x + w},${tip - s * r} V${base} Z`;
}
