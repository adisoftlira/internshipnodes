import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Tag } from '../components/ui';
import { callApi } from '../lib/api';

type Health = {
  generatedAt: string;
  database: 'healthy';
  queryDurationMs: number;
  staleThresholdMinutes: number;
  notifications: { queued: number; failed: number; staleQueued: number };
  integrations: { queued: number; failed: number; dueRetries: number; staleQueued: number };
  dataExchange: { queued: number; running: number; failed: number; staleQueued: number; staleRunning: number };
};
type Counter = { label: string; value: number; warning?: boolean };

function CounterGrid({ items }: { items: Counter[] }) {
  return <div className="metric-grid">{items.map((item) => <Card key={item.label} className="stack"><span className="muted small">{item.label}</span><strong className={item.warning && item.value ? 'form-alert' : ''}>{item.value.toLocaleString()}</strong></Card>)}</div>;
}

export function AdminOperationalHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState('');
  const refresh = useCallback(async (active?: () => boolean) => {
    setLoading(true);
    try {
      const next = await callApi<Health>('getAdminOperationalHealth');
      if (active && !active()) return;
      setHealth(next);
      setError('');
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (cause) {
      if (active && !active()) return;
      setError(cause instanceof Error ? cause.message : 'Health information is unavailable.');
    } finally {
      if (!active || active()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const run = () => { void refresh(() => mounted); };
    run();
    const timer = window.setInterval(run, 60_000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [refresh]);

  return <section className="stack" aria-labelledby="operations-health-title">
    <div className="cluster"><div><h2 id="operations-health-title">Platform operations snapshot</h2><p className="muted">Read-only, platform-wide queue indicators. Counts are exact database counts; no message bodies, personal records, credentials, or endpoint secrets are returned.</p></div><Button variant="secondary" disabled={loading} onClick={() => void refresh()}>{loading ? 'Checking…' : 'Refresh now'}</Button></div>
    {error && <Card role="alert" className="form-alert"><strong>Health check unavailable</strong><p>{error}</p></Card>}
    {health && <>
      <Card className="cluster"><div><strong>Database connectivity: healthy</strong><p className="muted small">Read-only aggregate query completed in {health.queryDurationMs} ms. Last checked {lastUpdated}.</p></div><Tag tone="accent">Last checked snapshot</Tag></Card>
      <Card><h3>Notifications</h3><CounterGrid items={[{ label: 'Queued', value: health.notifications.queued }, { label: 'Failed', value: health.notifications.failed, warning: true }, { label: `Queued over ${health.staleThresholdMinutes} min`, value: health.notifications.staleQueued, warning: true }]} /></Card>
      <Card><h3>Integration deliveries</h3><CounterGrid items={[{ label: 'Queued', value: health.integrations.queued }, { label: 'Failed', value: health.integrations.failed, warning: true }, { label: 'Retries due', value: health.integrations.dueRetries, warning: true }, { label: `Queued over ${health.staleThresholdMinutes} min`, value: health.integrations.staleQueued, warning: true }]} /></Card>
      <Card><h3>Data-exchange jobs</h3><CounterGrid items={[{ label: 'Queued', value: health.dataExchange.queued }, { label: 'Running', value: health.dataExchange.running }, { label: 'Failed', value: health.dataExchange.failed, warning: true }, { label: `Queued over ${health.staleThresholdMinutes} min`, value: health.dataExchange.staleQueued, warning: true }, { label: `Running over ${health.staleThresholdMinutes} min`, value: health.dataExchange.staleRunning, warning: true }]} /></Card>
      <Card><p className="muted small">Queued or stale items indicate stored work that may need attention; they do not confirm that a background worker is running. This view intentionally does not offer retry, cancel, or delivery controls because no production consumer/worker has been independently verified. Snapshot generated {new Date(health.generatedAt).toLocaleString()}.</p></Card>
    </>}
  </section>;
}
