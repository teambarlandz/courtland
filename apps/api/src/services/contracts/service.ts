// services/contracts/service.ts — contract orchestration. Stores are injected
// so tests use fakes; every read authorises and every write re-checks the
// permission the route middleware checked (docs/08 § Contracts, docs/09 §2-7).
import type {
  ContractParty,
  ContractPartyCreate,
  ContractScheduleRow,
  ContractSummary,
  LeaseCreate,
  SaleCreate,
} from "@courtland/types";
import { assertTransition } from "@courtland/types";
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationFailedError,
} from "../../lib/errors.ts";
import type { ReqAuth } from "../../middleware/auth.ts";
import { generateLeaseSchedule, generateSaleSchedule } from "../billing/engine.ts";
import type {
  ContractPatch,
  ContractRecord,
  ContractStore,
  EventRecord,
  NewContract,
  PartyRecord,
  ScheduleRecord,
} from "./store.ts";

export interface ContractEventContext {
  ip?: string;
  userAgent?: string;
}

export type ContractAction = "submit" | "approve" | "activate" | "suspend" | "terminate" | "renew";

interface ContractServiceDeps {
  store: ContractStore;
  now?: () => Date;
}

export interface ContractService {
  list(actor: ReqAuth): Promise<ContractSummary[]>;
  get(id: string, actor: ReqAuth): Promise<ContractSummary>;
  create(actor: ReqAuth, input: LeaseCreate): Promise<ContractSummary>;
  createSale(actor: ReqAuth, input: SaleCreate): Promise<ContractSummary>;
  patch(id: string, actor: ReqAuth, patch: ContractPatch): Promise<ContractSummary>;
  parties(id: string, actor: ReqAuth): Promise<ContractParty[]>;
  addParty(id: string, actor: ReqAuth, input: ContractPartyCreate): Promise<ContractParty>;
  schedule(id: string, actor: ReqAuth): Promise<ContractScheduleRow[]>;
  events(id: string, actor: ReqAuth): Promise<EventRecord[]>;
  transition(
    id: string,
    action: ContractAction,
    actor: ReqAuth,
    reason?: string,
    context?: ContractEventContext,
  ): Promise<{ id: string; status: string }>;
}

function monthsBetween(start: string, end: string | null): number {
  if (!end) return 12;
  // A fixed-term lease ending on its last day spans a full month (Jan 1 →
  // Dec 31 = 12). Use the real day span, not raw month subtraction.
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
  const months = Math.round(days / 30.4375);
  return months >= 1 ? months : 12;
}

function toSummary(record: ContractRecord): ContractSummary {
  return {
    id: record.id,
    reference: record.reference,
    kind: record.kind,
    status: record.status,
    propertyId: record.propertyId,
    unitId: record.unitId,
    ownerId: record.ownerId,
    primaryPayerId: record.primaryPayerId,
    startDate: record.startDate,
    endDate: record.endDate,
    totalKobo: record.totalKobo,
    outstandingKobo: record.outstandingKobo,
    currency: record.currency,
  };
}

function toParty(row: PartyRecord): ContractParty {
  return {
    id: row.id,
    contractId: row.contractId,
    userId: row.userId,
    partyName: row.partyName,
    partyRole: row.partyRole,
    email: row.email,
    phoneE164: row.phoneE164,
    isPrimary: row.isPrimary,
    signedAt: row.signedAt?.toISOString() ?? null,
  };
}

function toSchedule(row: ScheduleRecord): ContractScheduleRow {
  return {
    id: row.id,
    contractId: row.contractId,
    seq: row.seq,
    kind: row.kind,
    dueDate: row.dueDate,
    amountKobo: row.amountKobo,
    paidKobo: row.paidKobo,
    status: row.status,
    paidAt: null,
    notes: row.notes,
  };
}

const TARGET: Record<ContractAction, ContractRecord["status"]> = {
  submit: "in_review",
  approve: "approved",
  activate: "active",
  suspend: "suspended",
  terminate: "terminated",
  renew: "renewed",
};

