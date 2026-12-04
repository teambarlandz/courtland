// routes/public.ts — anonymous listing search, facets, detail and media.
// Visibility is enforced in the service on every read: the same endpoint
// serves anonymous callers and an authenticated owner, who also sees their
// own drafts (docs/08 §10 Properties, docs/roadmap Phase 5).
import { Router } from "express";
import { z } from "zod";
import type { AuthVerifier } from "../middleware/auth.ts";
import { authenticate, optionalAuthenticate } from "../middleware/auth.ts";
import { validate } from "../middleware/validate.ts";
import type { PropertyService } from "../services/properties/service.ts";
import type { ListPropertiesInput } from "../services/search/queryParser.ts";
import { ListPropertiesQuery } from "../services/search/queryParser.ts";

const IdParams = z.strictObject({ id: z.uuid() });

interface PublicRouteDeps {
  verifier: AuthVerifier;
  properties: PropertyService;
}

export function createPublicRoutes(deps: PublicRouteDeps) {
  const router = Router();
  const maybeAuth = optionalAuthenticate(deps.verifier);

  router.get("/", maybeAuth, validate({ query: ListPropertiesQuery }), async (req, res, next) => {
    try {
      res.json(await deps.properties.list(req.query as unknown as ListPropertiesInput, req.auth));
    } catch (error) {
      next(error);
    }
  });

  router.get(
    "/facets",
    maybeAuth,
    validate({ query: ListPropertiesQuery }),
    async (req, res, next) => {
      try {
        res.json(
          await deps.properties.facets(req.query as unknown as ListPropertiesInput, req.auth),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/:id", maybeAuth, validate({ params: IdParams }), async (req, res, next) => {
    try {
      const property = await deps.properties.get(req.params.id as string, req.auth);
      res.json({ data: property });
    } catch (error) {
      next(error);
    }
  });

  // Gallery reads are owner-or-staff, not anonymous (docs/08 §10): the public
  // listing only carries the cover asset id.
  router.get(
    "/:id/media",
    authenticate(deps.verifier),
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const data = await deps.properties.mediaList(req.params.id as string, req.auth);
        res.json({ data, meta: { nextCursor: null, hasMore: false, count: data.length } });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
