import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  Link2,
  MoreHorizontal,
  Plus,
  Search,
  Split,
  Tag as TagIcon,
  SlidersHorizontal,
  Trash2,
  X,
  Shapes,
} from "lucide-react";
import { Panel, PanelBody, PanelHead } from "@/components/ui/panel";
import { Banner, Button, Empty, Segmented, SelectField, TextField } from "@/components/ui/controls";
import { Amount } from "@/components/ui/amount";
import { api } from "@/lib/ipc";
import { fmtCompact, fmtMoney, fmtMoneyExact } from "@/lib/money";
import type {
  Account,
  Batch,
  Category,
  EventItem,
  ImportImpact,
  Ledger,
  LedgerRow,
  SplitLine,
  Tag,
} from "@/lib/types";
import { CategoryField, CategoryPicker } from "@/components/ui/category-picker";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import type { Dict } from "@/locales/en";
import { RemoveImport } from "@/features/import/RemoveImport";
import { AutoCategorise } from "./AutoCategorise";
import { CategoriesTab } from "./CategoriesTab";
import { DeleteEvent, EventForm } from "./EventEditor";
import { UpcomingList } from "./Upcoming";
import { MonthlyReview } from "./MonthlyReview";
import { CategoryBadge, iconFor } from "@/lib/categoryIcons";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
type GroupBy = "day" | "month" | "category";
const GROUP_KEY = "coinheaven.txn.groupBy";

/** A category's colour, washed out enough to sit behind text. */
const wash = (c: string, pct = 14) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;

/**
 * The transaction manager: one list, read the way a statement is read.
 *
 * The totals for whatever is being looked at sit on top; one search box and
 * one Filter button replace a row of dropdowns; each line says what it is,
 * where it came from, what it was for and how much, and opens into a side
 * panel when clicked. Everything that changes many lines at once lives in a
 * bar that only appears once something is selected.
 */
export interface TxnFocus {
  categoryId: number;
  from: string;
  to: string;
  /** How the period reads in a sentence: "October 2026". */
  label: string;
}

