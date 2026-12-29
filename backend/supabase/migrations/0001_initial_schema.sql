-- LeadsWine SaaS — Part 02: Initial Database Schema
-- Compatible with Supabase PostgreSQL 15+

create extension if not exists pgcrypto;

-- Shared updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. User profiles (mirrors auth.users created via Google OAuth)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text,
  phone text,
  avatar_url text,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  account_status text not null default 'new' check (
    account_status in ('new', 'pending_approval', 'active', 'suspended', 'rejected')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- 2. Verified IndiaMART seller accounts mapped to a customer
create table if not exists public.seller_accounts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  seller_id text not null check (seller_id ~ '^[0-9]+$'),
  seller_name text,
  verification_method text not null default 'extension_observed_confirm',
  verification_status text not null default 'pending' check (
    verification_status in ('pending', 'verified', 'rejected')
  ),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (customer_id, seller_id)
);

-- Only one customer can hold a VERIFIED mapping to a given IndiaMART seller_id
create unique index if not exists idx_seller_accounts_verified_seller_id
  on public.seller_accounts (seller_id)
  where verification_status = 'verified';

create index if not exists idx_seller_accounts_customer_id
  on public.seller_accounts (customer_id);

create trigger trg_seller_accounts_updated_at
  before update on public.seller_accounts
  for each row execute function public.set_updated_at();

-- 3. Admin approval requests
create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  seller_account_id uuid references public.seller_accounts (id) on delete set null,
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected')
  ),
  note text,
  rejection_reason text,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz
);

create index if not exists idx_approval_requests_status
  on public.approval_requests (status, requested_at desc);

create index if not exists idx_approval_requests_customer_id
  on public.approval_requests (customer_id, requested_at desc);

-- 4. Subscription plans catalog (base ₹1,000/mo, 1 device, scalable)
create table if not exists public.plans (
  id text primary key,
  name text not null,
  description text,
  price_inr integer not null check (price_inr >= 0),
  duration_days integer not null check (duration_days > 0),
  max_devices integer not null default 1 check (max_devices >= 1),
  max_seller_accounts integer not null default 1 check (max_seller_accounts >= 1),
  extra_device_price_inr integer not null default 500 check (extra_device_price_inr >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_plans_updated_at
  before update on public.plans
  for each row execute function public.set_updated_at();

-- 5. Server-enforced UTC subscriptions & renewal history
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  plan_id text not null references public.plans (id),
  status text not null check (
    status in ('active', 'expired', 'suspended', 'cancelled')
  ),
  max_devices integer not null default 1 check (max_devices >= 1),
  price_paid_inr numeric(10, 2) not null default 0,
  starts_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > starts_at),
  renewed_from uuid references public.subscriptions (id) on delete set null,
  suspend_reason text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_subscriptions_customer_status
  on public.subscriptions (customer_id, status, expires_at desc);

create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- 6. Zero-fee Direct UPI QR + UTR payment orders (also supports future Razorpay)
create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  plan_id text not null references public.plans (id),
  duration_days integer not null default 30 check (duration_days > 0),
  extra_devices integer not null default 0 check (extra_devices >= 0),
  amount_inr numeric(10, 2) not null check (amount_inr > 0),
  provider text not null default 'upi_manual' check (
    provider in ('upi_manual', 'upi_auto_email', 'razorpay', 'admin_manual')
  ),
  utr_number text unique,
  status text not null default 'created' check (
    status in ('created', 'submitted', 'verified', 'rejected', 'expired')
  ),
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  rejection_reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_orders_status
  on public.payment_orders (status, created_at desc);

create index if not exists idx_payment_orders_customer_id
  on public.payment_orders (customer_id, created_at desc);

create trigger trg_payment_orders_updated_at
  before update on public.payment_orders
  for each row execute function public.set_updated_at();

-- 7. Enrolled Chrome devices (prevents license/account sharing)
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  device_id_hash text not null,
  device_label text,
  extension_version text,
  status text not null default 'active' check (status in ('active', 'revoked')),
  enrolled_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (customer_id, device_id_hash)
);

create index if not exists idx_devices_customer_active
  on public.devices (customer_id, status);

-- 8. Short-lived one-time pairing codes (fallback to link unpacked extension)
create table if not exists public.pairing_codes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_pairing_codes_customer
  on public.pairing_codes (customer_id, expires_at desc);

-- 9. Remote extension settings (mirrors DEFAULT_SETTINGS in extension/src/shared/core.js)
create table if not exists public.extension_settings (
  customer_id uuid primary key references public.profiles (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  version bigint not null default 1,
  updated_by text not null default 'system' check (
    updated_by in ('system', 'client_web', 'extension', 'admin')
  ),
  updated_at timestamptz not null default now()
);

create trigger trg_extension_settings_updated_at
  before update on public.extension_settings
  for each row execute function public.set_updated_at();

-- 10. Idempotent lead activity events
create table if not exists public.lead_events (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  seller_id text,
  device_id uuid references public.devices (id) on delete set null,
  idempotency_key text not null,
  lead_ref text not null,
  product text,
  country text,
  quantity numeric,
  event_type text not null check (
    event_type in (
      'captured',
      'matched',
      'rejected',
      'contact_requested',
      'contact_success',
      'contact_failed'
    )
  ),
  result_reason text,
  occurred_at timestamptz not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (customer_id, idempotency_key)
);

create index if not exists idx_lead_events_customer_time
  on public.lead_events (customer_id, occurred_at desc);

create index if not exists idx_lead_events_type_time
  on public.lead_events (event_type, occurred_at desc);

-- 11. Aggregated daily metrics (keeps free-tier DB tiny & dashboards instant)
create table if not exists public.daily_metrics (
  customer_id uuid not null references public.profiles (id) on delete cascade,
  metric_date date not null,
  captured_count integer not null default 0,
  matched_count integer not null default 0,
  rejected_count integer not null default 0,
  contact_requested_count integer not null default 0,
  contact_success_count integer not null default 0,
  contact_failed_count integer not null default 0,
  last_balance jsonb,
  updated_at timestamptz not null default now(),
  primary key (customer_id, metric_date)
);

-- 12. Notifications (customer & admin)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles (id) on delete cascade,
  is_admin boolean not null default false,
  type text not null,
  title text not null,
  body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_recipient
  on public.notifications (recipient_id, created_at desc);

create index if not exists idx_notifications_admin_unread
  on public.notifications (is_admin, read_at, created_at desc)
  where is_admin = true;

-- 13. Immutable audit logs for admin & system actions
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_email text,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at
  on public.audit_logs (created_at desc);

create index if not exists idx_audit_logs_target
  on public.audit_logs (target_type, target_id, created_at desc);

-- 14. Extension release metadata (points to private Storage zip)
create table if not exists public.app_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  storage_path text not null,
  changelog text,
  is_latest boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_app_releases_single_latest
  on public.app_releases (is_latest)
  where is_latest = true;
