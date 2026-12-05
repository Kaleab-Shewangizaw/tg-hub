import Link from 'next/link';
import { availableCards, CARD_KINDS, recapYear, type CardSubject } from '@/server/cards';
import { buildRecap } from '@/server/recap';
import { IconChevron } from './icons';
import { RecapGallery } from './RecapCards';
import { YearList } from './YearList';

/** A channel's or a person's year as downloadable cards, all at once. */
export function RecapPageView({ subject, mine }: { subject: CardSubject; mine: boolean }) {
  const d = subject.dashboard;
  const year = recapYear(d);
  const recap = buildRecap(d, year);
  const kinds = availableCards(subject, recap);
  const fmt = (n: number) => n.toLocaleString('en-US');

  return (
    <div className="recap-page">
      <Link href={subject.path} className="back-btn">
        <IconChevron size={18} className="back-btn-icon" /> {subject.title}
      </Link>
      <header className="recap-hero rise">
        <p className="eyebrow">{recap.partial ? `${year} so far` : `${year} is a wrap`}</p>
        <h1>{mine ? `Your ${year} recap` : `${subject.title}’s ${year} recap`}</h1>
        <p>
          {recap.posts > 0
            ? `${fmt(recap.posts)} posts on ${fmt(recap.activeDays)} days, in ${kinds.length} cards. Open one to see it full size, or download it and post it.`
            : `Nothing posted in ${year} yet. Cards appear with the first post.`}
        </p>
      </header>
      <div className="recap-years">
        <YearList years={d.years} active={d.grid.year} href={`${subject.path}/recap`} />
      </div>
      {kinds.length ? <RecapGallery base={subject.path} year={year} cards={kinds.map((k) => ({ kind: k, ...CARD_KINDS[k] }))} /> : null}
    </div>
  );
}

/** The cards a subject has for its year, for the story player. */
export function recapCards(subject: CardSubject) {
  const year = recapYear(subject.dashboard);
  const cards = availableCards(subject, buildRecap(subject.dashboard, year)).map((k) => ({ kind: k, ...CARD_KINDS[k] }));
  return { year, cards, allHref: `${subject.path}/recap${subject.dashboard.grid.year ? `?year=${year}` : ''}` };
}
