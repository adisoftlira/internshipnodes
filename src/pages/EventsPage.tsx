import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin } from 'lucide-react';
import { EmptyState, InlineError } from '@/components/shared/states';
import { Panel, Pill } from '@/components/shared/panels';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useToast } from '../components/ui';
import { useLocalStorage } from '../lib/storage';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import workplace480 from '../assets/home/workplace-learning-480.webp';
import workplace960 from '../assets/home/workplace-learning-960.webp';
import workplace1440 from '../assets/home/workplace-learning-1440.webp';

type EventRecord = { id: string; title: string; startAt: string; time?: string; venue: string; category: string; description?: string };
// Keep backend fallback empty: published events, never prototype records.
const emptyEvents: EventRecord[] = [];
const workplaceSrcSet = `${workplace480} 480w, ${workplace960} 960w, ${workplace1440} 1440w`;
const eyebrowClass = 'text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground';
function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function monthLabel(date: Date) { return new Intl.DateTimeFormat('en-UG', { month: 'long', year: 'numeric' }).format(date); }

export function EventsPage() {
  const toast = useToast();
  const { records, loading, error, reload } = usePublishedRecords<EventRecord>('events', emptyEvents);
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

  return (
    <div className="flex flex-col">
      <section className="border-b bg-card" aria-labelledby="events-title">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 md:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-center">
          <header className="flex flex-col gap-4">
            <p className={eyebrowClass}>Events calendar</p>
            <h1 id="events-title" className="text-4xl font-semibold leading-[1.05] md:text-5xl xl:text-6xl">Keep an eye on what’s coming up</h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">Browse published workshops, placement dates, and meet-ups. Event dates use your device’s local calendar.</p>
          </header>
          <figure className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
            <img src={workplace480} srcSet={workplaceSrcSet} sizes="(min-width: 1024px) 24rem, 100vw" alt="Colleagues planning a project" className="size-full object-cover" loading="eager" fetchPriority="high" />
          </figure>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-12 md:px-6 md:py-16">
        {loading && <p className="flex items-center gap-2 rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground" role="status" aria-live="polite"><Clock3 className="size-4" aria-hidden />Loading published events…</p>}
        {error && <InlineError title="Published events could not be loaded" description={error} action={<Button type="button" variant="outline" onClick={reload}>Try again</Button>} />}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <Panel className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <p className={eyebrowClass}>Monthly view</p>
                <h2 id="calendar-month" className="text-2xl font-semibold">{monthLabel(viewMonth)}</h2>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="icon-lg" onClick={() => moveMonth(-1)} aria-label="Show previous month"><ChevronLeft aria-hidden /></Button>
                <Button variant="outline" size="icon-lg" onClick={() => moveMonth(1)} aria-label="Show next month"><ChevronRight aria-hidden /></Button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border" role="grid" aria-labelledby="calendar-month">
              <div role="row" className="contents">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div className="border-b bg-muted/60 py-3 text-center text-[10px] font-medium uppercase tracking-wide text-muted-foreground sm:text-xs" role="columnheader" key={day} aria-label={day}>{day}</div>)}
              </div>
              {calendarWeeks.map((week, weekIndex) => (
                <div role="row" key={`week-${weekIndex}`} className="contents">
                  {week.map(({ date, key }) => {
                    const sameMonth = date.getMonth() === viewMonth.getMonth();
                    const hasEvent = eventsByDate.has(key);
                    const isToday = key === dateKey(anchor);
                    const isSelected = key === selectedKey;
                    return (
                      <div role="gridcell" key={key} aria-selected={isSelected} className="contents">
                        <button
                          type="button"
                          onClick={() => setSelectedKey(key)}
                          aria-label={`${new Intl.DateTimeFormat('en-UG', { dateStyle: 'full' }).format(date)}${hasEvent ? ', events scheduled' : ''}${isToday ? ', today' : ''}`}
                          aria-pressed={isSelected}
                          aria-current={isToday ? 'date' : undefined}
                          className={cn(
                            'relative flex min-h-11 flex-col items-center justify-center gap-1 border-t border-r border-border/60 py-2 text-xs outline-none transition-colors last:border-r-0 hover:bg-muted focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-20 sm:gap-2 sm:py-4 sm:text-sm',
                            !sameMonth && 'text-muted-foreground/60',
                            isToday && 'bg-highlight/15 font-semibold',
                            isSelected && 'bg-primary text-primary-foreground hover:bg-primary',
                          )}
                        >
                          <span>{date.getDate()}</span>
                          <span className={cn('size-1.5 rounded-full sm:size-2', hasEvent ? 'bg-destructive' : 'bg-transparent', isSelected && hasEvent && 'bg-highlight')} aria-hidden />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="flex items-center gap-2 text-xs leading-relaxed text-muted-foreground"><span className="size-2 shrink-0 rounded-full bg-destructive" aria-hidden />A red dot marks a day with an event. Choose a date to view its details.</p>
          </Panel>

          <Panel className="min-w-0 lg:sticky lg:top-24" aria-live="polite">
            <div className="flex items-start gap-3 border-b pb-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-highlight/25"><CalendarDays className="size-5" aria-hidden /></span>
              <div className="flex min-w-0 flex-col gap-1">
                <p className={eyebrowClass}>Selected day</p>
                <h2 className="text-lg font-semibold">{new Intl.DateTimeFormat('en-UG', { dateStyle: 'full' }).format(new Date(`${selectedKey}T12:00:00`))}</h2>
              </div>
            </div>
            {!loading && !error && (selectedEvents.length === 0
              ? <EmptyState title="No events listed for this date" description="Select another day to explore the calendar." className="border-dashed py-8" />
              : selectedEvents.map((item) => {
                  const eventKey = item.id;
                  const isRsvped = rsvps.includes(eventKey);
                  return (
                    <article key={eventKey} className="flex flex-col gap-4 border-b py-2 last:border-b-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <Pill tone="warning">{item.category}</Pill>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="size-3.5" aria-hidden />{new Intl.DateTimeFormat('en-UG', { timeStyle: 'short' }).format(item.date)}</span>
                      </div>
                      <div className="flex flex-col gap-2"><h3 className="text-xl font-semibold leading-snug">{item.title}</h3><p className="flex items-start gap-2 text-sm text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />{item.venue}</p></div>
                      {item.description && <p className="text-sm leading-relaxed text-muted-foreground">{item.description}</p>}
                      <p className="text-xs leading-relaxed text-muted-foreground">Save this event to remember it. This does not reserve a place.</p>
                      <Button type="button" variant={isRsvped ? 'secondary' : 'default'} className="h-10 w-full" aria-pressed={isRsvped} onClick={() => toggleRsvp(eventKey)}>{isRsvped ? <><ArrowLeft data-icon="inline-start" aria-hidden />Remove from my events</> : <>Save this event<ArrowRight data-icon="inline-end" aria-hidden /></>}</Button>
                    </article>
                  );
                }))}
          </Panel>
        </div>

        <section aria-labelledby="upcoming-events-heading" className="flex flex-col gap-6 border-t pt-10">
          <div className="flex flex-col gap-3">
            <p className={eyebrowClass}>Coming up</p>
            <h2 id="upcoming-events-heading" className="text-3xl font-semibold md:text-4xl">Upcoming events</h2>
          </div>
          {datedEvents.length ? (
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {datedEvents.slice().sort((a, b) => a.date.getTime() - b.date.getTime()).map((item) => (
                <li key={item.id} className="min-w-0">
                  <article className="group flex h-full flex-col gap-4 rounded-xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-foreground/25">
                    <div className="flex items-start justify-between gap-3"><Pill tone="warning">{item.category}</Pill><CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden /></div>
                    <div className="flex flex-col gap-3"><h3 className="text-xl font-semibold leading-snug">{item.title}</h3><p className="flex items-start gap-2 text-sm text-muted-foreground"><Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden />{new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(item.date)}</p><p className="flex items-start gap-2 text-sm text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />{item.venue}</p></div>
                    <Button type="button" variant="ghost" className="mt-auto w-fit -ml-2.5" onClick={() => { setViewMonth(new Date(item.date.getFullYear(), item.date.getMonth(), 1)); setSelectedKey(dateKey(item.date)); }}>View in calendar<ArrowRight data-icon="inline-end" aria-hidden /></Button>
                  </article>
                </li>
              ))}
            </ul>
          ) : !loading && !error ? <EmptyState title="No upcoming events published" description="Check back later for programme events and workshops." /> : null}
        </section>
      </div>
    </div>
  );
}
