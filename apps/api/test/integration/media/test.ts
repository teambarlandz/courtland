// Phase 5 media integration: upload tickets are refused before signing when
// the declared file breaks the limits, public_ids are scoped to the property
// folder, and exactly one cover survives a cover change (docs/roadmap Phase 5).
import { Writable } from "node:stream";
import { createLogger } from "@courtland/logger";
import { Router } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.ts";
import { UnauthenticatedError } from "../../../src/lib/errors.ts";
import type { ReqAuth } from "../../../src/middleware/auth.ts";
import { resetRateLimitWindows } from "../../../src/middleware/rateLimit.ts";
import { createAdminPropertyRoutes } from "../../../src/routes/admin/properties.ts";
import { createV1Router } from "../../../src/routes/index.ts";
import { createPublicRoutes } from "../../../src/routes/public.ts";
import { createUploadRoutes } from "../../../src/routes/uploads.ts";
import {
  createOwnerService,
  memoryOwnerRegistrationStore,
} from "../../../src/services/owners/registration.ts";
import { memoryMediaStore } from "../../../src/services/properties/media.ts";
import { memoryPropertyStore } from "../../../src/services/properties/queries.ts";
import { createPropertyService } from "../../../src/services/properties/service.ts";

const OWNER_USER = "10000000-0000-4000-8000-0000000000a1";
const OTHER_USER = "10000000-0000-4000-8000-0000000000b1";
const OWNER_ID = "20000000-0000-4000-8000-0000000000a1";
const OTHER_OWNER_ID = "20000000-0000-4000-8000-0000000000b1";
const PROPERTY_ID = "30000000-0000-4000-8000-000000000001";
const OTHER_PROPERTY_ID = "30000000-0000-4000-8000-000000000002";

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
  permissions: ["property_create", "property_update_own", "property_submit", "property_withdraw"],
  via: "bearer",
};
const otherAuth: ReqAuth = { ...ownerAuth, userId: OTHER_USER };

const verifier = async (token: string): Promise<ReqAuth> => {
  if (token === "owner") return ownerAuth;
  if (token === "other") return otherAuth;
  throw new UnauthenticatedError("Invalid session");
};

const owners = createOwnerService(
  memoryOwnerRegistrationStore([
    { id: OWNER_ID, userId: OWNER_USER, legalName: "Owner" },
    { id: OTHER_OWNER_ID, userId: OTHER_USER, legalName: "Other" },
  ]),
);
const propertyStore = memoryPropertyStore({
  records: [
    { id: PROPERTY_ID, ownerId: OWNER_ID, slug: "owner-draft", status: "draft" },
    { id: OTHER_PROPERTY_ID, ownerId: OTHER_OWNER_ID, slug: "other-draft", status: "draft" },
  ],
});
const media = memoryMediaStore();
const properties = createPropertyService({ store: propertyStore, media, owners });

const app = createApp({
  logger: silentLogger(),
  v1Routes: createV1Router({
    authRouter: Router(),
    adminUsersRouter: Router(),
    publicPropertiesRouter: createPublicRoutes({ verifier, properties }),
    adminPropertiesRouter: createAdminPropertyRoutes({ verifier, properties }),
    uploadsRouter: createUploadRoutes({
      verifier,
      properties,
      imagekit: {
        urlEndpoint: "https://api.imagekit.io/v1",
        privateKey: "secret",
        publicKey: "pub_key",
      },
      now: () => new Date("2026-02-01T00:00:00Z"),
    }),
  }),
});

const asOwner = { Authorization: "Bearer owner" };
const asOther = { Authorization: "Bearer other" };
const folder = `courtland/properties/${PROPERTY_ID}/2026/02`;

beforeEach(() => {
  resetRateLimitWindows();
  media.rows.length = 0;
});

