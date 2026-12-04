// services/owners/paystackAccount.ts — settlement accounts (docs/08 §10
// Payout accounts). One account per owner, a stable Paystack subaccount code,
// and verification recorded before a payout can use it.

import { randomUUID } from "node:crypto";
import { paystackAccounts } from "@courtland/db";
import type { PayoutAccount, PayoutAccountCreate } from "@courtland/types";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { ConflictError, NotFoundError } from "../../lib/errors.ts";

export type PayoutAccountPatch = Partial<PayoutAccountCreate>;

interface PayoutAccountStore {
  list(ownerId: string): Promise<PayoutAccount[]>;
  findById(id: string): Promise<PayoutAccount | null>;
  create(ownerId: string, input: PayoutAccountCreate): Promise<PayoutAccount>;
  update(id: string, patch: PayoutAccountPatch): Promise<PayoutAccount>;
  remove(id: string): Promise<void>;
  verify(id: string): Promise<PayoutAccount>;
}

function toAccount(row: typeof paystackAccounts.$inferSelect): PayoutAccount {
  return {
    id: row.id,
    ownerId: row.ownerId,
    subaccountCode: row.subaccountCode,
    businessName: row.businessName,
    settlementBank: row.settlementBank,
    accountNumber: row.accountNumber,
    percentageChargeBps: row.percentageChargeBps,
    settlementSchedule: row.settlementSchedule,
    isActive: row.isActive,
  };
}

function newSubaccountCode(): string {
  return `ACCT_${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
}

export function postgresPayoutAccountStore(db: PostgresJsDatabase): PayoutAccountStore {
  return {
    async list(ownerId) {
      const rows = await db
        .select()
        .from(paystackAccounts)
        .where(eq(paystackAccounts.ownerId, ownerId));
      return rows.map(toAccount);
    },
    async findById(id) {
      const rows = await db
        .select()
        .from(paystackAccounts)
        .where(eq(paystackAccounts.id, id))
        .limit(1);
      return rows[0] ? toAccount(rows[0]) : null;
    },
    async create(ownerId, input) {
      const inserted = await db
        .insert(paystackAccounts)
        .values({
          ownerId,
          subaccountCode: newSubaccountCode(),
          businessName: input.businessName,
          settlementBank: input.settlementBank,
          accountNumber: input.accountNumber,
          percentageChargeBps: input.percentageChargeBps,
          settlementSchedule: input.settlementSchedule,
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("payout account insert returned no row");
      return toAccount(row);
    },
    async update(id, patch) {
      const values: Partial<typeof paystackAccounts.$inferInsert> = { updatedAt: new Date() };
      if (patch.businessName !== undefined) values.businessName = patch.businessName;
      if (patch.settlementBank !== undefined) values.settlementBank = patch.settlementBank;
      if (patch.accountNumber !== undefined) values.accountNumber = patch.accountNumber;
      if (patch.percentageChargeBps !== undefined) {
        values.percentageChargeBps = patch.percentageChargeBps;
      }
      if (patch.settlementSchedule !== undefined) {
        values.settlementSchedule = patch.settlementSchedule;
      }
      const updated = await db
        .update(paystackAccounts)
        .set(values)
        .where(eq(paystackAccounts.id, id))
        .returning();
      const row = updated[0];
      if (!row) throw new NotFoundError("Payout account not found");
      return toAccount(row);
    },
    async remove(id) {
      const removed = await db
        .delete(paystackAccounts)
        .where(eq(paystackAccounts.id, id))
        .returning({ id: paystackAccounts.id });
      if (removed.length === 0) throw new NotFoundError("Payout account not found");
    },
    async verify(id) {
      const updated = await db
        .update(paystackAccounts)
        .set({ verifiedAt: new Date(), isActive: true, updatedAt: new Date() })
        .where(eq(paystackAccounts.id, id))
        .returning();
      const row = updated[0];
      if (!row) throw new NotFoundError("Payout account not found");
      return toAccount(row);
    },
  };
}

export function memoryPayoutAccountStore(
  initial: Partial<PayoutAccount>[] = [],
): PayoutAccountStore & { rows: PayoutAccount[] } {
  const rows: PayoutAccount[] = initial.map((partial) => ({
    id: partial.id ?? randomUUID(),
    ownerId: partial.ownerId ?? randomUUID(),
    subaccountCode: partial.subaccountCode ?? newSubaccountCode(),
    businessName: partial.businessName ?? "Test Business",
    settlementBank: partial.settlementBank ?? "Test Bank",
    accountNumber: partial.accountNumber ?? "0123456789",
    percentageChargeBps: partial.percentageChargeBps ?? 0,
    settlementSchedule: partial.settlementSchedule ?? "auto",
    isActive: partial.isActive ?? true,
  }));
  return {
    rows,
    async list(ownerId) {
      return rows.filter((row) => row.ownerId === ownerId);
    },
    async findById(id) {
      return rows.find((row) => row.id === id) ?? null;
    },
    async create(ownerId, input) {
      if (rows.some((row) => row.ownerId === ownerId)) {
        throw new ConflictError("This owner already has a settlement account");
      }
      const row: PayoutAccount = {
        id: randomUUID(),
        ownerId,
        subaccountCode: newSubaccountCode(),
        businessName: input.businessName,
        settlementBank: input.settlementBank,
        accountNumber: input.accountNumber,
        percentageChargeBps: input.percentageChargeBps,
        settlementSchedule: input.settlementSchedule,
        isActive: true,
      };
      rows.push(row);
      return row;
    },
    async update(id, patch) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new NotFoundError("Payout account not found");
      Object.assign(row, patch);
      return row;
    },
    async remove(id) {
      const index = rows.findIndex((row) => row.id === id);
      if (index < 0) throw new NotFoundError("Payout account not found");
      rows.splice(index, 1);
    },
    async verify(id) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new NotFoundError("Payout account not found");
      row.isActive = true;
      return row;
    },
  };
}

export interface PayoutAccountService {
  list(ownerId: string): Promise<PayoutAccount[]>;
  get(id: string): Promise<PayoutAccount>;
  create(ownerId: string, input: PayoutAccountCreate): Promise<PayoutAccount>;
  update(id: string, patch: PayoutAccountPatch): Promise<PayoutAccount>;
  remove(id: string): Promise<void>;
  verify(id: string): Promise<PayoutAccount>;
}

export function createPayoutAccountService(store: PayoutAccountStore): PayoutAccountService {
  return {
    list: (ownerId) => store.list(ownerId),
    async get(id) {
      const account = await store.findById(id);
      if (!account) throw new NotFoundError("Payout account not found");
      return account;
    },
    create: (ownerId, input) => store.create(ownerId, input),
    update: (id, patch) => store.update(id, patch),
    remove: (id) => store.remove(id),
    verify: (id) => store.verify(id),
  };
}
