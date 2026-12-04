// routes/admin/properties.ts — property CRUD, lifecycle and gallery writes
// (docs/08 §10 Properties). Read routes live in public.ts on the same mount;
// this router owns everything that mutates a listing or its media.
import {
  MediaKind,
  MediaReorder,
  PropertyCreate,
  PropertyMediaCreate,
  PropertyUpdate,
} from "@courtland/types";
import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import { z } from "zod";
import type { AuthVerifier } from "../../middleware/auth.ts";
import {
  authenticate,
  currentAuth,
  requireAnyPermission,
  requirePermission,
} from "../../middleware/auth.ts";
import { validate } from "../../middleware/validate.ts";
import type { MediaUpdateInput } from "../../services/properties/media.ts";
import type { PropertyAction } from "../../services/properties/publish.ts";
import type { PropertyService } from "../../services/properties/service.ts";

const IdParams = z.strictObject({ id: z.uuid() });
const MediaParams = z.strictObject({ id: z.uuid(), mediaId: z.uuid() });
const MediaPatch = z
  .strictObject({
    altText: z.string().min(1).max(160).optional(),
    kind: MediaKind.optional(),
    isCover: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, { message: "empty PATCH is a no-op" });

interface AdminPropertyRouteDeps {
  verifier: AuthVerifier;
  properties: PropertyService;
}

export function createAdminPropertyRoutes(deps: AdminPropertyRouteDeps) {
  const router = Router();
  const auth = authenticate(deps.verifier);
  const editMedia = requireAnyPermission(["property_update_own", "property_update_any"]);

  router.post(
    "/",
    auth,
    requirePermission("property_create"),
    validate({ body: PropertyCreate }),
    async (req, res, next) => {
      try {
        const property = await deps.properties.create(
          currentAuth(req),
          PropertyCreate.parse(req.body),
        );
        res.status(201).json({ data: property });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    "/:id",
    auth,
    requireAnyPermission(["property_update_own", "property_update_any"]),
    validate({ params: IdParams, body: PropertyUpdate }),
    async (req, res, next) => {
      try {
        const property = await deps.properties.update(
          req.params.id as string,
          currentAuth(req),
          PropertyUpdate.parse(req.body),
        );
        res.json({ data: property });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    "/:id",
    auth,
    requirePermission("property_delete"),
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        await deps.properties.remove(req.params.id as string, currentAuth(req));
        res.json({ message: "Property deleted" });
      } catch (error) {
        next(error);
      }
    },
  );

  const transition = (action: PropertyAction, permission: string) => {
    const handlers = [
      auth,
      requirePermission(permission),
      validate({ params: IdParams }),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const result = await deps.properties.transition(
            req.params.id as string,
            action,
            currentAuth(req),
          );
          res.json({ data: result });
        } catch (error) {
          next(error);
        }
      },
    ] as const;
    return handlers;
  };

  router.post("/:id/submit", ...transition("submit", "property_submit"));
  router.post("/:id/withdraw", ...transition("withdraw", "property_withdraw"));
  router.post("/:id/publish", ...transition("publish", "property_publish"));
  router.post("/:id/reject", ...transition("reject", "property_publish"));

  router.post(
    "/:id/media",
    auth,
    editMedia,
    validate({ params: IdParams, body: PropertyMediaCreate }),
    async (req, res, next) => {
      try {
        const input = PropertyMediaCreate.parse(req.body);
        const media = await deps.properties.mediaAdd(req.params.id as string, currentAuth(req), {
          publicId: input.publicId,
          kind: input.kind,
          altText: input.altText,
          isCover: input.isCover,
          width: input.width,
          height: input.height,
          byteSize: input.bytes,
          format: input.format,
          blurhash: input.blurhash,
        });
        res.status(201).json({ data: media });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    "/:id/media/:mediaId",
    auth,
    editMedia,
    validate({ params: MediaParams, body: MediaPatch }),
    async (req, res, next) => {
      try {
        const media = await deps.properties.mediaUpdate(
          req.params.id as string,
          req.params.mediaId as string,
          currentAuth(req),
          MediaPatch.parse(req.body) as MediaUpdateInput,
        );
        res.json({ data: media });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    "/:id/media/:mediaId",
    auth,
    editMedia,
    validate({ params: MediaParams }),
    async (req, res, next) => {
      try {
        await deps.properties.mediaRemove(
          req.params.id as string,
          req.params.mediaId as string,
          currentAuth(req),
        );
        res.json({ message: "Media removed" });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/:id/media/reorder",
    auth,
    editMedia,
    validate({ params: IdParams, body: MediaReorder }),
    async (req, res, next) => {
      try {
        const { orderedPublicIds } = MediaReorder.parse(req.body);
        const data = await deps.properties.mediaReorder(
          req.params.id as string,
          orderedPublicIds,
          currentAuth(req),
        );
        res.json({ data });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
