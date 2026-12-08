export type ApiActor = { [key: string]: unknown };
export type ApiHttpDependencies<TActor> = {
  allowedOrigins: ReadonlySet<string>;
  publicActions: ReadonlySet<string>;
  authenticate: (authorization: string | null) => Promise<TActor>;
  dispatch: (action: string, payload: Record<string, unknown>, actor: TActor | null) => Promise<unknown>;
  initializationError?: { code: string; message: string };
  logUnexpectedError?: (cause: unknown) => void;
};

export function describeUnexpectedError(cause: unknown): Record<string, string> {
  const error = cause as Partial<Error> & { code?: unknown; status?: unknown; statusText?: unknown };
  const rawMessage = typeof error.message === 'string' ? error.message : 'Unknown application error.';
  const message = rawMessage
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '<redacted-email>')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '<redacted-id>')
    .replace(/(?:Bearer\s+|access[_ -]?token[=: ]+)\S+/gi, '<redacted-token>')
    .slice(0, 240);
  return {
    name: typeof error.name === 'string' ? error.name.slice(0, 80) : 'Error',
    code: typeof error.code === 'string' ? error.code.slice(0, 80) : '',
    status: typeof error.status === 'number' ? String(error.status) : '',
    statusText: typeof error.statusText === 'string' ? error.statusText.slice(0, 80) : '',
    message,
  };
}

type CodedError = Error & { code?: string };

export function serializeForHttp(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Array.isArray(value)) return value.map(serializeForHttp);
  if (value && typeof value === 'object') {
    const candidate = value as { toDate?: unknown };
    if (typeof candidate.toDate === 'function') {
      const date = (candidate.toDate as () => Date)();
      return date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
    }
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, serializeForHttp(nested)]));
  }
  return value;
}

export function httpStatusForCode(code: string | undefined): number {
  if (code === 'unauthenticated') return 401;
  if (code === 'permission-denied') return 403;
  if (code === 'invalid-argument') return 400;
  if (code === 'not-found') return 404;
  if (code === 'already-exists' || code === 'failed-precondition') return 409;
  if (code === 'unavailable') return 503;
  return 500;
}

function jsonResponse(body: unknown, status: number, origin: string, allowedOrigins: ReadonlySet<string>): Response {
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin' });
  if (origin && allowedOrigins.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Headers', 'Authorization, Apikey, Content-Type');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createAppApiHandler<TActor>(dependencies: ApiHttpDependencies<TActor>) {
  const { allowedOrigins, publicActions, authenticate, dispatch, initializationError } = dependencies;
  return async function handleRequest(request: Request): Promise<Response> {
    const origin = request.headers.get('origin') ?? '';
    if (!origin || !allowedOrigins.has(origin)) {
      return jsonResponse({ error: 'This origin is not allowed.' }, 403, '', allowedOrigins);
    }
    if (request.method === 'OPTIONS') return jsonResponse(null, 204, origin, allowedOrigins);
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Use POST for application API requests.' }, 405, origin, allowedOrigins);
    }
    if (initializationError) {
      return jsonResponse({ error: initializationError.message }, httpStatusForCode(initializationError.code), origin, allowedOrigins);
    }

    try {
      let parsed: unknown;
      try {
        parsed = await request.json();
      } catch {
        return jsonResponse({ error: 'Request body must be valid JSON.' }, 400, origin, allowedOrigins);
      }
      if (!isRecord(parsed)) return jsonResponse({ error: 'A data object is required.' }, 400, origin, allowedOrigins);
      const actionValue = parsed.action;
      if (typeof actionValue !== 'string' || !actionValue.trim() || actionValue.trim().length > 80) {
        return jsonResponse({ error: 'action must be text.' }, 400, origin, allowedOrigins);
      }
      const action = actionValue.trim();
      const actor = publicActions.has(action)
        ? null
        : await authenticate(request.headers.get('authorization'));
      const { action: _action, ...payload } = parsed;
      const result = await dispatch(action, payload, actor);
      return jsonResponse({ data: serializeForHttp(result) }, 200, origin, allowedOrigins);
    } catch (cause) {
      const error = cause as Partial<CodedError>;
      if (typeof error?.code === 'string' && typeof error.message === 'string') {
        return jsonResponse({ error: error.message }, httpStatusForCode(error.code), origin, allowedOrigins);
      }
      dependencies.logUnexpectedError?.(cause);
      return jsonResponse({ error: 'The application request could not be completed.' }, 500, origin, allowedOrigins);
    }
  };
}
