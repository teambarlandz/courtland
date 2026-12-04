// services/properties/units.ts — unit inventory under a property (docs/08
// §10 Properties). A unit is the rentable piece: code unique per property,
// status defaulting to vacant, and an optional availability date. Stores are
// injected; server.ts wires Drizzle and route tests use the memory fake.

import { randomUUID } from "node:crypto";
import { units } from "@courtland/db";
import { UnitStatus } from "@courtland/types";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../lib/errors.ts";

export const UnitCreate = z.strictObject({
  code: z.string().min(1).max(40),
  floor: z.number().int().optional(),
  bedrooms: z.number().int().min(0).optional(),
  bathrooms: z.number().int().min(0).optional(),
  toilets: z.number().int().min(0).optional(),
  sizeSqm: z.number().positive().optional(),
  askingRentKobo: z.number().int().min(0).optional(),
  serviceChargeKobo: z.number().int().min(0).default(0),
  availableFrom: z.iso.date().optional(),
  notes: z.string().max(1000).optional(),
});
export type UnitCreate = z.infer<typeof UnitCreate>;

export const UnitPatch = z
  .strictObject({
    id: z.uuid(),
    code: z.string().min(1).max(40).optional(),
    floor: z.number().int().nullable().optional(),
    bedrooms: z.number().int().min(0).nullable().optional(),
    bathrooms: z.number().int().min(0).nullable().optional(),
    toilets: z.number().int().min(0).nullable().optional(),
    sizeSqm: z.number().positive().nullable().optional(),
    askingRentKobo: z.number().int().min(0).nullable().optional(),
    serviceChargeKobo: z.number().int().min(0).optional(),
    status: UnitStatus.optional(),
    availableFrom: z.iso.date().nullable().optional(),
    notes: z.string().max(1000).nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 1, { message: "empty PATCH is a no-op" });
export type UnitPatch = z.infer<typeof UnitPatch>;

export const UnitRemove = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100),
});
export type UnitRemove = z.infer<typeof UnitRemove>;

export interface UnitRecord {
  id: string;
  propertyId: string;
  code: string;
  floor: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  sizeSqm: number | null;
  askingRentKobo: number | null;
  serviceChargeKobo: number;
  status: UnitStatus;
  availableFrom: Date | null;
  notes: string | null;
}

export interface UnitStore {
  list(propertyId: string): Promise<UnitRecord[]>;
  create(propertyId: string, input: UnitCreate): Promise<UnitRecord>;
  update(propertyId: string, input: UnitPatch): Promise<UnitRecord>;
  remove(propertyId: string, ids: string[]): Promise<number>;
}

function numeric(value: string | null): number | null {
  return value === null ? null : Number(value);
}

