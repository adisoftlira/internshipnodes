import { useMemo, useState } from 'react';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { eventDate, events as exampleEvents } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { usePublishedRecords } from '../lib/usePublishedRecords';

type EventRecord = { id: string; title: string; startAt: string; time?: string; venue: string; category: string; description?: string };
const prototypeEvents: EventRecord[] = exampleEvents.map((item, index) => {
  const date = eventDate(item.daysAhead);
  const [hours, minutes] = item.time.split(':').map(Number);
  date.setHours(hours, minutes, 0, 0);
  return { id: `sample-${index}`, title: item.title, startAt: date.toISOString(), time: item.time, venue: item.venue, category: item.category };
});
function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function monthLabel(date: Date) { return new Intl.DateTimeFormat('en-UG', { month: 'long', year: 'numeric' }).format(date); }

export function EventsPage() {
  const toast = useToast();
  const { records, loading, error, isPrototype, reload } = usePublishedRecords<EventRecord>('events', prototypeEvents);
  const [anchor] = useState(() => { const date = new Date(); date.setHours(0, 0, 0, 0); return date; });
  const [viewMonth, setViewMonth] = useState(() => new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  const [selectedKey, setSelectedKey] = useState(() => dateKey(anchor));
  const [rsvps, setRsvps] = useLocalStorage<string[]>('event-prototype-rsvps', []);
  const datedEvents = useMemo(() => records.map((item) => ({ ...item, date: new Date(item.startAt) })).filter((item) => !Number.isNaN(item.date.getTime())), [records]);
  const eventsByDate = new Map<string, typeof datedEvents>();
  datedEvents.forEach((item) => { const key = dateKey(item.date); eventsByDate.set(key, [...(eventsByDate.get(key) ?? []), item]); });
  const selectedEvents = eventsByDate.get(selectedKey) ?? [];
  const firstOfMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  const calendarStart = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1 - firstOfMonth.getDay());
  const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
  const cellCount = Math.ceil((firstOfMonth.getDay() + daysInMonth) / 7) * 7;
  const calendarDays = Array.from({ length: cellCount }, (_, index) => { const date = new Date(calendarStart.getFullYear(), calendarStart.getMonth(), calendarStart.getDate() + index); return { date, key: dateKey(date) }; });
  const calendarWeeks = Array.from({ length: cellCount / 7 }, (_, week) => calendarDays.slice(week * 7, week * 7 + 7));
  const moveMonth = (offset: number) => { const nextMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + offset, 1); setViewMonth(nextMonth); setSelectedKey(dateKey(nextMonth)); };
  const toggleRsvp = (eventKey: string) => { const alreadySaved = rsvps.includes(eventKey); setRsvps((current) => alreadySaved ? current.filter((key) => key !== eventKey) : [...current, eventKey]); toast(alreadySaved ? 'Event removed from your saved list. No booking was made.' : 'Event saved on this device. This does not reserve a place.'); };

  return <>
    <PageHeading eyebrow="Events calendar" title="Keep an eye on what’s coming up" description="Browse published workshops, placement dates, and meet-ups. Event dates use your device’s local calendar." />
    {isPrototype && <Card className="notice-card"><p className="muted small">These are example events, not confirmed upcoming events. Saved events stay on this device and do not reserve a place.</p></Card>}
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading published events…</p>}{error && <p className="form-alert" role="alert">Published events could not be loaded: {error} <Button variant="quiet" size="small" onClick={reload}>Try again</Button></p>}
    <div className="grid grid--wide">
      <Card className="stack"><div className="cluster cluster--between"><div><p className="eyebrow">Monthly view</p><h2 id="calendar-month">{monthLabel(viewMonth)}</h2></div><div className="cluster"><Button variant="secondary" size="small" onClick={() => moveMonth(-1)} aria-label="Show previous month">← Previous</Button><Button variant="secondary" size="small" onClick={() => moveMonth(1)} aria-label="Show next month">Next →</Button></div></div>
        <div className="calendar-grid" role="grid" aria-labelledby="calendar-month"><div role="row" style={{ display: 'contents' }}>{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div className="calendar-grid__weekday" role="columnheader" key={day} aria-label={day}>{day}</div>)}</div>
          {calendarWeeks.map((week, weekIndex) => <div role="row" key={`week-${weekIndex}`} style={{ display: 'contents' }}>{week.map(({ date, key }) => { const sameMonth = date.getMonth() === viewMonth.getMonth(); const hasEvent = eventsByDate.has(key); const classNames = ['calendar-day', hasEvent ? 'calendar-day--event' : '', key === dateKey(anchor) ? 'calendar-day--today' : '', key === selectedKey ? 'calendar-day--selected' : ''].filter(Boolean).join(' '); return <div role="gridcell" key={key} aria-selected={key === selectedKey}><button type="button" className={classNames} onClick={() => setSelectedKey(key)} aria-label={`${new Intl.DateTimeFormat('en-UG', { dateStyle: 'full' }).format(date)}${hasEvent ? ', events scheduled' : ''}${key === dateKey(anchor) ? ', today' : ''}`} aria-pressed={key === selectedKey} aria-current={key === dateKey(anchor) ? 'date' : undefined} style={{ opacity: sameMonth ? 1 : 0.45 }}>{date.getDate()}</button></div>; })}</div>)}
        </div><p className="form-hint">A red dot marks a day with an event. Choose a date to view its details.</p>
      </Card>
      <Card className="stack" aria-live="polite"><div><p className="eyebrow">Selected day</p><h2>{new Intl.DateTimeFormat('en-UG', { dateStyle: 'full' }).format(new Date(`${selectedKey}T12:00:00`))}</h2></div>
        {selectedEvents.length === 0 ? <EmptyState title="No events listed for this date">Select another day to explore the calendar.</EmptyState> : selectedEvents.map((item) => { const eventKey = item.id; const isRsvped = rsvps.includes(eventKey); return <article key={eventKey} className="detail-block stack stack--tight"><div className="cluster cluster--between"><Tag tone="warning">{item.category}</Tag><span className="muted small">{new Intl.DateTimeFormat('en-UG', { timeStyle: 'short' }).format(item.date)}</span></div><h3>{item.title}</h3><p className="muted small">{item.venue}</p>{item.description && <p>{item.description}</p>}<p className="form-hint">Save this event to remember it. This does not reserve a place.</p><Button variant={isRsvped ? 'secondary' : 'primary'} size="small" aria-pressed={isRsvped} onClick={() => toggleRsvp(eventKey)}>{isRsvped ? 'Remove from my events' : 'Save this event'}</Button></article>; })}
      </Card>
    </div>
    <section className="section" aria-labelledby="upcoming-events-heading"><div className="section-heading"><div><p className="eyebrow">Coming up</p><h2 id="upcoming-events-heading">Upcoming events</h2></div></div>
      {datedEvents.length ? <div className="grid grid--three">{datedEvents.slice().sort((a, b) => a.date.getTime() - b.date.getTime()).map((item) => <Card key={item.id} className="stack stack--tight"><Tag>{item.category}</Tag><h3>{item.title}</h3><p className="muted small">{new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(item.date)}</p><p className="muted small">{item.venue}</p><Button variant="quiet" size="small" onClick={() => { setViewMonth(new Date(item.date.getFullYear(), item.date.getMonth(), 1)); setSelectedKey(dateKey(item.date)); }}>View in calendar</Button></Card>)}</div> : !loading && !error ? <Card><EmptyState title="No upcoming events published">Check back later for programme events and workshops.</EmptyState></Card> : null}
    </section>
  </>;
}
