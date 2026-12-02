import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/LegalPage';
import { CREATOR } from '@/components/MadeBy';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'What Tally collects, why, what is public, and how to get your data removed.',
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="December 1, 2026"
      other={{ href: '/terms', label: 'Terms of Service' }}
      summary={[
        'Tally keeps what it needs to track your channel: your account, your channel’s posts, and their reaction, view and forward counts.',
        'No ads, no analytics trackers, and your data is never sold.',
        'Profiles are public by default, like GitHub. You can make yours private at any time.',
        'Ask and your account and everything in it will be deleted.',
      ]}
      sections={[
        {
          id: 'who',
          title: 'Who runs Tally',
          body: (
            <p>
              Tally is built and run by {CREATOR.name}, an independent developer. It is not made by, affiliated with or endorsed by Telegram. In this policy,
              “we” means the person running Tally.
            </p>
          ),
        },
        {
          id: 'collect',
          title: 'What we collect',
          body: (
            <>
              <h3>Your account</h3>
              <ul>
                <li>Name, email address and time zone.</li>
                <li>Your password, stored only as a scrypt hash. Nobody can read it, including us.</li>
                <li>Your posting goal and reminder settings.</li>
                <li>Anything you add to your profile: handle, bio, profile picture, website and social links.</li>
              </ul>
              <h3>Telegram</h3>
              <ul>
                <li>When you link Telegram or sign in with it: your Telegram user ID and name.</li>
                <li>
                  When you create an account with Telegram, we also use your @username to suggest your handle, and copy your current profile photo as your
                  picture.
                </li>
              </ul>
              <h3>Your channels and posts</h3>
              <ul>
                <li>Channel ID, title, @handle and subscriber count.</li>
                <li>The channel’s list of admins (Telegram IDs and roles only), to show contributors.</li>
                <li>For each post: when it was published or edited, its type, the first part of its text, its link, and its reaction, view and forward counts.</li>
                <li>A channel README, if someone who runs the channel writes one.</li>
              </ul>
              <h3>Using Tally</h3>
              <ul>
                <li>Who you follow and which channels you star.</li>
                <li>A record of the reminders and medal messages the bot sent you, so you don’t get the same one twice.</li>
                <li>Your IP address, used only to count attempts for rate limiting (sign-in, sign-up, codes). Those counters expire within an hour.</li>
              </ul>
            </>
          ),
        },
        {
          id: 'use',
          title: 'How we use it',
          body: (
            <ul>
              <li>To show your dashboard, streaks, medals, profile and channel pages.</li>
              <li>To send you reminders, medal news, sign-in confirmations and password reset codes through the Tally bot. You can turn reminders off.</li>
              <li>To keep Tally secure: rate limits, sessions, and stopping abuse.</li>
              <li>To run the service: Tally’s admins can see account details to help people and moderate.</li>
            </ul>
          ),
        },
        {
          id: 'public',
          title: 'What other people can see',
          body: (
            <>
              <p>
                Like GitHub, profiles are public unless you make yours private. A public profile shows your name, handle, bio, picture, links, activity grid,
                medals, followers and the channels you’ve connected. Link previews (the card shown when someone shares your profile) show the same.
              </p>
              <p>
                Every connected channel gets a page with its README, activity, recent post previews and counts, linked from your profile while your profile
                is public. Posts from channels without a public @handle have no public Telegram link.
              </p>
              <p>
                You can make your profile private in <Link href="/dashboard/settings#profile">Settings</Link>. A private profile is visible only to you.
              </p>
            </>
          ),
        },
        {
          id: 'cookies',
          title: 'Cookies and storage',
          body: (
            <ul>
              <li>
                <b>One sign-in cookie</b> keeps you signed in for 30 days. Only a hash of it is stored on our side.
              </li>
              <li>
                <b>A temporary cookie</b> while you sign in with Telegram, which expires after 10 minutes.
              </li>
              <li>
                <b>Your light or dark theme</b> choice, kept in your own browser.
              </li>
            </ul>
          ),
        },
        {
          id: 'sharing',
          title: 'Who we share it with',
          body: (
            <>
              <p>We don’t sell, rent or trade your data, and there are no advertising or analytics services in Tally.</p>
              <ul>
                <li>
                  <b>Telegram</b> receives the messages the bot sends you, and the requests Tally makes to read your channel’s posts and counts.
                </li>
                <li>
                  <b>Our hosting provider</b> runs the server the database lives on.
                </li>
                <li>
                  <b>Backup storage</b>, when backups are switched on: an encrypted-in-transit copy of the database in S3-compatible storage.
                </li>
                <li>
                  <b>When the law requires it</b>, for example a valid court order.
                </li>
              </ul>
            </>
          ),
        },
        {
          id: 'retention',
          title: 'How long we keep it',
          body: (
            <ul>
              <li>Account, channel and post data: for as long as your account exists.</li>
              <li>Sessions: 30 days. Sign-in links: 10 minutes. Password reset codes: 10 minutes, and they work once.</li>
              <li>Rate-limit counters: up to an hour. Reminder records: 90 days.</li>
              <li>When an account is deleted, its channels, posts, follows and stars are deleted with it. Backups roll over within 7 days.</li>
            </ul>
          ),
        },
        {
          id: 'choices',
          title: 'Your choices',
          body: (
            <ul>
              <li>Edit your profile or make it private in Settings.</li>
              <li>Unlink Telegram or disconnect a channel from the Channels page. Removing the bot from your channel stops tracking it.</li>
              <li>Turn reminders and medal messages off in Settings.</li>
              <li>
                Ask for a copy of your data, a correction, or for your account to be deleted: contact us through{' '}
                <a href={CREATOR.url} target="_blank" rel="noopener">
                  {CREATOR.url.replace(/^https:\/\//, '')}
                </a>
                .
              </li>
            </ul>
          ),
        },
        {
          id: 'security',
          title: 'Security',
          body: (
            <p>
              Passwords are hashed, session tokens are stored only as hashes, connections use HTTPS, and sign-in, sign-up and codes are rate limited. No
              system is perfectly secure; if we learn of a breach that affects you, we’ll tell you.
            </p>
          ),
        },
        {
          id: 'children',
          title: 'Children',
          body: <p>Tally isn’t meant for children under 13, and we don’t knowingly collect their data. If you think a child has an account, tell us and we’ll remove it.</p>,
        },
        {
          id: 'changes',
          title: 'Changes to this policy',
          body: <p>When this policy changes, the date at the top changes too. If a change matters, we’ll also say so in Tally or through the bot.</p>,
        },
      ]}
    />
  );
}
