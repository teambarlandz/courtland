// test/billing/test.ts — arithmetic gates (docs/roadmap Phase 6).
import { describe, expect, it } from "vitest";
import { computeBalance } from "../../src/services/billing/balances.ts";
import { generateLeaseSchedule, generateSaleSchedule } from "../../src/services/billing/engine.ts";
import { ESCALATION_CAP_BPS, escalatedRent } from "../../src/services/billing/escalation.ts";
import { computeLateFee, deriveScheduleStatus } from "../../src/services/billing/lateFees.ts";
import { assertRenewalQuote, renewalPreview } from "../../src/services/billing/renewals.ts";

const LEASE = {
  startDate: "2027-01-01",
  termMonths: 12,
  rentKobo: 5_000_000,
  rentCadenceMonths: 12,
  serviceChargeKobo: 0,
  securityDepositKobo: 0,
  agreementFeeKobo: 0,
};

describe("schedule generation", () => {
  it("splits annual rent into 12 exact rows with contiguous seq", () => {
    const rows = generateLeaseSchedule(LEASE);
    expect(rows).toHaveLength(12);
    expect(rows.map((r) => r.seq)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(rows.reduce((sum, r) => sum + r.amountKobo, 0)).toBe(5_000_000);
    expect(rows.filter((r) => r.amountKobo === 416_667)).toHaveLength(8);
    expect(rows.filter((r) => r.amountKobo === 416_666)).toHaveLength(4);
  });

  it("produces one February row in leap and non-leap years", () => {
    const leap = generateLeaseSchedule({ ...LEASE, startDate: "2028-01-01" });
    const plain = generateLeaseSchedule({ ...LEASE, startDate: "2027-01-01" });
    expect(leap.filter((r) => r.label.startsWith("Rent, Feb"))).toHaveLength(1);
    expect(plain.filter((r) => r.label.startsWith("Rent, Feb"))).toHaveLength(1);
  });

  it("adds deposit, service charge and agreement fee before rent", () => {
    const rows = generateLeaseSchedule({
      ...LEASE,
      rentCadenceMonths: 1,
      rentKobo: 100_000,
      securityDepositKobo: 200_000,
      serviceChargeKobo: 50_000,
      agreementFeeKobo: 10_000,
    });
    expect(rows.slice(0, 3).map((r) => r.kind)).toEqual([
      "deposit",
      "service_charge",
      "agreement_fee",
    ]);
    expect(rows).toHaveLength(15);
  });

  it("splits a sale balance across instalments summing to the price", () => {
    const rows = generateSaleSchedule({
      totalKobo: 1_000_000,
      depositKobo: 100_000,
      startDate: "2027-01-01",
      closingDate: "2027-12-31",
      paymentPlan: "installment",
      installmentCount: 6,
    });
    expect(rows[0]?.kind).toBe("deposit");
    expect(rows.slice(1).reduce((sum, r) => sum + r.amountKobo, 0)).toBe(900_000);
  });
});

describe("late fees and arrears", () => {
  it("respects the grace window and flat policy", () => {
    const base = {
      policy: "flat" as const,
      valueKoboOrBps: 5_000,
      amountKobo: 400_000,
      dueDate: "2026-01-01",
      graceDays: 3,
    };
    expect(computeLateFee({ ...base, today: "2026-01-04" })).toBe(0);
    expect(computeLateFee({ ...base, today: "2026-01-05" })).toBe(5_000);
  });

  it("caps percent fees at the stated basis points", () => {
    expect(
      computeLateFee({
        policy: "percent",
        valueKoboOrBps: 1000,
        amountKobo: 400_001,
        dueDate: "2026-01-01",
        today: "2026-02-01",
        graceDays: 3,
      }),
    ).toBe(40_000);
    expect(
      deriveScheduleStatus({
        dueDate: "2026-01-01",
        today: "2026-01-10",
        graceDays: 3,
        paidKobo: 0,
        amountKobo: 400_000,
        waived: false,
      }),
    ).toBe("overdue");
  });
});

describe("balances", () => {
  it("computes totals for seven payments including a partial and an overdue row", () => {
    const today = "2026-03-01";
    const totals = computeBalance(
      [
        { seq: 1, dueDate: "2026-01-01", amountKobo: 100, paidKobo: 100, status: "paid" },
        { seq: 2, dueDate: "2026-01-05", amountKobo: 100, paidKobo: 25, status: "partial" },
        { seq: 3, dueDate: "2026-01-10", amountKobo: 100, paidKobo: 100, status: "paid" },
        { seq: 4, dueDate: "2026-01-15", amountKobo: 100, paidKobo: 100, status: "paid" },
        { seq: 5, dueDate: "2026-02-01", amountKobo: 100, paidKobo: 100, status: "paid" },
        { seq: 6, dueDate: "2026-02-15", amountKobo: 100, paidKobo: 100, status: "paid" },
        { seq: 7, dueDate: "2026-02-20", amountKobo: 100, paidKobo: 0, status: "pending" },
      ],
      { today, graceDays: 3 },
    );
    expect(totals).toEqual({
      billedKobo: 700,
      paidKobo: 525,
      outstandingKobo: 175,
      overdueKobo: 175,
    });
  });
});

describe("escalation and renewals", () => {
  it("refuses an increase above the statutory cap", () => {
    expect(ESCALATION_CAP_BPS).toBe(1000);
    expect(escalatedRent(1_000_000, 1000)).toBe(1_100_000);
    expect(() => escalatedRent(1_000_000, 1001)).toThrow(/10% cap/);
  });

  it("renewal preview and quote agree", () => {
    const preview = renewalPreview({
      currentRentKobo: 1_000_000,
      renewalStartDate: "2027-01-01",
      paidThroughDate: "2027-01-16",
      termMonths: 12,
      increaseBps: 1000,
    });
    expect(preview.newRentKobo).toBe(1_100_000);
    expect(preview.proRataCreditKobo).toBe(500_000);
    expect(preview.firstPaymentKobo).toBe(600_000);
    expect(() =>
      assertRenewalQuote(preview, { rentKobo: preview.newRentKobo, termMonths: 12 }),
    ).not.toThrow();
    expect(() => assertRenewalQuote(preview, { rentKobo: 2_000_000, termMonths: 12 })).toThrow(
      /does not match/,
    );
  });
});
