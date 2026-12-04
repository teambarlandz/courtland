import { describe, expect, it } from "vitest";
import { TRANSFORMS, type TransformName } from "../transforms.ts";
import { mediaUrl, videoPosterUrl } from "../url.ts";

const ALL: TransformName[] = [
  "card_sm",
  "card_md",
  "card_lg",
  "hero",
  "gallery_full",
  "thumb",
  "avatar",
  "avatar_sm",
  "blurhash",
  "doc_preview",
];

describe("media url", () => {
  it("builds a URL for every named transform", () => {
    for (const name of ALL) {
      const url = mediaUrl("pub_key", "courtland/media/2026/09/abc", name);
      expect(url).toBe(
        `https://ik.imagekit.net/pub_key/courtland/media/2026/09/abc/${TRANSFORMS[name]}`,
      );
    }
  });

  it("rejects an empty public id", () => {
    expect(() => mediaUrl("pub_key", "///", "card_sm")).toThrow();
    expect(() => mediaUrl("", "a", "card_sm")).toThrow();
  });

  it("supports blur and video posters", () => {
    expect(mediaUrl("pub_key", "a/b", "blurhash", { blur: true })).toContain("e_blur:2000,q_1");
    expect(videoPosterUrl("pub_key", "a/b", "card_md")).toBe(
      `https://ik.imagekit.net/pub_key/video/a/b/so_0/${TRANSFORMS.card_md}`,
    );
    expect(videoPosterUrl("pub_key", "a/b", "card_md", 3)).toBe(
      `https://ik.imagekit.net/pub_key/video/a/b/so_3/${TRANSFORMS.card_md}`,
    );
    expect(() => videoPosterUrl("pub_key", "a/b", "card_md", -1)).toThrow();
  });
});
