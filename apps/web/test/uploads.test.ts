import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-uploads-'));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe('uploads', () => {
  it('stores images by their bytes, rejects anything else, and serves them back', async () => {
    const { saveImage, readImage, deleteImage } = await import('@/server/uploads');
    const ok = await saveImage('medals', new File([PNG], 'coin.svg', { type: 'image/svg+xml' }));
    expect(ok.ok).toBe(true);
    const url = ok.ok ? ok.url : '';
    expect(url).toMatch(/^\/media\/medals\/[a-f0-9]{32}\.png$/);
    const [, , kind, file] = url.split('/');
    expect(readImage(kind!, file!)?.mime).toBe('image/png');

    const svg = await saveImage('medals', new File(['<svg onload="alert(1)"/>'], 'x.png', { type: 'image/png' }));
    expect(svg).toEqual({ ok: false, error: 'Use a PNG, JPEG, WebP or GIF image.' });
    const big = await saveImage('medals', new File([PNG, Buffer.alloc(1024 * 1024)], 'big.png'));
    expect(big.ok).toBe(false);

    expect(readImage('medals', '../../emberly.db')).toBeNull();
    expect(readImage('secrets', file!)).toBeNull();
    deleteImage(url);
    expect(readImage(kind!, file!)).toBeNull();
  });
});

describe('medal settings', () => {
  it('keeps only valid overrides and resets cleanly', async () => {
    const { medalSettings, updateMedalOverride, resetMedal } = await import('@/server/medals');
    updateMedalOverride('spotlight', { name: 'Headliner', tiers: [500, 2000] });
    updateMedalOverride('fire', { enabled: false });
    expect(medalSettings()).toEqual({ spotlight: { name: 'Headliner', tiers: [500, 2000] }, fire: { enabled: false } });
    updateMedalOverride('spotlight', { name: null });
    expect(medalSettings().spotlight).toEqual({ tiers: [500, 2000] });
    resetMedal('spotlight');
    resetMedal('fire');
    expect(medalSettings()).toEqual({});
  });
});
