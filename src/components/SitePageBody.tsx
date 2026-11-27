import type { ReactNode } from 'react';

function renderParagraph(text: string): ReactNode {
  return text.split('\n').map((line, index) => <span key={`${index}-${line}`}>{index > 0 && <br />}{line}</span>);
}

export function SitePageBody({ content }: { content: string }) {
  const blocks = content.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  return <div className="site-page-body stack">{blocks.map((block, index) => {
    const [firstLine, ...remainingLines] = block.split('\n');
    const heading = /^##\s+(.+)$/.exec(firstLine);
    const body = remainingLines.join('\n').trim();
    return heading
      ? <section key={`${index}-${block.slice(0, 24)}`}><h2>{heading[1]}</h2>{body && <p className="muted" style={{ marginTop: 8 }}>{renderParagraph(body)}</p>}</section>
      : <p className="muted" key={`${index}-${block.slice(0, 24)}`}>{renderParagraph(block)}</p>;
  })}</div>;
}
