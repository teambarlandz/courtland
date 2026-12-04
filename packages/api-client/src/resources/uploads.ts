// resources/uploads.ts — request a signed direct-upload ticket (docs/14 §2).
// The browser sends the ticket to ImageKit, never the file to the API.
import type { HttpClient } from "../http.ts";
import type { UploadSignatureRequest, UploadTicket } from "../types.ts";

export interface UploadsResource {
  signature(input: UploadSignatureRequest): Promise<UploadTicket>;
}

export function createUploadsResource(http: HttpClient): UploadsResource {
  return {
    signature(input) {
      return http.request<UploadTicket>("/v1/uploads/signature", {
        method: "POST",
        body: input,
      });
    },
  };
}
