// resources/meta.ts — the closed filter and sort vocabulary the API accepts
// (docs/08 §9). The dead-code gate asserts these keys equal the server's
// PropertyFilters; a filter the UI offers but the parser ignores fails a test.
import { PropertyFilters } from "@courtland/types";
import type { HttpClient } from "../http.ts";
import type { Facets } from "../types.ts";

export const propertyFilterKeys = Object.keys(PropertyFilters.shape) as (keyof PropertyFilters)[];

export const propertySortKeys = [
  "createdAt",
  "-createdAt",
  "priceKobo",
  "-priceKobo",
  "bedrooms",
  "-bedrooms",
] as const;

export type PropertySortKey = (typeof propertySortKeys)[number];

export interface MetaResource {
  facets(filters?: Partial<PropertyFilters>): Promise<Facets>;
}

export function createMetaResource(http: HttpClient): MetaResource {
  return {
    facets(filters = {}) {
      return http.request<Facets>("/v1/properties/facets", { query: filters });
    },
  };
}
