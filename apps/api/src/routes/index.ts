// routes/index.ts — /v1 assembly. Takes the mounted sub-routers so app.ts
// stays free of domain imports; server.ts wires the real services, tests pass
// fakes. New domains mount here as their phases land.
import { Router } from "express";

interface V1Deps {
  authRouter: Router;
  adminUsersRouter: Router;
  // Optional so a test can mount only the domain it exercises.
  publicPropertiesRouter?: Router;
  adminPropertiesRouter?: Router;
  adminUnitsRouter?: Router;
  ownersRouter?: Router;
  adminOwnersRouter?: Router;
  payoutAccountsRouter?: Router;
  uploadsRouter?: Router;
  contractsRouter?: Router;
  savedSearchesRouter?: Router;
}

export function createV1Router(deps: V1Deps): Router {
  const v1 = Router();
  v1.use("/auth", deps.authRouter);
  v1.use("/admin/users", deps.adminUsersRouter);
  // Both property routers share the mount; their method+path pairs do not
  // overlap, and the public GETs keep their anonymous/optional-auth chains.
  if (deps.publicPropertiesRouter) v1.use("/properties", deps.publicPropertiesRouter);
  if (deps.adminPropertiesRouter) v1.use("/properties", deps.adminPropertiesRouter);
  if (deps.adminUnitsRouter) v1.use("/properties", deps.adminUnitsRouter);
  // Staff directory reads mount before the owner's own `/me` and `/:id`.
  if (deps.adminOwnersRouter) v1.use("/owners", deps.adminOwnersRouter);
  if (deps.ownersRouter) v1.use("/owners", deps.ownersRouter);
  if (deps.payoutAccountsRouter) v1.use("/payout-accounts", deps.payoutAccountsRouter);
  if (deps.uploadsRouter) v1.use("/uploads", deps.uploadsRouter);
  // Contracts own their full method+path set, including the nested reads.
  if (deps.contractsRouter) v1.use("/contracts", deps.contractsRouter);
  if (deps.savedSearchesRouter) v1.use("/saved-searches", deps.savedSearchesRouter);
  return v1;
}
