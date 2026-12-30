-- LeadsWine SaaS — Superadmin Protection
-- Makes surajdhere0000@gmail.com a permanent, non-removable superadmin.
-- Any admin or superadmin can promote/remove regular admins, but NEVER superadmin.

-- 1. Expand role constraint to include 'superadmin'
alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('customer', 'admin', 'superadmin'));

-- 2. Update is_admin() so both 'admin' and 'superadmin' have admin access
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
      and role in ('admin', 'superadmin')
  );
$$;

-- 3. Add is_superadmin() helper
create or replace function public.is_superadmin()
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
      and role = 'superadmin'
  );
$$;

-- 4. Hard-protect permanent superadmin against demotion, suspension, or email change
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Permanent superadmin protection (applies even to service_role / other admins)
  if old.role = 'superadmin' or lower(old.email) = 'surajdhere0000@gmail.com' then
    if new.role is distinct from 'superadmin' then
      raise exception 'Forbidden: permanent superadmin cannot be demoted or removed';
    end if;
    if new.account_status in ('suspended', 'rejected') then
      raise exception 'Forbidden: permanent superadmin cannot be suspended';
    end if;
    if lower(new.email) is distinct from lower(old.email) then
      raise exception 'Forbidden: permanent superadmin email cannot be changed';
    end if;
  end if;

  -- Non-admins cannot escalate themselves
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

  -- Prevent promoting anyone else to superadmin via client context
  if new.role = 'superadmin' and old.role is distinct from 'superadmin' and lower(new.email) <> 'surajdhere0000@gmail.com' then
    raise exception 'Forbidden: only the permanent owner account can hold superadmin role';
  end if;

  return new;
end;
$$;

-- 5. Promote permanent owner account to superadmin
update public.profiles
set role = 'superadmin',
    account_status = 'active'
where lower(email) = 'surajdhere0000@gmail.com';
