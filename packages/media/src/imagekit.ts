// imagekit.ts — provider constants and URL roots (docs/14 §2–§3).
// The package stays server- and browser-safe: it builds URLs and validates
// upload facts, but signing (which needs the private key) lives in the API.

export const IMAGEKIT_URL_ENDPOINT = "https://api.imagekit.io/v1";
export const IMAGEKIT_DELIVERY_BASE = "https://ik.imagekit.net";

export const IMAGEKIT_RESOURCE_TYPES = ["image", "video", "raw"] as const;
export type ImageKitResourceType = (typeof IMAGEKIT_RESOURCE_TYPES)[number];

export interface ImageKitConfig {
  urlEndpoint: string;
  privateKey: string;
  publicKey: string;
}

export function imagekitUploadUrl(urlEndpoint: string, resourceType: ImageKitResourceType): string {
  if (urlEndpoint.length === 0) throw new Error("urlEndpoint is required");
  return `${urlEndpoint.replace(/\/+$/, "")}/${resourceType}/files/upload`;
}

export function imagekitDeliveryBase(publicKey: string): string {
  if (publicKey.length === 0) throw new Error("publicKey is required");
  return `${IMAGEKIT_DELIVERY_BASE}/${publicKey}`;
}
