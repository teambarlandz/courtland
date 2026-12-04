// upload.ts — server-side upload limits (docs/14 §6). These checks run before
// a signature is issued, so an oversized file is refused before the browser
// spends bandwidth on it. Client-side compression is not a security control.

export const MAX_MEDIA_PER_PROPERTY = 30;

export const ALT_TEXT_MIN = 10;
export const ALT_TEXT_MAX = 160;

export const UPLOAD_LIMITS = {
  image: {
    maxBytes: 8 * 1024 * 1024,
    maxLongEdge: 6000,
    contentTypes: ["image/jpeg", "image/png", "image/webp"],
  },
  video: {
    maxBytes: 100 * 1024 * 1024,
    maxWidth: 3840,
    maxHeight: 2160,
    contentTypes: ["video/mp4"],
  },
} as const;

export type UploadKind = keyof typeof UPLOAD_LIMITS;

export interface UploadFacts {
  kind: UploadKind;
  contentType: string;
  bytes: number;
  width?: number;
  height?: number;
}

export interface UploadProblem {
  code: "unsupported_type" | "too_large" | "invalid_dimensions";
  status: 413 | 422;
  detail: string;
}

export function validateUpload(facts: UploadFacts): UploadProblem | null {
  const limits = UPLOAD_LIMITS[facts.kind];
  if (!(limits.contentTypes as readonly string[]).includes(facts.contentType)) {
    return {
      code: "unsupported_type",
      status: 422,
      detail: `${facts.contentType} is not an accepted ${facts.kind} type`,
    };
  }
  if (!Number.isFinite(facts.bytes) || facts.bytes <= 0) {
    return { code: "invalid_dimensions", status: 422, detail: "bytes must be positive" };
  }
  if (facts.bytes > limits.maxBytes) {
    return {
      code: "too_large",
      status: 413,
      detail: `${facts.kind} exceeds the ${Math.round(limits.maxBytes / (1024 * 1024))} MB limit`,
    };
  }
  if (facts.kind === "image") {
    const longEdge = Math.max(facts.width ?? 0, facts.height ?? 0);
    if (longEdge > UPLOAD_LIMITS.image.maxLongEdge) {
      return {
        code: "invalid_dimensions",
        status: 422,
        detail: `image long edge exceeds ${UPLOAD_LIMITS.image.maxLongEdge}px`,
      };
    }
  } else if (
    (facts.width ?? 0) > UPLOAD_LIMITS.video.maxWidth ||
    (facts.height ?? 0) > UPLOAD_LIMITS.video.maxHeight
  ) {
    return {
      code: "invalid_dimensions",
      status: 422,
      detail: `video exceeds ${UPLOAD_LIMITS.video.maxWidth}x${UPLOAD_LIMITS.video.maxHeight}`,
    };
  }
  return null;
}

// Alt text is optional at upload and required before publish (docs/14 §7).
export function altTextProblem(altText: string): string | null {
  const value = altText.trim();
  if (value.length === 0) return "alt text is required before publishing";
  if (value.length < ALT_TEXT_MIN) return `alt text must be at least ${ALT_TEXT_MIN} characters`;
  if (value.length > ALT_TEXT_MAX) return `alt text must be at most ${ALT_TEXT_MAX} characters`;
  if (/^(an?\s+)?(image|picture|photo)\s+of\b/i.test(value)) {
    return "alt text must describe the scene, not say it is a picture";
  }
  return null;
}
