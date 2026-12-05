import { existsSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveMedals } from '@emberly/core';
import { asEmoji, emojiSrc, ReactionEmoji } from '@/components/ReactionEmoji';

describe('reaction emoji', () => {
  it('draws Telegram reactions from the bundled set, with or without U+FE0F', () => {
    expect(emojiSrc('❤')).toBe('/emoji/2764.png');
    expect(emojiSrc('❤️')).toBe('/emoji/2764.png');
    expect(emojiSrc('🔥')).toBe('/emoji/1f525.png');
    expect(emojiSrc('❤‍🔥')).toBe('/emoji/2764-200d-1f525.png');
    expect(emojiSrc('⭐ Paid')).toBeNull();
    // Paid and custom-emoji reactions, as the feed shows them.
    expect(emojiSrc('⭐')).toBe('/emoji/2b50.png');
    expect(emojiSrc('✨')).toBe('/emoji/2728.png');
    expect(renderToString(createElement(ReactionEmoji, { label: '👍' }))).toContain('src="/emoji/1f44d.png"');
  });

  it('has a picture for every bundled reaction', () => {
    const labels = ['👍', '👎', '❤', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱', '🤬', '😢', '🎉', '🤩', '🤮', '💩', '🙏', '👌', '🕊', '🤡', '🥱', '🥴', '😍', '🐳', '❤‍🔥', '🌚', '🌭', '💯', '🤣', '⚡', '🍌', '🏆', '💔', '🤨', '😐', '🍓', '🍾', '💋', '🖕', '😈', '😴', '😭', '🤓', '👻', '👨‍💻', '👀', '🎃', '🙈', '😇', '😨', '🤝', '✍', '🤗', '🫡', '🎅', '🎄', '☃', '💅', '🤪', '🗿', '🆒', '💘', '🙉', '🦄', '😘', '💊', '🙊', '😎', '👾', '🤷‍♂', '🤷', '🤷‍♀', '😡', '⭐', '✨'];
    for (const l of labels) {
      const src = emojiSrc(l);
      expect(src, l).not.toBeNull();
      expect(existsSync(path.join(process.cwd(), 'public', src!)), l).toBe(true);
    }
  });

  it('asks for emoji presentation where Telegram sends a bare symbol', () => {
    expect(asEmoji('❤')).toBe('❤️');
    expect(asEmoji('🔥')).toBe('🔥');
  });

  it('has a picture for every default medal face that isn’t a number', () => {
    for (const m of resolveMedals()) {
      for (const f of m.faces) {
        if (/^[0-9★+K]+$/.test(f.mark)) continue;
        const src = emojiSrc(f.mark);
        expect(src, `${m.id} ${f.mark}`).not.toBeNull();
        expect(existsSync(path.join(process.cwd(), 'public', src!)), f.mark).toBe(true);
      }
    }
  });
});
