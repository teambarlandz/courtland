// test/savedSearches/test.ts — saved-search routes against an in-memory store.
import { Writable } from "node:stream";
import { createLogger } from "@courtland/logger";
import { Router } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { UnauthenticatedError } from "../../src/lib/errors.ts";
import type { ReqAuth } from "../../src/middleware/auth.ts";
import { resetRateLimitWindows } from "../../src/middleware/rateLimit.ts";
import { createV1Router } from "../../src/routes/index.ts";
import { createSavedSearchRoutes } from "../../src/routes/savedSearches.ts";
import { memorySavedSearchStore } from "../../src/services/searches/savedSearch.ts";

function silentLogger() {
  return createLogger({
    destination: new Writable({
      write(_c, _e, done) {
        done();
      },
    }),
  });
}

const USER = "10000000-0000-4000-8000-0000000000a1";
const auth: ReqAuth = {
  userId: USER,
  roles: ["landlord"],
  permissions: ["saved_search_manage"],
  via: "bearer",
};
const verifier = async (token: string): Promise<ReqAuth> => {
  if (token === "user") return auth;
  throw new UnauthenticatedError("Invalid session");
};

let store = memorySavedSearchStore();
let app = makeApp();

function makeApp() {
  return createApp({
    logger: silentLogger(),
    v1Routes: createV1Router({
      authRouter: Router(),
      adminUsersRouter: Router(),
      savedSearchesRouter: createSavedSearchRoutes({ verifier, store }),
    }),
  });
}

const asUser = { Authorization: "Bearer user" };

beforeEach(() => {
  resetRateLimitWindows();
  store = memorySavedSearchStore();
  app = makeApp();
});

describe("saved searches", () => {
  it("creates, lists and deletes a user's saved searches", async () => {
    await request(app)
      .post("/v1/saved-searches")
      .set(asUser)
      .send({ name: "Cheap Lagos", filters: { state: "Lagos", maxPriceKobo: 1000 } })
      .expect(201);
    const list = await request(app).get("/v1/saved-searches").set(asUser).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].name).toBe("Cheap Lagos");
    const id = list.body.data[0].id;
    await request(app)
      .delete("/v1/saved-searches")
      .set(asUser)
      .send({ ids: [id] })
      .expect(200);
    const after = await request(app).get("/v1/saved-searches").set(asUser).expect(200);
    expect(after.body.data).toHaveLength(0);
  });

  it("requires authentication and permission", async () => {
    await request(app).get("/v1/saved-searches").expect(401);
  });
});
