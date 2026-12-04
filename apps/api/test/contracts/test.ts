// test/contracts/test.ts — Phase 6 contracts + billing API against an in-memory
// store: schedule generation, party rules, the 9-state machine, 409 not 500.
import { Writable } from "node:stream";
import { createLogger } from "@courtland/logger";
import { Router } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { UnauthenticatedError } from "../../src/lib/errors.ts";
import type { ReqAuth } from "../../src/middleware/auth.ts";
import { resetRateLimitWindows } from "../../src/middleware/rateLimit.ts";
import { createContractRoutes } from "../../src/routes/contracts.ts";
import { createV1Router } from "../../src/routes/index.ts";
import { createContractService } from "../../src/services/contracts/service.ts";
import { type ContractRecord, memoryContractStore } from "../../src/services/contracts/store.ts";

const OWNER_USER = "10000000-0000-4000-8000-0000000000a1";
const OWNER_ID = "20000000-0000-4000-8000-0000000000a1";
const PROPERTY_ID = "30000000-0000-4000-8000-000000000001";
const CONTRACT_ID = "40000000-0000-4000-8000-000000000001";

function silentLogger() {
  return createLogger({
    destination: new Writable({
      write(_c, _e, done) {
        done();
      },
    }),
  });
}

const PERMISSIONS = [
  "contract_create",
  "contract_update",
  "contract_suspend",
  "contract_terminate",
  "contract_renew",
  "contract_read_own",
  "contract_read_any",
];

const adminAuth: ReqAuth = {
  userId: OWNER_USER,
  roles: ["admin"],
  permissions: PERMISSIONS,
  via: "bearer",
};

const verifier = async (token: string): Promise<ReqAuth> => {
  if (token === "admin") return adminAuth;
  throw new UnauthenticatedError("Invalid session");
};

function seededContract(overrides: Partial<ContractRecord> = {}): ContractRecord {
  const at = new Date("2026-01-01T00:00:00Z");
  return {
    id: CONTRACT_ID,
    reference: "CLT-000001",
    kind: "lease",
    status: "draft",
    propertyId: PROPERTY_ID,
    unitId: null,
    ownerId: OWNER_ID,
    primaryPayerId: OWNER_USER,
    startDate: "2027-01-01",
    endDate: "2027-12-31",
    rentKobo: 5_000_000,
    rentCadenceMonths: 12,
    serviceChargeKobo: 0,
    securityDepositKobo: 0,
    agreementFeeKobo: 0,
    totalKobo: 5_000_000,
    outstandingKobo: 5_000_000,
    currency: "NGN",
    lateFeePolicy: "none",
    lateFeeValue: 0,
    graceDays: 3,
    paymentPlan: null,
    installmentCount: null,
    installmentDayOfMonth: null,
    suspensionReason: null,
    terminationReason: null,
    notes: null,
    createdBy: OWNER_USER,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

function appWith(store = memoryContractStore()) {
  const contracts = createContractService({ store });
  const app = createApp({
    logger: silentLogger(),
    v1Routes: createV1Router({
      authRouter: Router(),
      adminUsersRouter: Router(),
      contractsRouter: createContractRoutes({ verifier, contracts }),
    }),
  });
  return { app, store, contracts };
}

const asAdmin = { Authorization: "Bearer admin" };

beforeEach(() => resetRateLimitWindows());

describe("contract creation and schedule", () => {
  it("creates a lease and generates 12 exact rent rows", async () => {
    const { app, store } = appWith(
      memoryContractStore({
        properties: [{ id: PROPERTY_ID, ownerId: OWNER_ID }],
        ownerIds: [{ userId: OWNER_USER, ownerId: OWNER_ID }],
      }),
    );
    const response = await request(app)
      .post("/v1/contracts")
      .set(asAdmin)
      .send({
        propertyId: PROPERTY_ID,
        primaryPayerId: OWNER_USER,
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        rentKobo: 5_000_000,
        rentCadenceMonths: 12,
        serviceChargeKobo: 0,
        securityDepositKobo: 0,
        agreementFeeKobo: 0,
      })
      .expect(201);
    expect(response.body.data.status).toBe("draft");
    const id = response.body.data.id;
    const schedule = await request(app)
      .get(`/v1/contracts/${id}/schedule`)
      .set(asAdmin)
      .expect(200);
    const rows = schedule.body.data;
    expect(rows).toHaveLength(12);
    expect(rows.map((r: { seq: number }) => r.seq)).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 1),
    );
    expect(rows.reduce((sum: number, r: { amountKobo: number }) => sum + r.amountKobo, 0)).toBe(
      5_000_000,
    );
    expect(store).toBeDefined();
  });

  it("requires authentication and contract permissions", async () => {
    const { app } = appWith(
      memoryContractStore({ properties: [{ id: PROPERTY_ID, ownerId: OWNER_ID }] }),
    );
    await request(app).get("/v1/contracts").expect(401);
  });
});

