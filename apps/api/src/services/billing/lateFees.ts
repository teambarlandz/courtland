// services/billing/lateFees.ts — overdue progression and late-fee arithmetic
// (docs/09 §5.1, §4.1). Amounts are kobo; `percent` policies use basis points.
import type { LateFeePolicy, ScheduleStatus } from "@courtland/types";

interface LateFeeInput {
  policy: LateFeePolicy;
  valueKoboOrBps: number;
  amountKobo: number;
  dueDate: string;
  today: string;
  graceDays: number;
}

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.floor((b - a) / 86_400_000);
}

/** Late fee after the grace window. Zero for none, future dates and in-grace days. */
export function computeLateFee(input: LateFeeInput): number {
  const daysLate = daysBetween(input.dueDate, input.today) - input.graceDays;
  if (daysLate <= 0) return 0;
  if (input.policy === "none" || input.valueKoboOrBps <= 0) return 0;
  if (input.policy === "flat") return input.valueKoboOrBps;
  // basis points: 1000 bps = 10% of the amount, floored to whole kobo.
  return Math.floor((input.amountKobo * input.valueKoboOrBps) / 10_000);
}

/**
 * The stored status the nightly job writes. The enum has no `scheduled`/`due`/
 * `written_off` values yet (docs/09 §5.1 is aspirational for those), so future
 * and just-due rows remain `pending` and only past-grace rows become overdue.
 */
export function deriveScheduleStatus(input: {
  dueDate: string;
  today: string;
  graceDays: number;
  paidKobo: number;
  amountKobo: number;
  waived: boolean;
}): ScheduleStatus {
  if (input.waived) return "waived";
  if (input.paidKobo >= input.amountKobo) return "paid";
  if (input.paidKobo > 0) return "partial";
  if (daysBetween(input.dueDate, input.today) > input.graceDays) return "overdue";
  return "pending";
}
