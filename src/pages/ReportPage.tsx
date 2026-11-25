import { useState } from 'react';
import { Button, Card, PageHeading, Tag } from '../components/ui';
import { reportChapters } from '../data/content';
import { useLocalStorage } from '../lib/storage';

const chapterGuidance = [
  'Use this opening section to confirm the report is your work and acknowledge the people and institutions that supported your attachment.',
  'Summarise the placement, objectives, major activities, key learning, and recommendations in a concise overview. Write this after the main chapters.',
  'Introduce the field attachment, its objectives, scope, duration, and the methods you used to learn and record your work.',
  'Describe the host organisation, its mandate, structure, services, and the department or team where you were attached.',
  'Organise your duties and experiences by task or week. Explain how classroom knowledge was applied and include specific examples.',
  'Reflect on difficulties and how you responded. Connect skills gained to evidence from your work rather than listing them without examples.',
  'Summarise what you learned and make practical recommendations for the host, your institution, and future interns.',
];

function countWords(text: string) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function ReportPage() {
  const [activeChapter, setActiveChapter] = useState(0);
  const [drafts, setDrafts] = useLocalStorage<Record<string, string>>('report-chapter-drafts', {});
  const chapter = reportChapters[activeChapter];
  const draft = drafts[chapter] ?? '';

  const updateDraft = (value: string) => {
    setDrafts((current) => ({ ...current, [chapter]: value }));
  };

  return (
    <>
      <PageHeading
        eyebrow="Report writing"
        title="Build your attachment report"
        description="Work through the report one chapter at a time. Drafts autosave in this browser, with no account required."
      />

      <Card className="stack" style={{ marginBottom: 18 }}>
        <div className="cluster cluster--between">
          <div>
            <p className="eyebrow">Suggested structure</p>
            <h2>Report outline</h2>
          </div>
          <Tag tone="warning">7 sections</Tag>
        </div>
        <ol className="list">
          {reportChapters.map((item, index) => (
            <li key={item} className="cluster" style={{ alignItems: 'flex-start' }}>
              <Tag>{String(index + 1).padStart(2, '0')}</Tag>
              <span>{item}</span>
            </li>
          ))}
          <li><span className="strong">After Chapter 5:</span> References and appendices, such as work samples or relevant forms.</li>
        </ol>
      </Card>

      <section aria-label="Draft a report chapter" className="stack">
        <div className="cluster" role="tablist" aria-label="Report chapters">
          {reportChapters.map((item, index) => (
            <Button
              key={item}
              id={`report-tab-${index}`}
              role="tab"
              aria-selected={activeChapter === index}
              aria-controls="report-chapter-panel"
              variant={activeChapter === index ? 'primary' : 'secondary'}
              size="small"
              onClick={() => setActiveChapter(index)}
            >
              {`Chapter ${index + 1}`}
            </Button>
          ))}
        </div>

        <Card id="report-chapter-panel" role="tabpanel" aria-labelledby={`report-tab-${activeChapter}`} className="stack">
          <div className="cluster cluster--between">
            <div>
              <p className="eyebrow">Draft workspace</p>
              <h2>{chapter}</h2>
            </div>
            <Tag tone="success">Autosaves locally</Tag>
          </div>
          <p className="muted">{chapterGuidance[activeChapter]}</p>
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
    </>
  );
}
