// Phase 5 owner integration: registration, own-scope reads, the two-step KYC
// path, and settlement accounts derived from the session owner (docs/08 §10).
import { Writable } from "node:stream";
import { createLogger } from "@courtland/logger";
import { Router } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.ts";
import { UnauthenticatedError } from "../../../src/lib/errors.ts";
import type { ReqAuth } from "../../../src/middleware/auth.ts";
import { resetRateLimitWindows } from "../../../src/middleware/rateLimit.ts";
import { createAdminOwnerRoutes } from "../../../src/routes/admin/owners.ts";
import { createV1Router } from "../../../src/routes/index.ts";
import { createOwnerRoutes, createPayoutAccountRoutes } from "../../../src/routes/owners.ts";
import {
  createPayoutAccountService,
  memoryPayoutAccountStore,
} from "../../../src/services/owners/paystackAccount.ts";
import {
  createOwnerService,
  memoryOwnerRegistrationStore,
} from "../../../src/services/owners/registration.ts";

const OWNER_USER = "10000000-0000-4000-8000-0000000000a1";
const OTHER_USER = "10000000-0000-4000-8000-0000000000b1";
const NEW_USER = "10000000-0000-4000-8000-0000000000c1";
const PENDING_USER = "10000000-0000-4000-8000-0000000000d1";
const ADMIN_USER = "10000000-0000-4000-8000-0000000000ad";
const OWNER_ID = "20000000-0000-4000-8000-0000000000a1";
const OTHER_ID = "20000000-0000-4000-8000-0000000000b1";
const PENDING_ID = "20000000-0000-4000-8000-0000000000d1";

function silentLogger() {
  return createLogger({
    destination: new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    }),
  });
}

const ownerAuth: ReqAuth = {
  userId: OWNER_USER,
  roles: ["landlord"],
  permissions: ["owner_register", "owner_read_own", "owner_update_own"],
  via: "bearer",
};
const otherAuth: ReqAuth = { ...ownerAuth, userId: OTHER_USER };
const newAuth: ReqAuth = { ...ownerAuth, userId: NEW_USER };
const pendingAuth: ReqAuth = { ...ownerAuth, userId: PENDING_USER };
const adminAuth: ReqAuth = {
  userId: ADMIN_USER,
  roles: ["admin"],
  permissions: ["owner_read_any", "owner_kyc_approve"],
  via: "bearer",
};

const verifier = async (token: string): Promise<ReqAuth> => {
  if (token === "owner") return ownerAuth;
  if (token === "other") return otherAuth;
  if (token === "new") return newAuth;
  if (token === "pending") return pendingAuth;
  if (token === "admin") return adminAuth;
  throw new UnauthenticatedError("Invalid session");
};

const owners = createOwnerService(
  memoryOwnerRegistrationStore([
    { id: OWNER_ID, userId: OWNER_USER, legalName: "Owner A" },
    { id: OTHER_ID, userId: OTHER_USER, legalName: "Owner B" },
    { id: PENDING_ID, userId: PENDING_USER, legalName: "Owner C", kycStatus: "pending" },
  ]),
);
const payoutStore = memoryPayoutAccountStore();
const payouts = createPayoutAccountService(payoutStore);

const app = createApp({
  logger: silentLogger(),
  v1Routes: createV1Router({
    authRouter: Router(),
    adminUsersRouter: Router(),
    ownersRouter: createOwnerRoutes({ verifier, owners }),
    adminOwnersRouter: createAdminOwnerRoutes({ verifier, owners }),
    payoutAccountsRouter: createPayoutAccountRoutes({ verifier, owners, payouts }),
  }),
});

const asOwner = { Authorization: "Bearer owner" };
const asOther = { Authorization: "Bearer other" };
const asNew = { Authorization: "Bearer new" };
const asAdmin = { Authorization: "Bearer admin" };

beforeEach(() => {
  resetRateLimitWindows();
  payoutStore.rows.length = 0;
});

