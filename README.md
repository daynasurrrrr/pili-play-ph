# Pili Play PH

A mobile-first storefront and owner dashboard for Pili Play PH. The public site and seller-only information use separate database access policies: customers can browse approved catalog details and availability labels, while inventory quantities, costs, orders and expenses require an authenticated shop-admin account.

## Current status

The site starts in **setup mode**: there are no products and no order requests can be submitted until a Supabase project is configured and Faye adds approved items. Do not publish sales before the shipment quantities, photos, prices, warnings and preview shortlist are verified.

Public site: `https://daynasurrrrr.github.io/pili-play-ph/`

Owner dashboard: `https://daynasurrrrr.github.io/pili-play-ph/#/admin`

## Supabase setup

**Before going live, follow the [secure setup and release checklist](docs/SECURE_SETUP.md).** Both SQL migrations, Turnstile and the guest Edge Function are required. The original public order RPC is intentionally disabled by migration 002.

1. Create a Supabase project at [supabase.com/dashboard](https://supabase.com/dashboard). Save the database password somewhere private.
2. In **SQL Editor**, run `supabase/migrations/202612290001_initial.sql` in full, then `supabase/migrations/202612290002_security.sql` in full. This creates the tables, admin-only row policies, safe public availability functions, order-request and reservation functions, and the product photo bucket.
3. In **Authentication → Providers → Email**, enable email/password sign-in and turn off public sign-ups.
4. In **Authentication → Users**, create Faye's user with a strong password. Then run this in SQL Editor, replacing the email with the exact admin email:

   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where email = 'faye@example.com'
   on conflict (user_id) do nothing;
   ```

   Verify one row was inserted. Do not share the password or place it in this repository.
5. In **Project Settings → API**, copy the project URL and the **publishable** key (or legacy `anon` key). Put them in `src/config.js` as `supabaseUrl` and `supabaseAnonKey`. These keys are designed to be public; database row-level security is what protects data. **Never use or commit the `service_role` key.**
6. Configure Turnstile and deploy the `submit-order` Edge Function as documented in the secure setup checklist. In the GitHub repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. Each push to `main` then deploys the site.
7. Open the owner dashboard, sign in, add a test product in `Hidden` status, add one sellable option, upload a photo, save, and verify it remains hidden. Then publish it as `In stock` only after verifying its quantity and details.

The new repository has a public website workflow, but the live admin remains unavailable until the Supabase setup steps and Pages setting are complete.

## Included

- Responsive storefront with category, verified-age and budget filters; filters operate on the same available option.
- Product options with individual codes, prices, photos and stock; public cards show availability, never exact stock or purchase costs.
- Basket checks prices and option availability again at handoff. Customer requests go to Messenger and do not confirm an order or hold inventory.
- Password-authenticated owner dashboard for catalog editing, audited stock adjustments, Yuan-to-Peso purchase costs, orders, seller confirmation, delivery fees, discounts, payment status, completed sales, expenses and CSV export.
- Keeps the shop's logo and wordmark, with a playable xylophone on the home page.
- Database functions reserve stock only on seller confirmation, release it on cancellation or expired holds, and allocate a completed sale once.

## Decisions before going live

The release checklist still needs Faye to verify the exact product codes, option names, prices, photos, ages/warnings and January preview shortlist; confirm pickup details and payment methods; confirm delivery areas/fees and same-day service; and agree how late payments and canceled/refunded orders are handled. Do not publish unverified products. Preview items are inquiry-only and must not be added to the basket.

Expired reservations can be released with **Orders → Release expired holds**. This initial version uses a seller action rather than a scheduled database job; check this dashboard daily. Product and order data is shared through Supabase once configured.

## Local checks

```sh
npm test
node --check src/main.js
node --check src/api.js
# SQL smoke checks: supabase/tests/security.sql in a disposable project
```
