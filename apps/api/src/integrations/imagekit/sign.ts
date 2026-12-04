// integrations/imagekit/sign.ts — ImageKit upload ticket signing (docs/14 §2.1).
// ImageKit's client-side upload flow authenticates with a one-time token plus
// an HMAC-SHA1 signature over `token + expire`, keyed with the private API key.
import { createHmac, randomUUID } from "node:crypto";
import type { ImageKitResourceType } from "@courtland/media";
import { UPLOAD_LIMITS, type UploadKind } from "@courtland/media";
import type { ImageKitSettings } from "./client.ts";

const IMAGEKIT_UPLOAD_TOKEN_TTL_SECONDS = 2400;

interface ImageKitUploadTicket {
  token: string;
  signature: string;
  expire: number;
  publicKey: string;
  folder: string;
  maxBytes: number;
  resourceType: ImageKitResourceType;
}

export function createImageKitUploadTicket(
  settings: ImageKitSettings,
  propertyId: string,
  kind: UploadKind,
  at: Date,
): ImageKitUploadTicket {
  const year = at.getUTCFullYear();
  const month = String(at.getUTCMonth() + 1).padStart(2, "0");
  const folder = `courtland/properties/${propertyId}/${year}/${month}`;
  const token = randomUUID();
  const expire = Math.floor(at.getTime() / 1000) + IMAGEKIT_UPLOAD_TOKEN_TTL_SECONDS;
  const signature = createHmac("sha1", settings.privateKey)
    .update(`${token}${expire}`)
    .digest("hex");
  return {
    token,
    signature,
    expire,
    publicKey: settings.publicKey,
    folder,
    maxBytes: UPLOAD_LIMITS[kind].maxBytes,
    resourceType: kind as ImageKitResourceType,
  };
}
