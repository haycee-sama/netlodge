import * as React from "react";
import { cn } from "@/lib/utils";
import { formatNgn, formatNgnCompact } from "@/lib/utils/format";

interface PriceProps {
  /** Amount in kobo. Mutually exclusive with minKobo/maxKobo. */
  kobo?: number;
  /**
   * Minimum amount in kobo. When provided alongside maxKobo, the component
   * renders a range. If minKobo === maxKobo, renders a singular price.
   * If maxKobo is omitted, renders minKobo as a singular price.
   */
  minKobo?: number;
  /** Maximum amount in kobo. When different from minKobo, renders "min – max". */
  maxKobo?: number;
  /** Compact format, e.g. ₦1.2M. */
  compact?: boolean;
  /** Show "from" prefix — useful for property price-from labels. */
  fromLabel?: boolean;
  /**
   * When true and minKobo !== maxKobo, the range is shown WITHOUT a "from"
   * prefix (e.g. "₦350K – ₦480K/yr"). When false (default) and fromLabel is
   * also true, a range shows as "from ₦350K – ₦480K/yr". Override this only
   * if you want ranges to suppress the "from" label (cleaner UX).
   */
  suppressFromOnRange?: boolean;
  /** Period label shown after the amount, e.g. "/year". */
  period?: string;
  className?: string;
  /** Apply brand gradient to the amount. */
  gradient?: boolean;
}

/**
 * Price display component.
 *
 * Three modes:
 * 1. Singular: `<Price kobo={45000000} />` → "₦450,000"
 * 2. Singular via min: `<Price minKobo={45000000} />` → "₦450,000"
 * 3. Range: `<Price minKobo={42000000} maxKobo={65000000} />` → "₦420,000 – ₦650,000"
 *    (if min === max, falls back to singular automatically)
 *
 * The range mode is used for property cards where rooms have different
 * prices. When all rooms are the same price, min === max and the user
 * sees a clean singular price instead of a redundant "₦350K – ₦350K".
 */
export function Price({
  kobo,
  minKobo,
  maxKobo,
  compact = false,
  fromLabel = false,
  suppressFromOnRange = false,
  period,
  className,
  gradient = false,
}: PriceProps) {
  // Normalize: if `kobo` is supplied, treat it as both min and max (singular).
  const min = minKobo ?? kobo ?? 0;
  const max = maxKobo ?? kobo ?? min;
  const isRange = min !== max;

  const fmt = (v: number) => (compact ? formatNgnCompact(v) : formatNgn(v));
  const showFromLabel = fromLabel && !(isRange && suppressFromOnRange);

  return (
    <span className={cn("inline-flex items-baseline gap-1", className)}>
      {showFromLabel && (
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          from
        </span>
      )}
      <span
        className={cn(
          "font-display font-bold tracking-tight tabular-nums",
          gradient && "text-gradient-brand",
        )}
      >
        {isRange ? `${fmt(min)} – ${fmt(max)}` : fmt(min)}
      </span>
      {period && <span className="text-xs text-muted-foreground">{period}</span>}
    </span>
  );
}
