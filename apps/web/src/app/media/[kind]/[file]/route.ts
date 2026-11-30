import { readImage } from '@/server/uploads';

/** Uploaded images. Names are random and never reused, so they can be cached for good. */
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string; file: string }> }) {
  const { kind, file } = await ctx.params;
  const img = readImage(kind, file);
  if (!img) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(img.body), {
    headers: {
      'Content-Type': img.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    },
  });
}
