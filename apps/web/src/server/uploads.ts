import 'server-only';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config';

/**
 * Uploaded images (profile pictures, medal faces, channel photos), stored on disk under
 * DATA_DIR/uploads/<kind>/ and served from /media/<kind>/<file>.
 *
 * Only PNG, JPEG, WebP and GIF are accepted, recognised by their first bytes
 * rather than the browser-supplied type, and never SVG (it can carry script).
 * Files get random names, so a new upload is a new URL and caches never go stale.
 */

export type UploadKind = 'avatars' | 'medals' | 'channels';

export const UPLOAD_LIMITS: Record<UploadKind, number> = {
  avatars: 2 * 1024 * 1024,
  medals: 1024 * 1024,
  channels: 2 * 1024 * 1024,
};

const TYPES = [
  { ext: 'png', mime: 'image/png', magic: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', mime: 'image/jpeg', magic: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', mime: 'image/gif', magic: (b: Buffer) => /^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1')) },
  { ext: 'webp', mime: 'image/webp', magic: (b: Buffer) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
] as const;

const FILE_RE = /^[a-f0-9]{32}\.(png|jpg|gif|webp)$/;
const dir = (kind: UploadKind) => path.join(config.dataDir, 'uploads', kind);

export type SaveResult = { ok: true; url: string } | { ok: false; error: string };

export async function saveImage(kind: UploadKind, file: File | null): Promise<SaveResult> {
  if (!file || file.size === 0) return { ok: false, error: 'Choose an image to upload.' };
  const limit = UPLOAD_LIMITS[kind];
  if (file.size > limit) return { ok: false, error: `That image is too large. The limit is ${limit / 1024 / 1024} MB.` };
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = TYPES.find((t) => t.magic(bytes));
  if (!type) return { ok: false, error: 'Use a PNG, JPEG, WebP or GIF image.' };
  const name = `${randomBytes(16).toString('hex')}.${type.ext}`;
  mkdirSync(dir(kind), { recursive: true });
  writeFileSync(path.join(dir(kind), name), bytes);
  return { ok: true, url: `/media/${kind}/${name}` };
}

/** Remove a file we stored, given its /media URL. Anything else is ignored. */
export function deleteImage(url: string | null | undefined) {
  const m = url?.match(/^\/media\/(avatars|medals|channels)\/([^/]+)$/);
  if (!m || !FILE_RE.test(m[2]!)) return;
  rmSync(path.join(dir(m[1] as UploadKind), m[2]!), { force: true });
}

/** Read a stored file for serving. Null when the name is invalid or the file is gone. */
export function readImage(kind: string, file: string): { body: Buffer; mime: string } | null {
  if ((kind !== 'avatars' && kind !== 'medals' && kind !== 'channels') || !FILE_RE.test(file)) return null;
  try {
    const body = readFileSync(path.join(dir(kind), file));
    const ext = file.split('.').pop();
    return { body, mime: TYPES.find((t) => t.ext === ext)!.mime };
  } catch {
    return null;
  }
}
