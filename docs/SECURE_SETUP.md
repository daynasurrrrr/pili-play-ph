# Owner-only setup and release checklist

Do this in a fresh **test** Supabase project first. Nothing requires customer accounts. Do not merge/deploy this PR until the tests below pass; the old storefront cannot submit orders after migration 002, so plan a short maintenance window for an existing live database.

## 1. Supabase dashboard

1. Create a project at https://supabase.com/dashboard, choose a nearby region (Singapore if offered), and save the generated database password privately.
2. In SQL Editor, run `supabase/migrations/202612290001_initial.sql` in full, then `supabase/migrations/202612290002_security.sql` in full. If upgrading a project where 001 is already applied, run only 002. The second migration blocks the old anonymous RPC and enforces one owner. If it fails because the admin list has multiple rows, identify the intended owner yourself before removing any memberships. Never run setup on an unrelated database.
3. Authentication → Providers → Email: enable password sign-in. Authentication settings: disable public sign-ups (including anonymous sign-ins); do not enable other providers. Create **only your own** user via Authentication → Users (strong unique password, confirmed email). Keep your password out of GitHub and chats.
4. In SQL Editor, replace the email placeholder with your actual owner email and run:
   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where email = 'YOUR_OWNER_EMAIL'
   on conflict (user_id) do nothing;
   select count(*) from public.admin_users;
   ```
   Count must be exactly 1. A matching auth account and allowlist row are both required. No UI allows new owner registration. Keep access to your Supabase dashboard protected with MFA. The app does not yet implement an MFA sign-in challenge for the storefront owner account.
5. In project Connect / Settings → API Keys, record Project URL and **publishable** key (legacy anon key also accepted). Never put a secret/service_role key in frontend config.

## 2. Cloudflare Turnstile

1. Sign into https://dash.cloudflare.com/ and open Turnstile → Add widget.
2. Name it Pili Play PH; choose Managed widget and add hostname `daynasurrrrr.github.io` (not the full URL or path). Add any custom production hostname if you later change domains, and update the secrets/CSP as needed.
3. Copy the public site key to the browser config, and keep the secret key private. Turnstile's verification happens server-side; a site key alone is not protection.

## 3. Deploy guest Edge Function

Use Supabase CLI from a local checkout of the reviewed branch, in the repository root. Install CLI following https://supabase.com/docs/guides/local-development/cli/getting-started. Log in privately, then:
```sh
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set SHOP_ORIGIN=https://daynasurrrrr.github.io SHOP_HOSTNAME=daynasurrrrr.github.io
# Store TURNSTILE_SECRET_KEY via the Edge Functions Secrets screen in dashboard;
# alternatively use a local untracked env file, never a GitHub file or shell history.
supabase functions deploy submit-order --no-verify-jwt
```
The function is guest-accessible by design and independently verifies the challenge, exact hostname and action. The automatic SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables are used on the Edge Function only. No custom service-role key is needed in source. Exact origin CORS restricts browser origins, not bots. Turnstile plus database limits provide the abuse controls. Limit defaults: 5 accepted new requests per phone per 10 minutes and 40 per minute globally; retry IDs deduplicate same-payload submissions in the current page session. Requests bypassing Edge are denied by SQL grants. Rate limits count accepted orders, not failed CAPTCHA attempts, and are not per-IP. Keep an eye on spam/usage and tune if necessary. Public quantity checks necessarily reveal bounded availability information (not costs or exact stock records).

## 4. Connect frontend and enable hosting

Edit `src/config.js` with the project URL, public Supabase publishable/anon key and public Turnstile site key only. Do not paste private keys/passwords. Ensure browser URL uses HTTPS and the standard Supabase project hostname. In GitHub repository → Settings → Pages, choose GitHub Actions under Build and deployment. The deployment workflow needs Pages already enabled manually. Do not merge into main until ready, because main triggers automatic deployment. Use the reviewed PR's branch and a separate test storefront/hostname or local HTTP test environment with appropriately restricted test Turnstile keys and SHOP_ORIGIN/SHOP_HOSTNAME; production CSP allows Supabase hosted domains and Turnstile.

Once live, bookmark `https://daynasurrrrr.github.io/pili-play-ph/#/admin`; customers use the root link. The owner URL is not a secret: database authorization is the security boundary.

## 5. Release gates (use test data only)

- Run `npm test`, `node --check src/api.js`, `node --check src/main.js`. SQL smoke checks: execute `supabase/tests/security.sql` in a disposable **migrated** test project; rolls back.
- Verify sign-in with owner; unlisted user (temporarily created in isolated project only) cannot access admin records. Remove it afterwards. Confirm public signup disabled.
- Test guest catalog/basket in private window, hidden items absent, no exact private inventory/cost/order data. Confirm hidden photo URLs may still be public because product photos are intentionally a public bucket; do not upload private imagery.
- Submit guest order without a challenge: rejected. Submit with real challenge: order appears pending; no stock reserved. Retry same request ID with a new challenge: same reference. Confirm direct legacy RPC returns permission denied. Verify repeated accepted orders for the same phone receive 429 at the limit.
- Confirm order as owner: reserve stock, not physical deduction. Test with two pending requests for the same single unit; in two SQL connections authenticated as the owner, run confirm_order concurrently on each request. Exactly one must succeed; the other must report insufficient stock. Verify reserved <= stock_on_hand. Mark paid/completed: stock decremented once. Cancel reserve: available again. Release expired holds manually. The owner operations use transaction-level advisory locking plus existing conditional row updates and constraints; deadlocks should be tested in the actual DB.
- Refresh browser, let access token approach expiration and perform parallel admin reads; verify a single refresh. Test offline and reconnect, sign-out, revoked membership, and 30-minute idle signout. Logout clears stored tokens and in-memory admin data; the access JWT can remain valid until its expiry, so keep token lifetime short in Supabase. Browser session storage is script-readable and not a substitute for a server-side HttpOnly session. The CSP reduces XSS risk, not eliminate it.
- Check phone/tablet layout and Messenger copy, product photos, date/time, pickup and delivery. Do not accept real customer data until tested.
- If deployment requires rollback after 002, do not simply redeploy old frontend: it will fail safely to submit orders. Fix/redeploy verified endpoint and frontend instead of restoring guest RPC grants.

No production project, credentials, or deployment were used for the code review. Test report should explicitly distinguish mock Node tests from live SQL, Edge/CAPTCHA, concurrency, and browser checks.
