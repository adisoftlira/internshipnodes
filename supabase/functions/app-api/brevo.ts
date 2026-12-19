export type BrevoRecipient = { email: string; name?: string };
export type BrevoEmail = {
  to: BrevoRecipient[];
  subject: string;
  htmlContent: string;
  textContent: string;
  tags?: string[];
};
export type BrevoSendResult = { accepted: true; providerMessageId: string | null };
export type BrevoFailure = {
  accepted: false;
  transient: boolean;
  code: string;
  retryAfterSeconds: number | null;
};
export type BrevoDiagnostics = {
  configured: boolean;
  senderEmail: string | null;
  senderDomain: string | null;
  apiReachability: 'not_checked' | 'reachable' | 'unauthorized' | 'forbidden' | 'rate_limited' | 'provider_error' | 'network_error';
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SUBJECT_LENGTH = 180;
const MAX_BODY_LENGTH = 100_000;
const MAX_RECIPIENTS = 50;

export function validateBrevoEmail(input: BrevoEmail): void {
  if (!Array.isArray(input.to) || input.to.length < 1 || input.to.length > MAX_RECIPIENTS) throw new Error('Brevo recipient list is invalid.');
  for (const recipient of input.to) {
    if (!recipient || typeof recipient.email !== 'string' || !EMAIL_RE.test(recipient.email.trim()) || recipient.email.length > 320) throw new Error('Brevo recipient is invalid.');
    if (recipient.name !== undefined && (typeof recipient.name !== 'string' || recipient.name.length > 160)) throw new Error('Brevo recipient name is invalid.');
  }
  if (typeof input.subject !== 'string' || !input.subject.trim() || input.subject.length > MAX_SUBJECT_LENGTH) throw new Error('Brevo subject is invalid.');
  if (typeof input.htmlContent !== 'string' || input.htmlContent.length > MAX_BODY_LENGTH) throw new Error('Brevo HTML content is invalid.');
  if (typeof input.textContent !== 'string' || input.textContent.length > MAX_BODY_LENGTH) throw new Error('Brevo text content is invalid.');
  if (input.tags && (!Array.isArray(input.tags) || input.tags.some((tag) => typeof tag !== 'string' || !/^[a-z0-9_.-]{1,40}$/i.test(tag)))) throw new Error('Brevo tags are invalid.');
}

function providerFailure(status: number, retryAfter: string | null): BrevoFailure {
  const transient = status === 408 || status === 425 || status === 429 || status >= 500;
  const retryAfterSeconds = retryAfter && /^\d+$/.test(retryAfter)
    ? Math.min(Number(retryAfter), 3600)
    : retryAfter ? Math.max(0, Math.min(3600, Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000))) : null;
  return { accepted: false, transient, code: `provider_http_${status}`, retryAfterSeconds };
}

export async function getBrevoDiagnostics(fetcher: typeof fetch = fetch): Promise<BrevoDiagnostics> {
  const apiKey = Deno.env.get('BREVO_API_KEY')?.trim() ?? '';
  const senderName = Deno.env.get('BREVO_SENDER_NAME')?.trim() ?? '';
  const senderEmail = Deno.env.get('BREVO_SENDER_EMAIL')?.trim().toLowerCase() ?? '';
  const configured = Boolean(apiKey && senderName && senderEmail && EMAIL_RE.test(senderEmail) && senderName.length <= 160);
  const safeSenderEmail = senderEmail && EMAIL_RE.test(senderEmail) ? senderEmail : null;
  const senderDomain = safeSenderEmail?.split('@')[1] ?? null;
  if (!configured) return { configured: false, senderEmail: safeSenderEmail, senderDomain, apiReachability: 'not_checked' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetcher('https://api.brevo.com/v3/account', { headers: { accept: 'application/json', 'api-key': apiKey }, signal: controller.signal });
    const apiReachability = response.status === 401 ? 'unauthorized' : response.status === 403 ? 'forbidden' : response.status === 429 ? 'rate_limited' : response.ok ? 'reachable' : 'provider_error';
    return { configured: true, senderEmail: safeSenderEmail, senderDomain, apiReachability };
  } catch {
    return { configured: true, senderEmail: safeSenderEmail, senderDomain, apiReachability: 'network_error' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendBrevoEmail(input: BrevoEmail, fetcher: typeof fetch = fetch): Promise<BrevoSendResult | BrevoFailure> {
  validateBrevoEmail(input);
  const apiKey = Deno.env.get('BREVO_API_KEY')?.trim();
  const senderName = Deno.env.get('BREVO_SENDER_NAME')?.trim();
  const senderEmail = Deno.env.get('BREVO_SENDER_EMAIL')?.trim();
  if (!apiKey || !senderName || !senderEmail || !EMAIL_RE.test(senderEmail) || senderName.length > 160) throw new Error('Brevo email configuration is unavailable.');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetcher('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { accept: 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ sender: { name: senderName, email: senderEmail }, to: input.to, subject: input.subject, htmlContent: input.htmlContent, textContent: input.textContent, tags: input.tags }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) return providerFailure(response.status, response.headers.get('retry-after'));
  let providerMessageId: string | null = null;
  try {
    const data = await response.json() as { messageId?: unknown };
    providerMessageId = typeof data.messageId === 'string' && data.messageId.length <= 240 ? data.messageId : null;
  } catch { /* Brevo accepted the request; an optional response id is unavailable. */ }
  return { accepted: true, providerMessageId };
}
