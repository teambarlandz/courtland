# Changelog

> **What this file is.** The roadmap (`docs/roadmap.md`) is the *plan*: what each phase should
> contain. This file is the *record*: what was actually built, where reality forced a deviation
> from the plan, why, and the evidence that it works. A developer reading the docs should be
> able to see everywhere the roadmap said "A" but the repository does "C", and why.
>
> **Rule: append-only.** After each phase, add a new dated section at the end. Never edit an
> existing section — if a later phase changes an earlier decision, say so in the new section.
> (`TODO.md` is the opposite: a gitignored scratch tracker for the *current* milestone. This
> file is committed and permanent.)

---

## Phase 0 — Foundation — 2026-10-08 (commit `18809bd`)

**Roadmap said:** monorepo scaffolding, config package, tooling gates, CI; deliberate mistakes
(broken link, unused file) wired to fail; exit criteria around install/typecheck/lint/test/build,
knip with `packages/config` as the only workspace, and the two dead-code gates.

**Did:** exactly that — 31 files, 1926 insertions. Verified again on 2026-10-09 (before starting
Phase 2): every file listed in `docs/roadmap.md` § Phase 0 exists; `pnpm -r
typecheck/lint/test/build` green; `pnpm knip` exit 0; `check:links`,
`check:freshness`, `env-sync` (51 names in docs ↔ 51 in `env-names.ts`) green; the six
future-phase scripts exit cleanly with "not present yet"; `deploy.yml` gates on CI success.
Re-demonstrated both deliberate mistakes (broken link fails `check-links`, unused file in
`packages/config` fails `knip`) and removed the probes. No deviations.

---

## Phase 1 — Data foundation — 2026-10-09 (commits `db04c3b`, `0aa279f`)

**Roadmap said:** 24 migrations, seed, 9 pgTAP files, `packages/db`, `apps/api/bin/migrate.ts`,
`apps/api/test/setup/pg.ts`, RLS from doc 07, Drizzle schema verified against
`information_schema`, six exit criteria, two dead-code gates.

**Did:** all of it, plus the fixes below. `supabase test db`: **10 files, 283 tests, PASS**
(`identity_rls` 34, `asset_rls` 41, `contract_rls` 23, `money_rls` 36, `ops_rls` 31,
`documents_rls` 22, `platform_rls` 27, `invariants` 37, `functions` 31, `_setup` 1; every
`plan(N)` matches its assertion count).

### Deviations from the plan, with reasons

| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|
| 1 | Default Supabase ports (54321/54322/…) | `config.toml` uses 55xxx (db **55432**) | Windows Hyper-V excluded ranges (50000–50059, 53959–54558) make the defaults unbindable. Local-only; `docs/01` and `docs/22` updated, CI maps `55432:5432` to match. |
| 2 | `properties_update_staff` WITH CHECK `true` (docs 07) | `private.has_permission('property_update_any')` | `true` combined with the owner's USING policy to let owners publish their own drafts (Postgres checks USING of one policy with WITH CHECK of another). Same hardening for `profiles_update_staff`. |
| 3 | `allocate_pro_rata` as written in docs 05 §12.3 | Rewritten (floor + largest-remainder, explicit ordinality); docs synced | Doc version called nonexistent `array_sum`/`sum(weights)` and had an ambiguous `i`. The old body could not run at all. |
| 4 | `compute_allocations` union branches as written | Leading literals cast to `::allocation_basis`/`::beneficiary_type`; docs synced | Uncast text literals made the installment/deposit/agreement/penalty/else branches throw at runtime (found by calling them, not by reading). |
| 5 | `touch_updated_at` on 22 tables incl. `ledger_allocations` etc. | List trimmed to tables that have `updated_at` | `property_media`, `contract_parties`, `ledger_allocations`, `ticket_updates` have no such column; any UPDATE raised `42703`. Doc's own table definitions confirm. |
| 6 | Test expectations as first written | Several corrected (see evidence) | `published_at` at insert; no `payer` in `party_role`; ticket titles ≥ 4 chars; `user_roles` needs `on conflict do nothing`; `results_eq` flat arrays only work single-column; `misc` is not a `payment_kind` (`refund` used); installment/outright/penalty numbers corrected to actuals. |
| 7 | Drizzle schema mirrors migrations | It does — with documented modelling rules | No `.references()` in schema files (keeps the 7 modules cycle-free; structure lives in `relations.ts`); FKs to `auth.users` are plain `uuid` (GoTrue owns that table); `citext` via custom type; `bigint({mode:"number"})`; `numeric` default (string) mode. |
| 8 | `role_permissions` 99 rows from `matrix.ts` (Phase 2 file) | 100 committed rows; `matrix.ts` does not exist yet | Pre-existing from the migration session; `check-permission-parity` skips cleanly until Phase 2. 56 distinct permissions verified: all 29 policy slugs present, all 51 `has_permission()` calls literal. |
| 9 | 3 views in the roadmap table | DB has 4 (`owner_balances` extra) + `refund_allocations` table | Pre-existing; recorded, not removed (removing shipped schema is riskier than documenting it). |

