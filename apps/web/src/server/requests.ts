import 'server-only';

/**
 * True when a state-changing request comes from our own pages. Browsers send
 * Origin on every POST; we compare its host with the host the request was
 * made to (the proxy's X-Forwarded-Host when there is one).
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return !!host && new URL(origin).host === host.split(',')[0]!.trim();
  } catch {
    return false;
  }
}
