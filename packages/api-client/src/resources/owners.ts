// resources/owners.ts — owner registration, profile and KYC (docs/08 §10
// Owners). Payout accounts live on the same resource object but call the
// catalogue's top-level /v1/payout-accounts mount.
import type {
  Owner,
  OwnerRegistration,
  PayoutAccount,
  PayoutAccountCreate,
} from "@courtland/types";
import type { HttpClient } from "../http.ts";
import type { DataEnvelope, Page } from "../types.ts";

export interface OwnerPatch {
  legalName?: string;
  businessName?: string | null;
  email?: string | null;
  phoneE164?: string | null;
  address?: string | null;
}

export interface PayoutAccountPatch {
  businessName?: string;
  settlementBank?: string;
  accountNumber?: string;
  percentageChargeBps?: number;
  settlementSchedule?: "auto" | "weekly" | "monthly" | "manual";
}

export interface OwnersResource {
  list(): Promise<Page<Owner>>;
  register(input: OwnerRegistration): Promise<DataEnvelope<Owner>>;
  me(): Promise<DataEnvelope<Owner>>;
  get(id: string): Promise<DataEnvelope<Owner>>;
  update(id: string, patch: OwnerPatch): Promise<DataEnvelope<Owner>>;
  submitKyc(id: string): Promise<DataEnvelope<Owner>>;
  approveKyc(id: string, notes?: string): Promise<DataEnvelope<Owner>>;
  rejectKyc(id: string, notes: string): Promise<DataEnvelope<Owner>>;
  payoutAccounts: {
    create(input: PayoutAccountCreate): Promise<DataEnvelope<PayoutAccount>>;
    update(id: string, patch: PayoutAccountPatch): Promise<DataEnvelope<PayoutAccount>>;
    remove(id: string): Promise<{ message: string }>;
    verify(id: string): Promise<DataEnvelope<PayoutAccount>>;
  };
}

export function createOwnersResource(http: HttpClient): OwnersResource {
  const base = "/v1/owners";
  return {
    list() {
      return http.request<Page<Owner>>(base);
    },
    register(input) {
      return http.request<DataEnvelope<Owner>>(base, { method: "POST", body: input });
    },
    me() {
      return http.request<DataEnvelope<Owner>>(`${base}/me`);
    },
    get(id) {
      return http.request<DataEnvelope<Owner>>(`${base}/${id}`);
    },
    update(id, patch) {
      return http.request<DataEnvelope<Owner>>(`${base}/${id}`, {
        method: "PATCH",
        body: patch,
      });
    },
    submitKyc(id) {
      return http.request<DataEnvelope<Owner>>(`${base}/${id}/kyc/submit`, { method: "POST" });
    },
    approveKyc(id, notes) {
      return http.request<DataEnvelope<Owner>>(`${base}/${id}/kyc/approve`, {
        method: "POST",
        body: { decision: "verified", notes },
      });
    },
    rejectKyc(id, notes) {
      return http.request<DataEnvelope<Owner>>(`${base}/${id}/kyc/approve`, {
        method: "POST",
        body: { decision: "rejected", notes },
      });
    },
    payoutAccounts: {
      create(input) {
        return http.request<DataEnvelope<PayoutAccount>>("/v1/payout-accounts", {
          method: "POST",
          body: input,
        });
      },
      update(id, patch) {
        return http.request<DataEnvelope<PayoutAccount>>(`/v1/payout-accounts/${id}`, {
          method: "PATCH",
          body: patch,
        });
      },
      remove(id) {
        return http.request<{ message: string }>(`/v1/payout-accounts/${id}`, {
          method: "DELETE",
        });
      },
      verify(id) {
        return http.request<DataEnvelope<PayoutAccount>>(`/v1/payout-accounts/${id}/verify`, {
          method: "POST",
        });
      },
    },
  };
}