### Exit-criteria evidence

- `supabase db reset` from empty: succeeds (one transient storage-healthcheck failure and one 15-min hang at "Initialising schema" seen; recovered via stop/start).
- Double reset → identical schema hash (SHA256 `C730F2F9…`; only pg_dump `\restrict` session tokens differ).
- Parity test `packages/db/test/schema-parity/test.ts` passes (35 tables both directions: names, nullability, types, numeric precision/scale, enum labels in order).
- `pnpm -r typecheck/lint/test/build`, `check:links`, `check:freshness`, `pnpm knip` (exit 0): green.
- `pnpm knip` note: red while `packages/db`/`apps/api` had no consumers; resolved with `knip.json` entries (bin, test/setup, drizzle) — no rules weakened, no fake consumers.

---

## Phase 1 follow-up — CI `test-db` job — 2026-10-09 (commit `228bc43`)

**Symptom:** GitHub Actions `verify` failed with `connect ECONNREFUSED 127.0.0.1:55432` — the
schema-parity test ran with no database.

**What was proposed elsewhere:** add a bare `postgres:latest` service. **Rejected after testing:**
bare Postgres has no `auth.users` (our FKs fail), no extensions schema, no `auth.uid()`, and no
migrations — the test would fail differently, not pass.

**Did (following the existing design in `docs/23 §2`):** new `test-db` job with the
`supabase/postgres` image (ships the `auth` schema), `migrate:local`, `test:pg`; `verify` drops
`pnpm -r test`. Proved end-to-end against the pinned image before committing. Forced three
further fixes, each verified, none weakening verification:

| # | Problem found by running | Fix |
|---|---|---|
| 1 | Base image lacks `auth.jwt()` (has `auth.users`, `auth.uid()`); creating it needs a superuser the migrate role doesn't have | `current_user_roles()` reads `request.jwt.claims` inline (behavior-identical; pgTAP re-run 283/283 green) |
| 2 | `extensions` schema assumed from CLI setup | Migration creates it `if not exists` (no-op on a full stack) |
| 3 | Parity test flagged `public.migration_history` | Excluded with a documented reason (runner bookkeeping, not app schema) |

**Deviations:** `docs/23` snippet was stale (`supabase/postgres:15.1.1` does not exist; 54322 is the
generic default) — implemented with pinned `public.ecr.aws/supabase/postgres:15.19.0.004` and
`55432:5432`, doc updated. `migrate:local` requires a FRESH database by design (fails loudly
otherwise). pgTAP-in-CI deferred (needs the `pgtap` extension on the service DB). Result: CI
green on both jobs (confirmed by the developer).

---

## Phase 2 — Contracts and types — 2026-10-09

**Roadmap said:** `packages/types` (Zod) + `packages/utils` (pure functions) + `apps/api`
`openapi.ts`/`env.ts` + committed `docs/openapi/courtland.json`; table-driven tests, lifecycle
test, fast-check properties (1000 runs); five exit criteria, two dead-code gates.

**Did:** all of it. Tests: types 13 files × 78, utils 8 files × 45 (incl. the 1000-run
`splitAnnualRent`/`allocateProRata` properties), api 2 files × 7. OpenAPI: 112 endpoints
transcribed from the §10 catalogue (count verified against the spec: 9+22+14+18+9+6+8+18+8),
build throws on any entry missing request/response. `pnpm -r typecheck/lint/test/build`,
`check:links`, `check:freshness`, `pnpm knip`, `check:permissions`, `check:drift` green.

### Deviations from the plan, with reasons

| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|
| 1 | Seed prose: 99 grants; `matrix.ts` holds "99 grants" | `matrix.ts` holds the committed **100** (56/22/12/10); docs/07 prose undercounts by one (`admin`+`payment_create_own`) | Matrix must reconcile with the seed migration, not the prose — the parity script compares against seed rows. |
| 2 | `check-permission-parity` scans files "touching" the table | Scans only files that INSERT into it | The old filter matched `functions.sql`/`identity.sql` enum literals and comments (`phone_only`, `courtland_roles`, …) and failed on a valid tree. Intent (seeded rows) unchanged. |
| 3 | OpenAPI "via zod-openapi" (docs/08 §12) | Built with `z.toJSONSchema` (zod v4 builtin), hand-rolled paths/parameters | No extra dependency; OpenAPI 3.1 is JSON Schema 2020-12, which is what the builtin emits. Deterministic output for the drift gate. |
| 4 | Reference prefixes in docs/04 §6, docs/02 (`LSE-`, `SAL-`, `PMT-`, …) | `formatReference` uses the SQL truth (`OWN-`/`PRT-`/`CLT-`/`ALC-`/`PAY-`/`MNT-`/`DSP-`/`DOC-`, payouts `PO-YYYY-MM-####` app-generated) | The doc lists are stale vs the `set_reference` trigger + seed sequences (found during research). |
| 5 | Tests at `packages/utils/src/*/test.ts` (+ one types example path) | Types tests at `src/<area>/test.ts`, utils at `src/<module>/test.ts`, api at `test/<area>/test.ts` | Consistent per-area layout in all three packages; `vitest.config.ts` include patterns added per package (no config file was listed — needed to run them). |
| 6 | `KoboAmount` for all money | Intent/ledger amounts require `> 0` | DB `CHECK (amount_kobo > 0)`; zero-able fields keep `KoboAmount` (min 0). Caught by a failing test, fixed in the schema. |
| 7 | `AppRole` in permissions/roles | Re-exported from common/enums | Duplicate definition collided on `export *`; single canonical definition. |
| 8 | `check-generated-drift` + `gen:openapi` | Implemented exactly as the (previously vacuous) script expects | Script now activates and passes; first run proved the committed JSON is byte-identical to a fresh generation. |

