# NetLodge — External Cron Configuration

Vercel Hobby plan limits cron jobs to once-daily frequency. For sub-daily
scheduling (e.g., notification delivery every 5 minutes), use an external
cron service that calls the authenticated cron endpoints.

## Recommended External Cron Services

### Option 1: cron-job.org (free, no credit card)
1. Go to https://cron-job.org
2. Create a free account
3. For each job below, create a cron job with:
   - URL: `https://YOUR_VERCEL_URL/api/cron/ENDPOINT`
   - HTTP method: GET
   - Header: `Authorization: Bearer YOUR_CRON_SECRET`
   - Schedule: as specified below

### Option 2: GitHub Actions (free, uses your repo)
Create `.github/workflows/cron-notification-worker.yml`:
```yaml
name: Notification Worker
on:
  schedule:
    - cron: '*/5 * * * *'
jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -s -X GET \
            -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" \
            https://YOUR_VERCEL_URL/api/cron/notification-worker
```

### Option 3: Upstash QStash (free tier, integrates with Upstash Redis)
Since NetLodge already uses Upstash Redis, QStash is a natural fit.
1. Go to https://console.upstash.com/qstash
2. Add each endpoint URL with the Authorization header
3. Set the schedule

## Cron Jobs Configuration

### High Priority (sub-daily recommended)

| Job | Endpoint | Recommended Schedule | Purpose |
|-----|----------|---------------------|---------|
| Notification Worker | `/api/cron/notification-worker` | Every 5 min (`*/5 * * * *`) | Delivers pending in-app + email notifications |
| Config Activation | `/api/cron/config-activate` | Every 15 min (`*/15 * * * *`) | Activates scheduled config changes |
| Risk Scan | `/api/cron/risk-scan` | Hourly (`0 * * * *`) | Auto-detects risk indicators |

### Daily (can stay on Vercel Hobby)

| Job | Endpoint | Schedule | Purpose | Status |
|-----|----------|----------|---------|--------|
| Reconciliation | `/api/cron/reconciliation` | `0 2 * * *` | Financial reconciliation | STUB — needs implementation |
| Retention | `/api/cron/retention` | `0 5 * * *` | Data retention cleanup | STUB |
| Process Deletions | `/api/cron/process-deletions` | `30 5 * * *` | Process account deletion requests | STUB |
| Saved Searches | `/api/cron/saved-searches` | `0 6 * * *` | Send saved search notifications | STUB |
| Agent Commissions | `/api/cron/process-agent-commissions` | `0 7 * * *` | Process agent commission payouts | STUB |
| Security Drift | `/api/cron/security-drift` | `0 8 * * *` | Security drift detection | STUB |

## Authentication

All cron endpoints require the `CRON_SECRET` environment variable.
The secret is sent as a Bearer token in the Authorization header:

```
Authorization: Bearer YOUR_CRON_SECRET
```

Or as the `x-vercel-cron-auth` header (Vercel native format):

```
x-vercel-cron-auth: Bearer YOUR_CRON_SECRET
```

Both formats are accepted by the cron endpoint authentication code.

## Environment Variables Required

- `CRON_SECRET` — must be set in Vercel project settings (same value used by external cron)
- `SUPABASE_SECRET_KEY` — used by cron endpoints via serviceClient()

## Important Notes

- External cron calls go over HTTPS — the CRON_SECRET prevents unauthorized access
- The notification worker is the most time-sensitive job — deliver every 5 min for good UX
- Config activation and risk scan can run less frequently without user impact
- The 6 stub endpoints should not be called externally until implemented
- Keep `PAYOUTS_ENABLED=false` — no cron job can execute transfers
