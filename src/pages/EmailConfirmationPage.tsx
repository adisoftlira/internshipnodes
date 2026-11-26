import { Link } from 'react-router-dom';
import { Card, PageHeading } from '../components/ui';
import { useAuth } from '../lib/AuthContext';

export function EmailConfirmationPage() {
  const { loading, user } = useAuth();

  const title = loading
    ? 'Confirming your email'
    : user
      ? 'Email confirmed'
      : 'This confirmation link could not be verified';

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <PageHeading
        eyebrow="Email confirmation"
        title={title}
        description={loading
          ? 'Please wait while we check your confirmation.'
          : user
            ? 'Your email address has been confirmed. You can continue to your account.'
            : 'The link may have expired or already been used. Return to sign in, or create a new account if you have not registered yet.'}
      />
      {!loading && (
        <Card role="status" style={{ marginTop: 16 }}>
          <Link to={user ? '/dashboard' : '/login'} className="button button--primary">
            {user ? 'Continue to your account' : 'Go to sign in'}
          </Link>
          {!user && <p className="form-hint" style={{ marginTop: 12 }}>If you still need to register, <Link to="/signup">create an account</Link> to request a new confirmation email.</p>}
        </Card>
      )}
    </div>
  );
}
