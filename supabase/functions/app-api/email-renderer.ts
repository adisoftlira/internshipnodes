export type NotificationEmailTemplate = {
  id: string;
  template_key: string;
  subject: string;
  metadata?: Record<string, unknown> | null;
};

export type NotificationEmail = {
  title: string;
  message: string;
  href?: string | null;
};

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] ?? character));
}

function safeHref(value: unknown): string {
  const href = String(value ?? '').trim();
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function normalizeBrandText(value: string): string {
  const legacyBrand = ['Internship', 'Nodes'].join('');
  return value.replace(new RegExp(`\\b${legacyBrand}\\b`, 'g'), 'InternshipNode');
}

export function renderNotificationEmail(template: NotificationEmailTemplate, notification: NotificationEmail): { subject: string; textContent: string; htmlContent: string } {
  const title = normalizeBrandText(String(notification.title ?? '').trim());
  const message = normalizeBrandText(String(notification.message ?? '').trim());
  const href = safeHref(notification.href);
  const subject = normalizeBrandText(template.subject)
    .replaceAll('{{title}}', title)
    .replaceAll('{{message}}', message)
    .trim();
  const link = href ? `<p><a href="${escapeHtml(href)}">Open InternshipNode</a></p>` : '';
  return {
    subject: subject || title,
    textContent: `${title}\n\n${message}${href ? `\n\nOpen InternshipNode: ${href}` : ''}`.trim(),
    htmlContent: `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>${link}`,
  };
}
