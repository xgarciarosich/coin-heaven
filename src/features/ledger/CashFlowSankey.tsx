import { useMemo, useState } from "react";
import { fmtMoney } from "@/lib/money";
import type { PlSummary } from "@/lib/types";
import { useT } from "@/lib/i18n";

interface Node {
  id: string;
  name: string;
  value: number;
  color: string;
  col: 0 | 1 | 2;
}

interface Link {
  from: string;
  to: string;
  value: number;
}

const W = 900;
const H = 360;
const NODE_W = 12;
const GAP = 10;
const PAD_Y = 8;
const COLS = [150, (W - NODE_W) / 2, W - 150 - NODE_W];
/** Few enough to read; the rest are gathered into "Other". */
const MAX_PER_SIDE = 8;

/**
 * Where the money came from and where it went, as one flow: income on the
 * left runs into the period's cash flow in the middle, which runs out to the
 * spending categories on the right. What was kept leaves as "Saved"; a period
 * that spent more than it earned shows the gap as its own source on the left.
 *
 * Drawn by hand in SVG rather than with a chart library: it is a few dozen
 * shapes, and every colour and label stays the app's own.
 */
export function CashFlowSankey({ pl }: { pl: PlSummary }) {
  const t = useT();
  const a = t.ledger.analytics;
  const [hover, setHover] = useState<string | null>(null);

  const graph = useMemo(() => {
    const cat = (l: PlSummary["lines"][number]) => ({
      id: `c${l.categoryId ?? "none"}`,
      name: l.categoryId === null ? t.common.uncategorised : l.categoryName,
      value: Math.abs(l.netMinor),
      color: l.color ?? "var(--ink-3)",
    });
    const fold = (list: ReturnType<typeof cat>[], key: string) => {
      const sorted = [...list].sort((x, y) => y.value - x.value);
      if (sorted.length <= MAX_PER_SIDE) return sorted;
      const kept = sorted.slice(0, MAX_PER_SIDE - 1);
      const rest = sorted.slice(MAX_PER_SIDE - 1).reduce((n, x) => n + x.value, 0);
      return [...kept, { id: `${key}-other`, name: a.other, value: rest, color: "var(--ink-3)" }];
    };
    const income = fold(pl.lines.filter((l) => l.netMinor > 0).map(cat), "in");
    const spend = fold(pl.lines.filter((l) => l.netMinor < 0).map(cat), "out");
    const totalIn = income.reduce((n, x) => n + x.value, 0);
    const totalOut = spend.reduce((n, x) => n + x.value, 0);
    if (totalIn + totalOut === 0) return null;

    const left: Node[] = income.map((x) => ({ ...x, id: `L${x.id}`, col: 0 }));
    const right: Node[] = spend.map((x) => ({ ...x, id: `R${x.id}`, col: 2 }));
    if (totalOut > totalIn) left.push({ id: "Lgap", name: a.shortfall, value: totalOut - totalIn, color: "var(--negative)", col: 0 });
    if (totalIn > totalOut) right.push({ id: "Rsaved", name: a.saved, value: totalIn - totalOut, color: "var(--positive)", col: 2 });
    const flow = Math.max(totalIn, totalOut);
    const mid: Node = { id: "M", name: a.cashFlow, value: flow, color: "var(--brass)", col: 1 };
    const links: Link[] = [
      ...left.map((n) => ({ from: n.id, to: "M", value: n.value })),
      ...right.map((n) => ({ from: "M", to: n.id, value: n.value })),
    ];
    return { left, right, mid, links, flow };
  }, [pl, t, a]);

  if (!graph) return <p className="text-[12px] text-ink-3">{a.nothingSpent}</p>;

  // One scale for the whole drawing, set by the busier side.
  const busiest = Math.max(graph.left.length, graph.right.length);
  const scale = (H - 2 * PAD_Y - GAP * (busiest - 1)) / graph.flow;
  const place = (nodes: Node[]) => {
    const used = nodes.reduce((n, x) => n + x.value * scale, 0) + GAP * (nodes.length - 1);
    let y = (H - used) / 2;
    return nodes.map((n) => {
      const h = Math.max(n.value * scale, 1.5);
      const out = { ...n, x: COLS[n.col]!, y, h };
      y += h + GAP;
      return out;
    });
  };
  const L = place(graph.left);
  const R = place(graph.right);
  const midH = graph.flow * scale;
  const M = { ...graph.mid, x: COLS[1]!, y: (H - midH) / 2, h: midH };

  // Bands leave and arrive stacked, in the order of their nodes.
  let inY = M.y;
  let outY = M.y;
  const bands = [
    ...L.map((n) => {
      const b = { key: n.id, node: n, x0: n.x + NODE_W, y0: n.y, x1: M.x, y1: inY, h: n.h, from: n.color, to: M.color };
      inY += n.h;
      return b;
    }),
    ...R.map((n) => {
      const b = { key: n.id, node: n, x0: M.x + NODE_W, y0: outY, x1: n.x, y1: n.y, h: n.h, from: M.color, to: n.color };
      outY += n.h;
      return b;
    }),
  ];
  const path = (b: (typeof bands)[number]) => {
    const c = (b.x0 + b.x1) / 2;
    return `M${b.x0},${b.y0} C${c},${b.y0} ${c},${b.y1} ${b.x1},${b.y1} L${b.x1},${b.y1 + b.h} C${c},${b.y1 + b.h} ${c},${b.y0 + b.h} ${b.x0},${b.y0 + b.h} Z`;
  };
  const share = (v: number) => `${Math.round((v / graph.flow) * 100)}%`;
  const hovered = bands.find((b) => b.key === hover);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={a.sankeyLabel}>
        <defs>
          {bands.map((b) => (
            <linearGradient key={b.key} id={`sk-${b.key}`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor={b.from} />
              <stop offset="100%" stopColor={b.to} />
            </linearGradient>
          ))}
        </defs>
        {bands.map((b) => (
          <path
            key={b.key}
            d={path(b)}
            fill={`url(#sk-${b.key})`}
            opacity={hover === null ? 0.28 : hover === b.key ? 0.55 : 0.1}
            className="cursor-default transition-opacity duration-200"
            onMouseEnter={() => setHover(b.key)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        {[...L, M, ...R].map((n) => (
          <rect key={n.id} x={n.x} y={n.y} width={NODE_W} height={n.h} rx={2} fill={n.color} />
        ))}
        {L.map((n) => (
          <Label key={n.id} x={n.x - 8} y={n.y + n.h / 2} anchor="end" name={n.name} value={fmtMoney(n.value)} />
        ))}
        {R.map((n) => (
          <Label key={n.id} x={n.x + NODE_W + 8} y={n.y + n.h / 2} anchor="start" name={n.name} value={fmtMoney(n.value)} />
        ))}
        <Label x={M.x + NODE_W / 2} y={M.y - 14} anchor="middle" name={M.name} value={fmtMoney(M.value)} inline />
      </svg>
      {hovered && (
        <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-lg border border-rule bg-surface px-3 py-2 text-[12px] shadow-card">
          <p className="text-ink">
            {hovered.node.col === 0 ? `${hovered.node.name} → ${M.name}` : `${M.name} → ${hovered.node.name}`}
          </p>
          <p className="tnum text-ink-2">
            {fmtMoney(hovered.node.value)} · {share(hovered.node.value)}
          </p>
        </div>
      )}
    </div>
  );
}

function Label({
  x,
  y,
  anchor,
  name,
  value,
  inline,
}: {
  x: number;
  y: number;
  anchor: "start" | "end" | "middle";
  name: string;
  value: string;
  inline?: boolean;
}) {
  if (inline)
    return (
      <text x={x} y={y} textAnchor={anchor} className="fill-[var(--ink)] text-[12px]">
        {name} <tspan className="tnum fill-[var(--ink-3)]">{value}</tspan>
      </text>
    );
  return (
    <text x={x} y={y} textAnchor={anchor} className="text-[11.5px]">
      <tspan x={x} dy="-0.2em" className="fill-[var(--ink-2)]">
        {name.length > 22 ? `${name.slice(0, 21)}…` : name}
      </tspan>
      <tspan x={x} dy="1.25em" className="tnum fill-[var(--ink-3)] text-[10.5px]">
        {value}
      </tspan>
    </text>
  );
}
