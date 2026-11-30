import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from '@/components/Markdown';
import { canEditChannel } from '@/server/channelPage';

const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));

describe('channel README', () => {
  it('renders GitHub-style Markdown', () => {
    const out = html('# Field Notes\n\n- [x] weekly\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[site](https://example.com)');
    expect(out).toContain('<h1>Field Notes</h1>');
    expect(out).toContain('type="checkbox"');
    expect(out).toContain('<table>');
    expect(out).toContain('href="https://example.com" target="_blank" rel="nofollow ugc noopener noreferrer"');
  });

  it('never renders raw HTML, script links or remote images', () => {
    const out = html('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[click](javascript:alert(1))\n\n![tracker](https://evil.example/p.gif)');
    expect(out).not.toMatch(/<script|<img|javascript:/i);
    expect(out).not.toContain('alert(1)</script>');
    expect(out).not.toContain('onerror');
    expect(out).toContain('href="https://evil.example/p.gif"');
  });

  it('only the channel owner (not suspended) can edit', () => {
    expect(canEditChannel({ userId: 'u1' }, { id: 'u1', suspendedAt: null })).toBe(true);
    expect(canEditChannel({ userId: 'u1' }, { id: 'u2', suspendedAt: null })).toBe(false);
    expect(canEditChannel({ userId: 'u1' }, { id: 'u1', suspendedAt: '2026-01-01' })).toBe(false);
  });
});
