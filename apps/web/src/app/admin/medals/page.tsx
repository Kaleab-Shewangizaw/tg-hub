import type { Metadata } from 'next';
import { Suspense } from 'react';
import { resolveMedals } from '@emberly/core';
import { MedalEditor } from '@/components/admin/MedalEditor';
import { PanelSkeleton } from '@/components/Skeletons';
import { requireAdmin } from '@/server/auth';
import { medalSettings } from '@/server/medals';
import * as repo from '@/server/repo';

export const metadata: Metadata = { title: 'Medals' };

export default function AdminMedalsPage() {
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Medals</h1>
          <p className="page-head-desc">
            Rename medals, change the count for each tier, choose which reactions a reaction medal counts, turn medals off, and give each tier’s coin its own emoji or image. Changes apply straight away to every dashboard and profile. Lowering a tier can send medal messages to creators who now qualify.
          </p>
        </div>
      </div>
      <Suspense fallback={<PanelSkeleton rows={3} />}>
        <Medals />
      </Suspense>
    </>
  );
}

async function Medals() {
  await requireAdmin();
  const settings = medalSettings();
  const medals = resolveMedals(settings);
  const defaults = new Map(resolveMedals().map((m) => [m.id, m]));
  const earned = repo.medalNoticeCounts();
  return (
    <div className="adm-medals">
      {medals.map((m) => (
        <MedalEditor
          key={m.id}
          medal={m}
          defaults={defaults.get(m.id)!}
          saved={settings[m.id]?.faces ?? (settings[m.id]?.image ? [{ image: settings[m.id]!.image! }] : [])}
          earnedBy={earned.get(m.id) ?? 0}
        />
      ))}
    </div>
  );
}
