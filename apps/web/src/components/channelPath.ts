/** The shareable page for a channel: /c/<@handle> for public channels, /c/<id> for private ones. */
export function channelPath(c: { id: string; handle: string | null }): string {
  return `/c/${c.handle ?? c.id}`;
}
