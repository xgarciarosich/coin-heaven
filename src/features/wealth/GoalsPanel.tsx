import { useCallback, useEffect, useState } from "react";
import { Check, Pencil, Plus, Target, Trash2, X } from "lucide-react";
import { Panel, PanelBody, PanelHead } from "@/components/ui/panel";
import { Banner, Button, Segmented, TextField } from "@/components/ui/controls";
import { Amount } from "@/components/ui/amount";
import { api } from "@/lib/ipc";
import { fmtBps, fmtMoney } from "@/lib/money";
import type { Goal, GoalBook, GoalInput, GoalLine } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const dateLabel = (iso: string, months: readonly string[]) =>
  `${Number(iso.slice(8, 10))} ${months[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;
const lineKey = (l: { bucket: string; label: string }) => `${l.bucket}\u0000${l.label}`;

/**
 * Goals, read from the latest net-worth date: what each one has, what is
 * left, and what a month it takes to arrive on time. The money for a goal is
 * set aside from lines of the sheet, and the same money cannot be set aside
 * twice.
 */
export function GoalsPanel({ refreshKey }: { refreshKey: string }) {
  const t = useT();
  const g = t.wealth.goals;
  const [book, setBook] = useState<GoalBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [showPast, setShowPast] = useState(false);

  const load = useCallback(() => {
    api
      .goalList()
      .then(setBook)
      .catch((e: unknown) => setError(msg(e)));
  }, []);
  useEffect(load, [load, refreshKey]);

  if (!book) return null;
  const active = book.goals.filter((x) => x.status === "active");
  const past = book.goals.filter((x) => x.status !== "active");
  const act = (p: Promise<unknown>) =>
    p
      .then(() => {
        setConfirm(null);
        setEditing(null);
        load();
      })
      .catch((e: unknown) => setError(msg(e)));

  return (
    <Panel>
      <PanelHead
        label={g.title}
        aside={
          editing !== "new" && (
            <Button variant="secondary" disabled={book.lines.length === 0} onClick={() => setEditing("new")}>
              <Plus className="size-3.5" strokeWidth={2} />
              {g.newGoal}
            </Button>
          )
        }
      />
      {error && (
        <div className="px-5 pt-3">
          <Banner tone="bad">{error}</Banner>
        </div>
      )}
      {editing === "new" && (
        <GoalForm book={book} onCancel={() => setEditing(null)} onSave={(input) => act(api.goalSave(null, input))} />
      )}
      {active.length === 0 && editing !== "new" ? (
        <PanelBody>
          <p className="text-[12px] text-ink-3">{book.lines.length === 0 ? g.needSheet : g.empty}</p>
        </PanelBody>
      ) : (
        <div className="divide-y divide-rule">
          {active.map((goal) =>
            editing === goal.id ? (
              <GoalForm
                key={goal.id}
                book={book}
                initial={goal}
                onCancel={() => setEditing(null)}
                onSave={(input) => act(api.goalSave(goal.id, input))}
              />
            ) : (
              <GoalRow
                key={goal.id}
                goal={goal}
                confirming={confirm === goal.id}
                onEdit={() => setEditing(goal.id)}
                onDone={() => act(api.goalSetStatus(goal.id, "done"))}
                onAskDelete={() => setConfirm(goal.id)}
                onCancelDelete={() => setConfirm(null)}
                onDelete={() => act(api.goalDelete(goal.id))}
              />
            ),
          )}
        </div>
      )}
      {past.length > 0 && (
        <div className="border-t border-rule px-5 py-2.5">
          <button type="button" onClick={() => setShowPast((v) => !v)} className="text-[11.5px] text-ink-3 hover:text-ink">
            {showPast ? g.hidePast : g.showPast(past.length)}
          </button>
          {showPast && (
            <ul className="mt-2 space-y-1.5">
              {past.map((goal) => (
                <li key={goal.id} className="flex items-center gap-3 text-[12px]">
                  <span className="flex-1 truncate text-ink-2">{goal.name}</span>
                  <span className="text-ink-3">{goal.status === "done" ? g.reached : g.archived}</span>
                  <Button variant="ghost" onClick={() => act(api.goalSetStatus(goal.id, "active"))}>
                    {g.reopen}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {book.asOf && <p className="px-5 pb-3 text-[11px] text-ink-3">{g.asOf(dateLabel(book.asOf, t.common.months))}</p>}
    </Panel>
  );
}

function GoalRow({
  goal,
  confirming,
  onEdit,
  onDone,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  goal: Goal;
  confirming: boolean;
  onEdit: () => void;
  onDone: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const g = t.wealth.goals;
  const reached = goal.leftMinor === 0;
  return (
    <div className="space-y-2.5 px-5 py-4">
      <div className="flex items-start gap-3">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", reached ? "bg-positive/10 text-positive" : "bg-brass-wash text-brass")}>
          {reached ? <Check className="size-4" strokeWidth={2} /> : <Target className="size-4" strokeWidth={1.75} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] text-ink">{goal.name}</p>
          <p className="text-[11.5px] text-ink-3">
            {reached
              ? g.reachedLine(fmtMoney(goal.targetMinor))
              : goal.perMonthMinor !== null && goal.targetOn
                ? g.pace(fmtMoney(goal.perMonthMinor), dateLabel(goal.targetOn, t.common.months))
                : g.toGo(fmtMoney(goal.leftMinor))}
            {goal.basis === "contributions" && ` · ${g.countingAdded}`}
          </p>
        </div>
        <div className="text-right">
          <p className="tnum text-[13px] text-ink">
            {fmtMoney(goal.savedMinor)} <span className="text-ink-3">/ {fmtMoney(goal.targetMinor)}</span>
          </p>
          <p className="tnum text-[11px] text-ink-3">{fmtBps(goal.progressBps, 0)}</p>
        </div>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-hi" role="progressbar" aria-valuenow={goal.progressBps / 100} aria-valuemin={0} aria-valuemax={100} aria-label={goal.name}>
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", reached ? "bg-positive" : "bg-brass")}
          style={{ width: `${goal.progressBps / 100}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1">
        {confirming ? (
          <>
            <span className="mr-2 text-[12px] text-ink-2">{g.deleteSure}</span>
            <Button variant="ghost" onClick={onCancelDelete}>
              {t.common.cancel}
            </Button>
            <Button variant="danger" onClick={onDelete}>
              {g.delete}
            </Button>
          </>
        ) : (
          <>
            {reached && (
              <Button variant="ghost" onClick={onDone}>
                <Check className="size-3" strokeWidth={2} />
                {g.markReached}
              </Button>
            )}
            <Button variant="ghost" onClick={onEdit}>
              <Pencil className="size-3" strokeWidth={1.75} />
              {t.common.edit}
            </Button>
            <Button variant="ghost" aria-label={g.delete} title={g.delete} onClick={onAskDelete}>
              <Trash2 className="size-3" strokeWidth={1.75} />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function GoalForm({
  book,
  initial,
  onSave,
  onCancel,
}: {
  book: GoalBook;
  initial?: Goal;
  onSave: (g: GoalInput) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const g = t.wealth.goals;
  const [name, setName] = useState(initial?.name ?? "");
  const [target, setTarget] = useState(initial?.targetMinor ?? 0);
  const [targetOn, setTargetOn] = useState(initial?.targetOn ?? "");
  const [basis, setBasis] = useState<GoalInput["basis"]>(initial?.basis ?? "balance");
  const [lines, setLines] = useState<Map<string, GoalLine>>(
    () => new Map((initial?.lines ?? []).map((l) => [lineKey(l), l])),
  );
  // What this goal already holds is free for it while it is being edited.
  const own = new Map((initial?.lines ?? []).map((l) => [lineKey(l), l]));

  const toggle = (bucket: string, label: string, on: boolean) =>
    setLines((m) => {
      const next = new Map(m);
      const k = lineKey({ bucket, label });
      if (on) next.set(k, { bucket, label, earmarkMinor: null });
      else next.delete(k);
      return next;
    });

  return (
    <div className="space-y-4 border-b border-rule bg-brass-wash/30 px-5 py-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <TextField label={g.name} className="sm:col-span-2" value={name} placeholder={g.namePlaceholder} autoFocus onChange={(e) => setName(e.currentTarget.value)} />
        <div>
          <p className="eyebrow mb-1.5">{g.target}</p>
          <Amount value={target} onChange={setTarget} ariaLabel={g.target} />
        </div>
        <TextField label={g.by} type="date" value={targetOn} hint={g.byHint} onChange={(e) => setTargetOn(e.currentTarget.value)} />
      </div>
      <div className="max-w-md">
        <p className="eyebrow mb-1.5">{g.counts}</p>
        <Segmented
          options={[
            ["balance", g.basisBalance],
            ["contributions", g.basisContributions],
          ]}
          value={basis}
          onChange={setBasis}
        />
        <p className="mt-1.5 text-[11px] text-ink-3">{basis === "balance" ? g.basisBalanceNote : g.basisContributionsNote}</p>
      </div>
      <div>
        <p className="eyebrow mb-1.5">{g.from}</p>
        <div className="divide-y divide-rule/70 rounded-md border border-rule bg-surface">
          {book.lines.map((o) => {
            const k = lineKey(o);
            const chosen = lines.get(k);
            const free = o.freeMinor + (own.get(k) ? (own.get(k)?.earmarkMinor ?? o.valueMinor) : 0);
            return (
              <div key={k} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!chosen}
                    disabled={!chosen && free <= 0}
                    onChange={(e) => toggle(o.bucket, o.label, e.currentTarget.checked)}
                    className="size-3.5 accent-[var(--brass)]"
                  />
                  <span className="truncate text-[12.5px] text-ink">{o.label}</span>
                  <span className="text-[11px] text-ink-3">{o.className}</span>
                </label>
                <span className="tnum text-[11.5px] text-ink-3">{g.freeOf(fmtMoney(Math.min(free, o.valueMinor)), fmtMoney(o.valueMinor))}</span>
                {chosen && (
                  <div className="flex items-center gap-2">
                    <Segmented
                      options={[
                        ["all", g.wholeLine],
                        ["part", g.part],
                      ]}
                      value={chosen.earmarkMinor === null ? "all" : "part"}
                      onChange={(v) =>
                        setLines((m) => new Map(m).set(k, { ...chosen, earmarkMinor: v === "all" ? null : Math.min(free, target || free) }))
                      }
                    />
                    {chosen.earmarkMinor !== null && (
                      <div className="w-28">
                        <Amount value={chosen.earmarkMinor} ariaLabel={g.part} onChange={(v) => setLines((m) => new Map(m).set(k, { ...chosen, earmarkMinor: Math.max(v, 0) }))} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          <X className="size-3" strokeWidth={2} />
          {t.common.cancel}
        </Button>
        <Button
          variant="primary"
          disabled={!name.trim() || target <= 0}
          onClick={() =>
            onSave({
              name,
              targetMinor: target,
              targetOn: targetOn || null,
              basis,
              lines: [...lines.values()],
              dealId: initial?.dealId ?? null,
            })
          }
        >
          {initial ? t.common.save : g.create}
        </Button>
      </div>
    </div>
  );
}