export function createContractService(deps: ContractServiceDeps): ContractService {
  const now = deps.now ?? (() => new Date());
  async function readable(id: string, actor: ReqAuth): Promise<ContractRecord> {
    const record = await deps.store.findById(id);
    if (!record) throw new NotFoundError("Contract not found");
    if (actor.permissions.includes("contract_read_any")) return record;
    if (record.primaryPayerId === actor.userId) return record;
    const ownerId = await deps.store.findOwnerForUser(actor.userId);
    if (ownerId !== null && record.ownerId === ownerId) return record;
    const parties = await deps.store.listParties(id);
    if (parties.some((party) => party.userId === actor.userId)) return record;
    throw new NotFoundError("Contract not found");
  }

  async function editable(id: string, actor: ReqAuth, permission: string): Promise<ContractRecord> {
    const record = await readable(id, actor);
    if (!actor.permissions.includes(permission)) {
      throw new ForbiddenError(`Requires permission: ${permission}`);
    }
    return record;
  }

  return {
    async list(actor) {
      if (actor.permissions.includes("contract_read_any")) {
        return (await deps.store.list()).map(toSummary);
      }
      const ownerId = await deps.store.findOwnerForUser(actor.userId);
      const all = await deps.store.list();
      const visible: ContractRecord[] = [];
      for (const record of all) {
        if (
          record.primaryPayerId === actor.userId ||
          (ownerId !== null && record.ownerId === ownerId) ||
          (await deps.store.listParties(record.id)).some((party) => party.userId === actor.userId)
        ) {
          visible.push(record);
        }
      }
      return visible.map(toSummary);
    },

    async get(id, actor) {
      return toSummary(await readable(id, actor));
    },

    async create(actor, input) {
      const property = await deps.store.findProperty(input.propertyId);
      if (!property) {
        throw new ValidationFailedError("Property not found", [
          { path: "propertyId", code: "not_found", message: "no such property" },
        ]);
      }
      const ownerId = await deps.store.findOwnerForUser(actor.userId);
      if (!actor.permissions.includes("contract_create") && ownerId !== property.ownerId) {
        throw new ForbiddenError("Requires permission: contract_create");
      }
      const termMonths = monthsBetween(input.startDate, input.endDate ?? null);
      const rows = generateLeaseSchedule({
        startDate: input.startDate,
        termMonths,
        rentKobo: input.rentKobo,
        rentCadenceMonths: input.rentCadenceMonths,
        serviceChargeKobo: input.serviceChargeKobo,
        securityDepositKobo: input.securityDepositKobo,
        agreementFeeKobo: input.agreementFeeKobo,
      });
      const totalKobo = rows.reduce((sum, row) => sum + row.amountKobo, 0);
      const draft: NewContract = {
        kind: "lease",
        propertyId: input.propertyId,
        unitId: input.unitId ?? null,
        ownerId: property.ownerId,
        primaryPayerId: input.primaryPayerId,
        status: "draft",
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        rentKobo: input.rentKobo,
        rentCadenceMonths: input.rentCadenceMonths,
        serviceChargeKobo: input.serviceChargeKobo,
        securityDepositKobo: input.securityDepositKobo,
        agreementFeeKobo: input.agreementFeeKobo,
        totalKobo,
        lateFeePolicy: input.lateFeePolicy,
        lateFeeValue: input.lateFeeValue,
        graceDays: input.graceDays,
        paymentPlan: null,
        installmentCount: null,
        installmentDayOfMonth: null,
        notes: input.notes ?? null,
        createdBy: actor.userId,
      };
      const record = await deps.store.create(draft);
      await deps.store.replaceSchedule(record.id, rows);
      await deps.store.appendEvent({
        contractId: record.id,
        eventType: "contract_created",
        fromStatus: null,
        toStatus: "draft",
        actorId: actor.userId,
        actorRole: actor.roles[0] ?? "staff",
        note: null,
        metadata: { totalKobo, scheduleRows: rows.length },
      });
      return toSummary(record);
    },

    async createSale(actor, input) {
      const property = await deps.store.findProperty(input.propertyId);
      if (!property) {
        throw new ValidationFailedError("Property not found", [
          { path: "propertyId", code: "not_found", message: "no such property" },
        ]);
      }
      const ownerId = await deps.store.findOwnerForUser(actor.userId);
      if (!actor.permissions.includes("contract_create") && ownerId !== property.ownerId) {
        throw new ForbiddenError("Requires permission: contract_create");
      }
      const plan = input.paymentPlan === "installment" ? "installment" : "outright";
      const installmentCount = plan === "installment" ? (input.installmentCount ?? 12) : 1;
      const rows = generateSaleSchedule({
        totalKobo: input.totalKobo,
        depositKobo: input.depositKobo,
        startDate: input.startDate,
        closingDate: input.startDate ?? now().toISOString().slice(0, 10),
        paymentPlan: plan,
        installmentCount,
      });
      const totalKobo = rows.reduce((sum, row) => sum + row.amountKobo, 0);
      const record = await deps.store.create({
        kind: "sale",
        propertyId: input.propertyId,
        unitId: null,
        ownerId: property.ownerId,
        primaryPayerId: input.primaryPayerId,
        status: "draft",
        startDate: input.startDate ?? null,
        endDate: null,
        rentKobo: null,
        rentCadenceMonths: null,
        serviceChargeKobo: null,
        securityDepositKobo: null,
        agreementFeeKobo: null,
        totalKobo,
        lateFeePolicy: "none",
        lateFeeValue: 0,
        graceDays: 3,
        paymentPlan: plan,
        installmentCount: plan === "installment" ? installmentCount : null,
        installmentDayOfMonth: input.installmentDayOfMonth ?? null,
        notes: input.notes ?? null,
        createdBy: actor.userId,
      });
      await deps.store.replaceSchedule(record.id, rows);
      await deps.store.appendEvent({
        contractId: record.id,
        eventType: "contract_created",
        fromStatus: null,
        toStatus: "draft",
        actorId: actor.userId,
        actorRole: actor.roles[0] ?? "staff",
        note: null,
        metadata: { kind: "sale", totalKobo, scheduleRows: rows.length },
      });
      return toSummary(record);
    },

    async patch(id, actor, patch) {
      const record = await editable(id, actor, "contract_update");
      if (Object.keys(patch).length === 0) return toSummary(record);
      const updated = await deps.store.update(id, patch);
      if (patch.serviceChargeKobo !== undefined && record.status === "in_review") {
        const rows = generateLeaseSchedule({
          startDate: record.startDate ?? "1970-01-01",
          termMonths: monthsBetween(record.startDate ?? "1970-01-01", record.endDate),
          rentKobo: record.rentKobo ?? 0,
          rentCadenceMonths: record.rentCadenceMonths ?? 12,
          serviceChargeKobo: updated.serviceChargeKobo ?? 0,
          securityDepositKobo: record.securityDepositKobo ?? 0,
          agreementFeeKobo: record.agreementFeeKobo ?? 0,
        });
        const totalKobo = rows.reduce((sum, row) => sum + row.amountKobo, 0);
        await deps.store.replaceSchedule(id, rows);
        await deps.store.update(id, { totalKobo, outstandingKobo: totalKobo });
        await deps.store.appendEvent({
          contractId: id,
          eventType: "schedule_regenerated",
          fromStatus: record.status,
          toStatus: record.status,
          actorId: actor.userId,
          actorRole: actor.roles[0] ?? "staff",
          note: "service charge changed while in review",
          metadata: { totalKobo },
        });
        updated.totalKobo = totalKobo;
      }
      return toSummary(updated);
    },

    async parties(id, actor) {
      await readable(id, actor);
      return (await deps.store.listParties(id)).map(toParty);
    },

    async addParty(id, actor, input) {
      const record = await editable(id, actor, "contract_create");
      if (!["draft", "in_review"].includes(record.status)) {
        throw new ConflictError("Parties can only be changed while drafting or in review");
      }
      const existing = await deps.store.listParties(id);
      if (input.isPrimary && existing.some((party) => party.isPrimary)) {
        throw new ConflictError("A contract has at most one primary party");
      }
      if (
        input.userId &&
        existing.some(
          (party) =>
            party.userId === input.userId &&
            ["landlord", "co_landlord", "owner_representative"].includes(party.partyRole) &&
            ["tenant", "co_tenant", "subtenant"].includes(input.partyRole),
        )
      ) {
        throw new BusinessRuleError("A user cannot be on both sides of a contract");
      }
      const rows = await deps.store.addParties(id, [input]);
      const party = rows[0];
      if (!party) throw new Error("party insert returned no row");
      return toParty(party);
    },

    async schedule(id, actor) {
      await readable(id, actor);
      return (await deps.store.listSchedule(id)).map(toSchedule);
    },

    async events(id, actor) {
      await readable(id, actor);
      return deps.store.listEvents(id);
    },

    async transition(id, action, actor, reason, context) {
      const record = await editable(
        id,
        actor,
        {
          submit: "contract_update",
          approve: "contract_update",
          activate: "contract_update",
          suspend: "contract_suspend",
          terminate: "contract_terminate",
          renew: "contract_renew",
        }[action],
      );
      const target = TARGET[action];
      try {
        assertTransition(record.status, target);
      } catch {
        throw new ConflictError(`Illegal contract transition: ${record.status} -> ${target}`);
      }
      if ((action === "suspend" || action === "terminate") && !reason) {
        throw new ValidationFailedError("A reason is required", [
          { path: "reason", code: "required", message: "reason is required" },
        ]);
      }
      let successorId: string | null = null;
      if (action === "renew") {
        // A renewal is a successor draft, never an edit to the old terms.
        // On renewal the predecessor is terminal (docs/09 §2).
        const rows = await deps.store.listSchedule(id);
        const successor = await deps.store.create({
          kind: record.kind,
          propertyId: record.propertyId,
          unitId: record.unitId,
          ownerId: record.ownerId,
          primaryPayerId: record.primaryPayerId,
          status: "draft",
          startDate: record.endDate,
          endDate: null,
          rentKobo: record.rentKobo,
          rentCadenceMonths: record.rentCadenceMonths,
          serviceChargeKobo: record.serviceChargeKobo,
          securityDepositKobo: record.securityDepositKobo,
          agreementFeeKobo: record.agreementFeeKobo,
          totalKobo: record.totalKobo,
          lateFeePolicy: record.lateFeePolicy,
          lateFeeValue: record.lateFeeValue,
          graceDays: record.graceDays,
          paymentPlan: record.paymentPlan,
          installmentCount: record.installmentCount,
          installmentDayOfMonth: record.installmentDayOfMonth,
          notes: record.notes,
          createdBy: actor.userId,
        });
        successorId = successor.id;
        await deps.store.replaceSchedule(
          successor.id,
          rows.map((row) => ({
            seq: row.seq,
            kind: row.kind,
            label: row.label ?? row.kind,
            dueDate: row.dueDate,
            amountKobo: row.amountKobo,
            status: "pending" as const,
          })),
        );
        const parties = await deps.store.listParties(id);
        await deps.store.addParties(
          successor.id,
          parties.map((party) => ({
            userId: party.userId ?? undefined,
            partyName: party.partyName,
            partyRole: party.partyRole,
            email: party.email ?? undefined,
            phoneE164: party.phoneE164 ?? undefined,
            isPrimary: party.isPrimary,
          })),
        );
        await deps.store.appendEvent({
          contractId: successor.id,
          eventType: "successor_created",
          fromStatus: null,
          toStatus: "draft",
          actorId: actor.userId,
          actorRole: actor.roles[0] ?? "staff",
          note: reason ?? null,
          metadata: { renewedFromContractId: id },
        });
      }
      const patch: ContractPatch = { status: target };
      if (action === "suspend") patch.suspensionReason = reason ?? null;
      if (action === "terminate") {
        patch.terminationReason = reason ?? null;
        if (record.outstandingKobo > 0) {
          throw new ConflictError("A contract with an outstanding balance cannot be terminated");
        }
      }
      const updated = await deps.store.update(id, patch);
      await deps.store.appendEvent({
        contractId: id,
        eventType: `contract_${action}`,
        fromStatus: record.status,
        toStatus: target,
        actorId: actor.userId,
        actorRole: actor.roles[0] ?? "staff",
        note: reason ?? null,
        metadata: {
          ...(successorId ? { successorContractId: successorId } : {}),
          ...(context ?? {}),
        },
      });
      return { id: updated.id, status: updated.status };
    },
  };
}
