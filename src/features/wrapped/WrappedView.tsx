import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { save } from "@tauri-apps/plugin-dialog";
import { ChevronLeft, ChevronRight, Download, Pause, Play, X } from "lucide-react";
import { iconFor } from "@/lib/categoryIcons";
import { api, isDesktop } from "@/lib/ipc";
import { useT } from "@/lib/i18n";
import { fmtBps, fmtDecimal, fmtInt, fmtMoney } from "@/lib/money";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";
import { loadWrapped, type Wrapped } from "./data";
import { drawSummary } from "./picture";

const STEP_MS = 7000;

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** A number that runs up to its value when the card appears. */
function useCountUp(target: number, run: boolean, ms = 1100) {
  const [v, setV] = useState(reduced() ? target : 0);
  useEffect(() => {
    if (!run || reduced()) {
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setV(Math.round(target * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, run, ms]);
  return v;
}

function Money({ minor, run, className }: { minor: number; run: boolean; className?: string }) {
  const v = useCountUp(minor, run);
  return <span className={cn("tnum", className)}>{fmtMoney(v)}</span>;
}

interface Card {
  key: string;
  bg: string;
  body: (run: boolean) => ReactNode;
}

/** Each card's own light: a deep ground with one colour glowing through it. */
const ground = (hue: string, glow = "50% 0%") =>
  `radial-gradient(120% 90% at ${glow}, color-mix(in oklch, ${hue} 70%, transparent) 0%, transparent 60%), linear-gradient(160deg, oklch(0.2 0.03 260) 0%, oklch(0.13 0.02 260) 100%)`;

/**
 * The year in review: full screen, one card at a time, moving on by itself.
 * Click or tap the right of the screen (or press →) for the next card, the
 * left for the one before; Space pauses, Esc closes. Everything on it is
 * worked out locally from the person's own data.
 */
export function WrappedView({ year, categories, onClose }: { year: number; categories: Category[]; onClose: () => void }) {
  const t = useT();
  const w = t.wrapped;
  const [data, setData] = useState<Wrapped | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    loadWrapped(year, categories)
      .then(setData)
      .catch((e: unknown) => setError(String((e as { message?: string })?.message ?? e)));
  }, [year, categories]);

  const month = useCallback(
    (period: string) => t.common.monthsLong[Number(period.slice(5, 7)) - 1] ?? period,
    [t],
  );

  const cards = useMemo<Card[]>(() => {
    if (!data) return [];
    const d = data;
    const out: Card[] = [];
    out.push({
      key: "intro",
      bg: ground("var(--brass)", "50% 100%"),
      body: () => (
        <div className="flex h-full flex-col justify-center">
          <Kicker>{w.intro.kicker}</Kicker>
          <h2 className="wr-rise display mt-4 text-[clamp(48px,9vw,112px)] leading-[0.95] text-white">{w.intro.title(d.year)}</h2>
          <p className="wr-rise wr-d2 mt-6 max-w-md text-[15px] leading-relaxed text-white/70">{w.intro.sub}</p>
        </div>
      ),
    });
    out.push({
      key: "kept",
      bg: ground(d.kept >= 0 ? "oklch(0.55 0.15 150)" : "oklch(0.55 0.18 25)"),
      body: (run) => (
        <Center>
          <Kicker>{w.kept.kicker}</Kicker>
          <p className="wr-rise mt-5 text-[20px] text-white/75">{w.kept.title}</p>
          <Money minor={d.kept} run={run} className="wr-pop display block text-[clamp(56px,11vw,140px)] leading-none text-white" />
          <p className="wr-rise wr-d2 mt-6 text-[16px] text-white/80">
            {d.kept >= 0 && d.rateBps !== null ? w.kept.rate(fmtBps(d.rateBps, 0)) : w.kept.lost}
          </p>
          {d.prev && d.prev.kept !== d.kept && (
            <p className="wr-rise wr-d3 mt-2 text-[14px] text-white/55">
              {d.kept > d.prev.kept
                ? w.kept.vsBetter(fmtMoney(d.kept - d.prev.kept), d.year - 1)
                : w.kept.vsWorse(fmtMoney(d.prev.kept - d.kept), d.year - 1)}
            </p>
          )}
        </Center>
      ),
    });
    out.push({
      key: "flow",
      bg: ground("oklch(0.5 0.14 250)", "0% 0%"),
      body: (run) => (
        <div className="flex h-full flex-col justify-center gap-8">
          <Kicker>{w.flow.kicker}</Kicker>
          <div className="wr-rise">
            <Money minor={d.income} run={run} className="display block text-[clamp(40px,7vw,88px)] leading-none text-white" />
            <span className="text-[15px] text-white/60">{w.flow.came}</span>
          </div>
          <div className="wr-rise wr-d2">
            <Money minor={d.spent} run={run} className="display block text-[clamp(40px,7vw,88px)] leading-none text-white/85" />
            <span className="text-[15px] text-white/60">{w.flow.went}</span>
          </div>
          <p className="wr-rise wr-d3 text-[15px] text-white/70">
            {w.flow.lines(fmtInt(d.txnCount))}
            {d.categorisedShare !== null && d.categorisedShare >= 0.9 && <> · {w.flow.tidy(`${fmtDecimal(d.categorisedShare * 100, 0)}%`)}</>}
          </p>
        </div>
      ),
    });
    if (d.topCategory) {
      const c = d.topCategory;
      const Icon = iconFor(c.name, c.icon);
      const tint = c.color ?? "var(--brass)";
      out.push({
        key: "category",
        bg: ground(tint, "100% 0%"),
        body: (run) => (
          <Center>
            <Kicker>{w.category.kicker}</Kicker>
            <span
              className="wr-pop mt-8 grid size-24 place-items-center rounded-full"
              style={{ background: `color-mix(in srgb, ${tint} 30%, transparent)`, color: "white" }}
            >
              <Icon className="size-11" strokeWidth={1.5} />
            </span>
            <h2 className="wr-rise display mt-6 text-[clamp(40px,7vw,84px)] leading-none text-white">{c.name}</h2>
            <Money minor={c.spent} run={run} className="wr-rise wr-d2 mt-4 block text-[22px] text-white/85" />
            <p className="wr-rise wr-d2 text-[15px] text-white/60">{w.category.share(`${fmtDecimal(c.share * 100, 0)}%`)}</p>
            {d.categories.length > 1 && (
              <div className="wr-rise wr-d3 mt-8 flex flex-wrap justify-center gap-2">
                <span className="self-center text-[12px] uppercase tracking-[0.12em] text-white/45">{w.category.others}</span>
                {d.categories.slice(1, 4).map((o) => (
                  <span key={o.name} className="rounded-full bg-white/10 px-3 py-1 text-[13px] text-white/85">
                    {o.name} · {fmtMoney(o.spent)}
                  </span>
                ))}
              </div>
            )}
          </Center>
        ),
      });
    }
    if (d.topMerchant) {
      const m = d.topMerchant;
      out.push({
        key: "merchant",
        bg: ground("oklch(0.5 0.16 320)", "0% 100%"),
        body: (run) => (
          <Center>
            <Kicker>{w.merchant.kicker}</Kicker>
            <h2 className="wr-pop display mt-6 text-[clamp(40px,8vw,100px)] leading-[0.95] text-white">{m.name}</h2>
            <Visits n={m.visits} run={run} label={w.merchant.visits} />
            <p className="wr-rise wr-d3 mt-2 text-[15px] text-white/60">{w.merchant.spent(fmtMoney(m.spent))}</p>
          </Center>
        ),
      });
    }
    const priciest = d.priciest;
    if (priciest && d.months.length > 1) {
      const peak = Math.max(1, ...d.months.map((x) => x.spent));
      out.push({
        key: "months",
        bg: ground("oklch(0.55 0.13 60)", "50% 0%"),
        body: () => (
          <div className="flex h-full flex-col justify-center">
            <Kicker>{w.months.kicker}</Kicker>
            <div className="mt-10 flex h-[38vh] items-end gap-[1.2%]">
              {d.months.map((x, k) => {
                const top = x.period === d.priciest?.period;
                const low = x.period === d.calmest?.period;
                return (
                  <div key={x.period} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                    <div
                      className={cn("wr-grow w-full rounded-t-md", top ? "bg-white" : low ? "bg-white/55" : "bg-white/20")}
                      style={{ height: `${(x.spent / peak) * 100}%`, animationDelay: `${k * 60}ms` }}
                    />
                    <span className="text-[11px] uppercase text-white/50">{t.common.months[Number(x.period.slice(5, 7)) - 1]}</span>
                  </div>
                );
              })}
            </div>
            <div className="wr-rise wr-d3 mt-8 grid grid-cols-2 gap-6">
              <div>
                <p className="text-[12px] uppercase tracking-[0.12em] text-white/50">{w.months.priciest}</p>
                <p className="display mt-1 text-[28px] capitalize text-white">{month(priciest.period)}</p>
                <p className="tnum text-[14px] text-white/70">{fmtMoney(priciest.spent)}</p>
              </div>
              {d.calmest && (
                <div>
                  <p className="text-[12px] uppercase tracking-[0.12em] text-white/50">{w.months.calmest}</p>
                  <p className="display mt-1 text-[28px] capitalize text-white">{month(d.calmest.period)}</p>
                  <p className="tnum text-[14px] text-white/70">{fmtMoney(d.calmest.spent)}</p>
                </div>
              )}
            </div>
          </div>
        ),
      });
    }
    if (d.recurringYearly > 0) {
      out.push({
        key: "subs",
        bg: ground("oklch(0.5 0.15 15)", "100% 100%"),
        body: (run) => (
          <Center>
            <Kicker>{w.subs.kicker}</Kicker>
            <p className="wr-rise mt-5 text-[20px] text-white/75">{w.subs.title}</p>
            <Money minor={d.recurringYearly} run={run} className="wr-pop display block text-[clamp(56px,10vw,128px)] leading-none text-white" />
            <p className="text-[16px] text-white/60">{w.subs.perYear}</p>
            {d.topSubscription && (
              <p className="wr-rise wr-d3 mt-8 text-[15px] text-white/75">{w.subs.top(d.topSubscription.name, fmtMoney(d.topSubscription.yearly))}</p>
            )}
          </Center>
        ),
      });
    }
    if (d.netWorth) {
      const nw = d.netWorth;
      const diff = nw.to - nw.from;
      out.push({
        key: "worth",
        bg: ground("oklch(0.55 0.11 190)", "50% 100%"),
        body: (run) => (
          <Center>
            <Kicker>{w.worth.kicker}</Kicker>
            <p className="wr-rise mt-5 text-[20px] text-white/75">{diff >= 0 ? w.worth.grew : w.worth.fell}</p>
            <Money minor={Math.abs(diff)} run={run} className="wr-pop display block text-[clamp(56px,11vw,140px)] leading-none text-white" />
            <p className="wr-rise wr-d2 mt-6 text-[15px] text-white/65">{w.worth.span(fmtMoney(nw.from), fmtMoney(nw.to))}</p>
          </Center>
        ),
      });
    }
    const prev = d.prev;
    if (prev) {
      const less = d.spent <= prev.spent;
      const delta = Math.abs(d.spent - prev.spent);
      out.push({
        key: "versus",
        bg: ground(less ? "oklch(0.5 0.15 280)" : "oklch(0.5 0.15 40)", "0% 50%"),
        body: () => (
          <div className="flex h-full flex-col justify-center">
            <Kicker>{w.versus.kicker}</Kicker>
            <div className="mt-10 grid max-w-md grid-cols-2 items-end gap-10">
              {[
                { y: d.year - 1, v: prev.spent, now: false },
                { y: d.year, v: d.spent, now: true },
              ].map((x, k) => (
                <div key={x.y} className="flex flex-col justify-end">
                  <div
                    className={cn("wr-grow rounded-t-lg", x.now ? "bg-white" : "bg-white/30")}
                    style={{ height: `${(x.v / Math.max(d.spent, prev.spent)) * 30}vh`, animationDelay: `${k * 200}ms` }}
                  />
                  <p className="display mt-3 text-[28px] text-white">{x.y}</p>
                  <p className="tnum text-[14px] text-white/70">{fmtMoney(x.v)}</p>
                </div>
              ))}
            </div>
            <p className="wr-rise wr-d3 display mt-8 text-[clamp(22px,3vw,32px)] leading-snug text-white">
              {less ? w.versus.spentLess(fmtMoney(delta)) : w.versus.spentMore(fmtMoney(delta))}
            </p>
            {d.rateBps !== null && prev.rateBps !== null && (
              <p className="wr-rise wr-d3 mt-2 text-[14px] text-white/60">{w.versus.rate(fmtBps(d.rateBps, 0), fmtBps(prev.rateBps, 0))}</p>
            )}
          </div>
        ),
      });
    }
    if (d.goalsReached.length > 0) {
      out.push({
        key: "goals",
        bg: ground("oklch(0.7 0.14 85)", "50% 0%"),
        body: () => (
          <Center>
            <Kicker>{w.goals.kicker}</Kicker>
            <h2 className="wr-pop display mt-6 text-[clamp(44px,8vw,96px)] leading-none text-white">{w.goals.title(d.goalsReached.length)}</h2>
            <ul className="mt-8 space-y-2">
              {d.goalsReached.map((g, k) => (
                <li key={g} className="wr-rise text-[18px] text-white/85" style={{ animationDelay: `${300 + k * 120}ms` }}>
                  ✓ {g}
                </li>
              ))}
            </ul>
          </Center>
        ),
      });
    }
    out.push({
      key: "summary",
      bg: ground("var(--brass)", "50% 0%"),
      body: () => <SummaryCard data={d} onSaved={setSavedMsg} />,
    });
    return out;
  }, [data, w, t, month]);

  const last = cards.length - 1;
  const go = useCallback((n: number) => setI((x) => Math.max(0, Math.min(last, x + n))), [last]);

  // Moves on by itself, except on the last card and while paused.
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
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [go, onClose]);

  const card = cards[i];
  const empty = data && data.income === 0 && data.spent === 0;

  return createPortal(
    <div role="dialog" aria-modal aria-label={w.open(year)} className="fixed inset-0 z-[60] overflow-hidden bg-[oklch(0.13_0.02_260)] text-white">
      <style>{WRAPPED_CSS}</style>
      {card && (
        <div key={card.key} className="wr-fade absolute inset-0" style={{ background: card.bg }} />
      )}

      {/* Progress, one segment per card. */}
      <div className="absolute inset-x-0 top-0 z-20 flex gap-1.5 px-6 pt-5">
        {cards.map((c, k) => (
          <button key={c.key} type="button" aria-label={`${k + 1}`} onClick={() => setI(k)} className="h-1 flex-1 overflow-hidden rounded-full bg-white/20">
            <span
              className={cn("block h-full bg-white", k < i && "w-full", k > i && "w-0", k === i && (k === last ? "w-full" : "wr-progress"))}
              style={k === i && k !== last ? { animationDuration: `${STEP_MS}ms`, animationPlayState: paused ? "paused" : "running" } : undefined}
            />
          </button>
        ))}
      </div>
      <div className="absolute right-5 top-9 z-20 flex gap-1">
        {i < last && (
          <IconButton label={paused ? w.play : w.pause} onClick={() => setPaused((p) => !p)}>
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </IconButton>
        )}
        <IconButton label={w.close} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>

      {/* Tap left for back, right for next. */}
      {cards.length > 0 && (
        <>
          <button type="button" aria-label={w.back} onClick={() => go(-1)} className="group absolute inset-y-0 left-0 z-10 w-1/4 cursor-w-resize">
            <ChevronLeft className="absolute left-4 top-1/2 size-6 -translate-y-1/2 text-white/0 transition-colors group-hover:text-white/50" />
          </button>
          {i < last && (
            <button type="button" aria-label={w.next} onClick={() => go(1)} className="group absolute inset-y-0 right-0 z-10 w-3/4 cursor-e-resize">
              <ChevronRight className="absolute right-4 top-1/2 size-6 -translate-y-1/2 text-white/0 transition-colors group-hover:text-white/50" />
            </button>
          )}
        </>
      )}

      <div className="relative z-[5] mx-auto flex h-full max-w-3xl flex-col px-8 pb-12 pt-20 sm:px-12">
        {error ? (
          <Center>
            <p className="text-[15px] text-white/80">{error}</p>
          </Center>
        ) : !data ? (
          <Center>
            <p className="wr-pulse text-[15px] text-white/70">{w.loading}</p>
          </Center>
        ) : empty ? (
          <Center>
            <p className="text-[16px] text-white/80">{w.tooLittle}</p>
          </Center>
        ) : (
          card && (
            <div key={card.key} className={cn("h-full", card.key === "summary" && "relative z-20")}>
              {card.body(true)}
            </div>
          )
        )}
      </div>
      {savedMsg && <p className="absolute bottom-5 left-1/2 z-30 -translate-x-1/2 rounded-full bg-white/15 px-4 py-1.5 text-[13px]">{savedMsg}</p>}
    </div>,
    document.body,
  );
}

