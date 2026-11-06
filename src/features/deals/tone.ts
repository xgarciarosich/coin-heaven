import type { DealTargets } from "@/lib/types";

export type Tone = "good" | "near" | "bad" | "none";

/** How a figure stands against its target: reached, close (within a fifth), or short. */
export function tone(value: number | null, target: number): Tone {
  if (value === null) return "none";
  if (value >= target) return "good";
  if (target > 0 && value >= target * 0.8) return "near";
  return "bad";
}

export const DOT: Record<Tone, string> = {
  good: "bg-positive",
  near: "bg-brass",
  bad: "bg-negative",
  none: "bg-rule-strong",
};

export const TEXT: Record<Tone, string> = {
  good: "text-positive",
  near: "text-brass",
  bad: "text-negative",
  none: "text-ink-3",
};

export const DEFAULT_TARGETS: DealTargets = {
  netYieldBps: 500,
  cashOnCashBps: 600,
  cashflowMonthlyMinor: 0,
  dscrX100: 125,
  irrBps: 800,
};
