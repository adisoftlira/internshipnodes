export type ApplicationStatusTone = 'neutral' | 'success' | 'warning' | 'accent';

const labels: Record<string, string> = {
  applied: 'Submitted',
  underReview: 'Under review',
  shortlisted: 'Shortlisted',
  accepted: 'Accepted',
  rejected: 'Not selected',
  withdrawn: 'Withdrawn',
};

export function applicationStatusLabel(status?: string | null): string {
  if (!status) return 'Unknown';
  return labels[status] ?? status.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toLocaleUpperCase());
}

export function applicationStatusTone(status?: string | null): ApplicationStatusTone {
  if (status === 'accepted' || status === 'shortlisted') return 'success';
  if (status === 'underReview') return 'warning';
  if (status === 'rejected') return 'accent';
  return 'neutral';
}
