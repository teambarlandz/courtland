// services/billing/renewals.ts — renewal preview and quote check (docs/09 §7).
// A renewal is a successor draft, never an edit to the old contract. The
// preview fixes the numbers; POST /renew must quote the same numbers.
import { BusinessRuleError } from "../../lib/errors.ts";
import { escalatedRent } from "./escalation.ts";

interface RenewalPreviewInput {
  currentRentKobo: number;
  renewalStartDate: string;
  /** Date the old contract's rent is paid through, if known. */
  paidThroughDate?: string;
  termMonths: number;
  increaseBps: number;
}

interface RenewalPreview {
  termMonths: number;
  newRentKobo: number;
  proRataCreditKobo: number;
  firstPaymentKobo: number;
}

function daysBetween(from: string, to: string): number {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function renewalPreview(input: RenewalPreviewInput): RenewalPreview {
  if (input.termMonths < 1) throw new BusinessRuleError("Renewal term must be at least one month");
  const newRentKobo = escalatedRent(input.currentRentKobo, input.increaseBps);
  let proRataCreditKobo = 0;
  if (input.paidThroughDate) {
    const unusedDays = daysBetween(input.renewalStartDate, input.paidThroughDate);
    if (unusedDays > 0) {
      // The schedule uses whole months; a 30-day month is the stated renewal
      // convention so a day credit never becomes a floating-point rent.
      proRataCreditKobo = Math.floor((input.currentRentKobo / 30) * unusedDays);
    }
  }
  return {
    termMonths: input.termMonths,
    newRentKobo,
    proRataCreditKobo,
    firstPaymentKobo: Math.max(0, newRentKobo - proRataCreditKobo),
  };
}

/** Quoted values must agree with the preview within one kobo. */
export function assertRenewalQuote(
  preview: RenewalPreview,
  quote: { rentKobo: number; termMonths: number },
): void {
  if (quote.termMonths !== preview.termMonths) {
    throw new BusinessRuleError("Renewal term does not match the preview");
  }
  if (Math.abs(quote.rentKobo - preview.newRentKobo) > 1) {
    throw new BusinessRuleError("Renewal rent does not match the preview");
  }
}
