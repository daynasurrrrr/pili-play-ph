// Supabase's publishable/anon key is intended for browser use. Never put a service_role key here.
export const config = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  messengerUrl: 'https://m.me/61596446412951',
  facebookUrl: 'https://www.facebook.com/profile.php?id=61596446412951',
}

export const isConfigured = () => Boolean(config.supabaseUrl && config.supabaseAnonKey)
