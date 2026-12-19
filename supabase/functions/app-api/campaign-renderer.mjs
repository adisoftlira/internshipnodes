export function renderCampaignTemplate({ templateSubject, templateBody, title, campaignMessage, firstName }) {
  const fallbackBody = String(campaignMessage ?? '');
  const bodyTemplate = String(templateBody ?? '').trim() || fallbackBody;
  const bodyText = bodyTemplate
    .replaceAll('{{title}}', String(title ?? ''))
    .replaceAll('{{message}}', fallbackBody)
    .replace(/\{\{\s*first_name\s*\}\}/gi, String(firstName ?? '').trim().split(/\s+/)[0] || 'there');
  const subject = String(templateSubject ?? '{{title}}')
    .replaceAll('{{title}}', String(title ?? ''))
    .replaceAll('{{message}}', fallbackBody)
    .trim();
  return { subject: subject || String(title ?? ''), bodyText };
}