function SummaryCard({ data, onSaved }: { data: Wrapped; onSaved: (m: string | null) => void }) {
  const t = useT();
  const s = t.wrapped.summary;
  const canvas = useRef<HTMLCanvasElement>(null);
  const lines = useMemo(() => {
    const out: [string, string][] = [[s.kept, fmtMoney(data.kept)]];
    if (data.rateBps !== null) out.push([s.rate, fmtBps(data.rateBps, 0)]);
    if (data.topCategory) out.push([s.top, data.topCategory.name]);
    if (data.topMerchant) out.push([s.regular, data.topMerchant.name]);
    if (data.netWorth) {
      const d = data.netWorth.to - data.netWorth.from;
      out.push([s.worth, `${d >= 0 ? "+" : "−"}${fmtMoney(Math.abs(d))}`]);
    }
    return out;
  }, [data, s]);

  useEffect(() => {
    if (canvas.current) drawSummary(canvas.current, { title: t.wrapped.intro.title(data.year), lines });
  }, [lines, data.year, t]);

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
      onSaved(s.saved);
      setTimeout(() => onSaved(null), 2500);
    } catch (e: unknown) {
      onSaved(String((e as { message?: string })?.message ?? e));
    }
  };

  return (
    <div className="flex h-full flex-col items-center justify-center gap-6">
      <Kicker>{s.kicker}</Kicker>
      <canvas ref={canvas} width={1080} height={1350} className="wr-pop h-auto max-h-[58vh] w-auto max-w-full rounded-2xl shadow-[0_30px_80px_oklch(0_0_0/0.5)]" />
      <button
        type="button"
        onClick={download}
        className="wr-rise wr-d2 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-medium text-[oklch(0.2_0.03_260)] transition-transform hover:scale-[1.03]"
      >
        <Download className="size-4" />
        {s.save}
      </button>
      <p className="wr-rise wr-d3 max-w-sm text-center text-[12px] text-white/50">{s.note}</p>
    </div>
  );
}

