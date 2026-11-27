import { Button, Card, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { SitePageBody } from '../components/SitePageBody';
import { coachingOptions, cvChecklist, formatUGX } from '../data/content';
import { useSitePage } from '../lib/siteContent';
import { useLocalStorage } from '../lib/storage';

const cvOrder = [
  { title: 'Contact details', detail: 'Name, phone in +256 format, professional email, and town or district.' },
  { title: 'Career objective', detail: 'A short statement naming the field you want to practise and what you hope to contribute.' },
  { title: 'Education', detail: 'University or college, course, expected graduation, and relevant UCE and UACE results.' },
  { title: 'Experience and projects', detail: 'Internships, class projects, leadership, and volunteer work described with specific outcomes.' },
  { title: 'Skills', detail: 'Role-relevant practical, digital, communication, and language skills you can demonstrate.' },
  { title: 'Referees', detail: 'Two referees, with their titles and working phone numbers; ask permission before listing them.' },
];

export function CvPage() {
  const toast = useToast();
  const { page } = useSitePage('cv');
  const [checked, setChecked] = useLocalStorage<boolean[]>('cv-checklist', () => cvChecklist.map(() => false));
  const checklistItems = (page.checklist ?? cvChecklist.join('\n')).split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
  const completed = checklistItems.reduce((total, _, index) => total + (checked[index] ? 1 : 0), 0);

  const toggleChecklistItem = (index: number) => {
    setChecked((current) => checklistItems.map((_, itemIndex) => itemIndex === index ? !current[itemIndex] : Boolean(current[itemIndex])));
  };

  return (
    <>
      <PageHeading
        eyebrow={page.eyebrow}
        title={page.title}
        description={page.description}
      />
      <Card className="section"><SitePageBody content={page.body ?? ''} /></Card>

      <div className="grid grid--wide">
        <Card className="card--accent stack">
          <div>
            <p className="eyebrow">Before you apply</p>
            <h2>Application checklist</h2>
            <p className="muted small" style={{ marginTop: 7 }}>Tick off each item as you prepare. This progress stays on this device.</p>
          </div>
          <ProgressBar value={completed} max={checklistItems.length} label="CV preparation" />
          <ul className="list">
            {checklistItems.map((item, index) => (
              <li key={item}>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 11, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(checked[index])}
                    onChange={() => toggleChecklistItem(index)}
                    aria-label={item}
                    style={{ flex: '0 0 auto', marginTop: 2 }}
                  />
                  <span>{item}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="form-hint">Checklist data is stored locally in your browser; there is no account or submission.</p>
        </Card>

        <Card className="stack">
          <div>
            <p className="eyebrow">A clean layout</p>
            <h2>Recommended CV order</h2>
          </div>
          <ol className="list">
            {cvOrder.map((section, index) => (
              <li key={section.title} className="cluster" style={{ alignItems: 'flex-start' }}>
                <Tag tone={index === 0 ? 'warning' : 'neutral'}>{String(index + 1).padStart(2, '0')}</Tag>
                <div>
                  <p className="strong">{section.title}</p>
                  <p className="muted small">{section.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <section className="section" aria-labelledby="coaching-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Optional support</p>
            <h2 id="coaching-heading">Coaching services</h2>
            <p className="muted small">These are example services and prices. You cannot book or pay for them here yet.</p>
          </div>
        </div>
        <div className="grid grid--three">
          {coachingOptions.map((option) => (
            <Card key={option.title} className="stack">
              <div className="cluster cluster--between">
                <Tag>{formatUGX(option.price)}</Tag>
                <span className="muted small">Optional</span>
              </div>
              <h3>{option.title}</h3>
              <p className="muted small">An example of coaching support for your application.</p>
              <Button variant="secondary" onClick={() => toast('Coaching requests and payments are not available here yet.')}>Request information</Button>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
