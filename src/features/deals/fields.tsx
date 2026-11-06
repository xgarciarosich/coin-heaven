import type { ReactNode } from "react";
import { Amount } from "@/components/ui/amount";
import { cn } from "@/lib/utils";

const box =
  "flex items-center rounded-md border border-rule bg-surface pr-2.5 transition-colors focus-within:border-brass";

function Frame({ label, hint, children }: { label: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="eyebrow block">{label}</span>
      {children}
      {hint && <span className="block text-[11px] leading-snug text-ink-3">{hint}</span>}
    </label>
  );
}

/** An amount of money, read and written in minor units. */
export function MoneyField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string | undefined;
  value: number;
  onChange: (minor: number) => void;
}) {
  return (
    <Frame label={label} hint={hint}>
      <Amount value={value} onChange={onChange} ariaLabel={label} />
    </Frame>
  );
}

/** A number with a unit after it; `scale` converts what is shown to what is kept. */
export function NumberField({
  label,
  hint,
  suffix,
  value,
  scale = 1,
  step,
  min = 0,
  max,
  onChange,
  className,
}: {
  label: string;
  hint?: string | undefined;
  suffix?: string;
  /** Stored value ÷ scale is what is displayed (basis points → 100). */
  value: number;
  scale?: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (stored: number) => void;
  className?: string;
}) {
  return (
    <Frame label={label} hint={hint}>
      <span className={cn(box, className)}>
        <input
          type="number"
          step={step}
          min={min}
          max={max}
          value={Math.round((value / scale) * 1e6) / 1e6}
          onChange={(e) => {
            const raw = e.currentTarget.value;
            const v = raw === "" ? 0 : Number(raw);
            if (Number.isFinite(v)) onChange(Math.round(v * scale));
          }}
          className="tnum w-full min-w-0 bg-transparent px-2.5 py-1.5 text-[12.5px] text-ink outline-none"
        />
        {suffix && <span className="text-[11.5px] text-ink-3">{suffix}</span>}
      </span>
    </Frame>
  );
}

/** Percentage held as basis points. */
export function PercentField(props: Omit<Parameters<typeof NumberField>[0], "scale" | "suffix" | "step">) {
  return <NumberField {...props} scale={100} suffix="%" step={0.1} />;
}