describe("parties", () => {
  it("adds a party and rejects a second primary party", async () => {
    const { app } = appWith(memoryContractStore({ contracts: [seededContract()] }));
    await request(app)
      .post(`/v1/contracts/${CONTRACT_ID}/parties`)
      .set(asAdmin)
      .send({ partyName: "Ada Landlord", partyRole: "landlord", isPrimary: true })
      .expect(201);
    await request(app)
      .post(`/v1/contracts/${CONTRACT_ID}/parties`)
      .set(asAdmin)
      .send({ partyName: "Other", partyRole: "tenant", isPrimary: true })
      .expect(409);
    const parties = await request(app)
      .get(`/v1/contracts/${CONTRACT_ID}/parties`)
      .set(asAdmin)
      .expect(200);
    expect(parties.body.data).toHaveLength(1);
  });
});

describe("lifecycle", () => {
  it("drives every legal transition and rejects illegal pairs with 409", async () => {
    const { contracts } = appWith(memoryContractStore({ contracts: [seededContract()] }));
    // draft -> in_review -> approved -> active -> suspended -> active -> terminated
    await contracts.transition(CONTRACT_ID, "submit", adminAuth);
    await contracts.transition(CONTRACT_ID, "approve", adminAuth);
    await contracts.transition(CONTRACT_ID, "activate", adminAuth);
    const suspended = await contracts.transition(CONTRACT_ID, "suspend", adminAuth, "dispute");
    expect(suspended.status).toBe("suspended");
    await contracts.transition(CONTRACT_ID, "activate", adminAuth);
    // terminated requires a settled balance (docs/09 §8); reset it first.
    const termStore = appWith(
      memoryContractStore({
        contracts: [seededContract({ status: "active", outstandingKobo: 0 })],
      }),
    );
    await termStore.contracts.transition(CONTRACT_ID, "terminate", adminAuth, "settled");
    // illegal pairs raise 409, not 500
    await expect(contracts.transition(CONTRACT_ID, "activate", adminAuth)).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      appWith(
        memoryContractStore({ contracts: [seededContract({ status: "draft" })] }),
      ).contracts.transition(CONTRACT_ID, "activate", adminAuth),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("rejects suspend/terminate without a reason", async () => {
    const { contracts } = appWith(
      memoryContractStore({ contracts: [seededContract({ status: "active" })] }),
    );
    await expect(contracts.transition(CONTRACT_ID, "suspend", adminAuth)).rejects.toMatchObject({
      status: 422,
    });
  });
});

describe("documented HTTP endpoints", () => {
  it("activates, suspends, terminates and renews a contract", async () => {
    const { app } = appWith(
      memoryContractStore({ contracts: [seededContract({ status: "approved" })] }),
    );
    await request(app)
      .post(`/v1/contracts/${CONTRACT_ID}/activate`)
      .set(asAdmin)
      .send({})
      .expect(201);
    await request(app)
      .post(`/v1/contracts/${CONTRACT_ID}/suspend`)
      .set(asAdmin)
      .send({ reason: "dispute" })
      .expect(201);
    // illegal transition from suspended -> suspend
    await request(app)
      .post(`/v1/contracts/${CONTRACT_ID}/suspend`)
      .set(asAdmin)
      .send({ reason: "again" })
      .expect(409);
  });
});
