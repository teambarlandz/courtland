// Phase 5 integration: listing visibility, search parsing, pagination, slug
// collisions, lifecycle and delete protection (docs/roadmap Phase 5).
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
import { createAdminPropertyRoutes } from "../../../src/routes/admin/properties.ts";
import { createAdminUnitRoutes } from "../../../src/routes/admin/units.ts";
import { createV1Router } from "../../../src/routes/index.ts";
import { createOwnerRoutes, createPayoutAccountRoutes } from "../../../src/routes/owners.ts";
import { createPublicRoutes } from "../../../src/routes/public.ts";
import {
  createPayoutAccountService,
  memoryPayoutAccountStore,
} from "../../../src/services/owners/paystackAccount.ts";
import {
  createOwnerService,
  memoryOwnerRegistrationStore,
} from "../../../src/services/owners/registration.ts";
import { memoryMediaStore } from "../../../src/services/properties/media.ts";
import { memoryPropertyStore } from "../../../src/services/properties/queries.ts";
import { createPropertyService } from "../../../src/services/properties/service.ts";
import { memoryUnitStore } from "../../../src/services/properties/units.ts";

const OWNER_A = "10000000-0000-4000-8000-0000000000a1";
const OWNER_B = "10000000-0000-4000-8000-0000000000b1";
const ADMIN_ID = "10000000-0000-4000-8000-0000000000ad";
const OWNER_A_ID = "20000000-0000-4000-8000-0000000000a1";
const OWNER_B_ID = "20000000-0000-4000-8000-0000000000b1";
const PROPERTY_PUBLISHED = "30000000-0000-4000-8000-000000000001";
const PROPERTY_DRAFT = "30000000-0000-4000-8000-000000000002";
const PROPERTY_FOREIGN_DRAFT = "30000000-0000-4000-8000-000000000003";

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
  userId: OWNER_A,
  roles: ["landlord"],
  permissions: [
    "property_create",
    "property_update_own",
    "property_submit",
    "property_withdraw",
    "property_read_public",
    "unit_read",
    "unit_create",
    "unit_update_own",
  ],
  via: "bearer",
};
const adminAuth: ReqAuth = {
  userId: ADMIN_ID,
  roles: ["admin"],
  permissions: [
    "property_publish",
    "property_update_any",
    "property_delete",
    "property_read_any",
    "unit_read",
  ],
  via: "bearer",
};

const verifier = async (token: string): Promise<ReqAuth> => {
  if (token === "owner-a") return ownerAuth;
  if (token === "admin") return adminAuth;
  throw new UnauthenticatedError("Invalid session");
};

const owners = createOwnerService(
  memoryOwnerRegistrationStore([
    { id: OWNER_A_ID, userId: OWNER_A, legalName: "Owner A" },
    { id: OWNER_B_ID, userId: OWNER_B, legalName: "Owner B" },
  ]),
);
const propertyStore = memoryPropertyStore({
  records: [
    {
      id: PROPERTY_PUBLISHED,
      ownerId: OWNER_A_ID,
      slug: "published-flat",
      title: "Published flat in Lekki",
      status: "published",
      state: "Lagos",
      city: "Lekki",
      propertyType: "flat",
      bedrooms: 3,
      priceKobo: 90_000_000,
      publishedAt: new Date("2026-01-01T00:00:00Z"),
      createdAt: new Date("2026-01-01T00:00:00Z"),
    },
    {
      id: PROPERTY_DRAFT,
      ownerId: OWNER_A_ID,
      slug: "owner-a-draft",
      title: "Owner A draft",
      status: "draft",
      state: "Abuja",
      propertyType: "duplex",
      bedrooms: 5,
      priceKobo: 200_000_000,
      createdAt: new Date("2026-01-02T00:00:00Z"),
    },
    {
      id: PROPERTY_FOREIGN_DRAFT,
      ownerId: OWNER_B_ID,
      slug: "owner-b-draft",
      title: "Owner B draft",
      status: "draft",
      state: "Lagos",
      propertyType: "flat",
      bedrooms: 1,
      priceKobo: 30_000_000,
      createdAt: new Date("2026-01-03T00:00:00Z"),
    },
  ],
});
const media = memoryMediaStore();
const properties = createPropertyService({ store: propertyStore, media, owners });
const unitStore = memoryUnitStore();
const payouts = createPayoutAccountService(memoryPayoutAccountStore());

const app = createApp({
  logger: silentLogger(),
  v1Routes: createV1Router({
    authRouter: Router(),
    adminUsersRouter: Router(),
    publicPropertiesRouter: createPublicRoutes({ verifier, properties }),
    adminPropertiesRouter: createAdminPropertyRoutes({ verifier, properties }),
    adminUnitsRouter: createAdminUnitRoutes({ verifier, properties, units: unitStore }),
    ownersRouter: createOwnerRoutes({ verifier, owners }),
    adminOwnersRouter: createAdminOwnerRoutes({ verifier, owners }),
    payoutAccountsRouter: createPayoutAccountRoutes({ verifier, owners, payouts }),
  }),
});

const asOwner = { Authorization: "Bearer owner-a" };
const asAdmin = { Authorization: "Bearer admin" };

beforeEach(() => {
  resetRateLimitWindows();
});

