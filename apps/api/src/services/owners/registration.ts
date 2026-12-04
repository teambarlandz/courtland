// services/owners/registration.ts — owner onboarding (docs/08 §10 Owners).
// A user has at most one owner row; company and agent rows must carry the
// registration facts the database checks too.

import { randomUUID } from "node:crypto";
import { owners } from "@courtland/db";
import type { Owner, OwnerRegistration } from "@courtland/types";
import { formatReference } from "@courtland/utils";
import { desc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { ConflictError, NotFoundError, ValidationFailedError } from "../../lib/errors.ts";

export interface OwnerPatch {
  legalName?: string;
  businessName?: string | null;
  email?: string | null;
  phoneE164?: string | null;
  address?: string | null;
}

interface OwnerStore {
  list(): Promise<Owner[]>;
  findById(id: string): Promise<Owner | null>;
  findByUserId(userId: string): Promise<Owner | null>;
  create(input: OwnerRegistration, userId: string): Promise<Owner>;
  update(id: string, patch: OwnerPatch): Promise<Owner>;
  setKyc(
    id: string,
    status: Owner["kycStatus"],
    reviewerId: string | null,
    notes: string | null,
  ): Promise<Owner>;
}

function toOwner(row: typeof owners.$inferSelect): Owner {
  return {
    id: row.id,
    reference: row.reference,
    userId: row.userId,
    ownerType: row.ownerType,
    legalName: row.legalName,
    businessName: row.businessName,
    email: row.email,
    phoneE164: row.phoneE164,
    kycStatus: row.kycStatus,
    managementFeeBps: row.managementFeeBps,
    commissionBps: row.commissionBps,
    isActive: row.isActive,
  };
}

export function postgresOwnerStore(db: PostgresJsDatabase): OwnerStore {
  return {
    async list() {
      const rows = await db.select().from(owners).orderBy(desc(owners.createdAt));
      return rows.map(toOwner);
    },
    async findById(id) {
      const rows = await db.select().from(owners).where(eq(owners.id, id)).limit(1);
      return rows[0] ? toOwner(rows[0]) : null;
    },
    async findByUserId(userId) {
      const rows = await db.select().from(owners).where(eq(owners.userId, userId)).limit(1);
      return rows[0] ? toOwner(rows[0]) : null;
    },
    async create(input, userId) {
      const inserted = await db
        .insert(owners)
        .values({
          reference: sql`null`,
          userId,
          ownerType: input.ownerType,
          legalName: input.legalName,
          businessName: input.businessName ?? null,
          email: input.email ?? null,
          phoneE164: input.phoneE164 ?? null,
          address: input.address ?? null,
          rcNumber: input.rcNumber ?? null,
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("owner insert returned no row");
      return toOwner(row);
    },
    async update(id, patch) {
      const values: Partial<typeof owners.$inferInsert> = { updatedAt: new Date() };
      if (patch.legalName !== undefined) values.legalName = patch.legalName;
      if (patch.businessName !== undefined) values.businessName = patch.businessName;
      if (patch.email !== undefined) values.email = patch.email;
      if (patch.phoneE164 !== undefined) values.phoneE164 = patch.phoneE164;
      if (patch.address !== undefined) values.address = patch.address;
      const updated = await db.update(owners).set(values).where(eq(owners.id, id)).returning();
      const row = updated[0];
      if (!row) throw new NotFoundError("Owner not found");
      return toOwner(row);
    },
    async setKyc(id, status, reviewerId, notes) {
      const updated = await db
        .update(owners)
        .set({
          kycStatus: status,
          kycReviewedBy: reviewerId,
          kycReviewedAt: new Date(),
          kycNotes: notes,
          updatedAt: new Date(),
        })
        .where(eq(owners.id, id))
        .returning();
      const row = updated[0];
      if (!row) throw new NotFoundError("Owner not found");
      return toOwner(row);
    },
  };
}

export function memoryOwnerRegistrationStore(initial: Partial<Owner>[] = []): OwnerStore & {
  rows: Owner[];
} {
  const rows: Owner[] = initial.map((partial, index) => ({
    id: partial.id ?? randomUUID(),
    reference: partial.reference ?? formatReference("owner", 1000 + index),
    userId: partial.userId ?? null,
    ownerType: partial.ownerType ?? "individual",
    legalName: partial.legalName ?? "Test Owner",
    businessName: partial.businessName ?? null,
    email: partial.email ?? null,
    phoneE164: partial.phoneE164 ?? null,
    kycStatus: partial.kycStatus ?? "not_started",
    managementFeeBps: partial.managementFeeBps ?? 1000,
    commissionBps: partial.commissionBps ?? 500,
    isActive: partial.isActive ?? true,
  }));
  let sequence = 1000 + rows.length;

  return {
    rows,
    async list() {
      return [...rows];
    },
    async findById(id) {
      return rows.find((row) => row.id === id) ?? null;
    },
    async findByUserId(userId) {
      return rows.find((row) => row.userId === userId) ?? null;
    },
    async create(input, userId) {
      if (rows.some((row) => row.userId === userId)) {
        throw new ConflictError("This user already has an owner profile");
      }
      const row: Owner = {
        id: randomUUID(),
        reference: formatReference("owner", ++sequence),
        userId,
        ownerType: input.ownerType,
        legalName: input.legalName,
        businessName: input.businessName ?? null,
        email: input.email ?? null,
        phoneE164: input.phoneE164 ?? null,
        kycStatus: "not_started",
        managementFeeBps: 1000,
        commissionBps: 500,
        isActive: true,
      };
      rows.push(row);
      return row;
    },
    async update(id, patch) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new NotFoundError("Owner not found");
      if (patch.legalName !== undefined) row.legalName = patch.legalName;
      if (patch.businessName !== undefined) row.businessName = patch.businessName;
      if (patch.email !== undefined) row.email = patch.email;
      if (patch.phoneE164 !== undefined) row.phoneE164 = patch.phoneE164;
      return row;
    },
    async setKyc(id, status, _reviewerId, _notes) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new NotFoundError("Owner not found");
      row.kycStatus = status;
      return row;
    },
  };
}

export interface OwnerService {
  register(userId: string, input: OwnerRegistration): Promise<Owner>;
  list(): Promise<Owner[]>;
  getById(id: string): Promise<Owner>;
  findForUser(userId: string): Promise<Owner | null>;
  getForUser(userId: string): Promise<Owner>;
  update(id: string, patch: OwnerPatch): Promise<Owner>;
  setKyc(
    id: string,
    status: Owner["kycStatus"],
    reviewerId: string | null,
    notes: string | null,
  ): Promise<Owner>;
}

export function createOwnerService(store: OwnerStore): OwnerService {
  return {
    async register(userId, input) {
      if (input.ownerType === "company" && !input.rcNumber) {
        throw new ValidationFailedError("A company owner must provide rcNumber", [
          { path: "rcNumber", code: "required", message: "rcNumber is required for a company" },
        ]);
      }
      if (input.ownerType === "agent" && !input.businessName) {
        throw new ValidationFailedError("An agent must name the business they act for", [
          {
            path: "businessName",
            code: "required",
            message: "businessName is required for an agent",
          },
        ]);
      }
      if (await store.findByUserId(userId)) {
        throw new ConflictError("This user already has an owner profile");
      }
      return store.create(input, userId);
    },
    async list() {
      return store.list();
    },
    async getById(id) {
      const owner = await store.findById(id);
      if (!owner) throw new NotFoundError("Owner not found");
      return owner;
    },
    async findForUser(userId) {
      return store.findByUserId(userId);
    },
    async getForUser(userId) {
      const owner = await store.findByUserId(userId);
      if (!owner) throw new NotFoundError("No owner profile for this user");
      return owner;
    },
    async update(id, patch) {
      return store.update(id, patch);
    },
    async setKyc(id, status, reviewerId, notes) {
      return store.setKyc(id, status, reviewerId, notes);
    },
  };
}
