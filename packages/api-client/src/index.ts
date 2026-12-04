// index.ts — one factory, four resources. The client has no React or Next
// dependency, so server components, route handlers and the admin app all use
// the same call sites (docs/02 § packages/api-client).
import { createHttpClient, type HttpClientOptions } from "./http.ts";
import { createMetaResource, type MetaResource } from "./resources/meta.ts";
import { createOwnersResource, type OwnersResource } from "./resources/owners.ts";
import { createPropertiesResource, type PropertiesResource } from "./resources/properties.ts";
import { createUploadsResource, type UploadsResource } from "./resources/uploads.ts";

export interface CourtlandClient {
  properties: PropertiesResource;
  owners: OwnersResource;
  uploads: UploadsResource;
  meta: MetaResource;
}

export function createCourtlandClient(options: HttpClientOptions): CourtlandClient {
  const http = createHttpClient(options);
  return {
    properties: createPropertiesResource(http),
    owners: createOwnersResource(http),
    uploads: createUploadsResource(http),
    meta: createMetaResource(http),
  };
}

export * from "./errors.ts";
export * from "./http.ts";
export * from "./queryKeys.ts";
export * from "./resources/meta.ts";
export * from "./resources/owners.ts";
export * from "./resources/properties.ts";
export * from "./resources/uploads.ts";
export * from "./types.ts";
