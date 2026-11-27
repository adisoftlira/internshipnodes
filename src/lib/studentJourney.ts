export type JourneyEntry = { status?: string; hours?: number; week?: number; submittedAt?: string | null; createdAt?: string | null; reviewedAt?: string | null; reviewerName?: string; reviewNote?: string };
export type JourneyPlacement = { startDate?: string | null; endDate?: string | null; durationWeeks?: number | null; status?: string };

export function studentPanelState(loading: boolean, error: string, hasData: boolean): 'loading' | 'error' | 'ready' | 'empty' {
  if (loading) return 'loading';
  if (error) return 'error';
  return hasData ? 'ready' : 'empty';
}

export function selectPublishedOpenListings<T extends { status?: string; slots?: number; applicationDeadline?: string | null }>(listings: T[], now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  return listings.filter((listing) => {
    if (listing.status !== 'published' || !Number.isInteger(listing.slots) || Number(listing.slots) < 1) return false;
    if (!listing.applicationDeadline) return true;
    const deadline = new Date(listing.applicationDeadline);
    return !Number.isNaN(deadline.getTime()) && deadline.toISOString().slice(0, 10) >= today;
  });
}

export function summarizeLogbook(entries: JourneyEntry[], placement: JourneyPlacement, now = new Date()) {
  const counts = { draft: 0, pending: 0, returned: 0, signed: 0, other: 0 };
  const signedWeeks = new Set<number>();
  for (const entry of entries) {
    const status = entry.status ?? 'other';
    if (status === 'returned' || status === 'changesRequested') counts.returned += 1;
    else if (status === 'draft' || status === 'pending' || status === 'signed') counts[status] += 1;
    else counts.other += 1;
    if (status === 'signed' && Number.isFinite(Number(entry.week))) signedWeeks.add(Number(entry.week));
  }
  const dates = entries.map((entry) => ({ entry, at: Date.parse(String(entry.submittedAt ?? entry.createdAt ?? '')) })).filter((item) => Number.isFinite(item.at)).sort((a, b) => b.at - a.at);
  const start = placement.startDate ? Date.parse(placement.startDate) : NaN;
  const end = placement.endDate ? Date.parse(placement.endDate) : NaN;
  const derivedWeeks = Number.isFinite(start) && Number.isFinite(end) && end >= start ? Math.ceil((end - start + 1) / (7 * 86400000)) : null;
  const duration = Number(placement.durationWeeks);
  const expectedWeeks = Number.isInteger(duration) && duration > 0 ? duration : derivedWeeks;
  return {
    counts,
    totalEntries: entries.length,
    totalHours: entries.reduce((sum, entry) => sum + (Number.isFinite(Number(entry.hours)) && Number(entry.hours) > 0 ? Number(entry.hours) : 0), 0),
    signedWeeks: signedWeeks.size,
    completedWeeks: signedWeeks.size,
    expectedWeeks,
    latestEntry: dates[0]?.entry ?? null,
    placementDatesKnown: Boolean(placement.startDate || placement.endDate),
    now: now.toISOString(),
  };
}

export type PdfLogbookEntry = {
  week: number; topic?: string; dateStart?: string; dateEnd?: string; hours?: number; status?: string;
  placementTitle?: string; hostName?: string; supervisorName?: string;
  theory?: string; tasks?: string; result?: string; challenges?: string; lessons?: string; notes?: string;
  reviewNote?: string; reviewerName?: string; reviewedAt?: string | null;
};

function ascii(value: unknown) {
  return String(value ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '?').replace(/([\\()])/g, '\\$1');
}
function wrappedLines(value: string, width = 88) {
  const words = ascii(value).split(/\s+/); const output: string[] = []; let line = '';
  for (const word of words) {
    if (!word) continue;
    if (line && `${line} ${word}`.length > width) { output.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) output.push(line);
  return output;
}

/** Generate a simple, searchable PDF with an explicit review-status notice; no names are treated as signatures. */
export function createLogbookPdf(title: string, entries: PdfLogbookEntry[]) {
  const lines = [title, 'InternshipNodes - student logbook export', 'This PDF is a record export. Typed names are not verified signatures.', ''];
  for (const entry of entries) {
    if (entry.placementTitle || entry.hostName || entry.supervisorName) lines.push(`Placement: ${entry.placementTitle || 'Field placement'} | Host: ${entry.hostName || 'Not recorded'} | Assigned supervisor: ${entry.supervisorName || 'Not recorded'}`);
    lines.push(`Week ${entry.week}: ${entry.topic || 'Learning record'} | ${entry.hours ?? 0} hours | ${entry.dateStart || 'date not set'} to ${entry.dateEnd || 'date not set'}`);
    const approved = entry.status === 'signed';
    lines.push(`Review status: ${approved ? 'APPROVED IN APP - supervisor review recorded' : `UNSIGNED / NOT APPROVED - ${entry.status || 'unknown status'}`}`);
    if (entry.reviewedAt) lines.push(`Review metadata: ${entry.reviewerName || 'Reviewer not named'} · ${entry.reviewedAt}`);
    for (const [label, value] of [['Theory', entry.theory], ['Activities', entry.tasks], ['Results', entry.result], ['Challenges', entry.challenges], ['Lessons learned', entry.lessons], ['Supporting notes', entry.notes], ['Supervisor comment', entry.reviewNote]] as const) {
      if (value) lines.push(`${label}: ${value}`);
    }
    lines.push('', '');
  }
  const pages: string[][] = [[]];
  for (const value of lines.flatMap((line) => wrappedLines(line))) {
    if (pages.at(-1)!.length >= 48) pages.push([]);
    pages.at(-1)!.push(value);
  }
  const objects: string[] = [''];
  const add = (value: string) => { objects.push(value); return objects.length - 1; };
  const catalogId = add(''); const pagesId = add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds: number[] = [];
  for (const pageLines of pages) {
    const stream = `BT\n/F1 9 Tf\n45 800 Td\n12 TL\n${pageLines.map((line) => `(${ascii(line)}) Tj T*`).join('\n')}\nET`;
    const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  let pdf = '%PDF-1.4\n% InternshipNodes\n'; const offsets = [0];
  for (let index = 1; index < objects.length; index += 1) { offsets[index] = pdf.length; pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`; }
  const xref = pdf.length; pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let index = 1; index < objects.length; index += 1) pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}
