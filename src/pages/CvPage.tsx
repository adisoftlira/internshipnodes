import { Button, Card, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { coachingOptions, cvChecklist, formatUGX } from '../data/content';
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
  const [checked, setChecked] = useLocalStorage<boolean[]>('cv-checklist', () => cvChecklist.map(() => false));
  const completed = checked.filter(Boolean).length;

  const toggleChecklistItem = (index: number) => {
    setChecked((current) => cvChecklist.map((_, itemIndex) => itemIndex === index ? !current[itemIndex] : Boolean(current[itemIndex])));
  };

  return (
    <>
      <PageHeading
        eyebrow="CV guidance"
        title="Make your CV internship-ready"
        description="A practical checklist for applications in Uganda, plus a clear order for presenting your experience. Your checklist is saved only in this browser."
      />

      <div className="grid grid--wide">
        <Card className="card--accent stack">
          <div>
            <p className="eyebrow">Before you apply</p>
            <h2>Application checklist</h2>
            <p className="muted small" style={{ marginTop: 7 }}>Tick off each item as you prepare. This progress stays on this device.</p>
          </div>
          <ProgressBar value={completed} max={cvChecklist.length} label="CV preparation" />
          <ul className="list">
            {cvChecklist.map((item, index) => (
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
            <p className="muted small">Sample service ideas and indicative prices. Requests and payments are not connected.</p>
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
              <p className="muted small">A sample coaching option to help you prepare your application materials.</p>
              <Button variant="secondary" onClick={() => toast('Coaching requests and payments are not connected in this preview.')}>Request information</Button>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
