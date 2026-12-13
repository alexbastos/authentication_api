// ─── Redirect URL rule shared by register and update ──────────────────────

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', '[::1]']);

/**
 * https, or http on a loopback IP; no fragment and no credentials, in every
 * environment. Returns a message for the first offending URL, never echoing it.
 */
export function validateRedirectUrls(urls: readonly string[]): string | null {
  for (const value of urls) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return 'redirectUrls must be absolute URLs';
    }
    const isLoopbackHttp = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
    if (url.protocol !== 'https:' && !isLoopbackHttp) {
      return 'redirectUrls must use https (http only on 127.0.0.1 or ::1)';
    }
    if (url.hash) return 'redirectUrls must not contain a fragment';
    if (url.username || url.password) return 'redirectUrls must not contain credentials';
  }
  return null;
}
