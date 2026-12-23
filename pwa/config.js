/* Recommended Cloudflare Pages deployment: leave /api relative.
 * Static-only hosts: replace with deployed https://script.google.com/macros/s/.../exec
 * and verify GET & POST CORS; use the supplied proxy if blocked.
 * VAPID public key only (never publish private key or push sender secret).
 */
window.PENDING_CONFIG = Object.freeze({
  API_URL: './api',
  VAPID_PUBLIC_KEY: 'BHQb35RLJmtRl7CNB7td3Z1kIcRJDiRhPCLbbzYhUqRRBtnMNFjewsUDnSzPnkeNJ7P-Uo-RNdNc3alAZrh-41M',
  POLL_INTERVAL_MS: 120000
});
