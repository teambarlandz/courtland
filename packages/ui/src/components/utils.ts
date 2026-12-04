// packages/ui/src/utils.ts — class-name merge (docs/roadmap Phase 7 cn()).
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
