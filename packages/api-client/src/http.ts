// http.ts — the one place the client talks to the API. JSON in, JSON out;
// problem documents become ApiError. No global state, so a server component and
// a browser component can share the package with different token sources.
import { ApiError, type ProblemDocument } from "./errors.ts";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  query?: object;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface HttpClientOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  getAccessToken?: () => string | null | undefined;
  headers?: Record<string, string>;
}

export interface HttpClient {
  request<T>(path: string, options?: RequestOptions): Promise<T>;
}

function encodeQuery(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item));
    } else {
      params.set(key, String(value));
    }
  }
  const encoded = params.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/g, "")}/${path.replace(/^\/+/g, "")}`;
}

async function readProblem(response: Response): Promise<ProblemDocument> {
  const text = await response.text();
  if (text.length === 0) return { status: response.status };
  try {
    return JSON.parse(text) as ProblemDocument;
  } catch {
    return { status: response.status, detail: text.slice(0, 500) };
  }
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const doFetch = options.fetch ?? fetch;
  return {
    async request<T>(path: string, requestOptions: RequestOptions = {}): Promise<T> {
      const method = requestOptions.method ?? "GET";
      const token = options.getAccessToken?.();
      const headers: Record<string, string> = {
        accept: "application/json",
        ...options.headers,
        ...requestOptions.headers,
      };
      if (token) headers.authorization = `Bearer ${token}`;
      if (requestOptions.body !== undefined) headers["content-type"] = "application/json";

      const response = await doFetch(
        joinUrl(options.baseUrl, path) + encodeQuery(requestOptions.query ?? {}),
        {
          method,
          headers,
          body: requestOptions.body === undefined ? undefined : JSON.stringify(requestOptions.body),
          signal: requestOptions.signal,
        },
      );

      if (!response.ok) throw new ApiError(response.status, await readProblem(response));
      if (response.status === 204) return undefined as T;
      const text = await response.text();
      return (text.length === 0 ? undefined : JSON.parse(text)) as T;
    },
  };
}
