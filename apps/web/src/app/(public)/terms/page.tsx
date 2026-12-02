import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/LegalPage';
import { CreatorName } from '@/components/MadeBy';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'The rules for using Tally.',
  alternates: { canonical: '/terms' },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="December 1, 2026"
      other={{ href: '/privacy', label: 'Privacy Policy' }}
      summary={[
        'Tally is free, and provided as it is.',
        'Only connect channels you manage, and don’t misuse the service.',
        'Your posts stay yours. You let Tally show them as described in the Privacy Policy.',
        'Tally isn’t made by Telegram, and can only show what Telegram shares.',
      ]}
      sections={[
        {
          id: 'agreement',
          title: 'Agreeing to these terms',
          body: (
            <p>
              Tally is run by <CreatorName mark />. By creating an account or using Tally you agree to these terms and to the{' '}
              <Link href="/privacy">Privacy Policy</Link>. If you don’t agree, please don’t use Tally.
            </p>
          ),
        },
        {
          id: 'account',
          title: 'Your account',
          body: (
            <ul>
              <li>Give a real email address or sign in with your own Telegram account, and keep your password to yourself.</li>
              <li>You’re responsible for what happens under your account. Tell us if you think someone else has got into it.</li>
              <li>Only confirm a Telegram sign-in that you started yourself.</li>
            </ul>
          ),
        },
        {
          id: 'channels',
          title: 'Connecting channels',
          body: (
            <ul>
              <li>Only connect Telegram channels you own or help run. Tally checks this with Telegram where it can.</li>
              <li>Adding the Tally bot to a channel lets Tally read its posts and their counts. Remove the bot at any time to stop.</li>
              <li>Imported history must come from channels you manage.</li>
            </ul>
          ),
        },
        {
          id: 'content',
          title: 'Your content',
          body: (
            <p>
              Your posts, profile, READMEs and pictures stay yours. You give Tally permission to store them and show them as described in the Privacy Policy
              (for example, on your public profile and channel pages) for as long as they’re on Tally. Don’t upload anything you don’t have the right to share.
            </p>
          ),
        },
        {
          id: 'use',
          title: 'Acceptable use',
          body: (
            <>
              <p>Don’t:</p>
              <ul>
                <li>pretend to be someone else, or claim channels that aren’t yours;</li>
                <li>post anything illegal, hateful or harassing in your profile or a README;</li>
                <li>try to break, overload or get around Tally’s security, rate limits or other people’s privacy settings;</li>
                <li>scrape Tally or use it to collect data about people.</li>
              </ul>
            </>
          ),
        },
        {
          id: 'telegram',
          title: 'Telegram',
          body: (
            <p>
              Tally is independent and isn’t affiliated with Telegram. Using Telegram is subject to Telegram’s own terms. Tally can only show what Telegram makes
              available to bots and apps; if Telegram changes or limits that, some numbers may be missing or late.
            </p>
          ),
        },
        {
          id: 'service',
          title: 'The service',
          body: (
            <p>
              Tally is free and provided “as is”, without warranties. Features may change, and Tally may be paused or shut down. Streaks, medals and counts are
              for motivation; we try hard to get them right but can’t promise they’re always exact.
            </p>
          ),
        },
        {
          id: 'ending',
          title: 'Suspension and ending',
          body: (
            <p>
              You can stop using Tally and ask for your account to be deleted at any time. We may suspend or remove accounts that break these terms or put
              Tally or its users at risk.
            </p>
          ),
        },
        {
          id: 'liability',
          title: 'Liability',
          body: <p>As far as the law allows, Tally and the person who runs it aren’t liable for indirect losses, or for lost data, followers or income, from using Tally.</p>,
        },
        {
          id: 'changes',
          title: 'Changes to these terms',
          body: <p>When these terms change, the date at the top changes. If a change matters, we’ll say so in Tally or through the bot. Using Tally after a change means you accept it.</p>,
        },
      ]}
    />
  );
}
