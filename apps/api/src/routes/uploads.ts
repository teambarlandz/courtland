// routes/uploads.ts — issue an ImageKit upload ticket (docs/14 §2, roadmap
// Phase 5). The file never passes through the API: the browser uploads direct
// with these parameters, then registers the resulting public_id on the
// property. Size, type and dimension checks run before the ticket is issued.
import { type UploadKind, validateUpload } from "@courtland/media";
import { Router } from "express";
import { z } from "zod";
import type { ImageKitSettings } from "../integrations/imagekit/client.ts";
import { createImageKitUploadTicket } from "../integrations/imagekit/sign.ts";
import { PayloadTooLargeError, ValidationFailedError } from "../lib/errors.ts";
import type { AuthVerifier } from "../middleware/auth.ts";
import { authenticate, currentAuth } from "../middleware/auth.ts";
import { validate } from "../middleware/validate.ts";
import type { PropertyService } from "../services/properties/service.ts";

const UploadSignatureRequest = z.strictObject({
  propertyId: z.uuid(),
  kind: z.enum(["image", "video"]),
  contentType: z.string().min(1).max(120),
  bytes: z.number().int().positive(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});

interface UploadRouteDeps {
  verifier: AuthVerifier;
  properties: PropertyService;
  imagekit: ImageKitSettings;
  now?: () => Date;
}

export function createUploadRoutes(deps: UploadRouteDeps) {
  const router = Router();
  const now = deps.now ?? (() => new Date());

  router.post(
    "/signature",
    authenticate(deps.verifier),
    validate({ body: UploadSignatureRequest }),
    async (req, res, next) => {
      try {
        const input = UploadSignatureRequest.parse(req.body);
        const problem = validateUpload({
          kind: input.kind,
          contentType: input.contentType,
          bytes: input.bytes,
          width: input.width,
          height: input.height,
        });
        if (problem) {
          if (problem.status === 413) throw new PayloadTooLargeError(problem.detail);
          throw new ValidationFailedError(problem.detail, [
            { path: "bytes", code: problem.code, message: problem.detail },
          ]);
        }
        // A ticket is scoped to a property folder, so only a caller who may
        // edit that property can obtain one.
        await deps.properties.assertCanEdit(input.propertyId, currentAuth(req));
        res.json(
          createImageKitUploadTicket(
            deps.imagekit,
            input.propertyId,
            input.kind as UploadKind,
            now(),
          ),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
