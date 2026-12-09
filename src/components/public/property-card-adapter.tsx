"use client";

import * as React from "react";
import Link from "next/link";
import { SafeImage } from "@/components/shared/safe-image";
import { MapPin, DoorOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { VerificationBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { SavedButton } from "@/components/public/saved-button";
import type { PropertyWithRelations } from "@/lib/supabase/property-service";
import type { Property, VerificationStatus, PropertyStatus } from "@/lib/types";
import { formatNgn } from "@/lib/utils/format";

/**
 * Adapts a Supabase property (PropertyWithRelations) to the existing PropertyCard UI.
 * Converts the Supabase row shape into the domain Property type used by PropertyCard.
 *
 * If `property.slug` is missing (test/seed rows sometimes have null slugs),
 * the card falls back to linking to the listing page search instead of
 * producing a broken `/properties/undefined` URL.
 */
export function PropertyCardAdapter({ property }: { property: PropertyWithRelations }) {
  // Compute the detail URL — if the property has no slug (test/seed rows
  // that bypassed the slug filter), fall back to the listing page so the
  // link never points to /properties/undefined.
  const detailHref = property.slug
    ? `/properties/${property.slug}`
    : "/properties";

  // Convert Supabase row to domain type
  const domainProperty: Property = {
    id: property.id,
    slug: property.slug,
    landlordId: property.landlord_id ?? "",
    agentIds: [],
    name: property.name,
    description: property.description,
    type: property.type as Property["type"],
    status: property.status as PropertyStatus,
    verificationStatus: property.verification_status as VerificationStatus,
    city: property.city,
    state: property.state,
    neighbourhoodId: property.neighbourhood_id ?? "",
    universityId: property.university_id ?? "",
    publicAddressLine: property.public_address_line,
    privateAddressLine: property.private_address_line ?? "",
    latitude: property.latitude ?? null,
    longitude: property.longitude ?? null,
    facilities: (property.property_facilities ?? []).map((f) => f.facility as Property["facilities"][0]),
    rules: [],
    images: [],
    totalFloors: property.total_floors,
    totalUnits: property.total_units,
    availableUnits: property.available_units ?? 0,
    occupiedUnits: property.occupied_units ?? 0,
    heldUnits: property.held_units ?? 0,
    priceFromKobo: property.price_from_kobo,
    priceToKobo: property.price_to_kobo || property.price_from_kobo,
    createdAt: property.created_at,
    updatedAt: property.updated_at,
  };

  // Get cover image (first image or fallback)
  const coverImage = property.property_images?.[0];
  const universityName = property.universities?.name;

  return (
    <Card className="group overflow-hidden rounded-[1.35rem] border-border/70 bg-card p-0 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-primary/25 hover:shadow-[0_20px_48px_-28px_rgba(8,38,31,.55)]">
      <Link
        href={detailHref}
        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-primary/10 via-muted to-accent/30">
          {coverImage?.public_url ? (
            <SafeImage
              src={coverImage.public_url}
              alt={coverImage.alt_text || property.name}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <DoorOpen className="h-8 w-8" aria-hidden />
            </div>
          )}
          <div className="absolute left-3 top-3 flex gap-1.5">
            <VerificationBadge status={domainProperty.verificationStatus} />
            {(property.available_units ?? 0) > 0 && (
              <Badge className="bg-background/90 text-foreground">
                {property.available_units ?? 0} available
              </Badge>
            )}
          </div>
          {/* Save button overlay */}
          <div className="absolute right-3 top-3">
            <SavedButton propertyId={property.id} />
          </div>
        </div>
      </Link>
      <CardContent className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={detailHref}
            className="font-display text-base font-semibold leading-tight tracking-tight hover:text-primary hover:underline"
          >
            {property.name}
          </Link>
          <Price
            minKobo={property.price_from_kobo}
            maxKobo={property.price_to_kobo || property.price_from_kobo}
            compact
            fromLabel
            suppressFromOnRange
            period="/yr"
            className="shrink-0"
          />
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <MapPin className="h-3.5 w-3.5" aria-hidden />
          {property.public_address_line}
          {universityName && <span className="text-muted-foreground/70">· {universityName}</span>}
        </p>
        {(property.property_facilities ?? []).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {(property.property_facilities ?? []).slice(0, 3).map((f) => (
              <Badge key={f.facility} variant="secondary" className="font-normal capitalize">
                {f.facility.replace(/_/g, " ")}
              </Badge>
            ))}
            {(property.property_facilities ?? []).length > 3 && (
              <Badge variant="outline" className="font-normal">
                +{(property.property_facilities ?? []).length - 3}
              </Badge>
            )}
          </div>
        )}
      </CardContent>
      <CardFooter className="border-t border-border/70 bg-muted/20 px-5 py-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <DoorOpen className="h-3.5 w-3.5" aria-hidden />
          {property.total_units} {property.total_units === 1 ? "unit" : "units"}
          {(property.available_units ?? 0) > 0 && (
            <span className="text-muted-foreground/70">· {property.available_units} available</span>
          )}
        </span>
      </CardFooter>
    </Card>
  );
}