describe("property search and visibility", () => {
  it("hides unpublished properties from anonymous callers", async () => {
    const response = await request(app).get("/v1/properties").expect(200);
    expect(response.body.data.map((row: { id: string }) => row.id)).toEqual([PROPERTY_PUBLISHED]);
  });

  it("shows an owner their own draft but not another owner's", async () => {
    const response = await request(app).get("/v1/properties").set(asOwner).expect(200);
    const ids = response.body.data.map((row: { id: string }) => row.id);
    expect(ids).toContain(PROPERTY_PUBLISHED);
    expect(ids).toContain(PROPERTY_DRAFT);
    expect(ids).not.toContain(PROPERTY_FOREIGN_DRAFT);
  });

  it("returns 404 for a draft to anonymous and 200 to its owner", async () => {
    await request(app).get(`/v1/properties/${PROPERTY_DRAFT}`).expect(404);
    const response = await request(app)
      .get(`/v1/properties/${PROPERTY_DRAFT}`)
      .set(asOwner)
      .expect(200);
    expect(response.body.data.id).toBe(PROPERTY_DRAFT);
  });

  it("rejects an unknown sort instead of interpolating it", async () => {
    const response = await request(app)
      .get("/v1/properties?sort=priceKobo;drop%20table")
      .expect(422);
    expect(response.body.code).toBe("validation_failed");
    expect(response.body.errors[0].path).toBe("sort");
  });

  it("filters by state and bedrooms and pages with a stable cursor", async () => {
    await propertyStore.setStatus(PROPERTY_FOREIGN_DRAFT, "published", new Date());
    const filtered = await request(app).get("/v1/properties?state=Lagos&bedrooms=3").expect(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.data[0].id).toBe(PROPERTY_PUBLISHED);

    const first = await request(app).get("/v1/properties?limit=1&sort=-priceKobo").expect(200);
    expect(first.body.data).toHaveLength(1);
    expect(first.body.meta.hasMore).toBe(true);
    const second = await request(app)
      .get(`/v1/properties?limit=1&sort=-priceKobo&cursor=${first.body.meta.nextCursor}`)
      .expect(200);
    expect(second.body.data).toHaveLength(1);
    expect(second.body.data[0].id).not.toBe(first.body.data[0].id);
  });

  it("excludes the filtered dimension from facet counts", async () => {
    const response = await request(app).get("/v1/properties/facets?state=Lagos").expect(200);
    // The state filter is excluded from byState, so every state with a
    // published row is counted; the other dimensions honour the filter.
    expect(response.body.byState.Lagos).toBeGreaterThanOrEqual(1);
    expect(response.body.byType.flat).toBeGreaterThanOrEqual(1);
    expect(response.body.byBedrooms["3"]).toBeGreaterThanOrEqual(1);
  });
});

describe("unit inventory", () => {
  it("creates, edits, lists and removes units on an owned property", async () => {
    const created = await request(app)
      .post(`/v1/properties/${PROPERTY_DRAFT}/units`)
      .set(asOwner)
      .send({ code: "A1", bedrooms: 2, askingRentKobo: 40_000_000 })
      .expect(201);
    const unitId = created.body.data.id as string;

    await request(app)
      .post(`/v1/properties/${PROPERTY_DRAFT}/units`)
      .set(asOwner)
      .send({ code: "A1" })
      .expect(409);

    const listed = await request(app)
      .get(`/v1/properties/${PROPERTY_DRAFT}/units`)
      .set(asOwner)
      .expect(200);
    expect(listed.body.data).toHaveLength(1);

    const patched = await request(app)
      .patch(`/v1/properties/${PROPERTY_DRAFT}/units`)
      .set(asOwner)
      .send({ id: unitId, status: "occupied" })
      .expect(200);
    expect(patched.body.data.status).toBe("occupied");

    await request(app)
      .delete(`/v1/properties/${PROPERTY_DRAFT}/units`)
      .set(asOwner)
      .send({ ids: [unitId] })
      .expect(200);
  });
});

describe("property lifecycle", () => {
  it("submits, publishes and then appears in the public list", async () => {
    const created = await request(app)
      .post("/v1/properties")
      .set(asOwner)
      .send({
        title: "New two-bed in Yaba",
        listingType: "rent",
        propertyType: "flat",
        addressLine1: "12 Herbert Macaulay Way",
        city: "Yaba",
        lga: "Lagos Mainland",
        state: "Lagos",
        bedrooms: 2,
        priceKobo: 45_000_000,
      })
      .expect(201);
    const id = created.body.data.id as string;

    await request(app).post(`/v1/properties/${id}/submit`).set(asOwner).expect(200);
    await request(app).post(`/v1/properties/${id}/publish`).set(asAdmin).expect(200);

    const visible = await request(app).get(`/v1/properties/${id}`).expect(200);
    expect(visible.body.data.status).toBe("published");
  });

  it("appends a suffix when two listings share a title", async () => {
    const body = {
      title: "Same title, different flat",
      listingType: "rent",
      propertyType: "flat",
      addressLine1: "1 Test Road",
      city: "Lekki",
      lga: "Eti-Osa",
      state: "Lagos",
      priceKobo: 10_000_000,
    };
    const first = await request(app).post("/v1/properties").set(asOwner).send(body).expect(201);
    const second = await request(app).post("/v1/properties").set(asOwner).send(body).expect(201);
    expect(first.body.data.slug).not.toBe(second.body.data.slug);
    expect(second.body.data.slug).toMatch(/-2$/);
  });

  it("refuses to delete a property with an active contract", async () => {
    propertyStore.setActiveContract(PROPERTY_PUBLISHED);
    const response = await request(app)
      .delete(`/v1/properties/${PROPERTY_PUBLISHED}`)
      .set(asAdmin)
      .expect(409);
    expect(response.body.code).toBe("conflict");
  });

  it("rejects an illegal transition with a business-rule problem", async () => {
    const response = await request(app)
      .post(`/v1/properties/${PROPERTY_PUBLISHED}/publish`)
      .set(asAdmin)
      .expect(422);
    expect(response.body.code).toBe("business_rule_violation");
  });
});
