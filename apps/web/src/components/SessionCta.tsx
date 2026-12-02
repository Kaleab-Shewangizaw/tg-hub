import Link from 'next/link';
import { Suspense } from 'react';
import { currentUser } from '@/server/auth';
import { Avatar } from './Avatar';

/**
 * The top-right buttons on pages outside the app (landing, demo). Signed-in
 * visitors get a way back to their dashboard instead of "Sign in", so the
 * site never looks like it forgot them. The rest of the page stays static.
 */
export function SessionCta({ accent = false }: { accent?: boolean }) {
  return (
    <Suspense fallback={<span className="session-cta-wait" aria-hidden />}>
      <Cta accent={accent} />
    </Suspense>
  );
}

async function Cta({ accent }: { accent: boolean }) {
  const user = await currentUser();
  if (user) {
    return (
      <>
        <Link href="/dashboard" className={`btn btn-sm${accent ? ' btn-accent' : ''}`}>
          Open dashboard
        </Link>
        <Link href={`/u/${user.handle}`} className="session-cta-avatar" aria-label={`Your profile (${user.name})`} title={user.name}>
          <Avatar name={user.name} seed={user.handle} src={user.avatarUrl} size={30} />
        </Link>
      </>
    );
  }
  return (
    <>
      <Link href="/sign-in" className="btn btn-ghost btn-sm">
        Sign in
      </Link>
      <Link href="/sign-up" className={`btn btn-sm${accent ? ' btn-accent' : ''}`}>
        Get started
      </Link>
    </>
  );
}
