// Supabase's publishable/anon key is intended for browser use. Never put a service_role key here.
export const config = {
  supabaseUrl: 'https://iwygijhvhcendjrwulon.supabase.co',
  supabaseAnonKey: 'sb_publishable_AIXBkoWs-8XUGUXmLB4wng_Gk51C1qS',
  turnstileSiteKey: '0x4AAAAAAHJozq09yIPQ9PUe', // Public site key only; never the secret.
  messengerUrl: 'https://m.me/61596446412951',
  facebookUrl: 'https://www.facebook.com/profile.php?id=61596446412951',
}

export const isConfigured = () => Boolean(config.supabaseUrl && config.supabaseAnonKey)

