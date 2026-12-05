/**
 * Announcements are written in plain text with a little formatting, turned
 * into the HTML subset Telegram accepts: **bold**, _italic_ and
 * [links](https://…). Everything else is escaped, so the text can't break
 * Telegram's parser (which would refuse the whole message). Shared by the
 * admin form's preview and the server that sends it, so the preview is exact.
 */

export const ANNOUNCEMENT_MAX = 3_500;
export const BUTTON_TEXT_MAX = 40;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (s: string) => esc(s).replace(/"/g, '&quot;');

export function announcementHtml(text: string): string {
  return esc(text.trim())
    .replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/g, (_, label: string, url: string) => `<a href="${attr(url.replace(/&amp;/g, '&'))}">${label}</a>`)
    .replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])_([^_\n]+?)_(?=[\s.,!?;:)]|$)/g, '$1<i>$2</i>');
}

/** The line under every announcement, saying how to turn them off. */
export const ANNOUNCEMENT_FOOTER = '<i>From the Tally team. Turn these off in Settings → Telegram messages.</i>';

/** A button link: https, or http for local testing; anything else is refused. */
export function validButtonUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') && url.length <= 500;
  } catch {
    return false;
  }
}
