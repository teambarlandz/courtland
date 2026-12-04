import { createCourtlandClient } from "@courtland/api-client";

const baseUrl = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:3001";

// Server-side reads use the anonymous storefront session; cookie-auth pages
// attach a token + `credentials: 'include'` at the call site (docs/16 §5).
export const api = createCourtlandClient({ baseUrl });
