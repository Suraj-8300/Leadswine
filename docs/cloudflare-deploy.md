# Deploying LeadsWine on Cloudflare Pages (₹0 Cost)

Deploy `client/` and `admin/` as **two completely separate Cloudflare Pages projects** so they have separate URLs, origins, and security headers — while sharing the same Supabase backend.

---

## Project 1 — Client Website (`leadswine`)

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → Connect your **private** GitHub repo.
2. Build settings:
   - **Project name:** `leadswine` (gives `https://leadswine.pages.dev`)
   - **Root directory:** `client`
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Environment variables (Production):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_UPI_VPA`
   - `VITE_UPI_PAYEE_NAME` (`LeadsWine`)
   - `VITE_BASE_PRICE_INR` (`1000`)
4. Deploy!

---

## Project 2 — Admin Panel (`lw-admin-<private>`)

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → Connect the same **private** GitHub repo.
2. Build settings:
   - **Project name:** choose a non-obvious name, e.g. `lw-admin-panel-9x` (gives `https://lw-admin-panel-9x.pages.dev`)
   - **Root directory:** `admin`
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Environment variables (Production):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy!
   - `admin/public/_headers` automatically adds `X-Robots-Tag: noindex, nofollow, noarchive` so search engines never index the admin URL.
5. **Recommended Free Extra Security:** Enable **Cloudflare Zero Trust → Access** (free up to 50 users) in front of the Admin Panel domain, allowing only your admin Gmail via one-time PIN or Google SSO.

---

## Update Google OAuth Redirect URLs

In **Supabase → Authentication → URL Configuration → Redirect URLs**, add:
- `https://leadswine.pages.dev/app`
- `https://lw-admin-panel-9x.pages.dev`
- `https://<your-chrome-extension-id>.chromiumapp.org/supabase-auth`
