import { formatNaira } from "@courtland/utils";

export function priceLabel(kobo: number, cadence?: string): string {
  return cadence ? `${formatNaira(BigInt(kobo))}/${cadence}` : formatNaira(BigInt(kobo));
}
