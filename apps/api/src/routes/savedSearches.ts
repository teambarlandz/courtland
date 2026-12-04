// routes/savedSearches.ts — GET/POST/DELETE /v1/saved-searches
// (docs/08 § listing, permission saved_search_manage).
import { Router } from "express";
import { z } from "zod";
import type { AuthVerifier } from "../middleware/auth.ts";
import { authenticate, currentAuth, requirePermission } from "../middleware/auth.ts";
import { validate } from "../middleware/validate.ts";
import type { SavedSearchStore } from "../services/searches/savedSearch.ts";

const CreateBody = z.strictObject({
  name: z.string().min(1).max(200),
  filters: z.record(z.string(), z.unknown()).default({}),
  alertsOn: z.boolean().default(false),
});

const DeleteBody = z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) });

interface SavedSearchRouteDeps {
  verifier: AuthVerifier;
  store: SavedSearchStore;
}

export function createSavedSearchRoutes(deps: SavedSearchRouteDeps) {
  const router = Router();
  const auth = authenticate(deps.verifier);
  const canManage = requirePermission("saved_search_manage");

  router.get("/", auth, canManage, async (req, res, next) => {
    try {
      const data = await deps.store.list(currentAuth(req).userId);
      res.json({ data, meta: { nextCursor: null, hasMore: false, count: data.length } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", auth, canManage, validate({ body: CreateBody }), async (req, res, next) => {
    try {
      const body = CreateBody.parse(req.body);
      const data = await deps.store.create(currentAuth(req).userId, body);
      res.status(201).json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/", auth, canManage, validate({ body: DeleteBody }), async (req, res, next) => {
    try {
      const { ids } = DeleteBody.parse(req.body);
      const removed = await deps.store.remove(currentAuth(req).userId, ids);
      res.json({ message: `${removed} saved search(es) removed` });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