function Visits({ n, run, label }: { n: number; run: boolean; label: (n: number) => string }) {
  const v = useCountUp(n, run, 900);
  return <p className="wr-rise wr-d2 tnum mt-6 text-[26px] text-white/90">{label(v)}</p>;
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="wr-rise text-[12px] font-medium uppercase tracking-[0.18em] text-white/55">{children}</p>;
}

function Center({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center text-center">{children}</div>;
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-9 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white">
      {children}
    </button>
  );
}

const WRAPPED_CSS = `
@keyframes wr-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes wr-rise { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
@keyframes wr-pop { 0% { opacity: 0; transform: scale(.86) } 60% { opacity: 1; transform: scale(1.03) } 100% { transform: none } }
@keyframes wr-grow { from { transform: scaleY(0) } to { transform: scaleY(1) } }
@keyframes wr-progress { from { width: 0 } to { width: 100% } }
@keyframes wr-pulse { 50% { opacity: .4 } }
.wr-fade { animation: wr-fade .6s ease both }
.wr-rise { animation: wr-rise .7s cubic-bezier(.2,.8,.2,1) both; animation-delay: .15s }
.wr-pop { animation: wr-pop .8s cubic-bezier(.2,.8,.2,1) both; animation-delay: .25s }
.wr-grow { transform-origin: bottom; animation: wr-grow .9s cubic-bezier(.2,.8,.2,1) both }
.wr-d2 { animation-delay: .55s } .wr-d3 { animation-delay: .9s }
.wr-progress { animation: wr-progress linear both }
.wr-pulse { animation: wr-pulse 1.4s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) {
  .wr-fade, .wr-rise, .wr-pop, .wr-grow, .wr-pulse { animation: none }
}
`;
