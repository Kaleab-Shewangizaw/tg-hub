import type { Metadata } from 'next';
import { PasswordResetForm } from '@/components/PasswordResetForm';

export const metadata: Metadata = { title: 'Reset your password', robots: { index: false } };

export default function ForgotPasswordPage() {
  return <PasswordResetForm />;
}
