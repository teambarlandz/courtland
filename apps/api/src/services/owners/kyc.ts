// services/owners/kyc.ts — the two-step KYC path. Submission moves a fresh or
// rejected owner to pending; only staff can decide, and a rejection must say
// why (docs/07 audit, docs/08 §10 Owners).
import type { Owner } from "@courtland/types";
import { BusinessRuleError, ValidationFailedError } from "../../lib/errors.ts";
import type { OwnerService } from "./registration.ts";

export type KycDecision = "verified" | "rejected";

export async function submitOwnerKyc(owner: Owner, service: OwnerService): Promise<Owner> {
  if (owner.kycStatus !== "not_started" && owner.kycStatus !== "rejected") {
    throw new BusinessRuleError(
      `KYC is already ${owner.kycStatus}; only a fresh or rejected record can be submitted`,
    );
  }
  return service.setKyc(owner.id, "pending", null, null);
}

export async function decideOwnerKyc(
  owner: Owner,
  decision: KycDecision,
  reviewerId: string,
  notes: string | undefined,
  service: OwnerService,
): Promise<Owner> {
  if (owner.kycStatus !== "pending") {
    throw new BusinessRuleError(`KYC is ${owner.kycStatus}, not pending`);
  }
  if (decision === "rejected" && (notes === undefined || notes.trim().length === 0)) {
    throw new ValidationFailedError("A rejection must explain what is missing", [
      { path: "notes", code: "required", message: "notes are required when rejecting KYC" },
    ]);
  }
  return service.setKyc(owner.id, decision, reviewerId, notes?.trim() ?? null);
}
