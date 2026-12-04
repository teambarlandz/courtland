// routes/admin/owners.ts — the staff owner queue and KYC decision (docs/08
// §10 Owners). Listing reads the whole directory; the queue narrows by KYC
// status. Only `owner_kyc_approve` can move a pending application.
import { KycStatus } from "@courtland/types";
import { Router } from "express";
import { z } from "zod";
import type { AuthVerifier } from "../../middleware/auth.ts";
import { authenticate, currentAuth, requirePermission } from "../../middleware/auth.ts";
import { validate } from "../../middleware/validate.ts";
import { decideOwnerKyc, type KycDecision } from "../../services/owners/kyc.ts";
import type { OwnerService } from "../../services/owners/registration.ts";

const IdParams = z.strictObject({ id: z.uuid() });
const ListQuery = z.strictObject({ kycStatus: KycStatus.optional() });
const KycDecisionBody = z.strictObject({
  decision: z.enum(["verified", "rejected"]),
  notes: z.string().max(2000).optional(),
});

interface AdminOwnerRouteDeps {
  verifier: AuthVerifier;
  owners: OwnerService;
}

export function createAdminOwnerRoutes(deps: AdminOwnerRouteDeps) {
  const router = Router();
  const auth = authenticate(deps.verifier);

  router.get(
    "/",
    auth,
    requirePermission("owner_read_any"),
    validate({ query: ListQuery }),
    async (req, res, next) => {
      try {
        const { kycStatus } = ListQuery.parse(req.query);
        const rows = await deps.owners.list();
        const data = kycStatus ? rows.filter((owner) => owner.kycStatus === kycStatus) : rows;
        res.json({ data, meta: { nextCursor: null, hasMore: false, count: data.length } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/:id/kyc/approve",
    auth,
    requirePermission("owner_kyc_approve"),
    validate({ params: IdParams, body: KycDecisionBody }),
    async (req, res, next) => {
      try {
        const body = KycDecisionBody.parse(req.body);
        const owner = await deps.owners.getById(req.params.id as string);
        const updated = await decideOwnerKyc(
          owner,
          body.decision as KycDecision,
          currentAuth(req).userId,
          body.notes,
          deps.owners,
        );
        res.json({ data: updated });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