describe("upload tickets", () => {
  it("refuses an oversized image before issuing a signature", async () => {
    const response = await request(app)
      .post("/v1/uploads/signature")
      .set(asOwner)
      .send({
        propertyId: PROPERTY_ID,
        kind: "image",
        contentType: "image/jpeg",
        bytes: 9 * 1024 * 1024,
        width: 2000,
        height: 1500,
      })
      .expect(413);
    expect(response.body.code).toBe("payload_too_large");
  });

  it("signs a valid ImageKit ticket for the property folder", async () => {
    const response = await request(app)
      .post("/v1/uploads/signature")
      .set(asOwner)
      .send({
        propertyId: PROPERTY_ID,
        kind: "image",
        contentType: "image/jpeg",
        bytes: 384_112,
        width: 1600,
        height: 1200,
      })
      .expect(200);
    expect(response.body.folder).toBe(folder);
    expect(response.body.token).toBeDefined();
    expect(response.body.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(response.body.expire).toBe(1_769_904_000 + 2_400);
    expect(response.body.resourceType).toBe("image");
    expect(response.body.maxBytes).toBeGreaterThan(0);
  });

  it("does not sign a ticket for another owner's property", async () => {
    await request(app)
      .post("/v1/uploads/signature")
      .set(asOther)
      .send({
        propertyId: PROPERTY_ID,
        kind: "image",
        contentType: "image/jpeg",
        bytes: 1000,
        width: 100,
        height: 100,
      })
      .expect(404);
  });
});

describe("property media", () => {
  it("rejects a public_id outside the property's upload folder", async () => {
    const response = await request(app)
      .post(`/v1/properties/${PROPERTY_ID}/media`)
      .set(asOwner)
      .send({ publicId: `courtland/properties/${OTHER_PROPERTY_ID}/2026/01/x`, altText: "A photo" })
      .expect(422);
    expect(response.body.code).toBe("validation_failed");
  });

  it("makes the first asset the cover and keeps exactly one cover", async () => {
    const first = await request(app)
      .post(`/v1/properties/${PROPERTY_ID}/media`)
      .set(asOwner)
      .send({ publicId: `${folder}/first`, altText: "Front elevation" })
      .expect(201);
    expect(first.body.data.isCover).toBe(true);

    const second = await request(app)
      .post(`/v1/properties/${PROPERTY_ID}/media`)
      .set(asOwner)
      .send({ publicId: `${folder}/second`, altText: "Living room", isCover: true })
      .expect(201);
    expect(second.body.data.isCover).toBe(true);

    const listed = await request(app)
      .get(`/v1/properties/${PROPERTY_ID}/media`)
      .set(asOwner)
      .expect(200);
    expect(listed.body.data.filter((row: { isCover: boolean }) => row.isCover)).toHaveLength(1);
    expect(listed.body.data.find((row: { isCover: boolean }) => row.isCover).publicId).toBe(
      `${folder}/second`,
    );
  });

  it("rejects a partial reorder and accepts the full set", async () => {
    for (const name of ["a", "b", "c"]) {
      await request(app)
        .post(`/v1/properties/${PROPERTY_ID}/media`)
        .set(asOwner)
        .send({ publicId: `${folder}/${name}`, altText: `Photo ${name}` })
        .expect(201);
    }
    const listed = await request(app)
      .get(`/v1/properties/${PROPERTY_ID}/media`)
      .set(asOwner)
      .expect(200);
    const publicIds = listed.body.data.map((row: { publicId: string }) => row.publicId);

    await request(app)
      .post(`/v1/properties/${PROPERTY_ID}/media/reorder`)
      .set(asOwner)
      .send({ orderedPublicIds: publicIds.slice(0, 2) })
      .expect(422);

    const reordered = await request(app)
      .post(`/v1/properties/${PROPERTY_ID}/media/reorder`)
      .set(asOwner)
      .send({ orderedPublicIds: [...publicIds].reverse() })
      .expect(200);
    expect(reordered.body.data.map((row: { publicId: string }) => row.publicId)).toEqual(
      [...publicIds].reverse(),
    );
  });
});
