import { describe, expect, it } from "vitest";
import { ALT_TEXT_MAX, altTextProblem, UPLOAD_LIMITS, validateUpload } from "../upload.ts";

describe("upload validation", () => {
  it("accepts a normal phone photo", () => {
    expect(
      validateUpload({
        kind: "image",
        contentType: "image/jpeg",
        bytes: 400_000,
        width: 1600,
        height: 1200,
      }),
    ).toBeNull();
  });

  it("rejects an oversized image before signing", () => {
    const problem = validateUpload({
      kind: "image",
      contentType: "image/jpeg",
      bytes: UPLOAD_LIMITS.image.maxBytes + 1,
    });
    expect(problem?.code).toBe("too_large");
    expect(problem?.status).toBe(413);
  });

  it("rejects SVG and an overlong panorama", () => {
    expect(
      validateUpload({ kind: "image", contentType: "image/svg+xml", bytes: 1000 }),
    ).toMatchObject({ code: "unsupported_type", status: 422 });
    expect(
      validateUpload({
        kind: "image",
        contentType: "image/png",
        bytes: 1000,
        width: UPLOAD_LIMITS.image.maxLongEdge + 1,
        height: 100,
      }),
    ).toMatchObject({ code: "invalid_dimensions", status: 422 });
  });

  it("enforces the larger video limit", () => {
    expect(
      validateUpload({
        kind: "video",
        contentType: "video/mp4",
        bytes: UPLOAD_LIMITS.video.maxBytes,
        width: 1920,
        height: 1080,
      }),
    ).toBeNull();
    expect(
      validateUpload({
        kind: "video",
        contentType: "video/mp4",
        bytes: 1000,
        width: 7680,
        height: 4320,
      }),
    ).toMatchObject({ code: "invalid_dimensions" });
  });
});

describe("alt text", () => {
  it("requires a descriptive sentence before publish", () => {
    expect(altTextProblem("")).toContain("required");
    expect(altTextProblem("short")).toContain("at least");
    expect(altTextProblem("x".repeat(ALT_TEXT_MAX + 1))).toContain("at most");
    expect(altTextProblem("image of a kitchen")).toContain("describe");
    expect(altTextProblem("L-shaped kitchen with granite counters")).toBeNull();
  });
});
