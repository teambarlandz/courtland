// services/properties/publish.ts — the property lifecycle state machine
// (docs/04 lifecycle, docs/08 §10 Properties). The database remains the final
// authority; this function makes the API's refusal a 422 with a readable
// transition name instead of a raw check violation.
import type { PropertyStatus } from "@courtland/types";
import { BusinessRuleError } from "../../lib/errors.ts";

export type PropertyAction = "submit" | "withdraw" | "publish" | "reject";

const TRANSITIONS: Record<
  PropertyAction,
  { from: readonly PropertyStatus[]; to: PropertyStatus; label: string }
> = {
  submit: { from: ["draft"], to: "in_review", label: "submit for review" },
  withdraw: {
    from: ["draft", "in_review", "published", "let_agreed", "under_offer"],
    to: "withdrawn",
    label: "withdraw",
  },
  publish: { from: ["in_review"], to: "published", label: "publish" },
  reject: { from: ["in_review"], to: "draft", label: "reject" },
};

export function transitionFor(current: PropertyStatus, action: PropertyAction): PropertyStatus {
  const rule = TRANSITIONS[action];
  if (!rule.from.includes(current)) {
    throw new BusinessRuleError(
      `Cannot ${rule.label} a property in status "${current}" (allowed: ${rule.from.join(", ")})`,
    );
  }
  return rule.to;
}
