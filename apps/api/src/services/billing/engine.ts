// services/billing/engine.ts — turns contract money terms into schedule rows
// (docs/09 §4). Pure and synchronous: no DB, no I/O, so the arithmetic is
// testable without Postgres and the same function serves create and regenerate.
import type { ScheduleKind, ScheduleStatus } from "@courtland/types";
import { splitAnnualRent } from "@courtland/utils";

interface ScheduleRowInput {
  seq: number;
  kind: ScheduleKind;
  label: string;
  dueDate: string;
  amountKobo: number;
  status: ScheduleStatus;
}

interface LeaseScheduleInput {
  startDate: string;
  termMonths: number;
  rentKobo: number;
  rentCadenceMonths: number;
  serviceChargeKobo: number;
  securityDepositKobo: number;
  agreementFeeKobo: number;
}

interface SaleScheduleInput {
  totalKobo: number;
  depositKobo: number;
  startDate?: string;
  closingDate: string;
  paymentPlan: "outright" | "installment";
  installmentCount: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatPeriod(year: number, monthIndex: number): string {
  return `${MONTHS[monthIndex]} ${year}`;
}

/** Year/month of a YYYY-MM-DD date, 0-based month. */
function parts(date: string): { year: number; month: number } {
  const [year, month] = date.split("-");
  return { year: Number(year), month: Number(month) - 1 };
}

/** Add whole months to a YYYY-MM-DD date, clipping the day to the target month. */
function addMonths(date: string, count: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const total = (year as number) * 12 + (month as number) - 1 + count;
  const targetYear = Math.floor(total / 12);
  const targetMonth = total % 12;
  const daysInTarget = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(day as number, daysInTarget);
  return `${targetYear.toString().padStart(4, "0")}-${(targetMonth + 1).toString().padStart(2, "0")}-${targetDay.toString().padStart(2, "0")}`;
}

function row(
  seq: number,
  kind: ScheduleKind,
  label: string,
  dueDate: string,
  amountKobo: number,
): ScheduleRowInput {
  return { seq, kind, label, dueDate, amountKobo, status: "pending" };
}

/**
 * Rent rows for a term. `rentKobo` is the amount per `rentCadenceMonths`
 * (docs/04 § terms). An annual amount is split across 12 monthly rows with
 * the odd kobo on the earliest ones (§4.3), so the rows sum exactly.
 */
export function generateLeaseSchedule(input: LeaseScheduleInput): ScheduleRowInput[] {
  if (input.termMonths < 1) throw new Error("termMonths must be at least 1");
  if (![1, 3, 6, 12].includes(input.rentCadenceMonths)) {
    throw new Error("rentCadenceMonths must be 1, 3, 6 or 12");
  }
  const rows: ScheduleRowInput[] = [];
  let seq = 0;

  if (input.securityDepositKobo > 0) {
    rows.push(
      row(++seq, "deposit", "Security deposit", input.startDate, input.securityDepositKobo),
    );
  }
  if (input.serviceChargeKobo > 0) {
    rows.push(
      row(++seq, "service_charge", "Service charge", input.startDate, input.serviceChargeKobo),
    );
  }
  if (input.agreementFeeKobo > 0) {
    rows.push(
      row(++seq, "agreement_fee", "Agreement fee", input.startDate, input.agreementFeeKobo),
    );
  }

  if (input.rentCadenceMonths === 12) {
    // Annual rent, monthly collection (§4.3). A longer term repeats the year.
    for (let year = 0; year < Math.ceil(input.termMonths / 12); year += 1) {
      const amounts = splitAnnualRent(BigInt(input.rentKobo), 12);
      const monthsInYear = Math.min(12, input.termMonths - year * 12);
      for (let month = 0; month < monthsInYear; month += 1) {
        const dueDate = addMonths(input.startDate, year * 12 + month);
        const { year: y, month: m } = parts(dueDate);
        rows.push(
          row(++seq, "rent", `Rent, ${formatPeriod(y, m)}`, dueDate, Number(amounts[month])),
        );
      }
    }
  } else {
    const periods = Math.ceil(input.termMonths / input.rentCadenceMonths);
    for (let period = 0; period < periods; period += 1) {
      const dueDate = addMonths(input.startDate, period * input.rentCadenceMonths);
      const { year, month } = parts(dueDate);
      rows.push(row(++seq, "rent", `Rent, ${formatPeriod(year, month)}`, dueDate, input.rentKobo));
    }
  }
  return rows;
}

/** Sale schedules are instalments: outright, deposit + balance, or a plan (§4.4). */
export function generateSaleSchedule(input: SaleScheduleInput): ScheduleRowInput[] {
  if (input.paymentPlan === "outright" || input.installmentCount <= 0) {
    return [row(1, "installment", "Purchase price", input.closingDate, input.totalKobo)];
  }
  const rows: ScheduleRowInput[] = [];
  let seq = 0;
  const balance = input.totalKobo - input.depositKobo;
  if (input.depositKobo > 0) {
    rows.push(
      row(++seq, "deposit", "Deposit", input.startDate ?? input.closingDate, input.depositKobo),
    );
  }
  const amounts = splitAnnualRent(BigInt(balance), input.installmentCount);
  const start = input.startDate ?? input.closingDate;
  for (let i = 0; i < input.installmentCount; i += 1) {
    const dueDate = addMonths(start, i);
    rows.push(row(++seq, "installment", `Installment ${i + 1}`, dueDate, Number(amounts[i])));
  }
  return rows;
}
