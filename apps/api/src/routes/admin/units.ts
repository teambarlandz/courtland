// routes/admin/units.ts — unit inventory on a property (docs/08 §10
// Properties). Every handler first checks the caller may edit the property,
// so a unit list is never a side door into another owner's assets.
import { Router } from "express";
import { z } from "zod";
import type { AuthVerifier } from "../../middleware/auth.ts";
import { authenticate, currentAuth, requireAnyPermission } from "../../middleware/auth.ts";
import { validate } from "../../middleware/validate.ts";
import type { PropertyService } from "../../services/properties/service.ts";
import {
  toUnitResponse,
  UnitCreate,
  UnitPatch,
  UnitRemove,
  type UnitStore,
} from "../../services/properties/units.ts";

const IdParams = z.strictObject({ id: z.uuid() });

interface AdminUnitRouteDeps {
  verifier: AuthVerifier;
  properties: PropertyService;
  units: UnitStore;
}

export function createAdminUnitRoutes(deps: AdminUnitRouteDeps) {
  const router = Router();
  const auth = authenticate(deps.verifier);
  const canRead = requireAnyPermission([
    "unit_read",
    "unit_create",
    "unit_update_own",
    "unit_update_any",
  ]);
  const canWrite = requireAnyPermission(["unit_create", "unit_update_own", "unit_update_any"]);

  router.get(
    "/:id/units",
    auth,
    canRead,
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const propertyId = req.params.id as string;
        await deps.properties.assertCanEdit(propertyId, currentAuth(req));
        const rows = await deps.units.list(propertyId);
        res.json({
          data: rows.map(toUnitResponse),
          meta: { nextCursor: null, hasMore: false, count: rows.length },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/:id/units",
    auth,
    canWrite,
    validate({ params: IdParams, body: UnitCreate }),
    async (req, res, next) => {
      try {
        const propertyId = req.params.id as string;
        await deps.properties.assertCanEdit(propertyId, currentAuth(req));
        const unit = await deps.units.create(propertyId, UnitCreate.parse(req.body));
        res.status(201).json({ data: toUnitResponse(unit) });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    "/:id/units",
    auth,
    canWrite,
    validate({ params: IdParams, body: UnitPatch }),
    async (req, res, next) => {
      try {
        const propertyId = req.params.id as string;
        await deps.properties.assertCanEdit(propertyId, currentAuth(req));
        const unit = await deps.units.update(propertyId, UnitPatch.parse(req.body));
        res.json({ data: toUnitResponse(unit) });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    "/:id/units",
    auth,
    canWrite,
    validate({ params: IdParams, body: UnitRemove }),
    async (req, res, next) => {
      try {
        const propertyId = req.params.id as string;
        await deps.properties.assertCanEdit(propertyId, currentAuth(req));
        const { ids } = UnitRemove.parse(req.body);
        const removed = await deps.units.remove(propertyId, ids);
        res.json({ message: `${removed} unit(s) removed` });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
