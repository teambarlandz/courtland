// src/server.ts — listen, graceful shutdown, Sentry preload (docs/roadmap § Phase 3).
import { createClient as createDbClient } from "@courtland/db";
import { createLogger } from "@courtland/logger";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { initInstrumentation } from "./instrumentation.ts";
import { imagekitSettings } from "./integrations/imagekit/client.ts";
import { createServiceClient } from "./integrations/supabase/admin.ts";
import { supabaseSessionVerifier } from "./middleware/auth.ts";
import { createAdminOwnerRoutes } from "./routes/admin/owners.ts";
import { createAdminPropertyRoutes } from "./routes/admin/properties.ts";
import { createAdminUnitRoutes } from "./routes/admin/units.ts";
import { wireAdminUsersRoutes } from "./routes/admin/users.ts";
import { wireAuthRoutes } from "./routes/auth.ts";
import { createContractRoutes } from "./routes/contracts.ts";
import { createV1Router } from "./routes/index.ts";
import { createOwnerRoutes, createPayoutAccountRoutes } from "./routes/owners.ts";
import { createPublicRoutes } from "./routes/public.ts";
import { createSavedSearchRoutes } from "./routes/savedSearches.ts";
import { createUploadRoutes } from "./routes/uploads.ts";
import { createContractService } from "./services/contracts/service.ts";
import { postgresContractStore } from "./services/contracts/store.ts";
import {
  createPayoutAccountService,
  postgresPayoutAccountStore,
} from "./services/owners/paystackAccount.ts";
import { createOwnerService, postgresOwnerStore } from "./services/owners/registration.ts";
import { postgresMediaStore } from "./services/properties/media.ts";
import { postgresPropertyStore } from "./services/properties/queries.ts";
import { createPropertyService } from "./services/properties/service.ts";
import { postgresUnitStore } from "./services/properties/units.ts";
import { postgresSavedSearchStore } from "./services/searches/savedSearch.ts";

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL, env: env.NODE_ENV, version: env.GIT_SHA });
initInstrumentation({ logger, sentryDsn: env.SENTRY_DSN });

const admin = createServiceClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const db = createDbClient(env.DATABASE_URL);
const owners = createOwnerService(postgresOwnerStore(db));
const properties = createPropertyService({
  store: postgresPropertyStore(db),
  media: postgresMediaStore(db),
  owners,
});
const payouts = createPayoutAccountService(postgresPayoutAccountStore(db));
const unitStore = postgresUnitStore(db);
const contracts = createContractService({ store: postgresContractStore(db) });
const imagekit = imagekitSettings(env);
const corsOrigins = env.CORS_ORIGINS.split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);
const verifier = supabaseSessionVerifier(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, admin);

const app = createApp({
  logger,
  corsOrigins,
  v1Routes: createV1Router({
    authRouter: wireAuthRoutes({
      supabaseUrl: env.SUPABASE_URL,
      supabaseAnonKey: env.SUPABASE_ANON_KEY,
      supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      allowedOrigins: corsOrigins,
      cookieDomain: new URL(env.APP_URL).hostname,
      logger,
    }),
    adminUsersRouter: wireAdminUsersRoutes(admin, verifier),
    publicPropertiesRouter: createPublicRoutes({ verifier, properties }),
    adminPropertiesRouter: createAdminPropertyRoutes({ verifier, properties }),
    adminUnitsRouter: createAdminUnitRoutes({ verifier, properties, units: unitStore }),
    ownersRouter: createOwnerRoutes({ verifier, owners }),
    adminOwnersRouter: createAdminOwnerRoutes({ verifier, owners }),
    payoutAccountsRouter: createPayoutAccountRoutes({ verifier, owners, payouts }),
    uploadsRouter: createUploadRoutes({ verifier, properties, imagekit }),
    contractsRouter: createContractRoutes({ verifier, contracts }),
    savedSearchesRouter: createSavedSearchRoutes({ verifier, store: postgresSavedSearchStore(db) }),
  }),
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "api listening");
});

function shutdown(signal: string): void {
  logger.info({ signal }, "shutting down");
  server.close((error?: Error) => {
    if (error) {
      logger.error({ err: error }, "error during shutdown");
      process.exitCode = 1;
      return;
    }
    process.exitCode = 0;
  });
  setTimeout(() => {
    logger.error("shutdown timed out; forcing exit");
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
