import { Link } from 'react-router-dom';
import { Card, PageHeading, Tag } from '../components/ui';

export function LoginPage() {
  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <PageHeading
        eyebrow="Account access"
        title="Sign-in is not connected yet"
        description="Internship browsing and student guidance can be explored without an account."
      />
      <Card className="notice-card">
        <div className="cluster">
          <Tag tone="warning">Coming when connected</Tag>
          <span className="notice-card__icon" aria-hidden="true">i</span>
        </div>
        <h2 style={{ marginTop: 16 }}>Your account space is not available in this prototype.</h2>
        <p className="muted" style={{ marginTop: 10 }}>
          Sign-in will be available when authentication is connected. No account can be created or accessed here.
        </p>
        <Link className="button button--primary" to="/internships" style={{ marginTop: 20 }}>
          Return to internships
        </Link>
      </Card>
    </div>
  );
}