export function TransactionManager({
  year,
  years,
  onYear,
  categories,
  events,
  accounts,
  batches,
  onChanged,
  onImport,
  onOverview,
  onOpenWealth,
  focus,
  onClearFocus,
}: {
  /** Opened from elsewhere to show one category over a stretch of dates. */
  focus?: TxnFocus | null | undefined;
  onClearFocus?: (() => void) | undefined;
  year: number;
  years: number[];
  onYear: (y: number) => void;
  categories: Category[];
  events: EventItem[];
  accounts: Account[];
  batches: Batch[];
  /** Something that other screens read has changed. */
  onChanged: () => void;
  onImport: () => void;
  onOverview: () => void;
  onOpenWealth: (() => void) | undefined;
}) {
  const t = useT();
  const m = t.ledger.manager;
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(focus?.categoryId ?? null);
  // A new focus replaces whatever category was picked before.
  useEffect(() => {
    if (focus) setCategoryId(focus.categoryId);
  }, [focus]);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [batchId, setBatchId] = useState<number | null>(null);
  const [onlyReview, setOnlyReview] = useState(false);
  const [tagId, setTagId] = useState<number | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [managingTags, setManagingTags] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [groupBy, setGroupByState] = useState<GroupBy>(() => {
    try {
      const v = localStorage.getItem(GROUP_KEY);
      return v === "month" || v === "category" ? v : "day";
    } catch {
      return "day";
    }
  });
  const setGroupBy = (g: GroupBy) => {
    setGroupByState(g);
    try {
      localStorage.setItem(GROUP_KEY, g);
    } catch {
      /* not remembered, still applied */
    }
  };

  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [panel, setPanel] = useState<{ kind: "new" } | { kind: "edit"; id: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [list, setList] = useState<"done" | "upcoming">("done");
  const [managing, setManaging] = useState(false);
  const [tidying, setTidying] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  const [removing, setRemoving] = useState<ImportImpact | null>(null);

  const load = useCallback(() => {
    api
      .txnList({
        // One import is read whole, whatever years its lines fall in.
        from: batchId !== null ? null : (focus?.from ?? `${year}-01-01`),
        to: batchId !== null ? null : (focus?.to ?? `${year}-12-31`),
        importBatchId: batchId,
        accountId,
        projectId,
        categoryId,
        search: search.trim() || null,
        needsReview: onlyReview || null,
        tagId,
        limit: 5000,
      })
      .then(setLedger)
      .catch((e: unknown) => setError(msg(e)));
    api
      .tagList()
      .then(setTags)
      .catch((e: unknown) => setError(msg(e)));
  }, [year, batchId, accountId, projectId, categoryId, search, onlyReview, tagId, focus]);

  useEffect(() => {
    const id = setTimeout(load, 150);
    return () => clearTimeout(id);
  }, [load]);

  const refresh = () => {
    load();
    onChanged();
    setSelected(new Set());
    setBulkDeleting(false);
  };

  const colourOf = useMemo(() => {
    const map = new Map(categories.map((c) => [c.id, c]));
    return (id: number | null) => (id === null ? null : (map.get(id) ?? null));
  }, [categories]);

  const rows = useMemo(() => ledger?.rows ?? [], [ledger]);
  const shownIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const sameMerchantIds = useMemo(() => {
    if (selected.size === 0) return [];
    const picked = new Set(rows.filter((r) => selected.has(r.id) && r.merchant).map((r) => r.merchant));
    return rows.filter((r) => r.merchant && picked.has(r.merchant) && !selected.has(r.id)).map((r) => r.id);
  }, [rows, selected]);

  const selectMany = (ids: number[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const assign = (ids: number[], cat: number | null, project: number | null) =>
    api
      .txnAssign(ids, cat, project)
      .then(refresh)
      .catch((e: unknown) => setError(msg(e)));

  const activeFilters =
    (categoryId !== null ? 1 : 0) +
    (projectId !== null ? 1 : 0) +
    (accountId !== null ? 1 : 0) +
    (batchId !== null ? 1 : 0) +
    (onlyReview ? 1 : 0) +
    (tagId !== null ? 1 : 0);
  const clearFilters = () => {
    setCategoryId(null);
    setProjectId(null);
    setAccountId(null);
    setBatchId(null);
    setOnlyReview(false);
    setTagId(null);
    setRemoving(null);
  };

  const editingRow = panel?.kind === "edit" ? (rows.find((r) => r.id === panel.id) ?? null) : null;
  const openEvents = events.filter((e) => !e.isClosed);

  return (
    <div className="space-y-4">
      {error && (
        <Banner tone="bad">
          {error}
          <button type="button" className="ml-3 underline" onClick={() => setError(null)}>
            {t.common.close}
          </button>
        </Banner>
      )}

      <MonthlyReview
        onReview={() => {
          setList("done");
          setOnlyReview(true);
          setFiltersOpen(true);
        }}
        onMatches={onImport}
        onNetWorth={onOpenWealth}
        onInsights={onOverview}
      />

      {/* ------------------------------------------------ actions + totals */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="relative">
          <Button variant="ghost" aria-label={m.more} title={m.more} onClick={() => setMenuOpen((v) => !v)}>
            <MoreHorizontal className="size-4" strokeWidth={1.75} />
          </Button>
          {menuOpen && (
            <Menu onClose={() => setMenuOpen(false)}>
              <MenuItem
                active={managing}
                onClick={() => {
                  setManaging((v) => !v);
                  setMenuOpen(false);
                }}
              >
                {m.manageCategories}
              </MenuItem>
              <MenuItem
                active={showEvents}
                onClick={() => {
                  setShowEvents((v) => !v);
                  setMenuOpen(false);
                }}
              >
                {m.showEvents(openEvents.length)}
              </MenuItem>
              <MenuItem
                active={managingTags}
                onClick={() => {
                  setManagingTags((v) => !v);
                  setMenuOpen(false);
                }}
              >
                {m.manageTags}
              </MenuItem>
              <MenuItem
                active={tidying}
                onClick={() => {
                  setTidying((v) => !v);
                  setMenuOpen(false);
                }}
              >
                {t.ledger.autoCategorise}
              </MenuItem>
            </Menu>
          )}
        </div>
        <Button variant="secondary" onClick={onImport}>
          <Download className="size-3.5" strokeWidth={1.75} />
          {m.importBtn}
        </Button>
        <Button variant="primary" disabled={accounts.length === 0} title={accounts.length === 0 ? m.noAccounts : undefined} onClick={() => setPanel({ kind: "new" })}>
          <Plus className="size-3.5" strokeWidth={2} />
          {m.newTxn}
        </Button>
      </div>

      <div className="grid grid-cols-1 overflow-hidden rounded-[10px] border border-rule bg-surface sm:grid-cols-3 sm:divide-x sm:divide-rule">
        <Stat label={m.totalCount} value={ledger ? String(ledger.total) : "—"} note={ledger ? m.inView(ledger.total, rows.length) : ""} />
        <Stat label={m.income} value={ledger ? fmtMoneyExact(ledger.incomeMinor) : "—"} tone="positive" note={m.transfersLeftOut} />
        <Stat label={m.expenses} value={ledger ? fmtMoneyExact(ledger.expenseMinor) : "—"} note={m.transfersLeftOut} />
      </div>

      {/* --------------------------------------- tools opened from the menu */}
      {managing && (
        <Drawerless title={m.manageCategories} onClose={() => setManaging(false)}>
          <CategoriesTab categories={categories} onChanged={refresh} />
        </Drawerless>
      )}
      {managingTags && (
        <Drawerless title={m.manageTags} onClose={() => setManagingTags(false)}>
          <TagsEditor tags={tags} onChanged={refresh} onError={setError} />
        </Drawerless>
      )}
      {tidying && (
        <AutoCategorise categories={categories} events={openEvents} onApplied={refresh} onHide={() => setTidying(false)} />
      )}
      {showEvents && (
        <EventsPanel categories={categories} events={events} onChanged={refresh} onError={setError} onClose={() => setShowEvents(false)} />
      )}

      {focus && batchId === null && (
        <Banner>
          {m.focusing(categories.find((c) => c.id === focus.categoryId)?.name ?? "—", focus.label, ledger?.total ?? 0)}
          <Button
            variant="ghost"
            className="ml-3 align-middle"
            onClick={() => {
              setCategoryId(null);
              onClearFocus?.();
            }}
          >
            {t.ledger.showAll}
          </Button>
        </Banner>
      )}

      {batchId !== null && (
        <div className="space-y-3">
          <Banner>
            {t.ledger.showingImport(batches.find((b) => b.id === batchId)?.sourceFilename ?? "—", ledger?.total ?? 0)}
            <span className="ml-3 inline-flex gap-2 align-middle">
              <Button
                variant="danger"
                onClick={() =>
                  api
                    .importImpact(batchId)
                    .then(setRemoving)
                    .catch((e: unknown) => setError(msg(e)))
                }
              >
                {t.importer.undo}
              </Button>
              <Button variant="ghost" onClick={() => setBatchId(null)}>
                {t.ledger.showAll}
              </Button>
            </span>
          </Banner>
          {removing && (
            <RemoveImport
              batchId={batchId}
              impact={removing}
              onCancel={() => setRemoving(null)}
              onDone={() => {
                setRemoving(null);
                setBatchId(null);
                refresh();
              }}
              onError={setError}
            />
          )}
        </div>
      )}

      {/* ------------------------------------------------------- the list */}
      <div className="w-64">
        <Segmented
          options={[
            ["done", m.tabDone],
            ["upcoming", m.tabUpcoming],
          ]}
          value={list}
          onChange={setList}
        />
      </div>
      <Panel>
        {list === "upcoming" ? (
          <UpcomingList categories={categories} />
        ) : (
        <>
        <div className="space-y-3 border-b border-rule px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-[14rem] flex-1 items-center gap-2 rounded-md border border-rule bg-surface px-2.5 py-1.5 focus-within:border-brass">
              <Search className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.75} />
              <input
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                placeholder={m.searchPlaceholder}
                aria-label={t.ledger.search}
                className="w-full bg-transparent text-[12.5px] text-ink outline-none placeholder:text-ink-3"
              />
              {search && (
                <button type="button" onClick={() => setSearch("")} aria-label={t.common.close} className="text-ink-3 hover:text-ink">
                  <X className="size-3" strokeWidth={2} />
                </button>
              )}
            </label>
            <Button variant={filtersOpen || activeFilters > 0 ? "primary" : "secondary"} onClick={() => setFiltersOpen((v) => !v)}>
              <SlidersHorizontal className="size-3.5" strokeWidth={1.75} />
              {m.filter}
              {activeFilters > 0 && <span className="tnum">· {activeFilters}</span>}
            </Button>
            <div className="w-[17rem]">
              <Segmented
                options={[
                  ["day", m.groupBy.day],
                  ["month", m.groupBy.month],
                  ["category", m.groupBy.category],
                ]}
                value={groupBy}
                onChange={setGroupBy}
              />
            </div>
          </div>

          {filtersOpen && (
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-hi p-3 sm:grid-cols-3 lg:grid-cols-6">
              <SelectField label={t.ledger.year} value={year} onChange={(e) => onYear(Number(e.currentTarget.value))}>
                {(years.length > 0 ? years : [year]).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </SelectField>
              <CategoryField
                label={t.ledger.category}
                categories={categories}
                value={categoryId}
                onChange={setCategoryId}
                emptyLabel={t.ledger.allCategories}
              />
              <SelectField label={t.ledger.event} value={projectId ?? ""} onChange={(e) => setProjectId(e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
                <option value="">{t.ledger.allEvents}</option>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </SelectField>
              <SelectField label={t.ledger.account} value={accountId ?? ""} onChange={(e) => setAccountId(e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
                <option value="">{t.ledger.allAccounts}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label={t.ledger.fromImport}
                value={batchId ?? ""}
                onChange={(e) => {
                  setBatchId(e.currentTarget.value ? Number(e.currentTarget.value) : null);
                  setRemoving(null);
                }}
              >
                <option value="">{t.ledger.anyImport}</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.sourceFilename ?? "—"} · {b.importedAt.slice(0, 10)}
                  </option>
                ))}
              </SelectField>
              <SelectField label={m.tag} value={tagId ?? ""} onChange={(e) => setTagId(e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
                <option value="">{m.anyTag}</option>
                {tags.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </SelectField>
              <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-3 lg:col-span-6">
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.currentTarget.checked)} className="size-3.5 accent-[var(--brass)]" />
                  <span className="text-[12px] text-ink-2">{t.ledger.needsReview}</span>
                </label>
                {activeFilters > 0 && (
                  <Button variant="ghost" onClick={clearFilters}>
                    {m.clearFilters}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {ledger === null ? (
          <div className="h-40" />
        ) : rows.length === 0 ? (
          <PanelBody>
            <Empty title={t.ledger.nothingHere} body={t.ledger.nothingHereBody} />
          </PanelBody>
        ) : (
          <TxnList
            rows={rows}
            groupBy={groupBy}
            categories={categories}
            colourOf={colourOf}
            selected={selected}
            onSelectMany={selectMany}
            openAll={search.trim() !== "" || batchId !== null}
            activeId={panel?.kind === "edit" ? panel.id : null}
            onOpen={(id) => setPanel({ kind: "edit", id })}
            onCategory={(id, cat) => assign([id], cat, null)}
            onTag={(id) => {
              setTagId(id);
              setFiltersOpen(true);
            }}
            onSearchSame={(r) => {
              setSearch(r.merchant ?? r.description);
              setBatchId(null);
            }}
          />
        )}
        </>
        )}
      </Panel>

      {/* ------------------------------------------------- the bulk bar */}
      {selected.size > 0 && (
        <div className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-2 rounded-[12px] border border-rule bg-surface px-3 py-2 shadow-[0_8px_24px_oklch(0_0_0/0.14)]">
          <span className="px-1 text-[12px] font-medium text-ink">{t.ledger.selected(selected.size)}</span>
          {selected.size < shownIds.length && (
            <Button variant="ghost" onClick={() => selectMany(shownIds, true)}>
              {t.ledger.selectAll(shownIds.length)}
            </Button>
          )}
          {sameMerchantIds.length > 0 && (
            <Button variant="ghost" onClick={() => selectMany(sameMerchantIds, true)}>
              {t.ledger.sameMerchant(sameMerchantIds.length)}
            </Button>
          )}
          <CategoryPicker
            categories={categories}
            value={null}
            onChange={(id) => id !== null && assign([...selected], id, null)}
            label={t.ledger.setCategory}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-rule bg-surface px-2.5 text-[12px] text-ink-2 hover:border-brass/50 hover:text-ink"
          >
            <Shapes className="size-3.5" strokeWidth={1.75} />
            {t.ledger.setCategory}
          </CategoryPicker>
          {openEvents.length > 0 && (
            <SelectField value="" className="w-40" onChange={(e) => e.currentTarget.value && assign([...selected], null, Number(e.currentTarget.value))}>
              <option value="">{t.ledger.addToEvent}</option>
              {openEvents.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </SelectField>
          )}
          {tags.length > 0 && (
            <SelectField
              value=""
              className="w-36"
              onChange={(e) => {
                const v = e.currentTarget.value;
                if (!v) return;
                const [op, id] = v.split(":");
                api
                  .txnTagSet([...selected], Number(id), op === "on")
                  .then(refresh)
                  .catch((err: unknown) => setError(msg(err)));
              }}
            >
              <option value="">{m.addTag}</option>
              {tags.map((g) => (
                <option key={g.id} value={`on:${g.id}`}>
                  {g.name}
                </option>
              ))}
              <optgroup label={m.removeTag}>
                {tags.map((g) => (
                  <option key={`off${g.id}`} value={`off:${g.id}`}>
                    {g.name}
                  </option>
                ))}
              </optgroup>
            </SelectField>
          )}
          <Button
            variant="ghost"
            onClick={() =>
              api
                .txnSetNeutral([...selected], true)
                .then(refresh)
                .catch((e: unknown) => setError(msg(e)))
            }
          >
            {t.ledger.markTransfer}
          </Button>
          {bulkDeleting ? (
            <>
              <span className="text-[12px] text-ink-2">{t.ledger.deleteSelectedSure(selected.size)}</span>
              <Button variant="ghost" onClick={() => setBulkDeleting(false)}>
                {t.common.cancel}
              </Button>
              <Button
                variant="danger"
                onClick={() =>
                  api
                    .txnDelete([...selected])
                    .then(refresh)
                    .catch((e: unknown) => setError(msg(e)))
                }
              >
                {t.ledger.deleteSelected}
              </Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setBulkDeleting(true)}>
              <Trash2 className="size-3" strokeWidth={1.75} />
              {t.ledger.deleteSelected}
            </Button>
          )}
          <Button
            variant="ghost"
            aria-label={m.clearSelection}
            title={m.clearSelection}
            onClick={() => {
              setSelected(new Set());
              setBulkDeleting(false);
            }}
          >
            <X className="size-3.5" strokeWidth={2} />
          </Button>
        </div>
      )}

      {/* ----------------------------------------------- the side panel */}
      {panel && (panel.kind === "new" || editingRow) && (
        <SidePanel title={panel.kind === "new" ? m.newTitle : m.editTitle} onClose={() => setPanel(null)}>
          <TxnForm
            key={panel.kind === "new" ? "new" : panel.id}
            row={editingRow}
            year={year}
            categories={categories}
            events={events}
            accounts={accounts}
            tags={tags}
            onTagsChanged={refresh}
            onError={setError}
            onDone={() => {
              setPanel(null);
              refresh();
            }}
            onCancel={() => setPanel(null)}
          />
        </SidePanel>
      )}
    </div>
  );
}

/* ================================================================ list == */

interface Group {
  key: string;
  label: string;
  rows: LedgerRow[];
  net: number;
}

const monthName = (t: Dict, p: string) => t.common.monthsLong[Number(p.slice(5, 7)) - 1] ?? p;

function groupRows(rows: LedgerRow[], by: GroupBy, t: Dict): Group[] {
  const keyOf = (r: LedgerRow): [string, string] => {
    if (by === "day")
      return [r.bookedOn, t.ledger.manager.day(Number(r.bookedOn.slice(8, 10)), monthName(t, r.bookedOn), r.bookedOn.slice(0, 4))];
    if (by === "month") {
      const p = r.bookedOn.slice(0, 7);
      return [p, `${monthName(t, p)} ${p.slice(0, 4)}`];
    }
    return [String(r.categoryId ?? "none"), r.categoryName ?? t.common.uncategorised];
  };
  const map = new Map<string, Group>();
  for (const r of rows) {
    const [key, label] = keyOf(r);
    let g = map.get(key);
    if (!g) {
      g = { key, label, rows: [], net: 0 };
      map.set(key, g);
    }
    g.rows.push(r);
    g.net += r.netMinor;
  }
  const groups = [...map.values()];
  // Days and months newest first, as a statement app reads; categories by
  // weight, biggest first.
  if (by === "category") groups.sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || a.label.localeCompare(b.label));
  else groups.sort((a, b) => b.key.localeCompare(a.key));
  for (const g of groups) g.rows.sort((a, b) => b.bookedOn.localeCompare(a.bookedOn) || b.id - a.id);
  return groups;
}

function TxnList({
  rows,
  groupBy,
  categories,
  colourOf,
  selected,
  onSelectMany,
  openAll,
  activeId,
  onOpen,
  onCategory,
  onTag,
  onSearchSame,
}: {
  rows: LedgerRow[];
  groupBy: GroupBy;
  categories: Category[];
  colourOf: (id: number | null) => Category | null;
  selected: Set<number>;
  onSelectMany: (ids: number[], on: boolean) => void;
  openAll: boolean;
  activeId: number | null;
  onOpen: (id: number) => void;
  onCategory: (id: number, cat: number | null) => void;
  onTag: (id: number) => void;
  onSearchSame: (r: LedgerRow) => void;
}) {
  const t = useT();
  const m = t.ledger.manager;
  const groups = useMemo(() => groupRows(rows, groupBy, t), [rows, groupBy, t]);

  // Days are always open: there are many of them and each is short. Months
  // and categories open when asked, or all at once when the list has been
  // narrowed to an answer.
  const collapsible = groupBy !== "day";
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [openFor, setOpenFor] = useState<string>("");
  const stamp = `${groupBy}|${openAll ? "all" : ""}|${openAll ? rows.length : ""}`;
  if (openFor !== stamp) {
    setOpenFor(stamp);
    setOpen(openAll ? new Set(groups.map((g) => g.key)) : new Set());
  }
  const isOpen = (k: string) => !collapsible || open.has(k) || groups.find((g) => g.key === k)?.rows.some((r) => r.id === activeId);
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const visible = useMemo(() => groups.flatMap((g) => (isOpen(g.key) ? g.rows.map((r) => r.id) : [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, open, collapsible, activeId]);
  const anchor = useRef<number | null>(null);
  const pick = (id: number, shift: boolean) => {
    const from = anchor.current === null ? -1 : visible.indexOf(anchor.current);
    const to = visible.indexOf(id);
    if (shift && from !== -1 && to !== -1) {
      const [a, b] = from < to ? [from, to] : [to, from];
      onSelectMany(visible.slice(a, b + 1), !selected.has(id));
    } else onSelectMany([id], !selected.has(id));
    anchor.current = id;
  };
  const stateOf = (ids: number[]) => {
    const n = ids.filter((i) => selected.has(i)).length;
    return n === 0 ? "none" : n === ids.length ? "all" : "some";
  };
  const all = stateOf(rows.map((r) => r.id));

  return (
    <div className="px-3 pb-3">
      <div className="sticky top-0 z-10 flex items-center gap-3 bg-surface px-3 pt-3 pb-2">
        <Tick
          state={all}
          label={m.selectAllShown}
          onChange={(on) => onSelectMany(rows.map((r) => r.id), on)}
        />
        <span className="eyebrow ml-11 flex-1">{m.colTxn}</span>
        <span className="eyebrow hidden w-44 md:block">{m.colCategory}</span>
        <span className="eyebrow hidden w-40 lg:block">{m.colTags}</span>
        <span className="eyebrow w-28 text-right">{m.colAmount}</span>
        <span className="w-12" />
      </div>
      <div className="overflow-hidden rounded-[10px] border border-rule">
        {groups.map((g) => {
          const ids = g.rows.map((r) => r.id);
          const opened = isOpen(g.key);
          return (
            <section key={g.key} className="border-t border-rule first:border-t-0 [content-visibility:auto] [contain-intrinsic-size:auto_120px]">
              <header
                className={cn("flex items-center gap-3 bg-surface-hi/70 px-3 py-1.5", collapsible && "cursor-pointer hover:bg-surface-hi")}
                onClick={collapsible ? () => toggle(g.key) : undefined}
              >
                <Tick state={stateOf(ids)} label={t.ledger.selectGroup(g.label, ids.length)} onChange={(on) => onSelectMany(ids, on)} />
                {collapsible && (
                  <ChevronDown className={cn("size-3.5 shrink-0 text-ink-3 transition-transform", !opened && "-rotate-90")} strokeWidth={1.75} />
                )}
                <span className="eyebrow flex-1 truncate">
                  {g.label}
                  {ids.length > 1 && <span className="tnum"> · {ids.length}</span>}
                </span>
                {/* A day with one line would only repeat that line's amount. */}
                {(ids.length > 1 || collapsible) && (
                  <span className={cn("tnum pr-12 text-[12px]", g.net < 0 ? "text-ink-2" : "text-positive")}>{fmtMoneyExact(g.net)}</span>
                )}
              </header>
              {opened && (
                <div className="divide-y divide-rule/70 bg-surface">
                  {g.rows.map((r) => (
                    <TxnRow
                      key={r.id}
                      row={r}
                      cat={colourOf(r.categoryId)}
                      categories={categories}
                      checked={selected.has(r.id)}
                      active={activeId === r.id}
                      onPick={(shift) => pick(r.id, shift)}
                      onOpen={() => onOpen(r.id)}
                      onCategory={(cat) => onCategory(r.id, cat)}
                      onTag={onTag}
                      onSearchSame={() => onSearchSame(r)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Tick({ state, label, onChange }: { state: "all" | "some" | "none"; label: string; onChange: (on: boolean) => void }) {
  return (
    <input
      type="checkbox"
      checked={state === "all"}
      ref={(el) => {
        if (el) el.indeterminate = state === "some";
      }}
      onClick={(e) => e.stopPropagation()}
      onChange={() => onChange(state !== "all")}
      aria-label={label}
      title={label}
      className="size-3.5 shrink-0 accent-[var(--brass)]"
    />
  );
}

function TxnRow({
  row,
  cat,
  categories,
  checked,
  active,
  onPick,
  onOpen,
  onCategory,
  onTag,
  onSearchSame,
}: {
  row: LedgerRow;
  cat: Category | null;
  categories: Category[];
  checked: boolean;
  active: boolean;
  onPick: (shift: boolean) => void;
  onOpen: () => void;
  onCategory: (cat: number | null) => void;
  onTag: (id: number) => void;
  onSearchSame: () => void;
}) {
  const t = useT();
  const m = t.ledger.manager;
  const netted = row.netMinor !== row.amountMinor;
  const tint = cat?.color ?? "var(--ink-3)";
  const PillIcon = iconFor(row.categoryName, cat?.icon);
  const initial = (row.merchant ?? row.description).trim().charAt(0).toUpperCase() || "·";
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input, select, a")) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onOpen();
      }}
      aria-label={`${m.open}: ${row.description}`}
      className={cn(
        "group flex cursor-pointer items-center gap-3 px-3 py-2.5 outline-none transition-colors hover:bg-surface-hi focus-visible:bg-surface-hi",
        checked && "bg-brass-wash/50",
        active && "bg-brass-wash/70",
        row.isNeutralTransfer && "opacity-55",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onClick={(e) => onPick(e.shiftKey)}
        onChange={() => undefined}
        title={t.ledger.shiftHint}
        aria-label={row.description}
        className="size-3.5 shrink-0 accent-[var(--brass)]"
      />
      {row.categoryId !== null && row.splitCount === 0 ? (
        <CategoryBadge name={row.categoryName} icon={cat?.icon} color={cat?.color} />
      ) : (
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full text-[12px] font-medium"
          style={{ background: wash(tint, 16), color: tint }}
        >
          {initial}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] text-ink">{row.description}</span>
          {row.needsReview && <span className="size-1.5 shrink-0 rounded-full bg-brass" title={t.ledger.needsReviewDot} />}
        </div>
        <div className="truncate text-[11px] text-ink-3">
          {row.accountName}
          {row.importFile && <span title={t.ledger.importedFrom(row.importFile)}> · {row.importFile}</span>}
        </div>
      </div>

      {/* The pill is the control: one click opens the category picker. */}
      {row.splitCount > 0 ? (
        <div className="hidden w-44 md:block">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rule px-2.5 py-1 text-[11.5px] text-ink-2" title={m.splitHint}>
            <Split className="size-3" strokeWidth={1.75} />
            {m.splitInto(row.splitCount)}
          </span>
        </div>
      ) : (
        <div className="hidden w-44 md:block">
        <CategoryPicker
          categories={categories}
          value={row.categoryId}
          onChange={onCategory}
          emptyLabel={t.common.uncategorised}
          label={m.changeCategory}
          className={cn(
            "inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] transition-[filter] hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass/60",
            row.categoryId === null && "border border-dashed border-rule text-ink-3 hover:border-brass/50 hover:text-ink-2",
          )}
          style={row.categoryId !== null ? { background: wash(tint), color: tint } : undefined}
        >
          {row.categoryId !== null && <PillIcon className="size-3 shrink-0" strokeWidth={1.75} />}
          <span className="truncate">{row.categoryName ?? t.common.uncategorised}</span>
        </CategoryPicker>
      </div>
      )}

      <div className="hidden w-40 flex-wrap items-center gap-1 overflow-hidden lg:flex">
        {row.projectName && (
          <span className="truncate rounded bg-brass-wash px-1.5 py-0.5 text-[10.5px] text-brass" title={t.ledger.event}>
            {row.projectName}
          </span>
        )}
        {row.tags.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => onTag(g.id)}
            title={m.showTag(g.name)}
            className="inline-flex max-w-full items-center gap-1 truncate rounded bg-surface-hi px-1.5 py-0.5 text-[10.5px] text-ink-2 hover:text-ink"
          >
            <TagIcon className="size-2.5 shrink-0" strokeWidth={1.75} />
            {g.name}
          </button>
        ))}
      </div>


      <div className="w-28 text-right">
        <span className={cn("tnum block text-[13px]", row.amountMinor < 0 ? "text-ink" : "text-positive")}>
          {fmtMoneyExact(row.amountMinor)}
        </span>
        {netted && <span className="tnum block text-[10.5px] text-brass">{t.ledger.net(fmtMoney(row.netMinor))}</span>}
      </div>

      <div className="flex w-12 items-center justify-end gap-0.5">
        {row.parentTxnId && <Link2 className="size-3.5 text-ink-3 group-hover:hidden" strokeWidth={1.75} />}
        <button
          type="button"
          onClick={onSearchSame}
          aria-label={t.ledger.searchSame}
          title={t.ledger.searchSame}
          className="rounded p-1 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
        >
          <Search className="size-3" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

/* ========================================================== side panel == */

function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button type="button" aria-label={t.common.close} onClick={onClose} className="absolute inset-0 bg-[oklch(0_0_0/0.18)]" />
      <aside role="dialog" aria-label={title} className="relative flex h-full w-[26rem] max-w-full flex-col border-l border-rule bg-surface shadow-[-12px_0_32px_oklch(0_0_0/0.12)]">
        <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
          <p className="text-[14px] font-medium text-ink">{title}</p>
          <Button variant="ghost" onClick={onClose} aria-label={t.common.close}>
            <X className="size-4" strokeWidth={2} />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>
  );
}

function TxnForm({
  row,
  year,
  categories,
  events,
  accounts,
  tags,
  onTagsChanged,
  onError,
  onDone,
  onCancel,
}: {
  row: LedgerRow | null;
  year: number;
  categories: Category[];
  events: EventItem[];
  accounts: Account[];
  tags: Tag[];
  onTagsChanged: () => void;
  onError: (m: string) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const m = t.ledger.manager;
  const today = new Date().toISOString().slice(0, 10);
  const [bookedOn, setBookedOn] = useState(row?.bookedOn ?? (today.startsWith(String(year)) ? today : `${year}-01-01`));
  const [description, setDescription] = useState(row?.description ?? "");
  const [out, setOut] = useState(row ? row.amountMinor < 0 : true);
  const [magnitude, setMagnitude] = useState(Math.abs(row?.amountMinor ?? 0));
  const [accountId, setAccountId] = useState(row?.accountId ?? accounts[0]?.id ?? 0);
  const [categoryId, setCategoryId] = useState<number | null>(row?.categoryId ?? null);
  const [projectId, setProjectId] = useState<number | null>(row?.projectId ?? null);
  const [neutral, setNeutral] = useState(row?.isNeutralTransfer ?? false);
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const signed = out ? -magnitude : magnitude;
  const save = () => {
    if (magnitude === 0) {
      onError(t.ledger.notAnAmount);
      return;
    }
    const done = row
      ? api.txnUpdate(row.id, {
          bookedOn,
          description,
          // Only what changed is sent for what a statement decides.
          ...(signed !== row.amountMinor ? { amountMinor: signed } : {}),
          ...(accountId !== row.accountId ? { accountId } : {}),
          categoryId,
          clearCategory: categoryId === null,
          projectId,
          clearProject: projectId === null,
          isNeutralTransfer: neutral,
          notes,
        })
      : api
          .txnCreate({
            accountId,
            bookedOn,
            description,
            amountMinor: signed,
            categoryId,
            projectId,
            isNeutralTransfer: neutral,
            notes: notes.trim() || null,
          })
          .then(() => undefined);
    done.then(onDone).catch((e: unknown) => onError(msg(e)));
  };

  return (
    <div className="space-y-4">
      <div className="w-full">
        <Segmented
          options={[
            ["out", m.moneyOut],
            ["in", m.moneyIn],
          ]}
          value={out ? "out" : "in"}
          onChange={(v) => setOut(v === "out")}
        />
      </div>
      <div>
        <p className="eyebrow mb-1">{t.ledger.amount}</p>
        <Amount
          value={magnitude}
          onChange={(v) => setMagnitude(Math.abs(v))}
          ariaLabel={t.ledger.amount}
          className={cn(
            "tnum w-full rounded-md border border-rule bg-surface px-3 py-2 text-right text-[22px] outline-none focus:border-brass",
            out ? "text-ink" : "text-positive",
          )}
        />
      </div>
      <TextField label={t.ledger.description} value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label={t.ledger.date} type="date" value={bookedOn} onChange={(e) => setBookedOn(e.currentTarget.value)} />
        <SelectField label={t.ledger.account} value={accountId} onChange={(e) => setAccountId(Number(e.currentTarget.value))}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
      </div>
      <CategoryField
        label={row && row.splitCount > 0 ? m.categoryWhenSplit : t.ledger.category}
        categories={categories}
        value={categoryId}
        onChange={setCategoryId}
        emptyLabel={t.common.uncategorised}
      />
      <SelectField label={t.ledger.event} value={projectId ?? ""} onChange={(e) => setProjectId(e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
        <option value="">{t.common.none}</option>
        {events.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </SelectField>
      <TextField label={t.ledger.notes} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
      <label className="flex cursor-pointer items-center gap-2">
        <input type="checkbox" checked={neutral} onChange={(e) => setNeutral(e.currentTarget.checked)} className="size-3.5 accent-[var(--brass)]" />
        <span className="text-[12px] text-ink-2">{t.ledger.internalTransfer}</span>
      </label>

      {row && <TagPicker row={row} tags={tags} onChanged={onTagsChanged} onError={onError} />}
      {row && (
        <SplitEditor
          row={row}
          categories={categories}
          onSaved={onDone}
          onError={onError}
        />
      )}

      {row && (
        <p className="text-[11px] text-ink-3">{row.importFile ? m.importedFrom(row.importFile) : m.typedByHand}</p>
      )}
      {row?.parentTxnId && (
        <Button
          variant="ghost"
          onClick={() =>
            api
              .txnUpdate(row.id, { clearParent: true })
              .then(onDone)
              .catch((e: unknown) => onError(msg(e)))
          }
        >
          <Link2 className="size-3" strokeWidth={1.75} />
          {t.ledger.unlinkFrom(row.parentTxnId)}
        </Button>
      )}

      <div className="flex justify-end gap-2 border-t border-rule pt-4">
        <Button variant="ghost" onClick={onCancel}>
          {t.common.cancel}
        </Button>
        <Button variant="primary" onClick={save}>
          {row ? t.common.save : m.create}
        </Button>
      </div>

      {row && (
        <div className="rounded-md border border-rule p-3">
          {confirmDelete ? (
            <div className="space-y-2">
              <p className="text-[12px] text-ink-2">{t.ledger.deleteSure}</p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  {t.common.cancel}
                </Button>
                <Button
                  variant="danger"
                  onClick={() =>
                    api
                      .txnDelete([row.id])
                      .then(onDone)
                      .catch((e: unknown) => onError(msg(e)))
                  }
                >
                  {t.ledger.deleteTxn}
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-3" strokeWidth={1.75} />
              {m.deleteHere}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================== bits == */

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "positive" }) {
  return (
    <div className="border-b border-rule px-5 py-4 last:border-b-0 sm:border-b-0">
      <p className="text-[12px] text-ink-3">{label}</p>
      <p className={cn("tnum mt-1 text-[22px] leading-tight", tone === "positive" ? "text-positive" : "text-ink")}>{value}</p>
      <p className="mt-0.5 text-[11px] text-ink-3">{note}</p>
    </div>
  );
}

function Menu({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // Next tick, so the click that opened it does not close it.
    const id = setTimeout(() => window.addEventListener("mousedown", onDown));
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(id);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div ref={ref} role="menu" className="absolute right-0 z-30 mt-1 w-56 rounded-[10px] border border-rule bg-surface p-1 shadow-[0_8px_24px_oklch(0_0_0/0.14)]">
      {children}
    </div>
  );
}

function MenuItem({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={active}
      onClick={onClick}
      className={cn("flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-surface-hi", active ? "text-ink" : "text-ink-2")}
    >
      {children}
      {active && <span className="size-1.5 rounded-full bg-brass" />}
    </button>
  );
}

function Drawerless({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="space-y-3 rounded-[10px] border border-brass/50 bg-surface p-4">
      <div className="flex items-center justify-between">
        <p className="eyebrow">{title}</p>
        <Button variant="ghost" onClick={onClose} aria-label={t.common.close}>
          <X className="size-3.5" strokeWidth={2} />
        </Button>
      </div>
      {children}
    </div>
  );
}

function EventsPanel({
  categories,
  events,
  onChanged,
  onError,
  onClose,
}: {
  categories: Category[];
  events: EventItem[];
  onChanged: () => void;
  onError: (m: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  return (
    <Panel>
      <PanelHead
        label={t.ledger.events}
        aside={
          <div className="flex gap-2">
            <Button variant="secondary" disabled={categories.length === 0} onClick={() => setCreating((v) => !v)}>
              {creating ? <X className="size-3.5" strokeWidth={2} /> : <Plus className="size-3.5" strokeWidth={2} />}
              {creating ? t.common.cancel : t.ledger.newEvent}
            </Button>
            <Button variant="ghost" onClick={onClose} aria-label={t.common.close}>
              <X className="size-3.5" strokeWidth={2} />
            </Button>
          </div>
        }
      />
      {creating && (
        <EventForm
          categories={categories}
          onSaved={() => {
            setCreating(false);
            onChanged();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      <div className="divide-y divide-rule">
        {events.map((e) =>
          editing === e.id ? (
            <EventForm
              key={e.id}
              initial={e}
              categories={categories}
              onSaved={() => {
                setEditing(null);
                onChanged();
              }}
              onCancel={() => setEditing(null)}
            />
          ) : deleting === e.id ? (
            <DeleteEvent
              key={e.id}
              event={e}
              onCancel={() => setDeleting(null)}
              onDeleted={() => {
                setDeleting(null);
                onChanged();
              }}
              onError={onError}
            />
          ) : (
            <div key={e.id} className="flex items-center gap-4 px-5 py-2.5">
              <span className={cn("min-w-0 flex-1 truncate text-[12.5px]", e.isClosed ? "text-ink-3 line-through" : "text-ink")}>{e.name}</span>
              <span className="rounded bg-brass-wash px-1.5 py-0.5 text-[10px] text-brass">{e.defaultCategoryName}</span>
              <span className="text-[11px] text-ink-3">{t.common.txn(e.txnCount)}</span>
              <span className="tnum text-[12.5px] text-ink">{fmtMoney(e.netMinor)}</span>
              {e.budgetMinor !== null && <span className="tnum text-[11px] text-ink-3">{t.ledger.ofBudget(fmtCompact(e.budgetMinor))}</span>}
              <Button
                variant="ghost"
                onClick={() =>
                  api
                    .eventSetClosed(e.id, !e.isClosed)
                    .then(onChanged)
                    .catch((err: unknown) => onError(msg(err)))
                }
              >
                {e.isClosed ? t.common.reopen : t.common.close}
              </Button>
              <Button variant="ghost" onClick={() => setEditing(e.id)}>
                {t.common.edit}
              </Button>
              <Button variant="ghost" aria-label={t.ledger.deleteEventTitle(e.name)} title={t.ledger.deleteEventTitle(e.name)} onClick={() => setDeleting(e.id)}>
                <Trash2 className="size-3" strokeWidth={1.75} />
              </Button>
            </div>
          ),
        )}
      </div>
    </Panel>
  );
}

/* ============================================================ tags ===== */

function TagPicker({
  row,
  tags,
  onChanged,
  onError,
}: {
  row: LedgerRow;
  tags: Tag[];
  onChanged: () => void;
  onError: (m: string) => void;
}) {
  const t = useT();
  const m = t.ledger.manager;
  // Kept locally so the chips answer at once; the list refreshes behind.
  const [mine, setMine] = useState(row.tags);
  const [text, setText] = useState("");
  const listId = `tags-${row.id}`;
  const add = () => {
    const name = text.trim();
    if (!name) return;
    api
      .tagSave(null, name, null)
      .then((id) =>
        api.txnTagSet([row.id], id, true).then(() => {
          if (!mine.some((g) => g.id === id)) setMine([...mine, { id, name: tags.find((g) => g.id === id)?.name ?? name, color: null }]);
          setText("");
          onChanged();
        }),
      )
      .catch((e: unknown) => onError(msg(e)));
  };
  const remove = (id: number) =>
    api
      .txnTagSet([row.id], id, false)
      .then(() => {
        setMine(mine.filter((g) => g.id !== id));
        onChanged();
      })
      .catch((e: unknown) => onError(msg(e)));
  return (
    <div>
      <p className="eyebrow mb-1.5">{m.tags}</p>
      <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-rule px-2 py-1.5 focus-within:border-brass">
        {mine.map((g) => (
          <span key={g.id} className="inline-flex items-center gap-1 rounded bg-surface-hi px-1.5 py-0.5 text-[11.5px] text-ink">
            {g.name}
            <button type="button" onClick={() => remove(g.id)} aria-label={m.removeTagNamed(g.name)} className="text-ink-3 hover:text-ink">
              <X className="size-2.5" strokeWidth={2} />
            </button>
          </span>
        ))}
        <input
          list={listId}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
          placeholder={mine.length === 0 ? m.tagPlaceholder : ""}
          aria-label={m.addTag}
          className="min-w-[6rem] flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-ink-3"
        />
        <datalist id={listId}>
          {tags
            .filter((g) => !mine.some((x) => x.id === g.id))
            .map((g) => (
              <option key={g.id} value={g.name} />
            ))}
        </datalist>
      </div>
    </div>
  );
}

function TagsEditor({ tags, onChanged, onError }: { tags: Tag[]; onChanged: () => void; onError: (m: string) => void }) {
  const t = useT();
  const m = t.ledger.manager;
  const [names, setNames] = useState<Record<number, string>>({});
  const [confirm, setConfirm] = useState<number | null>(null);
  if (tags.length === 0) return <p className="text-[12px] text-ink-3">{m.noTags}</p>;
  return (
    <div className="divide-y divide-rule">
      {tags.map((g) => (
        <div key={g.id} className="flex items-center gap-3 py-2">
          <input
            value={names[g.id] ?? g.name}
            onChange={(e) => setNames({ ...names, [g.id]: e.currentTarget.value })}
            onBlur={() => {
              const v = names[g.id];
              if (v === undefined || v.trim() === g.name) return;
              api
                .tagSave(g.id, v, g.color)
                .then(onChanged)
                .catch((e: unknown) => onError(msg(e)));
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            aria-label={m.renameTag(g.name)}
            className="flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-[12.5px] text-ink outline-none hover:border-rule focus:border-brass"
          />
          <span className="text-[11px] text-ink-3">{t.common.txn(g.txnCount)}</span>
          {confirm === g.id ? (
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                {t.common.cancel}
              </Button>
              <Button
                variant="danger"
                onClick={() =>
                  api
                    .tagDelete(g.id)
                    .then(() => {
                      setConfirm(null);
                      onChanged();
                    })
                    .catch((e: unknown) => onError(msg(e)))
                }
              >
                {m.deleteTag}
              </Button>
            </>
          ) : (
            <Button variant="ghost" aria-label={m.deleteTagNamed(g.name)} title={m.deleteTagNamed(g.name)} onClick={() => setConfirm(g.id)}>
              <Trash2 className="size-3" strokeWidth={1.75} />
            </Button>
          )}
        </div>
      ))}
      <p className="pt-2 text-[11px] text-ink-3">{m.deleteTagNote}</p>
    </div>
  );
}

/* ========================================================== splits ===== */

function SplitEditor({
  row,
  categories,
  onSaved,
  onError,
}: {
  row: LedgerRow;
  categories: Category[];
  onSaved: () => void;
  onError: (m: string) => void;
}) {
  const t = useT();
  const m = t.ledger.manager;
  const sign = row.amountMinor < 0 ? -1 : 1;
  const total = Math.abs(row.amountMinor);
  // Parts are edited as positive amounts; the transaction's sign is applied
  // when they are saved, so nobody has to type a minus five times.
  const [lines, setLines] = useState<{ amount: number; categoryId: number | null; note: string }[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (row.splitCount === 0) return;
    api
      .txnSplitGet(row.id)
      .then((ls) => {
        setLines(ls.map((l) => ({ amount: Math.abs(l.amountMinor), categoryId: l.categoryId, note: l.note ?? "" })));
        setOpen(true);
      })
      .catch((e: unknown) => onError(msg(e)));
  }, [row.id, row.splitCount, onError]);

  const start = () => {
    const half = Math.floor(total / 2);
    setLines([
      { amount: total - half, categoryId: row.categoryId, note: "" },
      { amount: half, categoryId: null, note: "" },
    ]);
    setOpen(true);
  };
  const left = total - (lines ?? []).reduce((n, l) => n + l.amount, 0);
  const save = (ls: SplitLine[]) =>
    api
      .txnSplitSet(row.id, ls)
      .then(onSaved)
      .catch((e: unknown) => onError(msg(e)));

  if (!open || !lines) {
    return (
      <Button variant="secondary" onClick={start}>
        <Split className="size-3.5" strokeWidth={1.75} />
        {m.splitBtn}
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-md border border-rule p-3">
      <div className="flex items-center justify-between">
        <p className="eyebrow">{m.splitTitle}</p>
        <span className={cn("tnum text-[11.5px]", left === 0 ? "text-ink-3" : "text-negative")}>
          {left === 0 ? m.splitBalanced : left > 0 ? m.splitLeft(fmtMoneyExact(left)) : m.splitOver(fmtMoneyExact(-left))}
        </span>
      </div>
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_6.5rem_auto] items-center gap-2">
          <CategoryField
            categories={categories}
            value={l.categoryId}
            onChange={(id) => setLines(lines.map((x, j) => (j === i ? { ...x, categoryId: id } : x)))}
            emptyLabel={m.sameAsTxn}
            compact
          />
          <Amount value={l.amount} ariaLabel={t.ledger.amount} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: Math.abs(v) } : x)))} />
          <button
            type="button"
            disabled={lines.length <= 2}
            onClick={() => setLines(lines.filter((_, j) => j !== i))}
            aria-label={m.removePart}
            title={m.removePart}
            className="rounded p-1 text-ink-3 hover:text-ink disabled:opacity-30"
          >
            <X className="size-3" strokeWidth={2} />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button variant="ghost" onClick={() => setLines([...lines, { amount: Math.max(left, 0), categoryId: null, note: "" }])}>
          <Plus className="size-3" strokeWidth={2} />
          {m.addPart}
        </Button>
        <div className="flex gap-2">
          {row.splitCount > 0 ? (
            <Button variant="ghost" onClick={() => save([])}>
              {m.unsplit}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t.common.cancel}
            </Button>
          )}
          <Button
            variant="primary"
            disabled={left !== 0 || lines.some((l) => l.amount === 0)}
            onClick={() => save(lines.map((l) => ({ amountMinor: sign * l.amount, categoryId: l.categoryId, note: l.note || null })))}
          >
            {m.saveSplit}
          </Button>
        </div>
      </div>
    </div>
  );
}
