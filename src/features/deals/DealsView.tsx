import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { Banner, Button, Empty, PageHead, Segmented } from "@/components/ui/controls";
import { api } from "@/lib/ipc";
import { fmtBps, fmtMoney } from "@/lib/money";
import { region } from "@/lib/region";
import type { Deal, DealInputs, DealStatus, DealTargets } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { DealEditor } from "./DealEditor";
import { DEFAULT_TARGETS, DOT, TEXT, tone, type Tone } from "./tone";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A new deal starts from what is usual where the person lives. */
function blank(): DealInputs {
  const s = region().simulator;
  return {
    priceMinor: 0,
    purchaseTaxBps: s.transferTaxBps,
    otherClosingBps: s.otherClosingBps,
    renovationMinor: 0,
    otherUpfrontMinor: 0,
    monthlyRentMinor: 0,
    vacancyBps: 500,
    mgmtFeeBps: s.mgmtFeeBps,
    maintenanceBps: s.maintenanceBps,
    propertyTaxYearlyMinor: 0,
    rentalTaxBps: s.rentalTaxBps,
    costs: [],
    loanBps: s.financingBps,
    rateBps: s.mortgageRateBps,
    termMonths: s.mortgageTermMonths,
    appreciationBps: 200,
    growthBps: 200,
    holdYears: 10,
    notes: "",
  };
}

export function DealsView() {
  const t = useT();
  const d = t.deals;
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [targets, setTargets] = useState<DealTargets>(DEFAULT_TARGETS);
  const [filter, setFilter] = useState<DealStatus>("considering");
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .dealList()
      .then((b) => {
        setDeals(b.deals);
        setTargets(b.targets);
      })
      .catch((e: unknown) => setError(msg(e)));
  }, []);
  useEffect(load, [load]);

  const targetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const changeTargets = (next: DealTargets) => {
    setTargets(next);
    clearTimeout(targetTimer.current);
    targetTimer.current = setTimeout(() => {
      api.dealSetTargets(next).catch((e: unknown) => setError(msg(e)));
    }, 700);
  };

  const counts = useMemo(() => {
    const c: Record<DealStatus, number> = { considering: 0, saved: 0, discarded: 0 };
    for (const x of deals ?? []) c[x.status] += 1;
    return c;
  }, [deals]);

  const run = (p: Promise<unknown>) =>
    p.then(load).catch((e: unknown) => setError(msg(e)));

  const create = () => {
    api
      .dealSave(null, d.defaultName, "considering", blank())
      .then((id) => {
        setFilter("considering");
        setOpenId(id);
        load();
      })
      .catch((e: unknown) => setError(msg(e)));
  };

  const open = deals?.find((x) => x.id === openId) ?? null;
  if (open) {
    return (
      <div className="min-w-0">
        {error && (
          <div className="px-10 pt-6">
            <Banner tone="bad">{error}</Banner>
          </div>
        )}
        <DealEditor
          key={open.id}
          deal={open}
          targets={targets}
          onTargets={changeTargets}
          onError={setError}
          onBack={() => {
            setOpenId(null);
            load();
          }}
        />
      </div>
    );
  }

  const shown = (deals ?? []).filter((x) => x.status === filter);

  return (
    <div className="min-w-0">
      <PageHead
        eyebrow={d.eyebrow}
        title={d.title}
        lede={d.lede}
        actions={
          <Button variant="primary" onClick={create}>
            <Plus className="size-3.5" strokeWidth={2} />
            {d.newDeal}
          </Button>
        }
      />
      <div className="space-y-5 px-10 pb-12">
        {error && <Banner tone="bad">{error}</Banner>}
        <div className="max-w-md">
          <Segmented
            options={(["considering", "saved", "discarded"] as const).map(
              (k) => [k, `${d.filter[k]} · ${counts[k]}`] as const,
            )}
            value={filter}
            onChange={setFilter}
          />
        </div>

        {deals && shown.length === 0 ? (
          <Empty
            title={d.empty[filter]![0]}
            body={d.empty[filter]![1]}
            {...(filter === "considering"
              ? { action: <Button variant="primary" onClick={create}>{d.newDeal}</Button> }
              : {})}
          />
        ) : (
          <Panel className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead>
                <tr className="border-b border-rule">
                  <Th>{d.columns.property}</Th>
                  <Th right>{d.columns.price}</Th>
                  <Th right>{d.columns.cashflow}</Th>
                  <Th right>{d.columns.netYield}</Th>
                  <Th right>{d.columns.cashOnCash}</Th>
                  <Th right>{d.columns.irr}</Th>
                  <Th>{null}</Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <DealRow
                    key={x.id}
                    deal={x}
                    targets={targets}
                    onOpen={() => setOpenId(x.id)}
                    onStatus={(s) => run(api.dealSetStatus(x.id, s))}
                    onDuplicate={() => run(api.dealDuplicate(x.id, d.copyOf(x.name)))}
                    onDelete={() => run(api.dealDelete(x.id))}
                  />
                ))}
              </tbody>
            </table>
          </Panel>
        )}
        <p className="text-[11px] leading-[1.6] text-ink-3">{d.disclaimer}</p>
      </div>
    </div>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return (
    <th className={cn("eyebrow px-4 py-3 font-normal", right && "text-right")}>{children}</th>
  );
}

