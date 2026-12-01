import { describe, expect, it } from 'vitest';
import { normalizeUrl, platformOf, socialLabel } from '@/components/socials';

describe('profile links', () => {
  it('adds https, keeps http(s) only, and rejects junk', () => {
    expect(normalizeUrl('t.me/fieldnotes')).toEqual({ url: 'https://t.me/fieldnotes' });
    expect(normalizeUrl('  https://www.instagram.com/someone/ ')).toEqual({ url: 'https://www.instagram.com/someone' });
    expect(normalizeUrl('javascript:alert(1)')).toHaveProperty('error');
    expect(normalizeUrl('not a link')).toHaveProperty('error');
    expect(normalizeUrl('https://user:pw@example.com')).toHaveProperty('error');
  });

  it('recognises platforms and shows @handles like GitHub', () => {
    expect(platformOf('https://twitter.com/someone')).toBe('x');
    expect(socialLabel('https://x.com/someone')).toBe('@someone');
    expect(socialLabel('https://www.youtube.com/@channel')).toBe('@channel');
    expect(socialLabel('https://www.linkedin.com/in/jane-doe')).toBe('@jane-doe');
    expect(platformOf('https://www.reddit.com/user/someone')).toBe('reddit');
    expect(platformOf('https://old.reddit.com/u/someone')).toBe('reddit');
    expect(socialLabel('https://www.reddit.com/user/someone')).toBe('u/someone');
    expect(socialLabel('https://reddit.com/u/someone')).toBe('u/someone');
    expect(socialLabel('https://www.reddit.com/r/telegram')).toBe('r/telegram');
    expect(platformOf('https://example.com/blog')).toBe('link');
    expect(socialLabel('https://www.example.com/blog')).toBe('example.com/blog');
  });
});
