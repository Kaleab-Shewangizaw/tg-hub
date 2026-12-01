import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { saveTallyProfileAction, tallyAvatarAction } from '@/app/actions/admin';
import { ProfileForm } from '@/components/ProfileForm';
import { PanelSkeleton } from '@/components/Skeletons';
import { requireAdmin } from '@/server/auth';
import * as repo from '@/server/repo';
import { TALLY_USER_ID } from '@/server/system';

export const metadata: Metadata = { title: 'Tally account' };

export default function AdminTallyPage() {
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Tally account</h1>
          <p className="page-head-desc">
            Tally’s own profile, like a bot account on GitHub. Tally’s bot is an admin of every channel it tracks, so this account is listed as a contributor on every channel page, and its profile lists those channels. Nobody signs in to it; admins edit it here.
          </p>
        </div>
      </div>
      <Suspense fallback={<PanelSkeleton rows={3} />}>
        <TallyAccount />
      </Suspense>
    </>
  );
}

async function TallyAccount() {
  await requireAdmin();
  const tally = repo.getUser(TALLY_USER_ID);
  if (!tally) return <p className="empty">The Tally account is missing. Restart the server to recreate it.</p>;
  const helping = repo.listContributedChannels(TALLY_USER_ID).length;
  return (
    <div className="settings-page">
      <p className="faint small">
        Listed on {helping.toLocaleString('en-US')} channel{helping === 1 ? '' : 's'} ·{' '}
        <Link href={`/u/${tally.handle}`}>View profile</Link>
      </p>
      <ProfileForm
        initial={{ name: tally.name, handle: tally.handle, bio: tally.bio, profilePublic: tally.profilePublic, avatarUrl: tally.avatarUrl, website: tally.website, socials: tally.socials }}
        saveAction={saveTallyProfileAction}
        pictureAction={tallyAvatarAction}
        title="Profile"
        description="Shown on Tally’s profile and next to every channel it helps run."
      />
    </div>
  );
}
