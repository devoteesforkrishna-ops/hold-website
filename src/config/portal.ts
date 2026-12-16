// Settings for the volunteer application form, which saves to the HOLD Supabase database.
// These keys are public by design (they ship to every visitor's browser); the database's
// own rules and the `submit` function decide what they can do. Never put a secret here.

export const portalConfig = {
  supabaseUrl: 'https://vlzjleozuxszdcaerqgd.supabase.co',
  publishableKey: 'sb_publishable_k1Oo26bYecax_N1IiEYkvw_V8vxeMzA',
  turnstileSiteKey: '0x4AAAAAAGdwrgsTdNL8vKhh',

  // The `submit` function accepts applications from exactly one web address: its APP_ORIGIN secret.
  liveOrigin: 'https://holdfoundation.org',

  // Switch to true once these are changed for holdfoundation.org:
  //   Supabase Edge Function secrets: APP_ORIGIN=https://holdfoundation.org, TURNSTILE_HOSTNAME=holdfoundation.org
  //   Cloudflare Turnstile widget hostnames: add holdfoundation.org
  // While false, the form is a preview (Submit is off) and "Join this team" links use the old portal.
  live: false,

  oldPortal: 'https://hold-foundation-volunteer.pages.dev',
};

/** Where "Join this team" / "Apply for a board role" should send people. */
export function applyUrl(opts: { department?: number; board?: boolean } = {}) {
  const params = new URLSearchParams();
  if (opts.department) params.set('department', String(opts.department));
  if (opts.board) params.set('track', 'board');
  const query = params.size ? `?${params}` : '';
  if (portalConfig.live) return `/volunteer/apply${query}`;
  return opts.board && !opts.department ? `${portalConfig.oldPortal}/board-officers` : `${portalConfig.oldPortal}/register${query}`;
}
