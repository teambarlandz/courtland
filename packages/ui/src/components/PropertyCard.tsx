// packages/ui/src/property/PropertyCard.tsx — listing card. No image => no alt
// problem; when an image is present, alt is REQUIRED (docs/roadmap Phase 7).
import type { ReactNode } from "react";
import { cn } from "./utils.ts";

interface PropertyCardProps {
  href: string;
  title: string;
  location?: string;
  image?: { src: string; alt: string };
  price?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function PropertyCard({
  href,
  title,
  location,
  image,
  price,
  className,
  children,
}: PropertyCardProps) {
  return (
    <article className={cn("card", className)}>
      <a href={href} className="card-link">
        {image ? (
          <img
            src={image.src}
            alt={image.alt}
            loading="lazy"
            decoding="async"
            width={600}
            height={400}
          />
        ) : null}
        <h2>{title}</h2>
        {location ? <p className="location">{location}</p> : null}
        {price ?? null}
        {children ?? null}
      </a>
    </article>
  );
}
