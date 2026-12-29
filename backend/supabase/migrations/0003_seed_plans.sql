-- LeadsWine SaaS — Seed Default Plans
-- Base plan: ₹1,000 / 30 days / 1 Chrome device (+₹500 per extra device, editable in Admin Panel)

insert into public.plans (
  id, name, description, price_inr, duration_days, max_devices, max_seller_accounts, extra_device_price_inr, is_active
)
values
  (
    'starter_1d',
    'Starter Plan',
    'Full LeadsWine IndiaMART extension access for 1 Chrome device with remote filters & dashboard.',
    1000,
    30,
    1,
    1,
    500,
    true
  ),
  (
    'team_2d',
    'Dual Device Plan',
    'LeadsWine access for up to 2 Chrome devices under one seller account.',
    1500,
    30,
    2,
    1,
    500,
    true
  )
on conflict (id) do nothing;
