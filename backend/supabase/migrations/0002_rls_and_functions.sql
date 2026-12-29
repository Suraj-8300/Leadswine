-- LeadsWine SaaS — Part 02: Functions, Triggers & Row-Level Security (RLS)

-- ============================================================
-- Helper: is_admin()
-- ============================================================
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- ============================================================
-- Trigger: auto-create profile + default settings on signup
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(excluded.full_name, public.profiles.full_name),
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url);

  insert into public.extension_settings (customer_id, settings, version, updated_by)
  values (new.id, '{}'::jsonb, 1, 'system')
  on conflict (customer_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Trigger: block non-admins from escalating role/status
-- ============================================================
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Forbidden: cannot modify role';
    end if;
    if new.account_status is distinct from old.account_status then
      raise exception 'Forbidden: cannot modify account_status';
    end if;
    if new.email is distinct from old.email then
      raise exception 'Forbidden: cannot modify email';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_no_escalation on public.profiles;
create trigger trg_profiles_no_escalation
  before update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

-- ============================================================
-- Trigger: roll up lead_events into daily_metrics (IST date)
-- ============================================================
create or replace function public.rollup_lead_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date date := (new.occurred_at at time zone 'Asia/Kolkata')::date;
begin
  insert into public.daily_metrics (
    customer_id,
    metric_date,
    captured_count,
    matched_count,
    rejected_count,
    contact_requested_count,
    contact_success_count,
    contact_failed_count,
    updated_at
  )
  values (
    new.customer_id,
    v_date,
    case when new.event_type = 'captured' then 1 else 0 end,
    case when new.event_type = 'matched' then 1 else 0 end,
    case when new.event_type = 'rejected' then 1 else 0 end,
    case when new.event_type = 'contact_requested' then 1 else 0 end,
    case when new.event_type = 'contact_success' then 1 else 0 end,
    case when new.event_type = 'contact_failed' then 1 else 0 end,
    now()
  )
  on conflict (customer_id, metric_date) do update
    set captured_count = public.daily_metrics.captured_count + excluded.captured_count,
        matched_count = public.daily_metrics.matched_count + excluded.matched_count,
        rejected_count = public.daily_metrics.rejected_count + excluded.rejected_count,
        contact_requested_count = public.daily_metrics.contact_requested_count + excluded.contact_requested_count,
        contact_success_count = public.daily_metrics.contact_success_count + excluded.contact_success_count,
        contact_failed_count = public.daily_metrics.contact_failed_count + excluded.contact_failed_count,
        updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_lead_events_rollup on public.lead_events;
create trigger trg_lead_events_rollup
  after insert on public.lead_events
  for each row execute function public.rollup_lead_event();

-- ============================================================
-- Atomic RPC: verify payment order & activate/extend subscription
-- Called ONLY by service_role Edge Functions (admin verify, webhook)
-- ============================================================
create or replace function public.activate_subscription_from_order(
  p_order_id uuid,
  p_actor_id uuid default null,
  p_actor_email text default 'system'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.payment_orders%rowtype;
  v_plan public.plans%rowtype;
  v_existing public.subscriptions%rowtype;
  v_starts_at timestamptz;
  v_expires_at timestamptz;
  v_max_devices integer;
  v_sub_id uuid;
begin
  select * into v_order
  from public.payment_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Payment order not found';
  end if;

  if v_order.status = 'verified' then
    return jsonb_build_object('ok', true, 'already_verified', true, 'order_id', v_order.id);
  end if;

  if v_order.status not in ('created', 'submitted') then
    raise exception 'Order status % cannot be verified', v_order.status;
  end if;

  select * into v_plan from public.plans where id = v_order.plan_id;
  if not found then
    raise exception 'Plan not found: %', v_order.plan_id;
  end if;

  select * into v_existing
  from public.subscriptions
  where customer_id = v_order.customer_id
    and status = 'active'
    and expires_at > now()
  order by expires_at desc
  limit 1;

  v_starts_at := now();
  if found then
    v_expires_at := v_existing.expires_at + make_interval(days => v_order.duration_days);
    v_max_devices := greatest(v_existing.max_devices, v_plan.max_devices + v_order.extra_devices);
  else
    v_expires_at := now() + make_interval(days => v_order.duration_days);
    v_max_devices := v_plan.max_devices + v_order.extra_devices;
  end if;

  update public.payment_orders
  set status = 'verified',
      verified_by = p_actor_id,
      verified_at = now()
  where id = v_order.id;

  insert into public.subscriptions (
    customer_id, plan_id, status, max_devices, price_paid_inr,
    starts_at, expires_at, renewed_from, created_by
  )
  values (
    v_order.customer_id, v_order.plan_id, 'active', v_max_devices, v_order.amount_inr,
    v_starts_at, v_expires_at, v_existing.id, p_actor_id
  )
  returning id into v_sub_id;

  update public.profiles
  set account_status = 'active'
  where id = v_order.customer_id
    and account_status <> 'suspended';

  insert into public.notifications (recipient_id, is_admin, type, title, body)
  values (
    v_order.customer_id,
    false,
    'subscription_activated',
    'Subscription Activated',
    format(
      'Payment %s verified. Your LeadsWine access is active until %s (%s device(s)).',
      v_order.order_code,
      to_char(v_expires_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI IST'),
      v_max_devices
    )
  );

  insert into public.audit_logs (actor_id, actor_email, action, target_type, target_id, details)
  values (
    p_actor_id,
    coalesce(p_actor_email, 'system'),
    'payment_verified_subscription_activated',
    'payment_order',
    v_order.id::text,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'customer_id', v_order.customer_id,
      'subscription_id', v_sub_id,
      'amount_inr', v_order.amount_inr,
      'utr_number', v_order.utr_number,
      'duration_days', v_order.duration_days,
      'max_devices', v_max_devices,
      'expires_at', v_expires_at
    )
  );

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order.id,
    'subscription_id', v_sub_id,
    'expires_at', v_expires_at,
    'max_devices', v_max_devices
  );
end;
$$;

revoke all on function public.activate_subscription_from_order(uuid, uuid, text) from public, anon, authenticated;

-- ============================================================
-- Maintenance: expire overdue subscriptions & prune old events
-- ============================================================
create or replace function public.expire_overdue_subscriptions()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.subscriptions
  set status = 'expired'
  where status = 'active'
    and expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.expire_overdue_subscriptions() from public, anon, authenticated;

-- ============================================================
-- Enable RLS on ALL tables
-- ============================================================
alter table public.profiles enable row level security;
alter table public.seller_accounts enable row level security;
alter table public.approval_requests enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payment_orders enable row level security;
alter table public.devices enable row level security;
alter table public.pairing_codes enable row level security;
alter table public.extension_settings enable row level security;
alter table public.lead_events enable row level security;
alter table public.daily_metrics enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.app_releases enable row level security;

-- profiles
create policy profiles_select_own_or_admin on public.profiles
  for select using (id = auth.uid() or public.is_admin());

create policy profiles_update_own on public.profiles
  for update using (id = auth.uid())
  with check (id = auth.uid());

-- seller_accounts
create policy seller_accounts_select_own_or_admin on public.seller_accounts
  for select using (customer_id = auth.uid() or public.is_admin());

-- approval_requests
create policy approval_requests_select_own_or_admin on public.approval_requests
  for select using (customer_id = auth.uid() or public.is_admin());

-- plans (publicly readable for pricing page; admin manages via service_role/policy)
create policy plans_select_active_or_admin on public.plans
  for select using (is_active = true or public.is_admin());

create policy plans_admin_all on public.plans
  for all using (public.is_admin()) with check (public.is_admin());

-- subscriptions
create policy subscriptions_select_own_or_admin on public.subscriptions
  for select using (customer_id = auth.uid() or public.is_admin());

-- payment_orders
create policy payment_orders_select_own_or_admin on public.payment_orders
  for select using (customer_id = auth.uid() or public.is_admin());

-- devices
create policy devices_select_own_or_admin on public.devices
  for select using (customer_id = auth.uid() or public.is_admin());

-- pairing_codes (never exposed directly; Edge Function manages)
create policy pairing_codes_admin_read on public.pairing_codes
  for select using (public.is_admin());

-- extension_settings
create policy extension_settings_select_own_or_admin on public.extension_settings
  for select using (customer_id = auth.uid() or public.is_admin());

-- lead_events
create policy lead_events_select_own_or_admin on public.lead_events
  for select using (customer_id = auth.uid() or public.is_admin());

-- daily_metrics
create policy daily_metrics_select_own_or_admin on public.daily_metrics
  for select using (customer_id = auth.uid() or public.is_admin());

-- notifications
create policy notifications_select_own_or_admin on public.notifications
  for select using (
    recipient_id = auth.uid()
    or (is_admin = true and public.is_admin())
  );

create policy notifications_update_read_own_or_admin on public.notifications
  for update using (
    recipient_id = auth.uid()
    or (is_admin = true and public.is_admin())
  )
  with check (
    recipient_id = auth.uid()
    or (is_admin = true and public.is_admin())
  );

-- audit_logs (admin read-only; writes only via service_role)
create policy audit_logs_admin_select on public.audit_logs
  for select using (public.is_admin());

-- app_releases (authenticated users can view latest metadata)
create policy app_releases_select_auth on public.app_releases
  for select using (auth.uid() is not null or public.is_admin());
