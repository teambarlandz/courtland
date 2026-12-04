// services/contracts/store.ts — one store interface, two implementations:
// Drizzle in production, an in-memory store for route tests (same pattern as
// services/properties/queries.ts). Dates cross the boundary as YYYY-MM-DD
// strings so services never depend on SQL date objects.
import { randomUUID } from "node:crypto";
import {
  contractEvents,
  contractParties,
  contractSchedule,
  contracts,
  owners,
  properties,
} from "@courtland/db";
import type {
  ContractKind,
  ContractStatus,
  LateFeePolicy,
  PartyRole,
  PaymentPlan,
  ScheduleKind,
  ScheduleStatus,
} from "@courtland/types";
import { formatReference } from "@courtland/utils";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export interface ContractRecord {
  id: string;
  reference: string;
  kind: ContractKind;
  status: ContractStatus;
  propertyId: string;
  unitId: string | null;
  ownerId: string;
  primaryPayerId: string;
  startDate: string | null;
  endDate: string | null;
  rentKobo: number | null;
  rentCadenceMonths: number | null;
  serviceChargeKobo: number | null;
  securityDepositKobo: number | null;
  agreementFeeKobo: number | null;
  totalKobo: number;
  outstandingKobo: number;
  currency: string;
  lateFeePolicy: LateFeePolicy;
  lateFeeValue: number;
  graceDays: number;
  paymentPlan: PaymentPlan | null;
  installmentCount: number | null;
  installmentDayOfMonth: number | null;
  suspensionReason: string | null;
  terminationReason: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PartyRecord {
  id: string;
  contractId: string;
  userId: string | null;
  partyName: string;
  partyRole: PartyRole;
  email: string | null;
  phoneE164: string | null;
  isPrimary: boolean;
  signedAt: Date | null;
}

export interface ScheduleRecord {
  id: string;
  contractId: string;
  seq: number;
  kind: ScheduleKind;
  label: string | null;
  dueDate: string;
  amountKobo: number;
  paidKobo: number;
  status: ScheduleStatus;
  notes: string | null;
}

export interface EventRecord {
  id: string;
  contractId: string;
  eventType: string;
  fromStatus: ContractStatus | null;
  toStatus: ContractStatus | null;
  actorId: string | null;
  actorRole: string;
  note: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface NewContract {
  kind: ContractKind;
  propertyId: string;
  unitId: string | null;
  ownerId: string;
  primaryPayerId: string;
  status: ContractStatus;
  startDate: string | null;
  endDate: string | null;
  rentKobo: number | null;
  rentCadenceMonths: number | null;
  serviceChargeKobo: number | null;
  securityDepositKobo: number | null;
  agreementFeeKobo: number | null;
  totalKobo: number;
  lateFeePolicy: LateFeePolicy;
  lateFeeValue: number;
  graceDays: number;
  paymentPlan: PaymentPlan | null;
  installmentCount: number | null;
  installmentDayOfMonth: number | null;
  notes: string | null;
  createdBy: string | null;
}

export interface ContractPatch {
  notes?: string | null;
  serviceChargeKobo?: number | null;
  lateFeePolicy?: LateFeePolicy | null;
  lateFeeValue?: number | null;
  graceDays?: number | null;
  totalKobo?: number;
  status?: ContractStatus;
  suspensionReason?: string | null;
  terminationReason?: string | null;
  outstandingKobo?: number;
}

export interface NewParty {
  userId?: string;
  partyName: string;
  partyRole: PartyRole;
  email?: string;
  phoneE164?: string;
  isPrimary: boolean;
}

export interface NewScheduleRow {
  seq: number;
  kind: ScheduleKind;
  label: string;
  dueDate: string;
  amountKobo: number;
  status: ScheduleStatus;
}

export interface NewEvent {
  contractId: string;
  eventType: string;
  fromStatus: ContractStatus | null;
  toStatus: ContractStatus | null;
  actorId: string | null;
  actorRole: string;
  note: string | null;
  metadata: Record<string, unknown>;
}

export interface ContractStore {
  create(input: NewContract): Promise<ContractRecord>;
  findById(id: string): Promise<ContractRecord | null>;
  list(ids?: readonly string[]): Promise<ContractRecord[]>;
  update(id: string, patch: ContractPatch): Promise<ContractRecord>;
  listParties(contractId: string): Promise<PartyRecord[]>;
  addParties(contractId: string, rows: readonly NewParty[]): Promise<PartyRecord[]>;
  listSchedule(contractId: string): Promise<ScheduleRecord[]>;
  replaceSchedule(contractId: string, rows: readonly NewScheduleRow[]): Promise<ScheduleRecord[]>;
  listEvents(contractId: string): Promise<EventRecord[]>;
  appendEvent(input: NewEvent): Promise<EventRecord>;
  findProperty(propertyId: string): Promise<{ id: string; ownerId: string } | null>;
  findOwnerForUser(userId: string): Promise<string | null>;
  hasActiveContract(propertyId: string): Promise<boolean>;
}

function dateOnly(value: Date | string | null): string | null {
  if (value === null) return null;
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

function toContract(row: typeof contracts.$inferSelect): ContractRecord {
  return {
    id: row.id,
    reference: row.reference,
    kind: row.kind,
    status: row.status,
    propertyId: row.propertyId,
    unitId: row.unitId,
    ownerId: row.ownerId,
    primaryPayerId: row.primaryPayerId,
    startDate: dateOnly(row.startDate),
    endDate: dateOnly(row.endDate),
    rentKobo: row.rentKobo,
    rentCadenceMonths: row.rentCadenceMonths,
    serviceChargeKobo: row.serviceChargeKobo,
    securityDepositKobo: row.securityDepositKobo,
    agreementFeeKobo: row.agreementFeeKobo,
    totalKobo: row.totalKobo,
    outstandingKobo: row.outstandingKobo,
    currency: row.currency,
    lateFeePolicy: row.lateFeePolicy,
    lateFeeValue: row.lateFeeValue,
    graceDays: row.graceDays,
    paymentPlan: row.paymentPlan,
    installmentCount: row.installmentCount,
    installmentDayOfMonth: row.installmentDayOfMonth,
    suspensionReason: row.suspensionReason,
    terminationReason: row.terminationReason,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toParty(row: typeof contractParties.$inferSelect): PartyRecord {
  return {
    id: row.id,
    contractId: row.contractId,
    userId: row.userId,
    partyName: row.partyName,
    partyRole: row.partyRole,
    email: row.email,
    phoneE164: row.phoneE164,
    isPrimary: row.isPrimary,
    signedAt: row.signedAt,
  };
}

function toSchedule(row: typeof contractSchedule.$inferSelect): ScheduleRecord {
  return {
    id: row.id,
    contractId: row.contractId,
    seq: row.seq,
    kind: row.kind,
    // The schema has no `label` column; the human description is the notes text
    // (docs/09 §4.1 calls it label, 05 §7.3 calls it notes).
    label: row.notes,
    dueDate: dateOnly(row.dueDate) as string,
    amountKobo: row.amountKobo,
    paidKobo: row.paidKobo,
    status: row.status,
    notes: row.notes,
  };
}

function toEvent(row: typeof contractEvents.$inferSelect): EventRecord {
  return {
    id: row.id,
    contractId: row.contractId,
    eventType: row.eventType,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    actorId: row.actorId,
    actorRole: row.actorRole,
    note: row.note,
    metadata: row.metadata as Record<string, unknown>,
    createdAt: row.createdAt,
  };
}

export function postgresContractStore(db: PostgresJsDatabase): ContractStore {
  return {
    async create(input) {
      const inserted = await db
        .insert(contracts)
        .values({
          reference: sql`null`,
          kind: input.kind,
          propertyId: input.propertyId,
          unitId: input.unitId,
          ownerId: input.ownerId,
          primaryPayerId: input.primaryPayerId,
          status: input.status,
          startDate: input.startDate,
          endDate: input.endDate,
          rentKobo: input.rentKobo,
          rentCadenceMonths: input.rentCadenceMonths,
          serviceChargeKobo: input.serviceChargeKobo,
          securityDepositKobo: input.securityDepositKobo,
          agreementFeeKobo: input.agreementFeeKobo,
          totalKobo: input.totalKobo,
          outstandingKobo: input.totalKobo,
          lateFeePolicy: input.lateFeePolicy,
          lateFeeValue: input.lateFeeValue,
          graceDays: input.graceDays,
          paymentPlan: input.paymentPlan,
          installmentCount: input.installmentCount,
          installmentDayOfMonth: input.installmentDayOfMonth,
          notes: input.notes,
          createdBy: input.createdBy,
        } as unknown as typeof contracts.$inferInsert)
        .returning({ id: contracts.id });
      const row = inserted[0];
      if (!row) throw new Error("contract insert returned no row");
      const record = await this.findById(row.id);
      if (!record) throw new Error("contract disappeared after insert");
      return record;
    },

    async findById(id) {
      const rows = await db.select().from(contracts).where(eq(contracts.id, id)).limit(1);
      const row = rows[0];
      return row ? toContract(row) : null;
    },

    async list(ids) {
      const rows = ids
        ? await db
            .select()
            .from(contracts)
            .where(inArray(contracts.id, [...ids]))
            .orderBy(desc(contracts.createdAt))
        : await db.select().from(contracts).orderBy(desc(contracts.createdAt));
      return rows.map(toContract);
    },

    async update(id, patch) {
      const values: Partial<typeof contracts.$inferInsert> = { updatedAt: new Date() };
      if (patch.notes !== undefined) values.notes = patch.notes;
      if (patch.serviceChargeKobo !== undefined) values.serviceChargeKobo = patch.serviceChargeKobo;
      if (patch.lateFeePolicy !== undefined && patch.lateFeePolicy !== null)
        values.lateFeePolicy = patch.lateFeePolicy;
      if (patch.lateFeeValue !== undefined && patch.lateFeeValue !== null)
        values.lateFeeValue = patch.lateFeeValue;
      if (patch.graceDays !== undefined && patch.graceDays !== null)
        values.graceDays = patch.graceDays;
      if (patch.status !== undefined) values.status = patch.status;
      if (patch.suspensionReason !== undefined) values.suspensionReason = patch.suspensionReason;
      if (patch.terminationReason !== undefined) values.terminationReason = patch.terminationReason;
      if (patch.outstandingKobo !== undefined) values.outstandingKobo = patch.outstandingKobo;
      if (patch.totalKobo !== undefined) values.totalKobo = patch.totalKobo;
      const rows = await db.update(contracts).set(values).where(eq(contracts.id, id)).returning();
      const row = rows[0];
      if (!row) throw new Error("contract update returned no row");
      return toContract(row);
    },

    async listParties(contractId) {
      const rows = await db
        .select()
        .from(contractParties)
        .where(eq(contractParties.contractId, contractId));
      return rows.map(toParty);
    },

    async addParties(contractId, rows) {
      const inserted = await db
        .insert(contractParties)
        .values(
          rows.map((party) => ({
            contractId,
            userId: party.userId ?? null,
            partyName: party.partyName,
            partyRole: party.partyRole,
            email: party.email ?? null,
            phoneE164: party.phoneE164 ?? null,
            isPrimary: party.isPrimary,
          })),
        )
        .returning();
      return inserted.map(toParty);
    },

    async listSchedule(contractId) {
      const rows = await db
        .select()
        .from(contractSchedule)
        .where(eq(contractSchedule.contractId, contractId))
        .orderBy(contractSchedule.seq);
      return rows.map(toSchedule);
    },

    async replaceSchedule(contractId, rows) {
      await db.delete(contractSchedule).where(eq(contractSchedule.contractId, contractId));
      const inserted = await db
        .insert(contractSchedule)
        .values(
          rows.map((item) => ({
            contractId,
            seq: item.seq,
            kind: item.kind,
            // no `label` column; label maps to notes (see toSchedule).
            dueDate: new Date(`${item.dueDate}T00:00:00Z`),
            amountKobo: item.amountKobo,
            status: item.status,
            notes: item.label,
          })),
        )
        .returning();
      return inserted.map(toSchedule);
    },

    async listEvents(contractId) {
      const rows = await db
        .select()
        .from(contractEvents)
        .where(eq(contractEvents.contractId, contractId))
        .orderBy(desc(contractEvents.createdAt));
      return rows.map(toEvent);
    },

    async appendEvent(input) {
      const rows = await db
        .insert(contractEvents)
        .values({
          contractId: input.contractId,
          eventType: input.eventType,
          fromStatus: input.fromStatus,
          toStatus: input.toStatus,
          actorId: input.actorId,
          actorRole: input.actorRole,
          note: input.note,
          metadata: input.metadata,
        })
        .returning();
      const row = rows[0];
      if (!row) throw new Error("event insert returned no row");
      return toEvent(row);
    },

    async findProperty(propertyId) {
      const rows = await db
        .select({ id: properties.id, ownerId: properties.ownerId })
        .from(properties)
        .where(eq(properties.id, propertyId))
        .limit(1);
      return rows[0] ?? null;
    },

    async findOwnerForUser(userId) {
      const rows = await db
        .select({ id: owners.id })
        .from(owners)
        .where(eq(owners.userId, userId))
        .limit(1);
      return rows[0]?.id ?? null;
    },

    async hasActiveContract(propertyId) {
      const rows = await db
        .select({ id: contracts.id })
        .from(contracts)
        .where(
          and(
            eq(contracts.propertyId, propertyId),
            inArray(contracts.status, ["active", "suspended", "approved"]),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },
  };
}

interface MemoryContractSeed {
  contracts?: ContractRecord[];
  parties?: PartyRecord[];
  schedule?: ScheduleRecord[];
  events?: EventRecord[];
  properties?: { id: string; ownerId: string }[];
  ownerIds?: { userId: string; ownerId: string }[];
}

export function memoryContractStore(seed: MemoryContractSeed = {}): ContractStore {
  const rows = {
    contracts: [...(seed.contracts ?? [])],
    parties: [...(seed.parties ?? [])],
    schedule: [...(seed.schedule ?? [])],
    events: [...(seed.events ?? [])],
    properties: [...(seed.properties ?? [])],
    ownerIds: [...(seed.ownerIds ?? [])],
  };

  return {
    async create(input) {
      const at = new Date();
      const record: ContractRecord = {
        ...input,
        id: randomUUID(),
        reference: formatReference("contract", rows.contracts.length + 1),
        outstandingKobo: input.totalKobo,
        currency: "NGN",
        suspensionReason: null,
        terminationReason: null,
        createdAt: at,
        updatedAt: at,
      };
      rows.contracts.push(structuredClone(record));
      return structuredClone(record);
    },
    async findById(id) {
      const row = rows.contracts.find((item) => item.id === id);
      return row ? structuredClone(row) : null;
    },
    async list(ids) {
      const wanted = ids ? new Set(ids) : null;
      return rows.contracts
        .filter((item) => !wanted || wanted.has(item.id))
        .map((item) => structuredClone(item));
    },
    async update(id, patch) {
      const row = rows.contracts.find((item) => item.id === id);
      if (!row) throw new Error("contract not found");
      Object.assign(row, patch, { updatedAt: new Date() });
      return structuredClone(row);
    },
    async listParties(contractId) {
      return rows.parties
        .filter((item) => item.contractId === contractId)
        .map((item) => structuredClone(item));
    },
    async addParties(contractId, additions) {
      const created = additions.map((party) => ({
        ...party,
        id: randomUUID(),
        contractId,
        userId: party.userId ?? null,
        email: party.email ?? null,
        phoneE164: party.phoneE164 ?? null,
        signedAt: null,
      }));
      rows.parties.push(...created);
      return structuredClone(created);
    },
    async listSchedule(contractId) {
      return rows.schedule
        .filter((item) => item.contractId === contractId)
        .sort((a, b) => a.seq - b.seq)
        .map((item) => structuredClone(item));
    },
    async replaceSchedule(contractId, additions) {
      rows.schedule = rows.schedule.filter((item) => item.contractId !== contractId);
      const created = additions.map((item) => ({
        ...item,
        id: randomUUID(),
        contractId,
        label: item.label,
        paidKobo: 0,
        notes: null,
      }));
      rows.schedule.push(...created);
      return structuredClone(created);
    },
    async listEvents(contractId) {
      return rows.events
        .filter((item) => item.contractId === contractId)
        .map((item) => structuredClone(item));
    },
    async appendEvent(input) {
      const event: EventRecord = { ...input, id: randomUUID(), createdAt: new Date() };
      rows.events.push(event);
      return structuredClone(event);
    },
    async findProperty(propertyId) {
      const row = rows.properties.find((item) => item.id === propertyId);
      return row ? { ...row } : null;
    },
    async findOwnerForUser(userId) {
      return rows.ownerIds.find((item) => item.userId === userId)?.ownerId ?? null;
    },
    async hasActiveContract(propertyId) {
      return rows.contracts.some(
        (item) =>
          item.propertyId === propertyId &&
          ["active", "suspended", "approved"].includes(item.status),
      );
    },
  };
}
