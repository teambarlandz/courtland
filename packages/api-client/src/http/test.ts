import { describe, expect, it } from "vitest";
import type { ApiError } from "../errors.ts";
import { createHttpClient } from "../http.ts";

function fakeFetch(handler: (url: string, init: RequestInit) => Response): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init ?? {})) as typeof fetch;
}

describe("http client", () => {
  it("serializes query values and skips empty ones", async () => {
    let seen = "";
    const http = createHttpClient({
      baseUrl: "https://api.test/",
      fetch: fakeFetch((url) => {
        seen = url;
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }),
    });
    await http.request("/v1/properties", {
      query: { state: "Lagos", bedrooms: 2, cursor: undefined, q: "" },
    });
    expect(seen).toBe("https://api.test/v1/properties?state=Lagos&bedrooms=2");
  });

  it("attaches a bearer token and JSON body", async () => {
    let init: RequestInit = {};
    const http = createHttpClient({
      baseUrl: "https://api.test",
      getAccessToken: () => "token-1",
      fetch: fakeFetch((_url, requestInit) => {
        init = requestInit;
        return new Response(JSON.stringify({ data: { id: "x" } }), { status: 201 });
      }),
    });
    await http.request("/v1/properties", { method: "POST", body: { title: "A flat" } });
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer token-1");
    expect(headers["content-type"]).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ title: "A flat" }));
  });

  it("maps a problem document to ApiError", async () => {
    const http = createHttpClient({
      baseUrl: "https://api.test",
      fetch: fakeFetch(
        () =>
          new Response(
            JSON.stringify({
              title: "Validation failed",
              status: 422,
              detail: "state is required",
              code: "validation_failed",
              requestId: "req_1",
              errors: [{ path: "state", code: "invalid_type", message: "Required" }],
            }),
            { status: 422, headers: { "content-type": "application/problem+json" } },
          ),
      ),
    });
    await expect(http.request("/v1/properties")).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      code: "validation_failed",
      requestId: "req_1",
    } satisfies Partial<ApiError>);
  });

  it("handles 204 and plain-text failures", async () => {
    const http = createHttpClient({
      baseUrl: "https://api.test",
      fetch: fakeFetch((url) =>
        url.endsWith("/empty")
          ? new Response(null, { status: 204 })
          : new Response("bad gateway", { status: 502 }),
      ),
    });
    await expect(http.request("/empty", { method: "DELETE" })).resolves.toBeUndefined();
    await expect(http.request("/other")).rejects.toMatchObject({
      status: 502,
      code: "internal_error",
      detail: "bad gateway",
    });
  });
});
