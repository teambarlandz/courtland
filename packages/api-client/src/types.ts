// types.ts — envelopes and values the API returns that are not in
// @courtland/types (which owns domain shapes). Kept next to the client so a
// web and admin app share one interpretation of the wire format.
import type { PageMeta } from "@courtland/types";

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

export interface DataEnvelope<T> {
  data: T;
}

export interface Facets {
  byState: Record<string, number>;
  byType: Record<string, number>;
  byBedrooms: Record<string, number>;
}

export interface UploadSignatureRequest {
  propertyId: string;
  kind: "image" | "video";
  contentType: string;
  bytes: number;
  width?: number;
  height?: number;
}

export interface UploadTicket {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  resourceType: "image" | "video";
  maxBytes: number;
}