export function postgresUnitStore(db: PostgresJsDatabase): UnitStore {
  return {
    async list(propertyId) {
      const rows = await db
        .select()
        .from(units)
        .where(eq(units.propertyId, propertyId))
        .orderBy(asc(units.code));
      return rows.map((row) => ({
        id: row.id,
        propertyId: row.propertyId,
        code: row.code,
        floor: row.floor,
        bedrooms: row.bedrooms,
        bathrooms: row.bathrooms,
        toilets: row.toilets,
        sizeSqm: numeric(row.sizeSqm),
        askingRentKobo: row.askingRentKobo,
        serviceChargeKobo: row.serviceChargeKobo,
        status: row.status,
        availableFrom: row.availableFrom,
        notes: row.notes,
      }));
    },
    async create(propertyId, input) {
      const inserted = await db
        .insert(units)
        .values({
          propertyId,
          code: input.code,
          floor: input.floor ?? null,
          bedrooms: input.bedrooms ?? null,
          bathrooms: input.bathrooms ?? null,
          toilets: input.toilets ?? null,
          sizeSqm: input.sizeSqm === undefined ? null : String(input.sizeSqm),
          askingRentKobo: input.askingRentKobo ?? null,
          serviceChargeKobo: input.serviceChargeKobo,
          availableFrom: input.availableFrom ? new Date(input.availableFrom) : null,
          notes: input.notes ?? null,
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("unit insert returned no row");
      return {
        id: row.id,
        propertyId: row.propertyId,
        code: row.code,
        floor: row.floor,
        bedrooms: row.bedrooms,
        bathrooms: row.bathrooms,
        toilets: row.toilets,
        sizeSqm: numeric(row.sizeSqm),
        askingRentKobo: row.askingRentKobo,
        serviceChargeKobo: row.serviceChargeKobo,
        status: row.status,
        availableFrom: row.availableFrom,
        notes: row.notes,
      };
    },
    async update(propertyId, input) {
      const values: Partial<typeof units.$inferInsert> = { updatedAt: new Date() };
      if (input.code !== undefined) values.code = input.code;
      if (input.floor !== undefined) values.floor = input.floor;
      if (input.bedrooms !== undefined) values.bedrooms = input.bedrooms;
      if (input.bathrooms !== undefined) values.bathrooms = input.bathrooms;
      if (input.toilets !== undefined) values.toilets = input.toilets;
      if (input.sizeSqm !== undefined) {
        values.sizeSqm = input.sizeSqm === null ? null : String(input.sizeSqm);
      }
      if (input.askingRentKobo !== undefined) values.askingRentKobo = input.askingRentKobo;
      if (input.serviceChargeKobo !== undefined) values.serviceChargeKobo = input.serviceChargeKobo;
      if (input.status !== undefined) values.status = input.status;
      if (input.availableFrom !== undefined) {
        values.availableFrom = input.availableFrom === null ? null : new Date(input.availableFrom);
      }
      if (input.notes !== undefined) values.notes = input.notes;
      const updated = await db
        .update(units)
        .set(values)
        .where(and(eq(units.id, input.id), eq(units.propertyId, propertyId)))
        .returning();
      const row = updated[0];
      if (!row) throw new NotFoundError("Unit not found");
      return {
        id: row.id,
        propertyId: row.propertyId,
        code: row.code,
        floor: row.floor,
        bedrooms: row.bedrooms,
        bathrooms: row.bathrooms,
        toilets: row.toilets,
        sizeSqm: numeric(row.sizeSqm),
        askingRentKobo: row.askingRentKobo,
        serviceChargeKobo: row.serviceChargeKobo,
        status: row.status,
        availableFrom: row.availableFrom,
        notes: row.notes,
      };
    },
    async remove(propertyId, ids) {
      const removed = await db
        .delete(units)
        .where(and(eq(units.propertyId, propertyId), inArray(units.id, ids)))
        .returning({ id: units.id });
      return removed.length;
    },
  };
}

interface MemoryUnitStore extends UnitStore {
  rows: UnitRecord[];
}

export function memoryUnitStore(initial: Partial<UnitRecord>[] = []): MemoryUnitStore {
  const rows: UnitRecord[] = initial.map((partial) => ({
    id: partial.id ?? randomUUID(),
    propertyId: partial.propertyId ?? randomUUID(),
    code: partial.code ?? "A1",
    floor: partial.floor ?? null,
    bedrooms: partial.bedrooms ?? null,
    bathrooms: partial.bathrooms ?? null,
    toilets: partial.toilets ?? null,
    sizeSqm: partial.sizeSqm ?? null,
    askingRentKobo: partial.askingRentKobo ?? null,
    serviceChargeKobo: partial.serviceChargeKobo ?? 0,
    status: partial.status ?? "vacant",
    availableFrom: partial.availableFrom ?? null,
    notes: partial.notes ?? null,
  }));

  return {
    rows,
    async list(propertyId) {
      return rows
        .filter((row) => row.propertyId === propertyId)
        .sort((a, b) => a.code.localeCompare(b.code));
    },
    async create(propertyId, input) {
      if (rows.some((row) => row.propertyId === propertyId && row.code === input.code)) {
        throw new ConflictError(`Unit code ${input.code} already exists on this property`);
      }
      const row: UnitRecord = {
        id: randomUUID(),
        propertyId,
        code: input.code,
        floor: input.floor ?? null,
        bedrooms: input.bedrooms ?? null,
        bathrooms: input.bathrooms ?? null,
        toilets: input.toilets ?? null,
        sizeSqm: input.sizeSqm ?? null,
        askingRentKobo: input.askingRentKobo ?? null,
        serviceChargeKobo: input.serviceChargeKobo,
        status: "vacant",
        availableFrom: input.availableFrom ? new Date(input.availableFrom) : null,
        notes: input.notes ?? null,
      };
      rows.push(row);
      return row;
    },
    async update(propertyId, input) {
      const row = rows.find((item) => item.id === input.id && item.propertyId === propertyId);
      if (!row) throw new NotFoundError("Unit not found");
      const { id: _id, ...patch } = input;
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        if (key === "availableFrom") {
          row.availableFrom = value === null ? null : new Date(value as string);
        } else {
          (row as unknown as Record<string, unknown>)[key] = value;
        }
      }
      return row;
    },
    async remove(propertyId, ids) {
      const before = rows.length;
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        const row = rows[index];
        if (row && row.propertyId === propertyId && ids.includes(row.id)) rows.splice(index, 1);
      }
      return before - rows.length;
    },
  };
}

// The public projection: dates go over the wire as calendar dates (docs/08 §3).
export function toUnitResponse(row: UnitRecord) {
  return {
    id: row.id,
    propertyId: row.propertyId,
    code: row.code,
    floor: row.floor,
    bedrooms: row.bedrooms,
    bathrooms: row.bathrooms,
    sizeSqm: row.sizeSqm,
    askingRentKobo: row.askingRentKobo,
    serviceChargeKobo: row.serviceChargeKobo,
    status: row.status,
    availableFrom: row.availableFrom ? row.availableFrom.toISOString().slice(0, 10) : null,
  };
}
