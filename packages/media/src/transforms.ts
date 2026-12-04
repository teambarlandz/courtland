// transforms.ts — the closed set of named ImageKit transformations
// (docs/14 §3). A caller passes a TransformName, never a transformation
// string, so nobody can ask the CDN for an unbounded render.
export const TRANSFORMS = {
  card_sm: "w-400,h-300,c-fill,g-auto,q-auto,f-auto",
  card_md: "w-640,h-480,c-fill,g-auto,q-auto,f-auto",
  card_lg: "w-960,h-640,c-fill,g-auto,q-auto,f-auto",
  hero: "w-1600,h-900,c-fill,g-auto,q-auto,f-auto",
  gallery_full: "w-2000,q-auto,f-auto",
  thumb: "w-160,h-120,c-fill,q-auto,f-auto",
  avatar: "w-256,h-256,c-thumb,g-face,q-auto,f-auto",
  avatar_sm: "w-64,h-64,c-thumb,g-face,q-auto,f-auto",
  blurhash: "w-32,h-24,e_blur:2000,q-1",
  doc_preview: "w-1200,q-auto,f-auto",
} as const;

export type TransformName = keyof typeof TRANSFORMS;

export function isTransformName(value: string): value is TransformName {
  return Object.hasOwn(TRANSFORMS, value);
}
