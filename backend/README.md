# LeadsWine Backend (Supabase Free Tier)

Shared PostgreSQL database, Auth (Google OAuth), Row-Level Security (RLS), and Edge Functions for:
- `client/` (Client Website)
- `admin/` (Admin Panel)
- `extension/` (Chrome Extension)

## Migrations
Run in order in the Supabase SQL Editor (or via `supabase db push`):
1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_and_functions.sql`
3. `supabase/migrations/0003_seed_plans.sql`

## Required Secrets (Edge Functions)
```bash
supabase secrets set \
  ENTITLEMENT_SIGNING_SECRET="<random-64-hex-string>" \
  ADMIN_BOOTSTRAP_EMAIL="your-admin-gmail@gmail.com" \
  PAYMENT_WEBHOOK_SECRET="<random-64-hex-string>"
```

## Promoting Your Admin Account
After signing in once with your Google account:
```sql
update public.profiles set role = 'admin', account_status = 'active'
where email = 'your-admin-gmail@gmail.com';
```

## Private Extension Storage Bucket
Create a **private** Storage bucket named `extension-releases` and upload your obfuscated `leadswine-vX.Y.Z.zip` there. Insert a row into `public.app_releases` with `is_latest = true`.
