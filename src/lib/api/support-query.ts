/** Shared support ticket list query builder — used by requester and staff endpoints. */
import { createTypedClient } from "@/lib/supabase/typed-server";
import type { Database } from "@/lib/supabase/database.types";

export type TicketRow = Database["public"]["Tables"]["support_tickets"]["Row"];

export interface TicketWithRelations extends TicketRow {
  properties?: { id: string; name: string; slug: string } | null;
  bookings?: { id: string; reference: string } | null;
}

/**
 * Build a Supabase query for support_tickets with standard relations.
 * Caller is responsible for adding .eq() / .in() / .order() / .range() filters.
 */
export function ticketQuery() {
  // We use the typed client but cast to any for the select() string because
  // the nested relations are simpler to express as a string than as typed
  // objects, and the typed client returns untyped data for string selects.
  return null; // placeholder — actual query built inline in each route.
}
