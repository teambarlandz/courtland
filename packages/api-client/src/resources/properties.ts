// resources/properties.ts — the listing, detail, media and lifecycle calls
// (docs/08 §10 Properties). Query filters are passed through untouched; the
// server is the validator and the only place the allow-list lives.
import type {
  MediaKind,
  PropertyCreate,
  PropertyFilters,
  PropertyListing,
  PropertyMedia,
  PropertyMediaCreate,
  PropertyStatus,
  PropertyUpdate,
} from "@courtland/types";
import type { HttpClient } from "../http.ts";
import type { DataEnvelope, Facets, Page } from "../types.ts";

export interface PropertyListParams extends Partial<PropertyFilters> {
  limit?: number;
  cursor?: string;
  sort?: string;
}

export interface PropertyMediaUpdate {
  altText?: string;
  kind?: MediaKind;
  isCover?: boolean;
}

export interface PropertyLifecycleResult {
  id: string;
  status: PropertyStatus;
}

export interface PropertiesResource {
  list(params?: PropertyListParams): Promise<Page<PropertyListing>>;
  get(id: string): Promise<DataEnvelope<PropertyListing>>;
  facets(params?: PropertyListParams): Promise<Facets>;
  create(input: PropertyCreate): Promise<DataEnvelope<PropertyListing>>;
  update(id: string, patch: PropertyUpdate): Promise<DataEnvelope<PropertyListing>>;
  remove(id: string): Promise<{ message: string }>;
  submit(id: string): Promise<DataEnvelope<PropertyLifecycleResult>>;
  withdraw(id: string): Promise<DataEnvelope<PropertyLifecycleResult>>;
  publish(id: string): Promise<DataEnvelope<PropertyLifecycleResult>>;
  reject(id: string): Promise<DataEnvelope<PropertyLifecycleResult>>;
  media: {
    list(propertyId: string): Promise<Page<PropertyMedia>>;
    add(propertyId: string, input: PropertyMediaCreate): Promise<DataEnvelope<PropertyMedia>>;
    update(
      propertyId: string,
      mediaId: string,
      patch: PropertyMediaUpdate,
    ): Promise<DataEnvelope<PropertyMedia>>;
    remove(propertyId: string, mediaId: string): Promise<{ message: string }>;
    reorder(propertyId: string, orderedPublicIds: string[]): Promise<DataEnvelope<PropertyMedia[]>>;
  };
}

export function createPropertiesResource(http: HttpClient): PropertiesResource {
  const base = "/v1/properties";
  return {
    list(params = {}) {
      return http.request<Page<PropertyListing>>(base, { query: params });
    },
    get(id) {
      return http.request<DataEnvelope<PropertyListing>>(`${base}/${id}`);
    },
    facets(params = {}) {
      return http.request<Facets>(`${base}/facets`, { query: params });
    },
    create(input) {
      return http.request<DataEnvelope<PropertyListing>>(base, {
        method: "POST",
        body: input,
      });
    },
    update(id, patch) {
      return http.request<DataEnvelope<PropertyListing>>(`${base}/${id}`, {
        method: "PATCH",
        body: patch,
      });
    },
    remove(id) {
      return http.request<{ message: string }>(`${base}/${id}`, { method: "DELETE" });
    },
    submit(id) {
      return http.request<DataEnvelope<PropertyLifecycleResult>>(`${base}/${id}/submit`, {
        method: "POST",
      });
    },
    withdraw(id) {
      return http.request<DataEnvelope<PropertyLifecycleResult>>(`${base}/${id}/withdraw`, {
        method: "POST",
      });
    },
    publish(id) {
      return http.request<DataEnvelope<PropertyLifecycleResult>>(`${base}/${id}/publish`, {
        method: "POST",
      });
    },
    reject(id) {
      return http.request<DataEnvelope<PropertyLifecycleResult>>(`${base}/${id}/reject`, {
        method: "POST",
      });
    },
    media: {
      list(propertyId) {
        return http.request<Page<PropertyMedia>>(`${base}/${propertyId}/media`);
      },
      add(propertyId, input) {
        return http.request<DataEnvelope<PropertyMedia>>(`${base}/${propertyId}/media`, {
          method: "POST",
          body: input,
        });
      },
      update(propertyId, mediaId, patch) {
        return http.request<DataEnvelope<PropertyMedia>>(`${base}/${propertyId}/media/${mediaId}`, {
          method: "PATCH",
          body: patch,
        });
      },
      remove(propertyId, mediaId) {
        return http.request<{ message: string }>(`${base}/${propertyId}/media/${mediaId}`, {
          method: "DELETE",
        });
      },
      reorder(propertyId, orderedPublicIds) {
        return http.request<DataEnvelope<PropertyMedia[]>>(`${base}/${propertyId}/media/reorder`, {
          method: "POST",
          body: { orderedPublicIds },
        });
      },
    },
  };
}