function Cell({ value, tn }: { value: string; tn?: Tone }) {
  return (
    <td className="px-4 py-3 text-right">
      <span className={cn("tnum inline-flex items-center gap-1.5 text-[12.5px]", tn ? TEXT[tn] : "text-ink")}>
        {tn && <span className={cn("size-1.5 rounded-full", DOT[tn])} aria-hidden />}
        {value}
      </span>
    </td>
  );
}

function DealRow({
  deal,
  targets,
  onOpen,
  onStatus,
  onDuplicate,
  onDelete,
}: {
  deal: Deal;
  targets: DealTargets;
  onOpen: () => void;
  onStatus: (s: DealStatus) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const a = t.deals.actions;
  const na = t.deals.results.na;
  const [confirm, setConfirm] = useState(false);
  const r = deal.result;
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? na : fmtBps(v));
  const stop = (f: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    f();
  };

  return (
    <tr
      onClick={onOpen}
      className="cursor-pointer border-b border-rule last:border-b-0 transition-colors hover:bg-surface-hi"
    >
      <td className="px-4 py-3">
        <button type="button" onClick={onOpen} className="text-left text-[13px] text-ink">
          {deal.name}
        </button>
        {!r && <p className="text-[11px] text-ink-3">{t.deals.needsPrice}</p>}
      </td>
      <Cell value={deal.inputs.priceMinor ? fmtMoney(deal.inputs.priceMinor) : na} />
      <Cell
        value={r ? fmtMoney(r.cashflowMonthlyMinor) : na}
        tn={r ? tone(r.cashflowMonthlyMinor, targets.cashflowMonthlyMinor) : "none"}
      />
      <Cell value={pct(r?.netYieldBps)} tn={tone(r?.netYieldBps ?? null, targets.netYieldBps)} />
      <Cell value={pct(r?.cashOnCashBps)} tn={tone(r?.cashOnCashBps ?? null, targets.cashOnCashBps)} />
      <Cell value={pct(r?.irrBps)} tn={tone(r?.irrBps ?? null, targets.irrBps)} />
      <td className="px-4 py-3">
        <div className="flex items-center justify-end gap-1">
          {confirm ? (
            <>
              <span className="mr-1 text-[11.5px] text-ink-2">{a.confirmDelete}</span>
              <Button variant="danger" className="px-2 py-1 text-[11.5px]" onClick={stop(onDelete)}>
                {a.delete}
              </Button>
              <Button variant="ghost" className="px-2 py-1 text-[11.5px]" onClick={stop(() => setConfirm(false))}>
                {a.keep}
              </Button>
            </>
          ) : (
            <>
              {deal.status !== "saved" && (
                <Button className="px-2 py-1 text-[11.5px]" onClick={stop(() => onStatus("saved"))}>
                  {a.save}
                </Button>
              )}
              {deal.status === "discarded" ? (
                <Button variant="ghost" className="px-2 py-1 text-[11.5px]" onClick={stop(() => onStatus("considering"))}>
                  <RotateCcw className="size-3" strokeWidth={1.75} />
                  {a.reconsider}
                </Button>
              ) : (
                <Button variant="ghost" className="px-2 py-1 text-[11.5px]" onClick={stop(() => onStatus("discarded"))}>
                  <X className="size-3" strokeWidth={1.75} />
                  {a.discard}
                </Button>
              )}
              <IconButton label={a.duplicate} onClick={stop(onDuplicate)}>
                <Copy className="size-3.5" strokeWidth={1.75} />
              </IconButton>
              <IconButton label={a.delete} onClick={stop(() => setConfirm(true))}>
                <Trash2 className="size-3.5" strokeWidth={1.75} />
              </IconButton>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="rounded p-1.5 text-ink-3 transition-colors hover:bg-surface-hi hover:text-ink"
    >
      {children}
    </button>
  );
}
