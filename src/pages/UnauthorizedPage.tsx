import { Link } from 'react-router-dom';
import { Card, PageHeading } from '../components/ui';

export function UnauthorizedPage() {
  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <PageHeading
        eyebrow="Restricted area"
        title="You do not have administrator access"
        description="This account is registered for normal InternshipNodes platform access, but it has not been approved for administrative functions."
      />
      <Card className="notice-card">
        <p className="muted">If you believe you should be an administrator, contact the platform owner. Administrator privileges are assigned through a trusted server-side process.</p>
        <div className="cluster" style={{ marginTop: 16 }}>
          <Link className="button button--primary" to="/dashboard">Return to dashboard</Link>
          <Link className="button button--secondary" to="/internships">Browse internships</Link>
        </div>
      </Card>
    </div>
  );
}
