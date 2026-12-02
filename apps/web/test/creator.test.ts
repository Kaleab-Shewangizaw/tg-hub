import { describe, expect, it } from 'vitest';

describe('creator link', () => {
  it('accepts full http(s) addresses only, tidied', async () => {
    const { parseCreatorUrl } = await import('@/server/creator');
    expect(parseCreatorUrl(' https://kal-x.vercel.app/ ')).toBe('https://kal-x.vercel.app');
    expect(parseCreatorUrl('https://example.com/about')).toBe('https://example.com/about');
    expect(parseCreatorUrl('kal-x.vercel.app')).toBeNull();
    expect(parseCreatorUrl('javascript:alert(1)')).toBeNull();
    expect(parseCreatorUrl('')).toBeNull();
  });
});
