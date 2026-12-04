// routes/owners.ts — owner registration, profile and KYC submission (docs/08
// §10 Owners). Staff-only reads and the KYC decision live in admin/owners.ts;
// this router is the owner's own surface. Payout accounts mount separately at
// /v1/payout-accounts because the catalogue treats them as a top-level
// resource.
import { OwnerRegistration, PayoutAccountCreate } from "@courtland/types";
import { Router } from "express";
import { z } from "zod";
import { ForbiddenError, NotFoundError } from "../lib/errors.ts";
import type { AuthVerifier } from "../middleware/auth.ts";
import {
  authenticate,
  currentAuth,
  requireAnyPermission,
  requirePermission,
} from "../middleware/auth.ts";
import { validate } from "../middleware/validate.ts";
import { submitOwnerKyc } from "../services/owners/kyc.ts";
import type { PayoutAccountService } from "../services/owners/paystackAccount.ts";
import type { OwnerService } from "../services/owners/registration.ts";

const IdParams = z.strictObject({ id: z.uuid() });
const OwnerPatchBody = z
  .strictObject({
    legalName: z.string().min(1).max(200).optional(),
    businessName: z.string().max(200).nullable().optional(),
    email: z.email().nullable().optional(),
    phoneE164: z
      .string()
      .regex(/^\+234[0-9]{10}$/)
      .nullable()
      .optional(),
    address: z.string().max(500).nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, { message: "empty PATCH is a no-op" });

const PayoutAccountPatch = z
  .strictObject({
    businessName: z.string().min(1).max(200).optional(),
    settlementBank: z.string().min(1).max(120).optional(),
    accountNumber: z
      .string()
      .regex(/^[0-9]{10}$/)
      .optional(),
    percentageChargeBps: z.number().int().min(0).max(10000).optional(),
    settlementSchedule: z.enum(["auto", "weekly", "monthly", "manual"]).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, { message: "empty PATCH is a no-op" });

interface OwnerRouteDeps {
  verifier: AuthVerifier;
  owners: OwnerService;
}

export function createOwnerRoutes(deps: OwnerRouteDeps) {
  const router = Router();
  const auth = authenticate(deps.verifier);

  async function assertOwnScope(
    userId: string,
    ownerId: string,
    anyPermission: string,
    permissions: readonly string[],
  ): Promise<void> {
    if (permissions.includes(anyPermission)) return;
    const own = await deps.owners.findForUser(userId);
    if (!own || own.id !== ownerId) {
      // 404, not 403: confirming another owner exists is an enumeration leak.
      throw new NotFoundError("Owner not found");
    }
  }

  router.post(
    "/",
    auth,
    requirePermission("owner_register"),
    validate({ body: OwnerRegistration }),
    async (req, res, next) => {
      try {
        const owner = await deps.owners.register(
          currentAuth(req).userId,
          OwnerRegistration.parse(req.body),
        );
        res.status(201).json({ data: owner });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/me", auth, requirePermission("owner_read_own"), async (req, res, next) => {
    try {
      res.json({ data: await deps.owners.getForUser(currentAuth(req).userId) });
    } catch (error) {
      next(error);
    }
  });

  router.get(
    "/:id",
    auth,
    requireAnyPermission(["owner_read_own", "owner_read_any"]),
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const id = req.params.id as string;
        await assertOwnScope(
          currentAuth(req).userId,
          id,
          "owner_read_any",
          currentAuth(req).permissions,
        );
        res.json({ data: await deps.owners.getById(id) });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    "/:id",
    auth,
    requireAnyPermission(["owner_update_own", "owner_update_any"]),
    validate({ params: IdParams, body: OwnerPatchBody }),
    async (req, res, next) => {
      try {
        const id = req.params.id as string;
        await assertOwnScope(
          currentAuth(req).userId,
          id,
          "owner_update_any",
          currentAuth(req).permissions,
        );
        res.json({ data: await deps.owners.update(id, OwnerPatchBody.parse(req.body)) });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/:id/kyc/submit",
    auth,
    requirePermission("owner_update_own"),
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const owner = await deps.owners.getForUser(currentAuth(req).userId);
        if (owner.id !== (req.params.id as string)) {
          throw new ForbiddenError("You can only submit your own KYC");
        }
        res.json({ data: await submitOwnerKyc(owner, deps.owners) });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

interface PayoutRouteDeps {
  verifier: AuthVerifier;
  owners: OwnerService;
  payouts: PayoutAccountService;
}

export function createPayoutAccountRoutes(deps: PayoutRouteDeps) {
  const router = Router();
  const auth = authenticate(deps.verifier);

  async function assertAccountOwner(accountId: string, userId: string): Promise<void> {
    const account = await deps.payouts.get(accountId);
    const owner = await deps.owners.getForUser(userId);
    if (account.ownerId !== owner.id) {
      throw new NotFoundError("Payout account not found");
    }
  }

  router.post(
    "/",
    auth,
    requirePermission("owner_update_own"),
    validate({ body: PayoutAccountCreate }),
    async (req, res, next) => {
      try {
        const owner = await deps.owners.getForUser(currentAuth(req).userId);
        const account = await deps.payouts.create(owner.id, PayoutAccountCreate.parse(req.body));
        res.status(201).json({ data: account });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    "/:id",
    auth,
    requirePermission("owner_update_own"),
    validate({ params: IdParams, body: PayoutAccountPatch }),
    async (req, res, next) => {
      try {
        const id = req.params.id as string;
        await assertAccountOwner(id, currentAuth(req).userId);
        res.json({ data: await deps.payouts.update(id, PayoutAccountPatch.parse(req.body)) });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    "/:id",
    auth,
    requirePermission("owner_update_own"),
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const id = req.params.id as string;
        await assertAccountOwner(id, currentAuth(req).userId);
        await deps.payouts.remove(id);
        res.json({ message: "Payout account removed" });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/:id/verify",
    auth,
    requirePermission("owner_update_own"),
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const id = req.params.id as string;
        await assertAccountOwner(id, currentAuth(req).userId);
        res.json({ data: await deps.payouts.verify(id) });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
