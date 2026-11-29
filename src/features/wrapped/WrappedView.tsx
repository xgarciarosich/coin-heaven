import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { save } from "@tauri-apps/plugin-dialog";
import { Download, Pause, Play, X } from "lucide-react";
import { iconFor } from "@/lib/categoryIcons";
import { api, isDesktop } from "@/lib/ipc";
import { useT } from "@/lib/i18n";
import { fmtBps, fmtDecimal, fmtInt, fmtMoney } from "@/lib/money";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";
import { loadWrapped, type Wrapped } from "./data";
import { drawSummary, type SummaryInput } from "./picture";

const STEP_MS = 7000;

/**
 * Each card is a flat field of one colour with its own ink, like a poster.
 * The pairs are fixed rather than taken from the theme: this screen is an
 * occasion, not a page of the app.
 */
const SKINS = {
  intro: { bg: "#F1E6D2", ink: "#1B1712", accent: "#C8822A" },
  kept: { bg: "#0E4B33", ink: "#E4F7B5", accent: "#9BE15D" },
  flow: { bg: "#1F3FD1", ink: "#FFEBD8", accent: "#FF9F6E" },
  category: { bg: "#17171C", ink: "#FFFFFF", accent: "#FFFFFF" },
  merchant: { bg: "#FF5A36", ink: "#2A0903", accent: "#FFD7C9" },
  months: { bg: "#F6CF45", ink: "#1E1700", accent: "#1E1700" },
  subs: { bg: "#2B0F40", ink: "#FFA6D6", accent: "#FF5FB0" },
  worth: { bg: "#06292D", ink: "#83F1DA", accent: "#2FD1B0" },
  versus: { bg: "#E9E6FF", ink: "#2A1A7A", accent: "#6B4CFF" },
  goals: { bg: "#C8822A", ink: "#1B1000", accent: "#FFF2D6" },
  summary: { bg: "#121214", ink: "#F1E6D2", accent: "#C8822A" },
} as const;
type Skin = (typeof SKINS)[keyof typeof SKINS];

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function useCountUp(target: number, ms = 1200) {
  const [v, setV] = useState(reduced() ? target : 0);
  useEffect(() => {
    if (reduced()) return setV(target);
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      setV(Math.round(target * (1 - Math.pow(1 - p, 4))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function Count({ minor, className, style }: { minor: number; className?: string; style?: CSSProperties }) {
  const v = useCountUp(minor);
  return (
    <span className={cn("tnum", className)} style={style}>
      {fmtMoney(v)}
    </span>
  );
}

interface Card {
  key: keyof typeof SKINS;
  body: (s: Skin) => ReactNode;
}

/**
 * The year in review: one poster at a time, moving on by itself. The right of
 * the screen (or →) goes on, the left (or ←) goes back, Space pauses, Esc
 * closes. Worked out locally from the person's own data.
 */
export function WrappedView({ year, categories, onClose }: { year: number; categories: Category[]; onClose: () => void }) {
  const t = useT();
  const w = t.wrapped;
  const [data, setData] = useState<Wrapped | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    loadWrapped(year, categories)
      .then(setData)
      .catch((e: unknown) => setError(String((e as { message?: string })?.message ?? e)));
  }, [year, categories]);

  const monthName = useCallback((p: string) => t.common.monthsLong[Number(p.slice(5, 7)) - 1] ?? p, [t]);
  const monthShort = useCallback((p: string) => t.common.months[Number(p.slice(5, 7)) - 1] ?? p, [t]);

  const cards = useMemo<Card[]>(() => {
    if (!data) return [];
    const d = data;
    const out: Card[] = [];

    out.push({
      key: "intro",
      body: (s) => (
        <>
          <Ring className="wr-spin -right-[12vw] -top-[18vh] size-[70vh]" color={s.accent} width={70} />
          <Disc className="wr-float bottom-[-24vh] right-[22vw] size-[40vh]" color={s.accent} opacity={0.9} />
          <div className="relative flex h-full flex-col justify-between">
            <Kicker s={s}>{w.intro.kicker}</Kicker>
            <div>
              <p className="wr-rise text-[clamp(18px,2.2vw,26px)] font-medium" style={{ color: s.ink }}>
                {w.intro.lead}
              </p>
              <h1 className="wr-slam display -ml-[0.06em] text-[clamp(120px,30vw,380px)] leading-[0.8] tracking-[-0.05em]" style={{ color: s.ink }}>
                {d.year}
              </h1>
            </div>
            <p className="wr-rise wr-d3 max-w-sm text-[14px] leading-relaxed" style={{ color: s.ink, opacity: 0.7 }}>
              {w.intro.sub}
            </p>
          </div>
        </>
      ),
    });

    const rate = d.rateBps !== null ? Math.max(0, Math.min(1, d.rateBps / 10_000)) : 0;
    out.push({
      key: "kept",
      body: (s) => (
        <div className="grid h-full grid-cols-1 items-center gap-10 md:grid-cols-[1.4fr_1fr]">
          <div>
            <Kicker s={s}>{w.kept.kicker}</Kicker>
            <p className="wr-rise mt-8 text-[clamp(20px,2.4vw,30px)]" style={{ color: s.ink, opacity: 0.8 }}>
              {w.kept.title}
            </p>
            <Count minor={d.kept} className="wr-slam display block text-[clamp(72px,13vw,190px)] leading-[0.85] tracking-[-0.04em]" style={{ color: s.ink }} />
            {d.prev && d.prev.kept !== d.kept && (
              <p className="wr-rise wr-d3 mt-8 inline-block rounded-full px-4 py-1.5 text-[14px] font-medium" style={{ background: s.accent, color: s.bg }}>
                {d.kept > d.prev.kept
                  ? `↑ ${w.kept.vsBetter(fmtMoney(d.kept - d.prev.kept), d.year - 1)}`
                  : `↓ ${w.kept.vsWorse(fmtMoney(d.prev.kept - d.kept), d.year - 1)}`}
              </p>
            )}
          </div>
          {d.rateBps !== null && d.kept > 0 && (
            <div className="wr-pop wr-d2 relative mx-auto aspect-square w-[min(34vh,80%)]">
              <Gauge value={rate} color={s.accent} track={`${s.ink}22`} />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="display tnum text-[clamp(40px,6vw,72px)] leading-none" style={{ color: s.ink }}>
                  {fmtBps(d.rateBps, 0)}
                </span>
                <span className="mt-2 max-w-[9rem] text-[12px] leading-tight" style={{ color: s.ink, opacity: 0.7 }}>
                  {w.summary.ringLabel}
                </span>
              </div>
            </div>
          )}
        </div>
      ),
    });

    const flowMax = Math.max(d.income, d.spent, 1);
    out.push({
      key: "flow",
      body: (s) => (
        <>
          <Disc className="wr-float -right-[6vw] bottom-[-8vh] size-[30vh]" color={s.accent} opacity={1} />
          <div className="relative flex h-full flex-col justify-center gap-[5vh]">
            <Kicker s={s}>{w.flow.kicker}</Kicker>
            {[
              { v: d.income, label: w.flow.came, fill: s.ink },
              { v: d.spent, label: w.flow.went, fill: s.accent },
            ].map((row, k) => (
              <div key={row.label} className={cn("wr-rise", k === 1 && "wr-d2")}>
                <div className="flex items-baseline gap-4">
                  <Count minor={row.v} className="display text-[clamp(56px,9vw,128px)] leading-none tracking-[-0.03em]" style={{ color: s.ink }} />
                  <span className="text-[16px]" style={{ color: s.ink, opacity: 0.7 }}>
                    {row.label}
                  </span>
                </div>
                <div className="mt-3 h-4 w-full overflow-hidden rounded-full" style={{ background: `${s.ink}1f` }}>
                  <div className="wr-bar h-full rounded-full" style={{ width: `${(row.v / flowMax) * 100}%`, background: row.fill, animationDelay: `${300 + k * 250}ms` }} />
                </div>
              </div>
            ))}
            <p className="wr-rise wr-d3 text-[15px]" style={{ color: s.ink, opacity: 0.8 }}>
              {w.flow.lines(fmtInt(d.txnCount))}
              {d.categorisedShare !== null && d.categorisedShare >= 0.9 && <> · {w.flow.tidy(`${fmtDecimal(d.categorisedShare * 100, 0)}%`)}</>}
            </p>
          </div>
        </>
      ),
    });

    if (d.topCategory) {
      const c = d.topCategory;
      const Icon = iconFor(c.name, c.icon);
      const tint = c.color ?? "#C8822A";
      const total = d.categories.reduce((a, x) => a + x.spent, 0) || 1;
      out.push({
        key: "category",
        body: (s) => (
          <>
            <div className="absolute inset-0" style={{ background: `radial-gradient(90% 70% at 85% 20%, ${tint}66, transparent 70%)` }} />
            <Icon className="wr-float pointer-events-none absolute -right-[4vw] top-[14vh] size-[46vh] opacity-[0.16]" strokeWidth={1} style={{ color: tint }} />
            <div className="relative flex h-full flex-col justify-end">
              <Kicker s={s}>{w.category.kicker}</Kicker>
              <h2 className="wr-slam display mt-6 text-[clamp(64px,11vw,160px)] leading-[0.85] tracking-[-0.04em]" style={{ color: s.ink }}>
                {c.name}
              </h2>
              <p className="wr-rise wr-d2 mt-5 text-[clamp(18px,2vw,24px)]" style={{ color: s.ink }}>
                <Count minor={c.spent} /> <span style={{ opacity: 0.6 }}>· {w.category.share(`${fmtDecimal(c.share * 100, 0)}%`)}</span>
              </p>
              {/* The year's spending as one bar, split by category. */}
              <div className="wr-rise wr-d3 mt-10 flex h-14 w-full gap-1 overflow-hidden rounded-xl">
                {d.categories.map((x, k) => (
                  <div
                    key={x.name}
                    className="wr-bar flex min-w-0 items-end rounded-md px-2 pb-1.5"
                    style={{ width: `${(x.spent / total) * 100}%`, background: x.color ?? "#888", animationDelay: `${700 + k * 120}ms` }}
                  >
                    {x.spent / total > 0.12 && <span className="truncate text-[11px] font-medium text-black/70">{x.name}</span>}
                  </div>
                ))}
              </div>
            </div>
          </>
        ),
      });
    }

    if (d.topMerchant) {
      const m = d.topMerchant;
      out.push({
        key: "merchant",
        body: (s) => (
          <>
            <Marquee text={m.name} color={s.ink} />
            <div className="relative flex h-full flex-col justify-between">
              <Kicker s={s}>{w.merchant.kicker}</Kicker>
              <div>
                <h2 className="wr-slam display text-[clamp(64px,12vw,170px)] leading-[0.85] tracking-[-0.04em]" style={{ color: s.ink }}>
                  {m.name}
                </h2>
                <div className="wr-rise wr-d2 mt-8 flex flex-wrap gap-3">
                  <Pill s={s}>{w.merchant.visits(m.visits)}</Pill>
                  <Pill s={s}>{w.merchant.spent(fmtMoney(m.spent))}</Pill>
                </div>
              </div>
            </div>
          </>
        ),
      });
    }

    const priciest = d.priciest;
    if (priciest && d.months.length > 1) {
      const peak = Math.max(1, ...d.months.map((x) => x.spent));
      const Big = ({ label, period, spent, cls }: { label: string; period: string; spent: number; cls?: string }) => (
        <div className={cn("wr-rise", cls)}>
          <p className="text-[13px] font-medium uppercase tracking-[0.14em]" style={{ color: SKINS.months.ink, opacity: 0.6 }}>
            {label}
          </p>
          <p className="display mt-1 text-[clamp(40px,6vw,84px)] capitalize leading-none tracking-[-0.03em]" style={{ color: SKINS.months.ink }}>
            {monthName(period)}
          </p>
          <p className="tnum mt-1 text-[16px]" style={{ color: SKINS.months.ink }}>
            {fmtMoney(spent)}
          </p>
        </div>
      );
      out.push({
        key: "months",
        body: (s) => (
          <div className="flex h-full flex-col">
            <Kicker s={s}>{w.months.kicker}</Kicker>
            <div className="mt-6 grid grid-cols-2 gap-6">
              <Big label={w.months.priciest} period={priciest.period} spent={priciest.spent} />
              {d.calmest && <Big label={w.months.calmest} period={d.calmest.period} spent={d.calmest.spent} cls="wr-d2" />}
            </div>
            <div className="mt-auto flex h-[42vh] items-end gap-[1.4%]">
              {d.months.map((x, k) => {
                const top = x.period === priciest.period;
                const low = x.period === d.calmest?.period;
                return (
                  <div key={x.period} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                    <div
                      className="wr-grow w-full rounded-t-[10px]"
                      style={{ height: `${Math.max(2, (x.spent / peak) * 100)}%`, background: s.ink, opacity: top ? 1 : low ? 0.55 : 0.22, animationDelay: `${200 + k * 70}ms` }}
                    />
                    <span className="text-[11px] font-medium uppercase" style={{ color: s.ink, opacity: top || low ? 1 : 0.55 }}>
                      {monthShort(x.period)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ),
      });
    }

    if (d.recurringYearly > 0) {
      out.push({
        key: "subs",
        body: (s) => (
          <>
            <Stripes color={s.accent} />
            <div className="relative flex h-full flex-col justify-center">
              <Kicker s={s}>{w.subs.kicker}</Kicker>
              <p className="wr-rise mt-8 text-[clamp(20px,2.4vw,30px)]" style={{ color: s.ink, opacity: 0.85 }}>
                {w.subs.title}
              </p>
              <div className="flex flex-wrap items-baseline gap-4">
                <Count minor={d.recurringYearly} className="wr-slam display text-[clamp(72px,13vw,190px)] leading-[0.85] tracking-[-0.04em]" style={{ color: s.ink }} />
                <span className="text-[18px]" style={{ color: s.ink, opacity: 0.7 }}>
                  {w.subs.perYear}
                </span>
              </div>
              {d.topSubscription && (
                <p className="wr-rise wr-d3 mt-8">
                  <Pill s={s}>{w.subs.top(d.topSubscription.name, fmtMoney(d.topSubscription.yearly))}</Pill>
                </p>
              )}
            </div>
          </>
        ),
      });
    }

    if (d.netWorth) {
      const nw = d.netWorth;
      const diff = nw.to - nw.from;
      const top = Math.max(nw.from, nw.to, 1);
      out.push({
        key: "worth",
        body: (s) => (
          <div className="flex h-full flex-col justify-between">
            <Kicker s={s}>{w.worth.kicker}</Kicker>
            <div>
              <p className="wr-rise text-[clamp(20px,2.4vw,30px)]" style={{ color: s.ink, opacity: 0.85 }}>
                {diff >= 0 ? w.worth.grew : w.worth.fell}
              </p>
              <Count minor={Math.abs(diff)} className="wr-slam display block text-[clamp(72px,13vw,190px)] leading-[0.85] tracking-[-0.04em]" style={{ color: s.ink }} />
            </div>
            <div className="wr-rise wr-d2 flex h-[26vh] items-end gap-6">
              {[
                { v: nw.from, on: nw.fromOn, op: 0.3 },
                { v: nw.to, on: nw.toOn, op: 1 },
              ].map((x, k) => (
                <div key={x.on} className="flex h-full flex-1 flex-col justify-end">
                  <span className="tnum mb-2 text-[15px]" style={{ color: s.ink }}>
                    {fmtMoney(x.v)}
                  </span>
                  <div className="wr-grow rounded-t-xl" style={{ height: `${(Math.max(0, x.v) / top) * 100}%`, background: s.accent, opacity: x.op, animationDelay: `${400 + k * 250}ms` }} />
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }

    const prev = d.prev;
    if (prev) {
      const less = d.spent <= prev.spent;
      const delta = Math.abs(d.spent - prev.spent);
      const top = Math.max(d.spent, prev.spent, 1);
      out.push({
        key: "versus",
        body: (s) => (
          <div className="grid h-full grid-cols-1 items-center gap-10 md:grid-cols-[1.2fr_1fr]">
            <div>
              <Kicker s={s}>{w.versus.kicker}</Kicker>
              <p className="wr-slam display mt-8 text-[clamp(40px,6vw,88px)] leading-[0.95] tracking-[-0.03em]" style={{ color: s.ink }}>
                {less ? w.versus.spentLess(fmtMoney(delta)) : w.versus.spentMore(fmtMoney(delta))}
              </p>
              {d.rateBps !== null && prev.rateBps !== null && (
                <p className="wr-rise wr-d3 mt-6">
                  <Pill s={s}>{w.versus.rate(fmtBps(d.rateBps, 0), fmtBps(prev.rateBps, 0))}</Pill>
                </p>
              )}
            </div>
            <div className="flex h-[52vh] items-end justify-center gap-6">
              {[
                { y: d.year - 1, v: prev.spent, now: false },
                { y: d.year, v: d.spent, now: true },
              ].map((x, k) => (
                <div key={x.y} className="flex h-full w-[min(9rem,30%)] flex-col justify-end">
                  <span className="tnum mb-2 text-[14px]" style={{ color: s.ink }}>
                    {fmtMoney(x.v)}
                  </span>
                  <div className="wr-grow rounded-t-2xl" style={{ height: `${(x.v / top) * 100}%`, background: x.now ? s.accent : `${s.ink}33`, animationDelay: `${300 + k * 250}ms` }} />
                  <span className="display mt-3 text-[28px]" style={{ color: s.ink }}>
                    {x.y}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }

    if (d.goalsReached.length > 0) {
      out.push({
        key: "goals",
        body: (s) => (
          <>
            <Ring className="wr-spin -bottom-[20vh] -right-[10vw] size-[64vh]" color={s.accent} width={40} />
            <div className="relative flex h-full flex-col justify-center">
              <Kicker s={s}>{w.goals.kicker}</Kicker>
              <h2 className="wr-slam display mt-6 text-[clamp(64px,11vw,160px)] leading-[0.85] tracking-[-0.04em]" style={{ color: s.ink }}>
                {w.goals.title(d.goalsReached.length)}
              </h2>
              <ul className="mt-10 flex flex-wrap gap-3">
                {d.goalsReached.map((g, k) => (
                  <li key={g} className="wr-rise" style={{ animationDelay: `${500 + k * 120}ms` }}>
                    <Pill s={s}>✓ {g}</Pill>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ),
      });
    }

    out.push({ key: "summary", body: () => <SummaryCard data={d} onToast={setToast} /> });
    return out;
  }, [data, w, t, monthName, monthShort]);

  const last = cards.length - 1;
  const go = useCallback((n: number) => setI((x) => Math.max(0, Math.min(last, x + n))), [last]);

  useEffect(() => {
    if (!data || paused || i >= last) return;
    const id = setTimeout(() => go(1), STEP_MS);
    return () => clearTimeout(id);
  }, [i, paused, data, last, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [go, onClose]);

  const card = cards[i];
  const skin: Skin = card ? SKINS[card.key] : SKINS.summary;
  const empty = data && data.income === 0 && data.spent === 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={w.open(year)}
      className="fixed inset-0 z-[60] overflow-hidden transition-colors duration-700"
      style={{ background: skin.bg, color: skin.ink }}
    >
      <style>{WRAPPED_CSS}</style>

      <div className="absolute inset-x-0 top-0 z-50 flex gap-1.5 px-6 pt-5">
        {cards.map((c, k) => (
          <button key={c.key} type="button" aria-label={`${k + 1}`} onClick={() => setI(k)} className="h-[3px] flex-1 overflow-hidden rounded-full" style={{ background: `${skin.ink}33` }}>
            <span
              className={cn("block h-full", k < i && "w-full", k > i && "w-0", k === i && (k === last ? "w-full" : "wr-progress"))}
              style={{
                background: skin.ink,
                ...(k === i && k !== last ? { animationDuration: `${STEP_MS}ms`, animationPlayState: paused ? "paused" : "running" } : {}),
              }}
            />
          </button>
        ))}
      </div>
      <div className="absolute right-5 top-9 z-50 flex items-center gap-1">
        {cards.length > 0 && (
          <span className="tnum mr-2 text-[12px] font-medium" style={{ opacity: 0.6 }}>
            {String(i + 1).padStart(2, "0")} / {String(cards.length).padStart(2, "0")}
          </span>
        )}
        {i < last && (
          <IconButton label={paused ? w.play : w.pause} onClick={() => setPaused((p) => !p)}>
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </IconButton>
        )}
        <IconButton label={w.close} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>

      {cards.length > 0 && (
        <>
          <button type="button" aria-label={w.back} onClick={() => go(-1)} className="absolute inset-y-0 left-0 z-20 w-1/4 cursor-w-resize" />
          {i < last && <button type="button" aria-label={w.next} onClick={() => go(1)} className="absolute inset-y-0 right-0 z-20 w-3/4 cursor-e-resize" />}
        </>
      )}

      <div key={card?.key ?? "state"} className={cn("absolute inset-0 overflow-hidden", card?.key === "summary" && "z-30")}>
        <div className="relative mx-auto h-full max-w-6xl px-[6vw] pb-[7vh] pt-[11vh]">
          {error ? (
            <Middle>{error}</Middle>
          ) : !data ? (
            <Middle>
              <span className="wr-pulse">{w.loading}</span>
            </Middle>
          ) : empty ? (
            <Middle>{w.tooLittle}</Middle>
          ) : (
            card?.body(skin)
          )}
        </div>
      </div>
      {toast && (
        <p className="absolute bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full px-4 py-1.5 text-[13px]" style={{ background: skin.ink, color: skin.bg }}>
          {toast}
        </p>
      )}
    </div>,
    document.body,
  );
}

function SummaryCard({ data, onToast }: { data: Wrapped; onToast: (m: string | null) => void }) {
  const t = useT();
  const s = t.wrapped.summary;
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useMemo<SummaryInput>(() => {
    const stats: [string, string][] = [
      [s.income, fmtMoney(data.income)],
      [s.spent, fmtMoney(data.spent)],
    ];
    if (data.netWorth) {
      const d = data.netWorth.to - data.netWorth.from;
      stats.push([s.worth, `${d >= 0 ? "+" : "−"}${fmtMoney(Math.abs(d))}`]);
    }
    if (data.topMerchant) stats.push([s.regular, data.topMerchant.name]);
    else if (data.topCategory) stats.push([s.top, data.topCategory.name]);
    return {
      kicker: "COIN HEAVEN",
      year: String(data.year),
      title: t.wrapped.intro.title(data.year),
      keptLabel: s.kept,
      kept: fmtMoney(data.kept),
      rate: data.rateBps !== null && data.kept > 0 ? Math.max(0, Math.min(1, data.rateBps / 10_000)) : null,
      rateText: data.rateBps !== null ? fmtBps(data.rateBps, 0) : "",
      rateLabel: s.ringLabel,
      whereLabel: s.where,
      slices: data.categories.map((c) => ({ name: c.name, value: c.spent, color: c.color ?? "#999999", text: fmtMoney(c.spent) })),
      monthsLabel: s.byMonth,
      months: data.months.map((m) => ({ label: (t.common.months[Number(m.period.slice(5, 7)) - 1] ?? "").slice(0, 1).toUpperCase(), value: m.spent })),
      stats,
      footer: s.footer,
    };
  }, [data, s, t]);

  useEffect(() => {
    if (canvas.current) drawSummary(canvas.current, input);
  }, [input]);

  const download = async () => {
    const c = canvas.current;
    if (!c) return;
    const url = c.toDataURL("image/png");
    const name = `coin-heaven-${data.year}.png`;
    try {
      if (isDesktop) {
        const path = await save({ defaultPath: name, filters: [{ name: "PNG", extensions: ["png"] }] });
        if (!path) return;
        await api.pictureSavePng(path, url.slice(url.indexOf(",") + 1));
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
      }
      onToast(s.saved);
      setTimeout(() => onToast(null), 2500);
    } catch (e: unknown) {
      onToast(String((e as { message?: string })?.message ?? e));
    }
  };

  return (
    <div className="grid h-full grid-cols-1 items-center gap-10 md:grid-cols-[auto_1fr]">
      <canvas ref={canvas} width={1080} height={1350} className="wr-pop mx-auto h-auto max-h-[76vh] w-auto max-w-full rounded-[18px] shadow-[0_40px_120px_rgba(0,0,0,0.6)]" />
      <div className="wr-rise wr-d2">
        <Kicker s={SKINS.summary}>{s.kicker}</Kicker>
        <button
          type="button"
          onClick={download}
          className="mt-6 inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-medium transition-transform hover:scale-[1.03]"
          style={{ background: SKINS.summary.ink, color: SKINS.summary.bg }}
        >
          <Download className="size-4" />
          {s.save}
        </button>
        <p className="mt-4 max-w-xs text-[12.5px] leading-relaxed" style={{ opacity: 0.55 }}>
          {s.note}
        </p>
      </div>
    </div>
  );
}

/* --- pieces ------------------------------------------------------------- */

function Kicker({ s, children }: { s: Skin; children: ReactNode }) {
  return (
    <p className="wr-rise flex items-center gap-3 text-[12px] font-semibold uppercase tracking-[0.22em]" style={{ color: s.ink }}>
      <span className="inline-block h-[2px] w-8" style={{ background: s.ink }} />
      {children}
    </p>
  );
}

function Pill({ s, children }: { s: Skin; children: ReactNode }) {
  return (
    <span className="inline-block rounded-full border-2 px-4 py-1.5 text-[14px] font-medium" style={{ borderColor: s.ink, color: s.ink }}>
      {children}
    </span>
  );
}

function Middle({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center text-center text-[16px]">{children}</div>;
}

function Disc({ className, color, opacity }: { className: string; color: string; opacity: number }) {
  return <div aria-hidden className={cn("pointer-events-none absolute rounded-full", className)} style={{ background: color, opacity }} />;
}

function Ring({ className, color, width }: { className: string; color: string; width: number }) {
  return <div aria-hidden className={cn("pointer-events-none absolute rounded-full border-dashed", className)} style={{ borderColor: color, borderWidth: width, opacity: 0.85 }} />;
}

function Stripes({ color }: { color: string }) {
  return (
    <div
      aria-hidden
      className="wr-drift pointer-events-none absolute -right-[8%] top-[18%] h-[64%] w-[38%] rounded-l-[48px] opacity-30"
      style={{ background: `repeating-linear-gradient(-45deg, ${color} 0 18px, transparent 18px 44px)` }}
    />
  );
}

function Marquee({ text, color }: { text: string; color: string }) {
  const line = Array.from({ length: 8 }, () => text).join("  ·  ");
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-[-10%] top-[34%] -rotate-6 overflow-hidden opacity-[0.12]">
      <div className="wr-marquee display whitespace-nowrap text-[18vh] leading-none" style={{ color }}>
        {line} · {line}
      </div>
    </div>
  );
}

/** A ring that fills to `value` (0..1). */
function Gauge({ value, color, track }: { value: number; color: string; track: string }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" className="size-full -rotate-90">
      <circle cx="50" cy="50" r={r} fill="none" stroke={track} strokeWidth="9" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={c}
        className="wr-gauge"
        style={{ "--wr-off": `${c * (1 - value)}`, "--wr-full": `${c}` } as CSSProperties}
      />
    </svg>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-9 place-items-center rounded-full transition-colors hover:bg-black/10">
      {children}
    </button>
  );
}

const WRAPPED_CSS = `
@keyframes wr-rise { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: none } }
@keyframes wr-slam { 0% { opacity: 0; transform: translateY(40px) scale(.96); filter: blur(6px) } 100% { opacity: 1; transform: none; filter: none } }
@keyframes wr-pop { 0% { opacity: 0; transform: scale(.85) } 65% { opacity: 1; transform: scale(1.02) } 100% { transform: none } }
@keyframes wr-grow { from { transform: scaleY(0) } to { transform: scaleY(1) } }
@keyframes wr-bar { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes wr-progress { from { width: 0 } to { width: 100% } }
@keyframes wr-pulse { 50% { opacity: .4 } }
@keyframes wr-spin { to { transform: rotate(360deg) } }
@keyframes wr-float { 50% { transform: translate(2vw, -2vh) scale(1.04) } }
@keyframes wr-drift { to { background-position: 88px 0 } }
@keyframes wr-marquee { to { transform: translateX(-50%) } }
@keyframes wr-gauge { from { stroke-dashoffset: var(--wr-full) } to { stroke-dashoffset: var(--wr-off) } }
.wr-rise { animation: wr-rise .8s cubic-bezier(.16,1,.3,1) both; animation-delay: .1s }
.wr-slam { animation: wr-slam 1s cubic-bezier(.16,1,.3,1) both; animation-delay: .2s }
.wr-pop { animation: wr-pop .9s cubic-bezier(.16,1,.3,1) both; animation-delay: .3s }
.wr-grow { transform-origin: bottom; animation: wr-grow 1s cubic-bezier(.16,1,.3,1) both }
.wr-bar { transform-origin: left; animation: wr-bar 1.1s cubic-bezier(.16,1,.3,1) both }
.wr-d2 { animation-delay: .55s } .wr-d3 { animation-delay: .9s }
.wr-progress { animation: wr-progress linear both }
.wr-pulse { animation: wr-pulse 1.4s ease-in-out infinite }
.wr-spin { animation: wr-spin 60s linear infinite }
.wr-float { animation: wr-float 9s ease-in-out infinite }
.wr-drift { animation: wr-drift 4s linear infinite }
.wr-marquee { animation: wr-marquee 40s linear infinite }
.wr-gauge { stroke-dashoffset: var(--wr-off); animation: wr-gauge 1.6s cubic-bezier(.16,1,.3,1) .5s both }
@media (prefers-reduced-motion: reduce) {
  .wr-rise, .wr-slam, .wr-pop, .wr-grow, .wr-bar, .wr-pulse, .wr-spin, .wr-float, .wr-drift, .wr-marquee, .wr-gauge { animation: none }
}
`;
