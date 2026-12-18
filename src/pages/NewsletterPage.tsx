import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Card, PageHeading } from '../components/ui';
import { callApi } from '../lib/api';

type Mode = 'confirm' | 'unsubscribe';

export function NewsletterPage({ mode }: { mode: Mode }) {
  const [params] = useSearchParams();
  const [state, setState] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const email = params.get('email') || '';
    const token = params.get('token') || '';
    if (!email || !token) { setState('error'); setMessage('This link is incomplete or invalid.'); return; }
    const action = mode === 'confirm' ? 'confirmWeeklyPlacementEmail' : 'unsubscribeWeeklyPlacementEmail';
    void callApi(action, { email, token }).then(() => {
      setState('success');
      setMessage(mode === 'confirm' ? 'Your subscription is confirmed. You will receive eligible weekly placement updates.' : 'You have been unsubscribed from optional newsletter updates.');
    }).catch((cause) => {
      setState('error');
      setMessage(cause instanceof Error ? cause.message : 'This link is invalid or has expired.');
    });
  }, [mode, params]);

  const title = mode === 'confirm' ? 'Confirm newsletter subscription' : 'Newsletter preferences';
  return <div className="content-narrow"><PageHeading eyebrow="Newsletter" title={title} description="Optional InternshipNodes updates are separate from account, transactional, and security messages." /><Card className="stack mt-16">{state === 'loading' && <p role="status">Checking your secure link…</p>}{state !== 'loading' && <p className={state === 'error' ? 'form-alert' : 'form-hint'} role={state === 'error' ? 'alert' : 'status'}>{message}</p>}{state === 'error' && <p className="muted small">Confirmation links expire after 72 hours. Submit the signup form again to request a fresh link.</p>}<div className="cluster"><Link className="button button--primary" to="/">Return to InternshipNodes</Link>{state === 'error' && <Button variant="secondary" onClick={() => window.location.reload()}>Try again</Button>}</div></Card></div>;
}
