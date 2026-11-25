import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { placements, type Region } from '../data/content';

const supportTone = (support: string): 'neutral' | 'success' | 'warning' => {
  if (support === 'Paid') return 'success';
  if (support === 'Transport') return 'warning';
  return 'neutral';
};

export function InternshipsPage() {
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState<Region | ''>('');
  const showToast = useToast();

  const filteredPlacements = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return placements.filter((placement) => {
      const matchesRegion = region === '' || placement.region === region;
      const searchableText = `${placement.role} ${placement.host} ${placement.town} ${placement.region}`.toLocaleLowerCase();
      return matchesRegion && (!normalizedQuery || searchableText.includes(normalizedQuery));
    });
  }, [query, region]);

  return (
    <>
      <PageHeading
        eyebrow="Find your next step"
        title="Open internships"
        description="Search sample field attachment listings by role, host organisation, town, or region. Slot counts reflect the listings shown here."
        action={<Tag tone="warning">Uganda</Tag>}
      />

      <Card aria-label="Internship filters">
        <div className="form-row">
          <label htmlFor="internship-search">
            Search internships
            <input
              id="internship-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Role, host, town, or region"
              aria-describedby="internship-search-help"
            />
            <span id="internship-search-help" className="form-hint">For example: finance, Kampala, or Northern.</span>
          </label>
          <label htmlFor="internship-region">
            Region
            <select
              id="internship-region"
              value={region}
              onChange={(event) => setRegion(event.target.value as Region | '')}
            >
              <option value="">All regions</option>
              <option value="Central">Central</option>
              <option value="Eastern">Eastern</option>
              <option value="Northern">Northern</option>
              <option value="Western">Western</option>
            </select>
          </label>
        </div>
      </Card>

      <div className="section-heading section" aria-live="polite" aria-atomic="true">
        <div>
          <h2>Placements</h2>
          <p className="muted small">{filteredPlacements.length} {filteredPlacements.length === 1 ? 'result' : 'results'}</p>
        </div>
        {(query || region) && (
          <Button
            type="button"
            variant="quiet"
            size="small"
            onClick={() => { setQuery(''); setRegion(''); }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {filteredPlacements.length > 0 ? (
        <div className="grid">
          {filteredPlacements.map((placement) => (
            <Card key={placement.id} className="placement-card">
              <div className="cluster cluster--between">
                <Tag>{placement.region}</Tag>
                <Tag tone={supportTone(placement.support)}>{placement.support} support</Tag>
              </div>
              <h3 style={{ marginTop: 12 }}>{placement.role}</h3>
              <p className="strong" style={{ marginTop: 7 }}>{placement.host}</p>
              <p className="muted small" style={{ marginTop: 3 }}>{placement.town}, {placement.region} region</p>
              <div className="cluster cluster--between" style={{ marginTop: 16 }}>
                <span className="small strong">
                  {placement.slots > 0
                    ? `${placement.slots} ${placement.slots === 1 ? 'slot' : 'slots'} available`
                    : 'No slots currently listed'}
                </span>
                <Button
                  type="button"
                  variant="primary"
                  size="small"
                  disabled={placement.slots === 0}
                  aria-label={`Apply for ${placement.role} at ${placement.host}`}
                  onClick={() => showToast('Account and application access will be available when authentication is connected.')}
                >
                  {placement.slots > 0 ? 'Apply' : 'Full'}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState title="No internships match those filters">
            Try another keyword or choose a different region. You can also <Link to="/resources">browse student resources</Link> while you explore.
          </EmptyState>
        </Card>
      )}
      <p className="form-hint section">Prototype listings only. Choosing Apply does not submit an application.</p>
    </>
  );
}
