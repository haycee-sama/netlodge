# NetLodge

Verified student accommodation in Nigeria. Book the actual room you'll live in — not just the building.

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack)
- **Language:** TypeScript 5
- **Styling:** Tailwind CSS 4 + shadcn/ui
- **Database:** Supabase (PostgreSQL + RLS + RPCs)
- **Auth:** Supabase Auth with RBAC/PBAC/ABAC/ReBAC authorization
- **Storage:** Cloudinary (image uploads with signed URLs)
- **Payments:** Paystack (test mode)
- **Cache:** Upstash Redis (rate limiting)
- **Realtime:** Supabase Realtime (notifications)

## User Roles

- **Student** — searches for and books accommodation
- **Landlord** — owns/manages properties and units
- **Agent** — manages properties on behalf of landlords (delegated scope)
- **Referrer** — earns commission on referred student bookings
- **Support Admin** — customer support
- **Operations Admin** — marketplace operations
- **Verification Officer** — KYC and property verification
- **Finance Admin** — financial reconciliation and payouts
- **Risk/Fraud Admin** — fraud monitoring
- **Super Admin** — full platform administration

## Landlord Frontend

42 API routes, 18 dashboard pages:

- Dashboard, Onboarding, Properties (CRUD + photos + facilities), Units (CRUD + facilities + occupants)
- Bookings (list + detail + check-in/check-out), Availability, Transactions (ledger + CSV export)
- Payouts (overview cards + request), Bank Details, Agents (search + assign + approve/revoke)
- Verification (case creation + document upload), Reports (charts + stats)
- Messages, Reviews, Support, Notifications, Referrals (code + share + tracking)
- Profile, Settings (notification preferences)

## Getting Started

```bash
# Install dependencies
bun install

# Set up environment variables
cp .env.example .env.local
# Fill in Supabase, Cloudinary, Paystack, Upstash credentials

# Run development server
bun run dev

# Build for production
bun run build
```

## Environment Variables

See `.env.example` for all required variables.

## License

Proprietary — NetLodge

---

Author: haycee-sama <collinsagu2019@gmail.com>