describe("owner registration", () => {
  it("registers an individual once and rejects a second profile", async () => {
    const created = await request(app)
      .post("/v1/owners")
      .set(asNew)
      .send({ ownerType: "individual", legalName: "New Owner" })
      .expect(201);
    expect(created.body.data.userId).toBe(NEW_USER);
    expect(created.body.data.kycStatus).toBe("not_started");

    const duplicate = await request(app)
      .post("/v1/owners")
      .set(asNew)
      .send({ ownerType: "individual", legalName: "New Owner" })
      .expect(409);
    expect(duplicate.body.code).toBe("conflict");
  });

  it("requires an RC number for a company", async () => {
    const response = await request(app)
      .post("/v1/owners")
      .set(asNew)
      .send({ ownerType: "company", legalName: "Acme Properties Ltd" })
      .expect(422);
    expect(response.body.errors[0].path).toBe("rcNumber");
  });

  it("serves the caller's own record and hides another owner's", async () => {
    const me = await request(app).get("/v1/owners/me").set(asOwner).expect(200);
    expect(me.body.data.id).toBe(OWNER_ID);
    await request(app).get(`/v1/owners/${OTHER_ID}`).set(asOwner).expect(404);
  });
});

describe("owner KYC", () => {
  it("moves a fresh owner to pending and lets only staff approve", async () => {
    const submitted = await request(app)
      .post(`/v1/owners/${OWNER_ID}/kyc/submit`)
      .set(asOwner)
      .expect(200);
    expect(submitted.body.data.kycStatus).toBe("pending");

    await request(app)
      .post(`/v1/owners/${OWNER_ID}/kyc/approve`)
      .set(asOwner)
      .send({ decision: "verified" })
      .expect(403);

    const approved = await request(app)
      .post(`/v1/owners/${OWNER_ID}/kyc/approve`)
      .set(asAdmin)
      .send({ decision: "verified", notes: "ID and utility bill match" })
      .expect(200);
    expect(approved.body.data.kycStatus).toBe("verified");
  });

  it("requires a reason when rejecting", async () => {
    const missing = await request(app)
      .post(`/v1/owners/${PENDING_ID}/kyc/approve`)
      .set(asAdmin)
      .send({ decision: "rejected" })
      .expect(422);
    expect(missing.body.errors[0].path).toBe("notes");

    const rejected = await request(app)
      .post(`/v1/owners/${PENDING_ID}/kyc/approve`)
      .set(asAdmin)
      .send({ decision: "rejected", notes: "Utility bill is older than three months" })
      .expect(200);
    expect(rejected.body.data.kycStatus).toBe("rejected");
  });
});

describe("payout accounts", () => {
  it("derives the owner from the session and enforces one account each", async () => {
    const created = await request(app)
      .post("/v1/payout-accounts")
      .set(asOwner)
      .send({
        businessName: "Owner A",
        settlementBank: "Zenith Bank",
        accountNumber: "0123456789",
      })
      .expect(201);
    expect(created.body.data.ownerId).toBe(OWNER_ID);

    await request(app)
      .post("/v1/payout-accounts")
      .set(asOwner)
      .send({
        businessName: "Owner A",
        settlementBank: "Zenith Bank",
        accountNumber: "0123456789",
      })
      .expect(409);
  });

  it("lets only the owning owner edit or verify an account", async () => {
    const account = await request(app)
      .post("/v1/payout-accounts")
      .set(asOwner)
      .send({
        businessName: "Owner A",
        settlementBank: "GTBank",
        accountNumber: "9876543210",
      })
      .expect(201);
    const id = account.body.data.id as string;

    await request(app)
      .patch(`/v1/payout-accounts/${id}`)
      .set(asOther)
      .send({ settlementBank: "Access Bank" })
      .expect(404);

    const updated = await request(app)
      .patch(`/v1/payout-accounts/${id}`)
      .set(asOwner)
      .send({ settlementBank: "Access Bank" })
      .expect(200);
    expect(updated.body.data.settlementBank).toBe("Access Bank");

    const verified = await request(app)
      .post(`/v1/payout-accounts/${id}/verify`)
      .set(asOwner)
      .expect(200);
    expect(verified.body.data.isActive).toBe(true);
  });
});
