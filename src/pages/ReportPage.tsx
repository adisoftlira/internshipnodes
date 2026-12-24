import { useState } from 'react';
import { Button, Card, Tag } from '../components/ui';
import { SitePageBody } from '../components/SitePageBody';
import { reportChapters } from '../data/content';
import { sitePageDefaults, useSitePage } from '../lib/siteContent';
import { useLocalStorage } from '../lib/storage';
import { WorkspaceHeader } from '../components/WorkspaceLayout';
import { PageBody } from '../components/shared/panels';

function countWords(text: string) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function ReportPage() {
  const { page } = useSitePage('report');
  const [activeChapter, setActiveChapter] = useState(0);
  const [drafts, setDrafts] = useLocalStorage<Record<string, string>>('report-chapter-drafts', {});
  const chapters = (page.chapters ?? reportChapters.join('\n')).split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
  const instructions = (page.chapterGuidance ?? sitePageDefaults.report.chapterGuidance ?? '').split(/\r?\n/);
  const activeIndex = Math.min(activeChapter, Math.max(0, chapters.length - 1));
  const chapter = chapters[activeIndex] ?? 'Report chapter';
  const draft = drafts[chapter] ?? '';

  const updateDraft = (value: string) => {
    setDrafts((current) => ({ ...current, [chapter]: value }));
  };

  return (
    <>
      <WorkspaceHeader eyebrow={page.eyebrow} title={page.title} description={page.description} />
      <PageBody>
      <Card className="section"><SitePageBody content={page.body ?? ''} /></Card>

      <Card className="stack stack mb-18">
        <div className="cluster cluster--between">
          <div>
            <p className="eyebrow">Suggested structure</p>
            <h2>Report outline</h2>
          </div>
          <Tag tone="warning">{chapters.length} sections</Tag>
        </div>
        <ol className="list">
          {chapters.map((item, index) => (
            <li key={item} className="cluster cluster align-start">
              <Tag>{String(index + 1).padStart(2, '0')}</Tag>
              <span>{item}</span>
            </li>
          ))}
          <li><span className="strong">Additional material:</span> References and appendices, such as work samples or relevant forms.</li>
        </ol>
      </Card>

      <section aria-label="Draft a report chapter" className="stack">
        <div className="cluster" role="tablist" aria-label="Report chapters">
          {chapters.map((item, index) => (
            <Button
              key={item}
              id={`report-tab-${index}`}
              role="tab"
              aria-selected={activeIndex === index}
              aria-controls="report-chapter-panel"
              variant={activeIndex === index ? 'primary' : 'secondary'}
              size="small"
              onClick={() => setActiveChapter(index)}
            >
              {`Chapter ${index + 1}`}
            </Button>
          ))}
        </div>

        <Card id="report-chapter-panel" role="tabpanel" aria-labelledby={`report-tab-${activeIndex}`} className="stack">
          <div className="cluster cluster--between">
            <div>
              <p className="eyebrow">Draft workspace</p>
              <h2>{chapter}</h2>
            </div>
            <Tag tone="success">Autosaves locally</Tag>
          </div>
          <p className="muted">{instructions[activeIndex] ?? page.description}</p>
          <label htmlFor="chapter-draft">Your working notes</label>
          <textarea
            id="chapter-draft"
            value={draft}
            onChange={(event) => updateDraft(event.target.value)}
            placeholder="Start with your own notes and examples…"
            rows={12}
            aria-describedby="draft-status"
          />
          <div id="draft-status" className="cluster cluster--between">
            <span className="muted small">{countWords(draft)} {countWords(draft) === 1 ? 'word' : 'words'}</span>
            <span className="muted small" role="status" aria-live="polite">Saved in this browser</span>
          </div>
          <p className="form-alert">This is a private local draft workspace. Nothing here is sent to a coach or any other person.</p>
        </Card>
      </section>
      </PageBody>
    </>
  );
}
