# Original Pili Play PH storefront integration
Frontend source and artwork from Kit's authorized Pili Play PH prototype, revision afff787d2755d92a033ef17011fbd4d4dfb28cd9. Licensed/authorized by the store owner for this integration. Asset archives contain the original product image and brand files (not the old product-specific share images with sample prices). The files are vendored here, not downloaded from the original website at runtime.

From the repository root:
```sh
bash scripts/prepare-storefront.sh
npm ci --prefix storefront
npm test --prefix storefront
npm run build --prefix storefront
bash scripts/assemble-pages.sh
```
Serve storefront/dist to test the full static site, including /admin.html#/admin. For editing the public site use npm run dev --prefix storefront after preparation. The root /#/admin forwards to admin.html#/admin. Database, owner membership, RLS and Edge Function remain unchanged.

The storefront reads public Supabase rows. Images from the original prototype are matched by exact product/option name, otherwise uses the owner's photo URL. Only in-stock variants with live prices are purchasable. Empty database shows inquiry-only previews of original artwork, no sample price, no age claims and no stock reservations. Hidden/archived products are excluded. Refresh reloads the catalog; checkout revalidates price and allowed quantities. When the Turnstile site key is missing, order is a Messenger-only handoff after a stock check; no database order is saved. When configured, the protected Edge endpoint receives UUID variant identifiers, validated customer details and a retry identifier. No credentials beyond the existing publishable key are in the frontend.

Remaining release checks: verify the owner's browser login, stock and product details, real Turnstile/Edge submission, and actual device layout. Product links use the hash router; per-product preview images from the static prototype are intentionally not published. Original playable xylophone uses basic note exercises rather than unverified song arrangements. No live migration required. Check business policies and remove the noindex tag only once ready for public discovery.
