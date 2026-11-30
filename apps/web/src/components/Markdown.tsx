import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * README Markdown, rendered safely: raw HTML is dropped (skipHtml), unsafe URLs (javascript: and the like) are removed, links open in
 * a new tab marked nofollow, and images are shown as links rather than loaded,
 * so a README can't make visitors' browsers fetch third-party content.
 * GitHub-flavoured extras (tables, task lists, strikethrough) are supported.
 */
const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="nofollow ugc noopener noreferrer">
      {children}
    </a>
  ),
  img: ({ src, alt }) =>
    typeof src === 'string' && src ? (
      <a href={src} target="_blank" rel="nofollow ugc noopener noreferrer" className="md-img-link">
        🖼 {alt || 'Image'}
      </a>
    ) : null,
};

export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  );
}
