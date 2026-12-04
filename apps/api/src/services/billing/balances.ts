// services/billing/balances.ts — invoice totals over schedule rows (docs/09 §5).
// One source of truth: no separate invoice entity, no ledger mutation here.
import type { ScheduleStatus } from "@courtland/types";

function pastGrace(dueDate: string, today: string, graceDays: number): boolean {
  const days = Math.floor(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000,
  );
  return days > graceDays;
}

interface BalanceLine {
  seq: number;
  dueDate: string;
  amountKobo: number;
  paidKobo: number;
  status: ScheduleStatus;
}

interface BalanceTotals {
  billedKobo: number;
  paidKobo: number;
  outstandingKobo: number;
  overdueKobo: number;
}

export function computeBalance(
  lines: readonly BalanceLine[],
  options: { today: string; graceDays: number },
): BalanceTotals {
  let billedKobo = 0;
  let paidKobo = 0;
  let outstandingKobo = 0;
  let overdueKobo = 0;
  for (const line of lines) {
    if (line.status === "waived") continue;
    billedKobo += line.amountKobo;
    paidKobo += line.paidKobo;
    const outstanding = line.amountKobo - line.paidKobo;
    outstandingKobo += outstanding;
    if (outstanding > 0 && pastGrace(line.dueDate, options.today, options.graceDays)) {
      overdueKobo += outstanding;
    }
  }
  return { billedKobo, paidKobo, outstandingKobo, overdueKobo };
}
