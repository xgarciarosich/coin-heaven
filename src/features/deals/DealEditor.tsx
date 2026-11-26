import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Plus, X, Target } from "lucide-react";
import { Panel, PanelBody, PanelHead } from "@/components/ui/panel";
import { Button, Segmented, SelectField, TextField } from "@/components/ui/controls";
import { Amount } from "@/components/ui/amount";
import { api } from "@/lib/ipc";
import { fmtBps, fmtDecimal, fmtMoney } from "@/lib/money";
import type { Deal, DealInputs, DealResult, DealStatus, DealTargets } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { MoneyField, NumberField, PercentField } from "./fields";
import { DOT, TEXT, tone, type Tone } from "./tone";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DealEditor({
  deal,
  targets,
  onTargets,
  onBack,
  onError,
}: {
  deal: Deal;
  targets: DealTargets;
  onTargets: (t: DealTargets) => void;
  onBack: () => void;
  onError: (m: string) => void;
}) {
  const t = useT();
  const d = t.deals;
  const [name, setName] = useState(deal.name);
  const [status, setStatus] = useState<DealStatus>(deal.status);
  const [inputs, setInputs] = useState<DealInputs>(deal.inputs);
  const [result, setResult] = useState<DealResult | null>(deal.result);
  const [state, setState] = useState<"saved" | "saving">("saved");

  // The latest values, for the save that runs after the person stops typing
  // and for the one that runs on the way out.
  const latest = useRef({ name, status, inputs });
  latest.current = { name, status, inputs };
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    const v = latest.current;
    if (!v.name.trim()) {
      setState("saved");
      return;
    }
    try {
      await api.dealSave(deal.id, v.name, v.status, v.inputs);
    } catch (e) {
      onError(msg(e));
    }
    setState("saved");
  }, [deal.id, onError]);

  const touch = () => {
    dirty.current = true;
    setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  };
  const edit = (patch: Partial<DealInputs>) => {
    setInputs((i) => ({ ...i, ...patch }));
    touch();
  };

  // Anything not yet saved is saved when the editor is left.
  useEffect(() => () => void flush(), [flush]);

  // What the figures come to, worked out by the same code that lists them.
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      api
        .dealEvaluate(inputs)
        .then((r) => live && setResult(r))
        .catch(() => live && setResult(null));
    }, 150);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [inputs]);

  const setCost = (at: number, patch: Partial<DealInputs["costs"][number]>) =>
    edit({ costs: inputs.costs.map((c, i) => (i === at ? { ...c, ...patch } : c)) });

  const statusOptions: readonly (readonly [DealStatus, string])[] = [
    ["considering", d.filter.considering],
    ["saved", d.filter.saved],
    ["discarded", d.filter.discarded],
  ];

  return (
    <div className="space-y-5 px-10 pb-12 pt-8">
      <div className="flex items-center justify-between gap-4">
        <Button
          variant="ghost"
          onClick={() => {
            void flush().then(onBack);
          }}
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.75} />
          {d.actions.back}
        </Button>
        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-3">
          {state === "saved" ? (
            <>
              <Check className="size-3.5 text-positive" strokeWidth={2} />
              {d.saved}
            </>
          ) : (
            d.saving
          )}
        </span>
      </div>

      <div className="grid gap-5 sm:grid-cols-[1fr_auto]">
        <TextField
          label={d.name}
          value={name}
          maxLength={120}
          onChange={(e) => {
            setName(e.currentTarget.value);
            touch();
          }}
          className="text-[15px]"
        />
        <div className="w-full space-y-1.5 sm:w-80">
          <span className="eyebrow block">{d.status}</span>
          <Segmented
            options={statusOptions}
            value={status}
            onChange={(s) => {
              setStatus(s);
              touch();
            }}
          />
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-5">
          <Section title={d.sections.purchase}>
            <MoneyField label={d.field.price} value={inputs.priceMinor} onChange={(v) => edit({ priceMinor: v })} />
            <PercentField label={d.field.purchaseTax} hint={d.field.purchaseTaxHint} value={inputs.purchaseTaxBps} onChange={(v) => edit({ purchaseTaxBps: v })} />
            <PercentField label={d.field.otherClosing} hint={d.field.otherClosingHint} value={inputs.otherClosingBps} onChange={(v) => edit({ otherClosingBps: v })} />
            <MoneyField label={d.field.renovation} value={inputs.renovationMinor} onChange={(v) => edit({ renovationMinor: v })} />
            <MoneyField label={d.field.otherUpfront} hint={d.field.otherUpfrontHint} value={inputs.otherUpfrontMinor} onChange={(v) => edit({ otherUpfrontMinor: v })} />
          </Section>

          <Section title={d.sections.rent}>
            <MoneyField label={d.field.rent} value={inputs.monthlyRentMinor} onChange={(v) => edit({ monthlyRentMinor: v })} />
            <PercentField label={d.field.vacancy} hint={d.field.vacancyHint} max={100} value={inputs.vacancyBps} onChange={(v) => edit({ vacancyBps: v })} />
            <PercentField label={d.field.mgmtFee} hint={d.field.mgmtFeeHint} max={100} value={inputs.mgmtFeeBps} onChange={(v) => edit({ mgmtFeeBps: v })} />
            <PercentField label={d.field.maintenance} hint={d.field.maintenanceHint} max={100} value={inputs.maintenanceBps} onChange={(v) => edit({ maintenanceBps: v })} />
            <PercentField label={d.field.rentalTax} hint={d.field.rentalTaxHint} max={100} value={inputs.rentalTaxBps} onChange={(v) => edit({ rentalTaxBps: v })} />
          </Section>

          <Panel>
            <PanelHead label={d.sections.costs[0] ?? ""} />
            <PanelBody className="space-y-4">
              <p className="text-[11.5px] leading-[1.6] text-ink-3">{d.sections.costs[1] ?? ""}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <MoneyField label={d.field.propertyTax} value={inputs.propertyTaxYearlyMinor} onChange={(v) => edit({ propertyTaxYearlyMinor: v })} />
              </div>
              {inputs.costs.length === 0 ? (
                <p className="text-[12px] text-ink-3">{d.field.noExtraCosts}</p>
              ) : (
                <ul className="space-y-2">
                  {inputs.costs.map((c, i) => (
                    <li key={i} className="grid grid-cols-[1fr_8rem_7rem_auto] items-center gap-2">
                      <input
                        aria-label={d.field.costName}
                        value={c.name}
                        maxLength={80}
                        onChange={(e) => setCost(i, { name: e.currentTarget.value })}
                        className="w-full rounded-md border border-rule bg-surface px-2.5 py-1.5 text-[12.5px] text-ink outline-none transition-colors focus:border-brass"
                      />
                      <Amount value={c.amountMinor} onChange={(v) => setCost(i, { amountMinor: v })} ariaLabel={d.field.costAmount} />
                      <SelectField
                        aria-label={d.field.costPer}
                        value={c.per}
                        onChange={(e) => setCost(i, { per: e.currentTarget.value as "month" | "year" })}
                      >
                        <option value="month">{d.field.perMonth}</option>
                        <option value="year">{d.field.perYear}</option>
                      </SelectField>
                      <button
                        type="button"
                        aria-label={d.field.removeCost(c.name)}
                        onClick={() => edit({ costs: inputs.costs.filter((_, k) => k !== i) })}
                        className="rounded p-1.5 text-ink-3 hover:bg-surface-hi hover:text-negative"
                      >
                        <X className="size-3.5" strokeWidth={1.75} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <Plus className="size-3.5 text-ink-3" strokeWidth={1.75} />
                {d.field.suggestions.map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() =>
                      edit({
                        costs: [
                          ...inputs.costs,
                          { name: s, amountMinor: 0, per: i === 1 || i === 2 ? "month" : "year" },
                        ],
                      })
                    }
                    className="rounded-full border border-rule px-2.5 py-1 text-[11.5px] text-ink-2 transition-colors hover:border-brass hover:text-ink"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </PanelBody>
          </Panel>

          <Section title={d.sections.mortgage}>
            <PercentField label={d.field.loanShare} hint={d.field.loanShareHint} max={100} value={inputs.loanBps} onChange={(v) => edit({ loanBps: v })} />
            <PercentField label={d.field.rate} max={30} value={inputs.rateBps} onChange={(v) => edit({ rateBps: v })} />
            <NumberField
              label={d.field.term}
              suffix={d.unit.years}
              scale={12}
              min={1}
              max={50}
              value={inputs.termMonths}
              onChange={(v) => edit({ termMonths: Math.max(12, v) })}
            />
          </Section>

          <Section title={d.sections.outlook}>
            <PercentField label={d.field.appreciation} hint={d.field.appreciationHint} min={-20} max={30} value={inputs.appreciationBps} onChange={(v) => edit({ appreciationBps: v })} />
            <PercentField label={d.field.growth} hint={d.field.growthHint} min={-20} max={30} value={inputs.growthBps} onChange={(v) => edit({ growthBps: v })} />
            <NumberField
              label={d.field.hold}
              suffix={d.unit.years}
              min={1}
              max={50}
              value={inputs.holdYears}
              onChange={(v) => edit({ holdYears: Math.min(50, Math.max(1, v)) })}
            />
          </Section>

          <Panel>
            <PanelHead label={d.notes} />
            <PanelBody>
              <textarea
                aria-label={d.notes}
                value={inputs.notes}
                maxLength={5000}
                rows={4}
                onChange={(e) => edit({ notes: e.currentTarget.value })}
                className="w-full resize-y rounded-md border border-rule bg-surface px-2.5 py-2 text-[12.5px] leading-[1.6] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-brass"
              />
              <p className="mt-1.5 text-[11px] text-ink-3">{d.notesHint}</p>
            </PanelBody>
          </Panel>
        </div>

        <Results dealId={deal.id} name={name} inputs={inputs} result={result} targets={targets} onTargets={onTargets} />
      </div>
    </div>
  );
}

function Section({ title, children }: { title: readonly string[]; children: React.ReactNode }) {
  return (
    <Panel>
      <PanelHead label={title[0] ?? ""} />
      <PanelBody className="space-y-4">
        <p className="text-[11.5px] leading-[1.6] text-ink-3">{title[1]}</p>
        <div className="grid gap-4 sm:grid-cols-2">{children}</div>
      </PanelBody>
    </Panel>
  );
}

function Results({
  dealId,
  name,
  inputs,
  result,
  targets,
  onTargets,
}: {
  dealId: number;
  name: string;
  inputs: DealInputs;
  result: DealResult | null;
  targets: DealTargets;
  onTargets: (t: DealTargets) => void;
}) {
  const t = useT();
  const d = t.deals;
  const r = d.results;
  const na = r.na;
  const [goalMade, setGoalMade] = useState(false);
  if (!result) {
    return (
      <Panel className="xl:sticky xl:top-6">
        <PanelBody>
          <p className="text-[12.5px] text-ink-3">{d.needsPrice}</p>
        </PanelBody>
      </Panel>
    );
  }
  const cf = result.cashflowMonthlyMinor;
  const cfTone = tone(cf, targets.cashflowMonthlyMinor);
  const pct = (v: number | null) => (v === null ? na : fmtBps(v));

  return (
    <aside className="space-y-5 xl:sticky xl:top-6">
      <Panel>
        <PanelBody className="space-y-1">
          <p className="eyebrow">{r.headline}</p>
          <p className={cn("display tnum text-[34px] leading-[1.1]", TEXT[cfTone === "none" ? "good" : cf < 0 ? "bad" : cfTone])}>
            {fmtMoney(cf)}
          </p>
          <p className="text-[12px] text-ink-3">
            {cf >= 0 ? r.positive : r.negative} · {r.headlineNote}
          </p>
        </PanelBody>

        <Group title={r.toBuy}>
          <Row label={r.price} value={fmtMoney(inputs.priceMinor)} />
          <Row label={r.purchaseTax} value={fmtMoney(result.purchaseTaxMinor)} />
          <Row label={r.otherCosts} value={fmtMoney(result.otherClosingMinor)} />
          <Row label={r.renovation} value={fmtMoney(inputs.renovationMinor)} />
          <Row label={r.total} value={fmtMoney(result.totalCostMinor)} strong />
          <Row label={r.loan} value={result.loanMinor ? `−${fmtMoney(result.loanMinor)}` : na} />
          <Row label={r.equity} value={fmtMoney(result.equityMinor)} strong />
          {result.equityMinor > 0 && (
            <div className="pt-1.5">
              {goalMade ? (
                <p className="text-[11.5px] text-positive">{d.goalMade}</p>
              ) : (
                <Button
                  variant="ghost"
                  onClick={() =>
                    api
                      .goalSave(null, {
                        name: d.goalName(name.trim() || d.defaultName),
                        targetMinor: result.equityMinor,
                        targetOn: null,
                        basis: "contributions",
                        lines: [],
                        dealId,
                      })
                      .then(() => setGoalMade(true))
                      .catch(() => setGoalMade(false))
                  }
                >
                  <Target className="size-3" strokeWidth={1.75} />
                  {d.saveForDeposit}
                </Button>
              )}
            </div>
          )}
        </Group>

        <Group title={r.eachMonth}>
          <Row label={r.rentIn} value={fmtMoney(result.rentCollectedMonthlyMinor)} />
          <Row label={r.runningOut} value={`−${fmtMoney(result.runningCostsMonthlyMinor)}`} />
          <Row label={r.mortgageOut} value={result.mortgageMonthlyMinor ? `−${fmtMoney(result.mortgageMonthlyMinor)}` : na} />
          <Row label={r.taxOut} value={result.taxMonthlyMinor ? `−${fmtMoney(result.taxMonthlyMinor)}` : na} />
          <Row label={r.net} value={fmtMoney(cf)} strong tone={cfTone === "none" ? undefined : cfTone} />
        </Group>

        <Group title={r.yardsticks}>
          <Row label={r.grossYield} value={pct(result.grossYieldBps)} hint={d.hints.grossYield} />
          <Row label={r.netYield} value={pct(result.netYieldBps)} hint={d.hints.netYield} tone={tone(result.netYieldBps, targets.netYieldBps)} />
          <Row label={r.cashOnCash} value={pct(result.cashOnCashBps)} hint={d.hints.cashOnCash} tone={tone(result.cashOnCashBps, targets.cashOnCashBps)} />
          <Row
            label={r.coverage}
            value={result.dscrX100 === null ? na : r.times(fmtDecimal(result.dscrX100 / 100, 2))}
            hint={d.hints.coverage}
            tone={tone(result.dscrX100, targets.dscrX100)}
          />
          <Row label={r.breakeven} value={pct(result.breakevenOccupancyBps)} hint={d.hints.breakeven} />
          <Row
            label={r.payback}
            value={result.paybackYearsX10 === null ? na : r.paybackYears(fmtDecimal(result.paybackYearsX10 / 10, 1))}
            hint={d.hints.payback}
          />
        </Group>

        <Group title={r.after(inputs.holdYears)}>
          <Row label={r.value} value={fmtMoney(result.valueAtEndMinor)} />
          <Row label={r.loanLeft} value={result.loanLeftMinor ? `−${fmtMoney(result.loanLeftMinor)}` : na} />
          <Row label={r.profit} value={fmtMoney(result.profitMinor)} strong tone={result.profitMinor < 0 ? "bad" : undefined} />
          <Row label={r.irr} value={pct(result.irrBps)} hint={d.hints.irr} tone={tone(result.irrBps, targets.irrBps)} />
          <Row
            label={r.multiple}
            value={result.equityMultipleX100 === null ? na : r.times(fmtDecimal(result.equityMultipleX100 / 100, 2))}
            hint={d.hints.multiple}
          />
        </Group>
      </Panel>

      <TargetsPanel targets={targets} onChange={onTargets} />
      <p className="text-[11px] leading-[1.6] text-ink-3">{d.disclaimer}</p>
    </aside>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-rule px-5 py-3.5">
      <h3 className="eyebrow mb-2">{title}</h3>
      <dl className="space-y-1.5">{children}</dl>
    </div>
  );
}

function Row({
  label,
  value,
  strong,
  hint,
  tone: tn,
}: {
  label: string;
  value: string;
  strong?: boolean;
  hint?: string;
  tone?: Tone | undefined;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3" title={hint}>
      <dt className={cn("flex items-center gap-1.5 text-[12.5px]", strong ? "text-ink" : "text-ink-2")}>
        {tn && <span className={cn("size-1.5 rounded-full", DOT[tn])} aria-hidden />}
        {label}
      </dt>
      <dd className={cn("tnum text-[12.5px]", strong ? "font-medium text-ink" : "text-ink", tn && TEXT[tn])}>{value}</dd>
    </div>
  );
}

function TargetsPanel({
  targets,
  onChange,
}: {
  targets: DealTargets;
  onChange: (t: DealTargets) => void;
}) {
  const t = useT();
  const g = t.deals.targets;
  return (
    <Panel>
      <PanelHead label={g.title} />
      <PanelBody className="space-y-4">
        <p className="text-[11.5px] leading-[1.6] text-ink-3">{g.body}</p>
        <div className="grid grid-cols-2 gap-3">
          <PercentField label={g.netYield} value={targets.netYieldBps} onChange={(v) => onChange({ ...targets, netYieldBps: v })} />
          <PercentField label={g.cashOnCash} value={targets.cashOnCashBps} onChange={(v) => onChange({ ...targets, cashOnCashBps: v })} />
          <MoneyField label={g.cashflow} value={targets.cashflowMonthlyMinor} onChange={(v) => onChange({ ...targets, cashflowMonthlyMinor: v })} />
          <NumberField
            label={g.coverage}
            suffix="×"
            scale={100}
            step={0.05}
            value={targets.dscrX100}
            onChange={(v) => onChange({ ...targets, dscrX100: v })}
          />
          <PercentField label={g.irr} value={targets.irrBps} onChange={(v) => onChange({ ...targets, irrBps: v })} />
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-3">
          {(["good", "near", "bad"] as const).map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <span className={cn("size-1.5 rounded-full", DOT[k])} />
              {k === "good" ? g.green : k === "near" ? g.amber : g.red}
            </li>
          ))}
        </ul>
      </PanelBody>
    </Panel>
  );
}
