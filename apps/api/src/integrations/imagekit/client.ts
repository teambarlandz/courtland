// integrations/imagekit/client.ts — the three settings the API needs.
// The private key never leaves this module's callers; upload tickets are signed
// in sign.ts and only the token/signature/expire are returned to the browser
// (docs/14 §2, roadmap Phase 5).
export interface ImageKitSettings {
  urlEndpoint: string;
  privateKey: string;
  publicKey: string;
}

export function imagekitSettings(env: {
  IMAGEKIT_URL_ENDPOINT: string;
  IMAGEKIT_PRIVATE_KEY: string;
  IMAGEKIT_PUBLIC_KEY: string;
}): ImageKitSettings {
  return {
    urlEndpoint: env.IMAGEKIT_URL_ENDPOINT,
    privateKey: env.IMAGEKIT_PRIVATE_KEY,
    publicKey: env.IMAGEKIT_PUBLIC_KEY,
  };
}
