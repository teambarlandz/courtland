// packages/ui/src/property/PriceTag.tsx — kobo price + optional cadence.
import { formatNaira } from "@courtland/utils";
import { cn } from "./utils.ts";

interface PriceTagProps {
  kobo: number;
  cadence?: string;
  className?: string;
}

export function PriceTag({ kobo, cadence, className }: PriceTagProps) {
  return (
    <span className={cn("money", className)}>
      {formatNaira(BigInt(kobo))}
      {cadence ? <span className="price-cadence">/{cadence}</span> : null}
    </span>
  );
}