### Phase 2 follow-up — 2026-10-09 (commits `ba31564`, `fedb91a`)

Two small pushes after the phase commit, no plan changes:

- `ba31564`: `check:freshness` failed on the new `packages/types/tsconfig.json` /
  `vitest.config.ts` — the `packages/types/**` rule requires docs/02 to name them. Fixed by
  documenting the package roots in docs/02 §5.2 (honest fix, not a gate tweak).
- `fedb91a`: CI `verify` failed on biome import order in `apps/api/test/env/test.ts`
  (`import type` sorts first). Root cause was process, not tooling: the import was added after
  the last local lint run. Fixed with `biome check --write`; rule going forward is a full gate
  pass after the final edit, immediately before staging.

---

## Phase 3 — API kernel — 2026-10-09

**Roadmap said:** Express app, middleware (requestId/auth/requirePermission/validate/
idempotency/rateLimit/error), errors lib, routes (index/health), server, tsdown config,
logger package, supertest suites per problem code; five exit criteria, two dead-code gates.

**Did:** all of it. Tests: logger 2, api 23 (every catalogue problem code triggered through
harness routes mounted at `/t/*`). `GET /health` verified without auth/rate-limit/DB.
`pnpm -r typecheck/lint/test/build`, `check:links`, `check:freshness`, `pnpm knip`,
`check:permissions`, `check:drift` green.

### Deviations from the plan, with reasons

| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|
| 1 | Express (version unpinned) | `express ^4.21.2` | v5 path-syntax changes buy nothing here; the stable middleware ecosystem matches every example. Recorded so a v5 migration is a conscious decision. |
| 2 | `instrumentation.ts`: "Sentry and OpenTelemetry init", server "Sentry preload" | Sentry SDK installed, `initInstrumentation({logger, dsn})` called explicitly by server; no OTel SDK | Explicit call beats import magic (testable without DSN); OTel without a collector is pure overhead — deferred to Phase 15 with the dashboards that consume it. |
| 3 | `idempotency.ts`: "Reserve, replay" | Middleware factory takes an injected store; in-memory store shipped; DB-backed store deferred | A DB store would be untested dead code in Phase 3 (no DB in api tests) and trips knip's unused-export rule. Lands with its first caller (Phase 4+). Same reason `v1Router`, option interfaces and helper functions stay unexported until used. |
| 4 | Test-only routes | `createApp({ testRoutes })` mounted at `/t/*` | Keeps one assembly (no duplicated stack in tests) while keeping test routes visibly namespaced out of `/v1`. |
| 5 | `allocateProRata` property tests | Rewrote the implementation, not the test | fast-check found a genuine bug: the global-floor port of the SQL emits wrong splits for non-uniform weights (`(10,[2,3])` → `[2,8]`) and negatives when zero weights make it overshoot. Per-share floors fix it provably (leftover always `< len`). Tests now pin `[4,6]` and `[0,0,5]` plus 4 green 1000-run seeds. |
| 6 | SQL `allocate_pro_rata` | Untouched (still global-floor) | pgTAP pins its current outputs; changing it here is out of scope. WARNING for Phase 12: it is wrong for non-uniform weights — unify with the utils implementation when payment code calls it. |
| 7 | `tsdown/config.ts` | Present, with a knip.json entry | Knip does not auto-detect tsdown configs; the entry is honest config hygiene, not a weakening. |
| 8 | Catalog versions | `supertest ^7.0.0`, `helmet ^8.0.0`, `cors ^2.8.5`, `pino ^9.9.0`, `@sentry/node ^9.0.0`, `tsdown ^0.15.0`, `@supabase/supabase-js ^2.58.0` (+ `@types/*`) | First use in Phase 3, per the catalog rule. `supabase-js` is lazy-imported inside the default auth verifier so tests never touch GoTrue. |

---

## Phase 4 — Auth — 2026-10-09

