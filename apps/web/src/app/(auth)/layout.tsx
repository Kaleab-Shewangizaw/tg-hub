import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentUser } from '@/server/auth';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="auth">
      {children}
      <Suspense fallback={null}>
        <AlreadySignedIn />
      </Suspense>
    </main>
  );
}

/** Someone with a valid session doesn't need the sign-in or sign-up form. */
async function AlreadySignedIn() {
  if (await currentUser()) redirect('/dashboard');
  return null;
}
