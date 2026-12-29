# LeadsWine SaaS

Multi-customer subscription-based SaaS platform for the LeadsWine IndiaMART Chrome Extension.

## Structure (Strictly Separated)

- `extension/` — Chrome Extension source code (keep this **private**). Builds minified/obfuscated distributable `.zip` into `extension/dist/`.
- `client/` — Standalone Client Website (marketing landing page, download portal, Google Login, UPI payment flow, remote filter management, lead analytics dashboard). Deployed on its own origin/URL.
- `admin/` — Standalone Admin Panel (approval queue, payment verification, customer & subscription lifecycle, device revocation, lead activity monitoring, audit logs). Deployed on a completely separate origin/URL.
- `backend/` — Shared backend database schema, Row-Level Security (RLS) policies, and Supabase Edge Functions.

## Zero-Cost Stack

- **Backend, Database & Auth**: Supabase Free Tier (Postgres + Google OAuth + RLS + Edge Functions)
- **Hosting (Client & Admin)**: Cloudflare Pages Free Tier (2 separate projects — see [docs/cloudflare-deploy.md](docs/cloudflare-deploy.md))
- **Payments**: Direct UPI QR + UTR Verification (0% gateway fee; optional Google Apps Script bank-alert auto-matcher)
- **Extension Distribution**: Direct authenticated `.zip` download (skips Chrome Web Store \$5 fee until launch revenue)

## Development Plan

See [`../Plan/`](../Plan/) for the 10-part step-by-step development plan.
