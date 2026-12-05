/** The shareable page for a channel: /c/<@handle> for public channels, /c/<id> for private ones. */
export function channelPath(c: { id: string; handle: string | null }): string {
  return `/c/${c.handle ?? c.id}`;
}

/** A post's own page, like a tweet's: /c/<channel>/p/<Telegram message id>. */
export function postPath(c: { id: string; handle: string | null }, externalId: string): string {
  return `${channelPath(c)}/p/${encodeURIComponent(externalId)}`;
}
