import { useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { starterLogbook, type LogEntry } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { supabaseConfigured } from '../lib/supabase';
import { ConnectedLogbook } from './ConnectedLogbook';

type EntryDraft = { week: string; topic: string; tasks: string; result: string; hours: string };
const blankDraft: EntryDraft = { week: '', topic: '', tasks: '', result: '', hours: '' };

function PrototypeLogbookPage() {
  const [entries, setEntries] = useLocalStorage<LogEntry[]>('logbook-entries', starterLogbook);
  const [draft, setDraft] = useState<EntryDraft>(blankDraft);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [formError, setFormError] = useState('');
  const showToast = useToast();

  function updateDraft(field: keyof EntryDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    if (formError) setFormError('');
  }

  function addEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const week = Number(draft.week);
    const hours = Number(draft.hours);
    if (!draft.week || !draft.topic.trim() || !draft.tasks.trim() || !draft.result.trim() || !draft.hours) {
      setFormError('Complete every field before adding this local example entry.');
      return;
    }
    if (!Number.isInteger(week) || week < 1 || week > 52) {
      setFormError('Week must be a whole number from 1 to 52.');
      return;
    }
    if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
      setFormError('Hours must be between 1 and 168 for a single week.');
      return;
    }

    const entry: LogEntry = {
      id: Date.now(),
      week,
      topic: draft.topic.trim(),
      tasks: draft.tasks.trim(),
      result: draft.result.trim(),
      hours,
      status: 'pending',
    };
    setEntries((current) => [...current, entry].sort((a, b) => a.week - b.week));
    setDraft(blankDraft);
    setFormError('');
    showToast('Example entry added to this browser only; nothing was sent.');
  }

  function simulateSignOff(entry: LogEntry) {
    const note = (notes[entry.id] ?? '').trim();
    if (!note) {
      showToast('Add a note to this simulated sign-off first.');
      return;
    }
    setEntries((current) => current.map((item) => item.id === entry.id
      ? { ...item, status: 'signed', supervisorNote: note }
      : item));
    setNotes((current) => ({ ...current, [entry.id]: '' }));
    showToast('Simulated sign-off saved locally; no supervisor was contacted.');
  }

  return (
    <>
      <PageHeading
        eyebrow="Practical learning · Uganda"
        title="Weekly logbook"
        description="Record the theory you applied, tasks completed, outcomes, and hours for each week of your field attachment."
      />

      <Card className="notice-card">
        <div className="cluster cluster--between">
          <div>
            <p className="strong">Local-only simulation</p>
            <p className="muted small">Entries and simulated review status are saved in this browser. Nothing is sent to a supervisor or server.</p>
          </div>
          <Tag tone="warning">Not submitted</Tag>
        </div>
      </Card>

      <section className="section grid grid--wide" aria-label="Logbook entries and add-entry form">
        <div className="stack">
          <div className="section-heading">
            <div>
              <h2>Your weekly entries</h2>
              <p className="muted small">Example entries and anything you add stay on this device.</p>
            </div>
            <Tag>{entries.length} entries</Tag>
          </div>
          {entries.length === 0 ? <Card><EmptyState title="No entries yet">Use the form to add a local example of your weekly learning record.</EmptyState></Card> : entries.map((entry) => (
            <Card key={entry.id}>
              <div className="cluster cluster--between">
                <div>
                  <p className="eyebrow">Week {entry.week} · {entry.hours} hours</p>
                  <h3>{entry.topic}</h3>
                </div>
                <Tag tone={entry.status === 'signed' ? 'success' : 'warning'}>{entry.status === 'signed' ? 'Signed · simulated' : 'Pending · example'}</Tag>
              </div>
              <div className="detail-block">
                <strong>Theory applied</strong>
                <p>{entry.topic}</p>
              </div>
              <div className="detail-block">
                <strong>Tasks completed</strong>
                <p>{entry.tasks}</p>
              </div>
              <div className="detail-block">
                <strong>Result or lesson</strong>
                <p>{entry.result}</p>
              </div>
              {entry.supervisorNote && (
                <div className="form-alert" style={{ marginTop: 12 }}>
                  <strong>Note · {entry.status === 'signed' ? 'sample / simulated' : 'example'}</strong>
                  <p>{entry.supervisorNote}</p>
                </div>
              )}
              {entry.status === 'pending' && (
                <div className="form-stack" style={{ marginTop: 14 }}>
                  <label htmlFor={`signoff-note-${entry.id}`}>Note for this simulated sign-off
                    <textarea
                      id={`signoff-note-${entry.id}`}
                      value={notes[entry.id] ?? ''}
                      onChange={(event) => setNotes((current) => ({ ...current, [entry.id]: event.target.value }))}
                      placeholder="Add a sample review note"
                      rows={3}
                    />
                  </label>
                  <Button type="button" variant="secondary" onClick={() => simulateSignOff(entry)}>Simulate sign-off</Button>
                </div>
              )}
            </Card>
          ))}
        </div>

        <Card>
          <p className="eyebrow">Browser preview</p>
          <h2 style={{ fontSize: '1.35rem', marginBottom: 12 }}>Add a weekly entry</h2>
          <form className="form-stack" onSubmit={addEntry} noValidate>
            <div className="form-row">
              <label htmlFor="log-week">Week number
                <input id="log-week" type="number" min="1" max="52" step="1" inputMode="numeric" required value={draft.week} onChange={(event) => updateDraft('week', event.target.value)} />
              </label>
              <label htmlFor="log-hours">Hours worked
                <input id="log-hours" type="number" min="1" max="168" step="0.5" inputMode="decimal" required value={draft.hours} onChange={(event) => updateDraft('hours', event.target.value)} />
              </label>
            </div>
            <label htmlFor="log-theory">Theory applied
              <input id="log-theory" type="text" required maxLength={120} value={draft.topic} onChange={(event) => updateDraft('topic', event.target.value)} placeholder="e.g. Stock control principles" />
            </label>
            <label htmlFor="log-tasks">Tasks completed
              <textarea id="log-tasks" required maxLength={1000} value={draft.tasks} onChange={(event) => updateDraft('tasks', event.target.value)} placeholder="Describe the work you completed" />
            </label>
            <label htmlFor="log-result">Result or lesson
              <textarea id="log-result" required maxLength={1000} value={draft.result} onChange={(event) => updateDraft('result', event.target.value)} placeholder="What changed or what did you learn?" />
            </label>
            <p className="form-hint">Use a whole week from 1–52 and 1–168 hours. This creates a pending example entry in local browser storage only.</p>
            {formError && <p className="form-alert" role="alert">{formError}</p>}
            <Button type="submit" variant="primary">Add local example entry</Button>
          </form>
        </Card>
      </section>
    </>
  );
}

export function LogbookPage() {
  return supabaseConfigured ? <ConnectedLogbook /> : <PrototypeLogbookPage />;
}