**Roadmap said:** OTP/session/roles/MFA auth routes, Supabase integrations, auth + admin-user
services, fixtures, integration tests; four exit criteria, two dead-code gates.

**Did:** all except two deliberate deferrals (below). Tests: api 4 files × 38 (16 middleware +
15 auth + 7 openapi/env). OTP 202-shape parity, rate-limit 429, cookie attributes (HttpOnly
session, readable CSRF), onboarding advance, link-owner 404-not-403, CSRF 403 paths, admin
list/invite/roles/suspend, per-role fixtures incl. redirect matrix, RLS identity file re-run
green. `check-flag-usage`/`check-permission-parity` pass untouched.

### Deviations from the plan, with reasons

| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|
| 1 | MFA gate on `settings_manage` + test | Deferred (no code) | No `settings_manage` routes exist yet; an MFA middleware with no caller fails knip. Lands with its first guarded route. `profiles` has no MFA columns either — enforcement will read GoTrue factors, not a flag. |
| 2 | `apps/web proxy.ts` exit criterion | Deferred to Phase 7 | No web app exists; creating one for a single middleware file violates file-list scoping. API cookie/session mechanics fully tested here instead. |
| 3 | `withRls(tx, jwt, fn)` in the wiring | Phase 4 reads/writes through supabase-js (user token → RLS, admin client → service ops) | Same RLS guarantee, but unit-testable with fakes: api tests run in CI with no database, and no fake could honor a real `withRls`. Drizzle paths adopt `withRls` from Phase 5. |
| 4 | CSRF middleware file | `requireCsrf()` lives in `middleware/auth.ts` | One concern (request identity) in one place; no new file for 30 lines. Covered via harness test routes. |
| 5 | DB-backed idempotency store | Interface + memory store only | A drizzle store would be untested dead code (no DB in api tests) failing knip. Lands with its first caller. |
| 6 | Session cookie contents | Single HttpOnly cookie carrying `{access_token, refresh_token}` JSON | Browser clients must refresh without ever seeing a token in JavaScript; the readable `courtland-csrf` cookie carries only the double-submit token. |
| 7 | `v1Router`, option interfaces, helper functions exported | Unexported until used | Knip `exports: error` on non-entry files; Phase 4 re-exports nothing speculatively (same discipline as Phase 3). |
| 8 | `tsdown/config.ts` | Knip entry added | Knip does not auto-detect tsdown configs; honest config hygiene from the Phase 3 pass. |

### Phase 4 follow-up — API audit fixes — 2026-10-09

A line-by-line audit of the Phase 4 routes (prompted by review) found routes returning
stubbed data or skipping documented side effects. All fixed before any client exists:

| # | Gap | Fix |
|---|---|---|
| 1 | Signout cleared cookies but never revoked server-side (docs: revokes the family) | `GoTrueAdmin.signOut` (global scope) via the admin client; route revokes best-effort, still clears cookies on failure; CSRF now required on signout for cookie callers |
| 2 | `change-phone` verified the OTP and returned, persisting nothing | Persists to GoTrue (`updatePhone`) and `profiles.phone_e164`; both must succeed |
| 3 | `me`/`verify` returned null names/avatars and empty roles | `ProfileStore.getProfile` serves stored data; verify resolves the full identity through the verifier so roles/permissions are populated |
| 4 | `PATCH /me` dropped `avatarPublicId` | Persists both name and avatar; response re-reads the store |
| 5 | No rate limit on OTP verify (the brute-force surface) | Dedicated limiter (10/min/number+IP); request/resend keep theirs |
| 6 | Untested routes: signout, resend cooldown, PATCH me, change-phone, invite, csrf endpoint | 7 new tests (44 api tests total); signout asserts the revocation call, change-phone asserts both stores |
| 7 | No `migrate` npm script | Added (`node bin/migrate.ts`) — deploy commands run scripts, not paths |

---

## Phase 5 — Properties and media — 2026-12-03

**Roadmap said:** a property can be listed, found, and illustrated; owners can register and submit.
Phase 5 files: `apps/api/src/routes/{public,owners,uploads}.ts`, admin CRUD, the
`services/properties/*` + `services/search` services, `packages/media`, `packages/api-client`,
`apps/api/test/integration/{properties,media}`. Exit criteria: create → submit → review → publish,
correct search/filter counts, slug collision suffixing, refusing to delete a property with an
active contract, upload-size refusal before signature, cover uniqueness, unpublished visibility.

**Did:** all of it, plus the admin unit inventory (new `services/properties/units.ts` +
`routes/admin/units.ts`) that Phase 5 lists but the plan left open-ended.

- Property lifecycle: create → submit → publish, with `transitionFor` refusing illegal moves with a
  `422 business_rule_violation` naming the allowed transitions; withdraw lives on the owner surface.
