import { IconFacebook, IconGitHub, IconGlobe, IconInstagram, IconLink, IconLinkedIn, IconSocialX, IconTelegram, IconTikTok, IconYouTube } from './icons';
import type { SocialPlatform } from './socials';

const ICONS: Record<SocialPlatform | 'website', (p: { size?: number }) => React.ReactNode> = {
  website: IconGlobe,
  x: IconSocialX,
  telegram: IconTelegram,
  instagram: IconInstagram,
  youtube: IconYouTube,
  linkedin: IconLinkedIn,
  github: IconGitHub,
  tiktok: IconTikTok,
  facebook: IconFacebook,
  link: IconLink,
};

export function SocialIcon({ platform, size = 15 }: { platform: SocialPlatform | 'website'; size?: number }) {
  const Icon = ICONS[platform];
  return <Icon size={size} />;
}
