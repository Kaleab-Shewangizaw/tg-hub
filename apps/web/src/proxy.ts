import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE = 'emberly_session';

/**
 * Optimistic checks on the session cookie only; real authorization happens
 * next to the data (requireUser).
 *
 *  - Signed-in visitors skip the public home feed and go to their dashboard. (A
 *    cookie whose session has ended lands on /sign-in via /dashboard, never in a
 *    loop, since /sign-in isn't redirected here.)
 *  - Visitors without a session cookie are bounced from /dashboard and /admin.
 */
export function proxy(request: NextRequest) {
  const signedIn = request.cookies.has(SESSION_COOKIE);
  if (request.nextUrl.pathname === '/') {
    return signedIn ? NextResponse.redirect(new URL('/dashboard', request.url)) : NextResponse.next();
  }
  if (!signedIn) return NextResponse.redirect(new URL('/sign-in', request.url));
  return NextResponse.next();
}

export const config = { matcher: ['/', '/dashboard', '/dashboard/:path*', '/admin', '/admin/:path*'] };
