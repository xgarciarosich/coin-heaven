import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { CategoryBadge } from "@/lib/categoryIcons";
import { useT } from "@/lib/i18n";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

const RECENT_KEY = "coinheaven.recentCategories";
const readRecent = (): number[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "number") : [];
  } catch {
    return [];
  }
};
const pushRecent = (id: number) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 5)));
  } catch {
    /* a convenience only */
  }
};

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Choosing a category, with each one's icon and colour. A native select cannot
 * show either, so this is a small popover: type to narrow it, arrows and Enter
 * to pick, recent choices first. It floats above the page so a row inside a
 * scrolling list never clips it.
 *
 * `children` is the trigger's content; the trigger itself is a button.
 * `emptyLabel` adds a "no category" choice (null) at the top.
 */
export function CategoryPicker({
  categories,
  value,
  onChange,
  emptyLabel,
  label,
  className,
  style,
  children,
}: {
  categories: Category[];
  value: number | null;
  onChange: (id: number | null) => void;
  emptyLabel?: string | undefined;
  label: string;
  className?: string | undefined;
  style?: React.CSSProperties | undefined;
  children: ReactNode;
}) {
  const t = useT();
  const m = t.common.categoryPicker;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  type Opt = { id: number | null; name: string; cat: Category | null; section: string | null };
  const options = useMemo<Opt[]>(() => {
    const needle = fold(q.trim());
    const hit = (c: Category) => !needle || fold(c.name).includes(needle);
    const out: Opt[] = [];
    if (emptyLabel && !needle) out.push({ id: null, name: emptyLabel, cat: null, section: null });
    if (!needle) {
      const byId = new Map(categories.map((c) => [c.id, c]));
      const recent = readRecent().map((id) => byId.get(id)).filter((c): c is Category => !!c).slice(0, 4);
      recent.forEach((c, i) => out.push({ id: c.id, name: c.name, cat: c, section: i === 0 ? m.recent : null }));
    }
    for (const kind of ["expense", "income", "neutral"] as const) {
      const group = categories.filter((c) => c.kind === kind && hit(c));
      group.forEach((c, i) => out.push({ id: c.id, name: c.name, cat: c, section: i === 0 ? m[kind] : null }));
    }
    return out;
  }, [categories, q, emptyLabel, m]);

  const place = () => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const width = 260;
    const up = window.innerHeight - r.bottom < 340 && r.top > window.innerHeight - r.bottom;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      top: up ? r.top - 4 : r.bottom + 4,
      up,
    });
  };

  useLayoutEffect(() => {
    if (open) place();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (!panel.current?.contains(n) && !trigger.current?.contains(n)) setOpen(false);
    };
    const close = () => setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("resize", close);
    // A scroll anywhere but inside the list moves the trigger away from us.
    const onScroll = (e: Event) => !panel.current?.contains(e.target as Node) && close();
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    setActive(Math.max(0, options.findIndex((o) => o.id === value)));
  }, [open, q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (o: Opt) => {
    if (o.id !== null) pushRecent(o.id);
    setOpen(false);
    setQ("");
    trigger.current?.focus();
    if (o.id !== value) onChange(o.id);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = options[active];
      if (o) pick(o);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={className}
        style={style}
      >
        {children}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panel}
            className="fixed z-50 w-[260px] overflow-hidden rounded-[10px] border border-rule bg-surface shadow-[0_12px_32px_oklch(0_0_0/0.18)]"
            style={{ left: pos.left, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}
            onKeyDown={onKey}
          >
            <label className="flex items-center gap-2 border-b border-rule px-3 py-2">
              <Search className="size-3.5 text-ink-3" strokeWidth={1.75} />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.currentTarget.value)}
                placeholder={m.search}
                aria-label={m.search}
                className="w-full bg-transparent text-[12.5px] text-ink outline-none placeholder:text-ink-3"
              />
            </label>
            <ul ref={list} role="listbox" aria-label={label} className="max-h-[300px] overflow-y-auto p-1">
              {options.length === 0 && <li className="px-3 py-3 text-[12px] text-ink-3">{m.none}</li>}
              {options.map((o, i) => (
                <li key={`${o.section ?? ""}${i}`} role="presentation">
                  {o.section && <div className="eyebrow px-2.5 pb-1 pt-2">{o.section}</div>}
                  <button
                    type="button"
                    role="option"
                    data-i={i}
                    aria-selected={o.id === value}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(o)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[12.5px] text-ink",
                      i === active && "bg-surface-hi",
                    )}
                  >
                    {o.cat ? (
                      <CategoryBadge name={o.cat.name} icon={o.cat.icon} color={o.cat.color} size="sm" />
                    ) : (
                      <span className="size-6 shrink-0 rounded-full border border-dashed border-rule" aria-hidden />
                    )}
                    <span className={cn("min-w-0 flex-1 truncate", !o.cat && "text-ink-3")}>{o.name}</span>
                    {o.id === value && <Check className="size-3.5 text-brass" strokeWidth={2} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * The picker as a form field: an optional label above a box that looks like
 * the other inputs and shows the chosen category with its icon and colour.
 */
export function CategoryField({
  label,
  categories,
  value,
  onChange,
  emptyLabel,
  className,
  compact,
}: {
  label?: string | undefined;
  categories: Category[];
  value: number | null;
  onChange: (id: number | null) => void;
  emptyLabel?: string | undefined;
  className?: string | undefined;
  compact?: boolean | undefined;
}) {
  const t = useT();
  const cat = value === null ? null : (categories.find((c) => c.id === value) ?? null);
  return (
    <div className={cn("space-y-1.5", className)}>
      {label && <span className="eyebrow block">{label}</span>}
      <CategoryPicker
        categories={categories}
        value={value}
        onChange={onChange}
        emptyLabel={emptyLabel}
        label={label ?? t.ledger.category}
        className={cn(
          "flex w-full items-center gap-2 rounded-md border border-rule bg-surface text-left text-ink outline-none transition-colors hover:border-brass/50 focus-visible:border-brass",
          compact ? "px-2 py-1 text-[12px]" : "px-2 py-1 text-[12.5px]",
        )}
      >
        {cat ? (
          <CategoryBadge name={cat.name} icon={cat.icon} color={cat.color} size="sm" className="!size-5" />
        ) : (
          <span className="size-5 shrink-0 rounded-full border border-dashed border-rule" aria-hidden />
        )}
        <span className={cn("min-w-0 flex-1 truncate", !cat && "text-ink-3")}>{cat?.name ?? emptyLabel ?? "—"}</span>
        <ChevronDown className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.75} />
      </CategoryPicker>
    </div>
  );
}
