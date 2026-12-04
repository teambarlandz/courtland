// url.ts — build delivery URLs from a public id and a named transform
// (docs/14 §3.1). Public ids contain slashes; encode each segment but keep the
// path separators so nested folders continue to resolve.

import { type ImageKitResourceType, imagekitDeliveryBase } from "./imagekit.ts";
import { TRANSFORMS, type TransformName } from "./transforms.ts";

export interface MediaUrlOptions {
  resourceType?: ImageKitResourceType;
  blur?: boolean;
}

function encodePublicId(publicId: string): string {
  const trimmed = publicId.replace(/^\/+|\/+$/g, "");
  if (trimmed.length === 0) throw new Error("publicId is required");
  return trimmed.split("/").map(encodeURIComponent).join("/");
}

export function mediaUrl(
  publicKey: string,
  publicId: string,
  transform: TransformName,
  options: MediaUrlOptions = {},
): string {
  const named = TRANSFORMS[transform];
  const transformation = options.blur ? `${named},e_blur:2000,q_1` : named;
  const base = imagekitDeliveryBase(publicKey);
  const publicPath =
    options.resourceType === "video"
      ? `video/${encodePublicId(publicId)}`
      : encodePublicId(publicId);
  return `${base}/${publicPath}/${transformation}`;
}

// Video posters: the poster frame is addressed with the `so_<second>` variant
// flag on the delivery path (docs/14 §5).
export function videoPosterUrl(
  publicKey: string,
  publicId: string,
  transform: TransformName,
  second = 0,
): string {
  if (!Number.isInteger(second) || second < 0)
    throw new Error("second must be a non-negative integer");
  const named = TRANSFORMS[transform];
  const encoded = encodePublicId(publicId);
  return `${imagekitDeliveryBase(publicKey)}/video/${encoded}/so_${second}/${named}`;
}
