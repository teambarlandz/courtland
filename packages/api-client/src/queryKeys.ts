// queryKeys.ts — stable cache keys for TanStack Query (docs/02 § packages/api-client).
// Every key is derived from the resource name and the server-validated input,
// so a filter change invalidates exactly the lists that changed.
import type { PropertyFilters } from "@courtland/types";

export const queryKeys = {
  properties: {
    all: ["properties"] as const,
    list: (filters: Partial<PropertyFilters> = {}) => ["properties", "list", filters] as const,
    detail: (id: string) => ["properties", "detail", id] as const,
    facets: (filters: Partial<PropertyFilters> = {}) => ["properties", "facets", filters] as const,
    media: (propertyId: string) => ["properties", propertyId, "media"] as const,
  },
  owners: {
    all: ["owners"] as const,
    list: () => ["owners", "list"] as const,
    me: () => ["owners", "me"] as const,
    detail: (id: string) => ["owners", "detail", id] as const,
    payoutAccount: (id: string) => ["owners", "payout-accounts", id] as const,
  },
  meta: {
    facets: (filters: Partial<PropertyFilters> = {}) => ["meta", "facets", filters] as const,
  },
  savedSearches: {
    all: ["saved-searches"] as const,
  },
} as const;