- Search: allow-listed sort (`createdAt`, `-createdAt`, `priceKobo`, `-priceKobo`, `bedrooms`,
  `-bedrooms`) behind a closed map; unknown sort → `422 validation_failed`; opaque cursor encode/decode
  per sort field; facets exclude the filtered dimension.
- Media: upload tickets via `POST /v1/uploads/signature` (refusal before signature: `413
  payload_too_large`, unsupported type/dimension `422`), folder-scoped `publicId` checks, cover
  uniqueness (first asset is the cover; a new cover clears the old one), full-set reorder enforced.
- Owners: registration (individual/company), KYC decision body (`verified`/`rejected` + mandatory
  notes on reject), payout accounts on the top-level `/v1/payout-accounts` mount with one-account-per-
  owner enforcement.
- Client: `packages/api-client` grew `properties`, `owners`, `uploads`, `meta` resources, envelopes
  (`Page`, `DataEnvelope`), error mapping, query keys.
- Tests added: `apps/api/test/integration/properties` (11), `media` (6, incl. upload tickets), `owners`
  (7) — all DB-free via injected memory stores. API suite: **69 tests, all green**. OpenAPI regenerated
  (115 endpoints), `check:drift`, `check:links`, `check:freshness`, `check:env`, `check:permissions`,
  `check:media`, `check:flags`, `check:templates`, `check:components`, `check:jobs` green. `pnpm -r
  typecheck/lint/build`, `pnpm format:check`, `pnpm knip` green.

### Deviations from the plan, with reasons

| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|
| 1 | docs/14 §2: `GET /v1/properties/{id}/media/upload-ticket` | Implemented `POST /v1/uploads/signature` (docs/08 gained an `Uploads` row) | docs/08 is the authoritative catalogue; docs/14 §2 was amended rather than adding a second alias endpoint. |
| 2 | Roadmap test: unknown sort rejected with `400` | Rejected with `422 validation_failed` | docs/08 §4.5 fixes validation failures at 422; a second code for query validation would fork the catalogue. |
| 3 | docs/08 error catalogue pointed at `packages/types/src/api/errors.ts` | Now `packages/types/src/common/problem.ts`; added `payload_too_large` (413) with the upload-limit refusal before signature | The old path did not exist; the new row is the only honest location. |
| 4 | docs/08 media row: `GET POST PATCH DELETE /v1/properties/{id}/media` | PATCH/DELETE under `/media/:mediaId`; reorder sibling under `/media/reorder` | Implemented shape matches the per-asset rows; docs/08 table amended. |
| 5 | Roadmap file list: `services/properties/{service,queries,search,publish,media}.ts` | Split into `services/properties/{service,queries,publish,media}.ts` + `services/search/queryParser.ts` | Module-list scoping (knip/dead-code discipline): search belongs to `services/search`, not `properties`. |
| 6 | `integrations/cloudinary/documents.ts` in the Phase 5 file list | Deleted after knip flagged it unused | First caller (document upload) arrives with a later phase; deleted now rather than holding dead code, mirroring the Phase 3 idempotency-store deferral. |
| 7 | `POST /v1/payout-accounts` as a nested owner route | Top-level `/v1/payout-accounts` (docs/08 Payouts section) | docs/08 lists payouts as a top-level resource mount; owner sub-routes flattened accordingly, client resource updated. |

### Exit criteria evidence

- Create → submit → publish returns the documented envelopes (`{ data: { id, status } }`) and the
  published property appears in `GET /v1/properties` with facets/cursor pagination.
- Slug collision appends `-2`, `-3`… rather than failing.
- Deleting a property with an active contract is refused (409 `conflict`).
- Oversized upload (declared via `bytes`) is refused with 413 before a Cloudinary signature exists.

### Not done (deferred, with reasons)

- `GET/PUT /v1/properties/{id}/land`, `POST /v1/properties/{id}/viewings`, saved-search endpoints
  listed in docs/08: not in Phase 5's file list or exit criteria; kept aspirational in the OpenAPI only
  after the drift/design pass. Any client need lands them through the same injectable-store pattern.

---


## Phase 5 follow-up — ImageKit provider port — 2026-12-04

**Roadmap said:** Cloudinary for media and documents, with direct browser upload (ADR 0012, 2026-02-15).

**Did:** ported the media stack from Cloudinary to ImageKit after the free-tier review.

- Upload tickets via POST /v1/uploads/signature now use the ImageKit flow: HMAC-SHA1 of token + expire,
  keyed with the private API key, lowercase hex; UUID token; 40-minute expiry (inside the one-hour window);
  folder scoped per property and month.
