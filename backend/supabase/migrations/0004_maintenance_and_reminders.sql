-- LeadsWine SaaS — Maintenance, Retention & Expiry Reminders
-- Keeps Supabase Free Tier (500 MB) fast and notifies customers before expiry.

create or replace function public.prune_old_lead_events(p_days integer default 60)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.lead_events
  where occurred_at < now() - make_interval(days => greatest(7, p_days));
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_old_lead_events(integer) from public, anon, authenticated;

create or replace function public.create_expiry_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer := 0;
  v_row record;
  v_type text;
  v_title text;
  v_days_left integer;
begin
  for v_row in
    select s.id, s.customer_id, s.expires_at,
           ceil(extract(epoch from (s.expires_at - now())) / 86400.0)::integer as days_left
    from public.subscriptions s
    where s.status = 'active'
      and s.expires_at > now()
      and s.expires_at <= now() + interval '7 days'
  loop
    v_days_left := v_row.days_left;
    if v_days_left <= 1 then
      v_type := 'expiry_reminder_1d';
      v_title := 'Subscription Expiring Tomorrow';
    elsif v_days_left <= 7 then
      v_type := 'expiry_reminder_7d';
      v_title := 'Subscription Expiring Soon';
    else
      continue;
    end if;

    if not exists (
      select 1
      from public.notifications n
      where n.recipient_id = v_row.customer_id
        and n.type = v_type
        and n.created_at > now() - interval '6 days'
    ) then
      insert into public.notifications (recipient_id, is_admin, type, title, body)
      values (
        v_row.customer_id,
        false,
        v_type,
        v_title,
        format(
          'Your LeadsWine subscription expires on %s (%s day(s) left). Renew via UPI to avoid interruption.',
          to_char(v_row.expires_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI IST'),
          v_days_left
        )
      );
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.create_expiry_reminders() from public, anon, authenticated;
