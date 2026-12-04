// routes/contracts.ts — the contract API surface in docs/08 § Contracts.
// Reads are scoped in the service (own party/owner or contract_read_any);
// middleware only checks that the caller has one of the contract permissions.
import { ContractPartyCreate, LeaseCreate, LifecycleAction } from "@courtland/types";
import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import { z } from "zod";
import type { AuthVerifier } from "../middleware/auth.ts";
import {
  authenticate,
  currentAuth,
  requireAnyPermission,
  requirePermission,
} from "../middleware/auth.ts";
import { validate } from "../middleware/validate.ts";
import type { ContractAction, ContractService } from "../services/contracts/service.ts";
import type { ContractPatch } from "../services/contracts/store.ts";

const IdParams = z.strictObject({ id: z.uuid() });

const ContractPatchBody = z
  .strictObject({
    notes: z.string().max(2000).nullable().optional(),
    serviceChargeKobo: z.number().int().min(0).nullable().optional(),
    lateFeePolicy: z.enum(["none", "flat", "percent"]).nullable().optional(),
    lateFeeValue: z.number().int().min(0).nullable().optional(),
    graceDays: z.number().int().min(0).max(90).nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, { message: "empty PATCH is a no-op" });

interface ContractRouteDeps {
  verifier: AuthVerifier;
  contracts: ContractService;
}

export function createContractRoutes(deps: ContractRouteDeps) {
  const router = Router();
  const auth = authenticate(deps.verifier);
  const canRead = requireAnyPermission(["contract_read_own", "contract_read_any"]);

  router.get("/", auth, canRead, async (req, res, next) => {
    try {
      const data = await deps.contracts.list(currentAuth(req));
      res.json({ data, meta: { nextCursor: null, hasMore: false, count: data.length } });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/",
    auth,
    requirePermission("contract_create"),
    validate({ body: LeaseCreate }),
    async (req, res, next) => {
      try {
        const data = await deps.contracts.create(currentAuth(req), LeaseCreate.parse(req.body));
        res.status(201).json({ data });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/:id", auth, canRead, validate({ params: IdParams }), async (req, res, next) => {
    try {
      const data = await deps.contracts.get(req.params.id as string, currentAuth(req));
      res.json({ data });
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    "/:id",
    auth,
    requirePermission("contract_update"),
    validate({ params: IdParams, body: ContractPatchBody }),
    async (req, res, next) => {
      try {
        const data = await deps.contracts.patch(
          req.params.id as string,
          currentAuth(req),
          ContractPatchBody.parse(req.body) as ContractPatch,
        );
        res.json({ data });
      } catch (error) {
        next(error);
      }
    },
  );

  const transition = (action: ContractAction, permission: string) => {
    const handlers = [
      auth,
      requirePermission(permission),
      validate({ params: IdParams, body: LifecycleAction }),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const data = await deps.contracts.transition(
            req.params.id as string,
            action,
            currentAuth(req),
            LifecycleAction.parse(req.body).reason,
            { ip: req.ip, userAgent: req.headers["user-agent"] },
          );
          res.status(201).json({ data });
        } catch (error) {
          next(error);
        }
      },
    ] as const;
    return handlers;
  };

  router.post("/:id/activate", ...transition("activate", "contract_update"));
  router.post("/:id/suspend", ...transition("suspend", "contract_suspend"));
  router.post("/:id/terminate", ...transition("terminate", "contract_terminate"));
  router.post("/:id/renew", ...transition("renew", "contract_renew"));

  router.get(
    "/:id/parties",
    auth,
    canRead,
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const data = await deps.contracts.parties(req.params.id as string, currentAuth(req));
        res.json({ data, meta: { nextCursor: null, hasMore: false, count: data.length } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/:id/parties",
    auth,
    requirePermission("contract_create"),
    validate({ params: IdParams, body: ContractPartyCreate }),
    async (req, res, next) => {
      try {
        const data = await deps.contracts.addParty(
          req.params.id as string,
          currentAuth(req),
          ContractPartyCreate.parse(req.body),
        );
        res.status(201).json({ data });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/:id/schedule",
    auth,
    canRead,
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const data = await deps.contracts.schedule(req.params.id as string, currentAuth(req));
        res.json({ data, meta: { nextCursor: null, hasMore: false, count: data.length } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/:id/events",
    auth,
    canRead,
    validate({ params: IdParams }),
    async (req, res, next) => {
      try {
        const data = await deps.contracts.events(req.params.id as string, currentAuth(req));
        res.json({ data, meta: { nextCursor: null, hasMore: false, count: data.length } });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
