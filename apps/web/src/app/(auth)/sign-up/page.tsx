import type { Metadata } from 'next';
import { signUpAction } from '@/app/actions/auth';
import { AuthForm } from '@/components/AuthForm';

export const metadata: Metadata = {
  title: 'Create your profile',
  description: 'Sign up for Tally with Telegram or email and start tracking your channel: posting streaks, views, reactions and a yearly calendar.',
  alternates: { canonical: '/sign-up' },
};

export default function SignUpPage() {
  return <AuthForm mode="sign-up" action={signUpAction} />;
}
