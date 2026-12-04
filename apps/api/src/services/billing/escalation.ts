// services/billing/escalation.ts — rent control cap (docs/09 §6).
// Nigeria's Rent Control Act 2023 caps annual increases at 10% for the first
// five years. In-app escalations are hard-capped; legacy uploaded schedules
// are not enforced here (the warning is a UI concern).
import { BusinessRuleError } from "../../lib/errors.ts";

export const ESCALATION_CAP_BPS = 1000; // 10%

function assertEscalationCap(increaseBps: number): void {
  if (increaseBps < 0) {
    throw new BusinessRuleError("Escalation must not be negative");
  }
  if (increaseBps > ESCALATION_CAP_BPS) {
    throw new BusinessRuleError(
      `Escalation of ${increaseBps / 100}% exceeds the 10% cap under the Rent Control Act 2023`,
    );
  }
}

/** New rent after a capped increase (whole kobo, floored). */
export function escalatedRent(currentRentKobo: number, increaseBps: number): number {
  assertEscalationCap(increaseBps);
  return currentRentKobo + Math.floor((currentRentKobo * increaseBps) / 10_000);
}