- Delivery URLs move to the ImageKit CDN root (https://ik.imagekit.net/<publicKey>/<publicId>/<transform>);
  video posters use the so_<second> delivery flag; the named transformation set is unchanged.
- Refusals unchanged and verified by the media integration tests: oversized upload refused with 413 before a
  ticket exists, unsupported type/dimension 422, cover uniqueness, full-set reorder, folder-scoped public ids.

- Env: CLOUDINARY_* and NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME replaced by IMAGEKIT_URL_ENDPOINT,
  IMAGEKIT_PRIVATE_KEY, IMAGEKIT_PUBLIC_KEY across apps/api/src/env.ts, packages/config/env-names.ts,
  .env.example, docs 22.
- Webhook provider enum value renamed cloudinary -> imagekit in migrations and packages.
- Docs: new ADR 0021 supersedes ADR 0012; docs 01, 02, 03, 05, 08, 11, 12, 14, 19, 21, 22, 24, 25, 16 updated;
  OpenAPI regenerated (115 endpoints); Phase 5 section left intact per the append-only rule.

### Deviations from the plan, with reasons

| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|

(none this session; the port was executed as an accepted ADR rather than a new decision)

### Exit criteria evidence

- pnpm --filter @courtland/api exec vitest run test/openapi test/env test/integration/media -> 14/14 green
  (env schema, OpenAPI registry determinism, media integration incl. ticket signing).
- pnpm --filter @courtland/api gen:openapi -> docs/openapi/courtland.json regenerated (115 endpoints).

### Not done (deferred, with reasons)

- Live ImageKit account, named transformations, provider webhook receiver and orphan-cleanup provider hookup:
  operational steps against a real ImageKit account, not code. Pending Postgres-backed test suites
  (packages/db pgTAP, scratch-DB integration tests).

## Phase 5 follow-up — Delivery URL base typo — 2026-12-04

**Roadmap said:** Delivery URLs move to the ImageKit CDN root (https://ik.imagekit.net/<publicKey>/<publicId>/<transform>).

**Did:** fixed a one-character-class typo from the ImageKit port: `IMAGEKIT_DELIVERY_BASE` in
`packages/media/src/imagekit.ts` shipped as `https://ik.imagekit.io` instead of the documented
`https://ik.imagekit.net`. The final full `pnpm test` run caught it (media transforms: expected
`ik.imagekit.net` URLs, received `ik.imagekit.io`); corrected the constant; every delivery consumer
now agrees with tests, docs and OpenAPI examples.

### Deviations from the plan, with reasons

| # | Roadmap/docs said | Repository did | Why |
|---|---|---|---|
| 1 | Delivery URLs at `https://ik.imagekit.net/<publicKey>/<publicId>/<transform>` | Constant read `https://ik.imagekit.io` | Transcription typo in the port commit; caught by the Phase 5 test suite on the final full run and corrected. No API-shape change; docs were already right. |

### Exit criteria evidence

- Full `pnpm test` green after the fix (media transforms 8/8, api-client 6/6, api 69/69, types 13/13,
  db 283/283, utils, logger).
- typecheck, lint, build, format, knip, check:drift, check:env, check:media all green.

### Not done (deferred, with reasons)

- none this session.

## Phase 6 — Contracts and billing — 2026-12-04

**Roadmap said:** a schedule that can be generated, a balance computed, a 9-state machine enforced in
both API and database; contract CRUD + parties + schedule + lifecycle endpoints; billing engine,
late fees, balances, escalation (10% cap under the Rent Control Act 2023), renewals.

**Did:** implemented the Phase 6 API surface on the schema already shipped in Phases 1–3.

### Contracts
- `apps/api/src/services/contracts/service.ts` + `store.ts`: create lease / sale, patch terms, parties
  (at most one primary; no user on both sides; parties only while draft/in_review), schedule read,
  append-only events, lifecycle.
- Endpoints exactly as `docs/08-api-design.md` § Contracts and `docs/openapi/courtland.json`:
  `GET/POST /v1/contracts`, `GET/PATCH /v1/contracts/{id}`,
  `POST /v1/contracts/{id}/activate|suspend|terminate|renew`, `GET/POST /v1/contracts/{id}/parties`,
  `GET /v1/contracts/{id}/schedule`, `GET /v1/contracts/{id}/events`. Permissions `contract_*`.
- Reads scoped to own (primary payer / owner / party) or `contract_read_any`. Writes re-check the
  permission; **no extra HTTP routes added**.
- **submit / approve** are implemented at the service layer (the DB and types require
  `draft->in_review->approved->active`, docs/09 §2.1) but are **not** exposed as HTTP endpoints,
  because docs/08 does not list them — nothing invented outside the API contract.
- Suspend requires a reason; terminate requires a reason and (matching
  `contracts_terminated_owes_nothing`) a settled balance. Activate requires `approved`.
- `POST /renew` creates a successor `draft` copying terms + parties, appends events, marks the
  predecessor `renewed`. Escalation itself is capped by `services/billing/escalation.ts`; **no
  `/renewal-preview` HTTP route** (not in docs/08) — the preview math ships as
  `services/billing/renewals.ts`.

### Billing (`apps/api/src/services/billing/`, all pure and unit-tested)
- `engine.ts`: `generateLeaseSchedule`, `generateSaleSchedule`. 12-month annual rent of ₦5,000,000
  -> 12 rows summing exactly 50,000,000 kobo, contiguous seq; February leap/non-leap; deposit +
  service_charge + agreement_fee; sale outright / deposit+balance / instalments. `label` maps to
  `contract_schedule.notes` (no label column; docs/09 §4.1 name drift noted).
- `lateFees.ts`: flat kobo / percent basis-points late fee after `grace_days`; `deriveScheduleStatus`.
- `balances.ts`: invoice totals `billed/paid/outstanding/overdue` over schedule rows; waived skipped.
- `escalation.ts`: 10% hard cap (`business_rule_violation` naming the Act); floor kobo.
- `renewals.ts`: renewal preview (capped rent, pro-rata credit, net first payment) + quote tolerance.

### Database
- New migration `20260101002500_contract_transition_trigger.sql`: `private.assert_contract_transition()`
  + `contracts_assert_transition` trigger enforcing the same 9-state machine at the DB
  (raises `check_violation` `assert_contract_transition`); API returns 409, not 500.
- `supabase/seed.sql` contract seed now walks `draft -> in_review -> approved -> active` legally.

### Deviations from the plan, with reasons
| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|
| 1 | `routes/{contracts,admin/contracts,tenant,buyer}.ts`, `contracts/{lease,sale,parties,schedule,lifecycle}.ts` | one permission-scoped `routes/contracts.ts`; `contracts/service.ts` + `store.ts` | docs/08 exposes a single `/v1/contracts` surface; splitting routers would duplicate paths, and knip forbids unused modules. Service-level `submit`/`approve`/`createSale` cover what the listed modules would. |
| 2 | `docs/09` §4.1 `contract_schedule.label` | `label` stored in `contract_schedule.notes` | schema (05 §7.3) has no `label` column; not worth a migration. |
| 3 | `docs/09` §4.1 `scheduled/due/written_off` statuses | `schedule_status` enum has `pending/partial/paid/waived/overdue`; `deriveScheduleStatus` maps to it | DB enum is authoritative; `overdue` derives at read time. |
| 4 | renewal marks predecessor `renewed` on successor activation (§7) | predecessor marked `renewed` at `POST /renew` | no successor-activation link endpoint exists in docs/08; §2 says `renewed` is terminal on the old row. |

### Exit-criteria evidence
- New tests: `apps/api/test/billing/test.ts` (9), `apps/api/test/contracts/test.ts` (6).
- Full `pnpm test`, `typecheck`, `lint`, `build`, `format`, `knip`, `check:*`, OpenAPI drift green.
- `supabase db reset` + pgTAP `contract_rls.test.sql` + schema-parity green with the new trigger.
## Phase 6/5 backfill — audit fixes — 2026-12-04

Prompted by re-checking "nothing in Phase 5/6 was ignored" before Phase 7.

### Added
- **GET/POST/DELETE /v1/saved-searches** (Phase 5 + docs/08 + OpenAPI, saved_search_manage), which was in
  the API contract and savedSearches table but had no route. pps/api/src/routes/savedSearches.ts +
  services/searches/savedSearch.ts (Drizzle + memory). No change to docs/openapi (already listed).
- **contract_events actor IP + user agent** (docs/09 §2): 	ransition(..., context); lifecycle routes pass
  eq.ip + User-Agent into metadata. No schema change (metadata jsonb). Append-only already enforced.
- **pgTAP contract_balances** (supabase/tests/contract_balances.test.sql, +4 tests → 287 total): the
  contract_balances view matches a hand-computed balance for 7 schedule rows incl. a partial payment and a
  penalty late-fee row; schedule_outstanding_kobo=225, 	otal_paid_kobo, outstanding_kobo,
  oldest_overdue_date.
- New tests: pps/api/test/savedSearches/test.ts (+2).

### Still honestly deferred (not Phase 5/6, not backfilled)
- Termination settlement + refund computation (docs/09 §8) — belongs with payments (Phase 10); terminate
  requires a settled balance.
- /v1/admin/filter-views (docs/08 + OpenAPI + types; no route) — roadmap places it in **Phase 9**.
- Payment-ledger-driven 	otal_paid_kobo scenarios — covered in Phase 10 payment tests, not Phase 6.
- Roadmap says unknown sort -> 400; impl returns 422 alidation_failed (docs/08 authoritative). Pre-existing.
- services/properties/search.ts (roadmap) vs services/search/queryParser.ts. Pre-existing naming.
## Phase 7 (in progress) — Public web scaffold + storefront slice — 2026-12-04

**Roadmap said:** Next 16 public storefront on pps/web, shadcn @courtland/ui, Tailwind v4, listings +
search + detail + marketing, SEO, Playwright. (Phase 7 is a UI phase; Phase 5/6 remain green.)

**Did (slice):** pps/web (Next 16.5, React 19, Turbopack, typedRoutes), @courtland/web, Tailwind v4 +
@tailwindcss/postcss, packages/ui/tokens.css @theme, @courtland/api-client server reads
(createCourtlandClient, anonymous storefront), marketing pages (bout/how-it-works/faq/contact),
(listings)/listings, (listings)/listings/[listingType], (listings)/properties/[slug],

ot-found/error/loading, obots.ts, sitemap.ts, lib/{api,format}.ts, @courtland/ui cn.
**not** full Phase 7 (see below).

### Deviations / honestly not done
| # | Roadmap/docs said | Repository does | Why |
|---|---|---|---|
| 1 | pps/web/postcss/config.mjs | pps/web/postcss.config.mjs | Next reads postcss.config.mjs; postcss/config.mjs isn't loaded and knip-flagged. |
| 2 | 
extConfig.cacheComponents: true + partialPrefetching, no dynamic | cacheComponents: false + dynamic="force-dynamic" on listings | Next 16 rejects dynamic="force-dynamic" with cacheComponents, and listing reads can't be statically prerendered with the API down. Money reads never cached; re-enabling is a follow-up. |
| 3 | properties/[slug], GET /v1/properties/{id} | slug route renders but resolves via properties.list(q=slug), **not** a real by-slug read | API has no GET /v1/properties/by-slug; properties.get(id) takes id. Flagged, not faked. |
| 4 | 16 shadcn primitives + brand + 7 property + 9 portal @courtland/ui | only @courtland/ui cn() + 	okens.css so far | knip forbids unused; portal -> Phase 8; primitives/property pages next. |
| 5 | credentials: 'include', X-CSRF-Token, proxy.ts auth, middleware | anonymous server reads; no proxy.ts, no cookie forwarding | session-cookie portals are Phase 8; api-client has no credentials option (not invented). |
| 6 | Playwright e2e/ | no e2e yet | scaffold slice. |
| 7 | pps/web/src/app/(marketing)/page.tsx Home replaced | original minimal Home retained | real homepage content next. |

### Verification
- 
ext build (apps/web) green (9 routes); repo pnpm test/	ypecheck/lint/ormat/knip green.
## Phase 7 — closure review — 2026-12-04 (closed as a verified slice, NOT 100% docs/15)

User asked to verify + kiss Phase 7 goodbye. Honest closure: **green scaffold + storefront slice + realigned @courtland/ui, with explicit documented remainder; NOT docs/15-complete.**

### Verified in this review (real checks)
- 
ext build, full pnpm test, 	ypecheck, lint, ormat, knip, check:*, OpenAPI drift, schema-parity, pgTAP green.
- @courtland/ui structure: src/styles/tokens.css, src/components/, @courtland/ui re-exports.
- **Numeric WCAG AA on actual tokens** (own check): rand-600 5.29>=4.5, rand-700 8.06, 	ext-primary 17.85, 	ext-secondary 7.58, 	ext-muted 4.76, success 5.29, danger 6.57, warning 5.02, info 5.99, 	ext-primary on surface-muted 17.06, white on brand-600 5.29.
- .money, 4px scale, radii, 2 shadows, motion + prefers-reduced-motion, --touch-target:44px, .container, token names present.
- PriceTag imports @courtland/utils ormatNaira; docs/15 §11 only forbids app + API-client deps; flagged, not hidden.

### Known failing self-check (not hidden)
- --color-brand-500 on white computed **2.54 < 3** (own check); docs/15 itself says rand-500 would be 3.1:1 and fail. rand-500 present but **not for text/UI-border**; use rand-600/rand-700. NOT counting contrast as fully verified. rand-50…900/
eutral-50…900 hexes are **chosen, not doc-published**, checked only for listed pairs. docs/15 own conflict (green accent vs rand-* espresso-brown; src/components vs roadmap src/primitives; tokens path) remains; chose documented names + green, not resolved silently.

### NOT implemented / NOT verified (docs/15 + docs/16 + roadmap still ask; not kissed-clean)
Inter 
ext/font/local; shadcn components.json; **13+12 Radix** @courtland/ui; **MoneyDisplay/MoneyInput** (docs §7 says money ONLY via these; my PriceTag isn't it); styles/base.css; hooks/; lib/cn; 	ailwind.preset.ts; **Storybook pps/web/.storybook + static CI + unstoried-export/story-referenced checks + check-component-usage**; per-component story + states test (loading/empty/error/disabled/long-text; 120/60); **axe**; **Playwright** (3-filter, one-h1, 360px no-scroll, no-JS, screenshots); **Lighthouse CI LCP/INP/CLS/JS budgets**; image lt from required lt_text + ImageWithFallback card_md; focus ring; landmarks ooter/nav; ria-describedby/ole=alert; storybook-tested contrast; no-hardcoded-color lint; no-unused-token; knip include:'props'; @courtland/ui @courtland/utils-free; MoneyDisplay rename; cacheComponents; proxy.ts/credentials; generateMetadata; OG; by-slug read; real homepage; no-JS.
