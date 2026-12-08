type JsonRecord = Record<string, unknown>;
type FirestoreSentinel = { readonly __firestoreSentinel: 'serverTimestamp' | 'delete' };
type FieldValueRecord = Record<string, unknown>;
type RequestOptions = {
  method?: string;
  body?: unknown;
  retryable?: boolean;
  responseMode?: 'json' | 'json-sequence';
  transactionCommit?: boolean;
};
type FirestoreRestOptions = {
  fetcher?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  maxRetries?: number;
};

const SERVER_TIMESTAMP: FirestoreSentinel = { __firestoreSentinel: 'serverTimestamp' };
const DELETE_FIELD: FirestoreSentinel = { __firestoreSentinel: 'delete' };
const DOCUMENT_ID = '__name__';
const TRANSIENT_CODES = new Set(['ABORTED', 'DEADLINE_EXCEEDED', 'INTERNAL', 'RESOURCE_EXHAUSTED', 'UNAVAILABLE']);

export const FieldValue = {
  serverTimestamp: (): FirestoreSentinel => SERVER_TIMESTAMP,
  delete: (): FirestoreSentinel => DELETE_FIELD,
};

export const FieldPath = {
  documentId: (): string => DOCUMENT_ID,
};

export class FirestoreReferenceValue {
  constructor(readonly name: string) {
    if (typeof name !== 'string' || !name.startsWith('projects/') || !name.includes('/documents/')) {
      throw new Error('Firestore references must use a fully qualified document resource name.');
    }
  }
}

export class FirestoreBytesValue {
  constructor(readonly base64: string) {
    if (typeof base64 !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) {
      throw new Error('Firestore byte values must be valid base64.');
    }
  }
}

export class FirestoreGeoPointValue {
  constructor(readonly latitude: number, readonly longitude: number) {
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new Error('Firestore geopoints must use valid latitude and longitude values.');
    }
  }
}

export class FirestoreRestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly statusText: string,
    readonly code = '',
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'FirestoreRestError';
  }
}

function base64Url(value: Uint8Array | string): string {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodePem(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

function isSentinel(value: unknown): value is FirestoreSentinel {
  return Boolean(value && typeof value === 'object' && '__firestoreSentinel' in value);
}

function isPlainRecord(value: unknown): value is JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value instanceof Date) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function encodeValue(value: unknown): JsonRecord {
  if (value === undefined) throw new Error('Undefined values cannot be stored in Firestore.');
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'bigint') return { integerValue: value.toString() };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Non-finite numbers cannot be stored in Firestore.');
    return Number.isInteger(value) && Number.isSafeInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error('Invalid dates cannot be stored in Firestore.');
    return { timestampValue: value.toISOString() };
  }
  if (value instanceof FirestoreReferenceValue) return { referenceValue: value.name };
  if (value instanceof FirestoreBytesValue) return { bytesValue: value.base64 };
  if (value instanceof FirestoreGeoPointValue) {
    return { geoPointValue: { latitude: value.latitude, longitude: value.longitude } };
  }
  if (Array.isArray(value)) {
    if (value.some(isSentinel)) throw new Error('Firestore transforms and delete sentinels are not supported inside arrays.');
    return { arrayValue: { values: value.map(encodeValue) } };
  }
  if (isPlainRecord(value)) {
    const fields = Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, encodeValue(nested)]));
    return { mapValue: { fields } };
  }
  throw new Error('This value cannot be stored in Firestore.');
}

function decodeValue(value: JsonRecord | undefined): unknown {
  if (!value) return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) {
    const text = String(value.integerValue);
    const numeric = Number(text);
    return Number.isSafeInteger(numeric) ? numeric : BigInt(text);
  }
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) {
    const date = new Date(String(value.timestampValue));
    if (Number.isNaN(date.getTime())) throw new Error('Firestore returned an invalid timestamp.');
    return date;
  }
  if ('referenceValue' in value) return new FirestoreReferenceValue(String(value.referenceValue));
  if ('bytesValue' in value) return new FirestoreBytesValue(String(value.bytesValue));
  if ('geoPointValue' in value) {
    const point = value.geoPointValue as JsonRecord;
    return new FirestoreGeoPointValue(Number(point.latitude), Number(point.longitude));
  }
  if ('arrayValue' in value) {
    const values = (value.arrayValue as JsonRecord)?.values;
    return Array.isArray(values) ? values.map((item) => decodeValue(item as JsonRecord)) : [];
  }
  if ('mapValue' in value) {
    const fields = ((value.mapValue as JsonRecord)?.fields ?? {}) as Record<string, JsonRecord>;
    return Object.fromEntries(Object.entries(fields).map(([key, nested]) => [key, decodeValue(nested)]));
  }
  throw new Error('Firestore returned an unsupported value type.');
}

function parseFieldPath(path: string): string[] {
  if (path === DOCUMENT_ID) return [DOCUMENT_ID];
  if (!path) throw new Error('Firestore field paths cannot be empty.');
  const segments: string[] = [];
  let current = '';
  let quoted = false;
  let escaped = false;
  for (const character of path) {
    if (escaped) {
      current += character;
      escaped = false;
    } else if (quoted && character === '\\') {
      escaped = true;
    } else if (character === '`') {
      quoted = !quoted;
    } else if (character === '.' && !quoted) {
      if (!current) throw new Error('Firestore field paths cannot contain empty segments.');
      segments.push(current);
      current = '';
    } else {
      current += character;
    }
  }
  if (quoted || escaped || !current) throw new Error('Invalid Firestore field path.');
  segments.push(current);
  return segments;
}

function formatFieldPath(segments: string[]): string {
  if (segments.length === 1 && segments[0] === DOCUMENT_ID) return DOCUMENT_ID;
  return segments.map((segment) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(segment)
    ? segment
    : `\`${segment.replace(/\\/g, '\\\\').replace(/`/g, '\\`')}\``).join('.');
}

function fieldPath(path: string): string {
  return formatFieldPath(parseFieldPath(path));
}

function fieldPathFromSegments(segments: string[]): string {
  return formatFieldPath(segments);
}

function resourceFields(fields: Record<string, JsonRecord> | undefined): JsonRecord {
  return Object.fromEntries(Object.entries(fields ?? {}).map(([key, value]) => [key, decodeValue(value)]));
}

function collectWriteFields(input: JsonRecord, mode: 'set' | 'merge' | 'update' | 'create') {
  const mask: string[] = [];
  const transforms: JsonRecord[] = [];

  const visit = (record: JsonRecord, prefix: string[] = [], topLevel = true): Record<string, JsonRecord> => {
    const fields: Record<string, JsonRecord> = {};
    for (const [key, value] of Object.entries(record)) {
      const segments = [...prefix, key];
      const path = fieldPathFromSegments(segments);
      if (isSentinel(value)) {
        if (value.__firestoreSentinel === 'serverTimestamp') {
          transforms.push({ fieldPath: path, setToServerValue: 'REQUEST_TIME' });
        } else {
          if (mode === 'set' || mode === 'create') throw new Error('FieldValue.delete() requires a merge set or update.');
          if (!topLevel && mode === 'update') throw new Error('Nested delete transforms require a dotted-field update, which this bridge does not expose.');
          mask.push(path);
        }
        continue;
      }
      if (isPlainRecord(value)) {
        const empty = Object.keys(value).length === 0;
        fields[key] = { mapValue: { fields: visit(value, segments, false) } };
        if (mode === 'merge') {
          if (empty) mask.push(path);
        } else if (mode === 'update' && topLevel) {
          mask.push(path);
        }
        continue;
      }
      fields[key] = encodeValue(value);
      if (mode === 'merge' || (mode === 'update' && topLevel)) mask.push(path);
    }
    return fields;
  };

  const fields = visit(input);
  return { fields, mask: Array.from(new Set(mask)), transforms };
}

function documentIdFromName(name: string): string {
  return name.split('/').at(-1) ?? '';
}

function relativeDocumentPath(name: string): string {
  const marker = '/documents/';
  const index = name.indexOf(marker);
  return index < 0 ? name : name.slice(index + marker.length);
}

function snapshotData(document: JsonRecord | null, ref: DocumentReference): DocumentSnapshot {
  return new DocumentSnapshot(ref, document);
}

function parseJsonSequence(text: string): unknown[] {
  const source = text.trim();
  if (!source) return [];
  try {
    const parsed: unknown = JSON.parse(source);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    const values: unknown[] = [];
    let start = -1;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = 0; index < source.length; index += 1) {
      const character = source[index];
      if (start < 0) {
        if (/\s/.test(character)) continue;
        start = index;
      }
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === '{' || character === '[') depth += 1;
      else if (character === '}' || character === ']') {
        depth -= 1;
        if (depth < 0) throw new Error('Firestore returned malformed query JSON.');
      }
      if (depth === 0 && start >= 0 && (character === '}' || character === ']')) {
        values.push(JSON.parse(source.slice(start, index + 1)) as unknown);
        start = -1;
      }
    }
    if (start >= 0 || inString || depth !== 0) throw new Error('Firestore returned incomplete query JSON.');
    return values.flatMap((item) => Array.isArray(item) ? item : [item]);
  }
}

export class DocumentSnapshot {
  readonly id: string;
  readonly exists: boolean;
  constructor(readonly ref: DocumentReference, private readonly document: JsonRecord | null) {
    this.id = ref.id;
    this.exists = Boolean(document);
  }
  data(): JsonRecord | undefined {
    if (!this.document) return undefined;
    return resourceFields(this.document.fields as Record<string, JsonRecord> | undefined);
  }
  get(path: string): unknown {
    const value = this.data();
    if (!value) return undefined;
    return parseFieldPath(path).reduce<unknown>((current, key) => current && typeof current === 'object'
      ? (current as JsonRecord)[key]
      : undefined, value);
  }
}

export class QuerySnapshot {
  readonly empty: boolean;
  readonly size: number;
  constructor(readonly docs: DocumentSnapshot[]) {
    this.empty = docs.length === 0;
    this.size = docs.length;
  }
}

export class FirestoreRest {
  readonly projectId: string;
  private readonly database = '(default)';
  private token: string | null = null;
  private tokenExpiresAt = 0;
  private signingKey: CryptoKey | null = null;
  private readonly serviceAccount: { client_email?: string; private_key?: string; project_id?: string };
  private readonly base: string;
  private readonly fetcher: typeof fetch;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly maxRetries: number;

  constructor(serviceAccountJson: string, projectId?: string, options: FirestoreRestOptions = {}) {
    try {
      this.serviceAccount = JSON.parse(serviceAccountJson) as typeof this.serviceAccount;
    } catch {
      throw new Error('The Firebase service-account secret is not valid JSON.');
    }
    this.projectId = projectId || this.serviceAccount.project_id || '';
    if (!this.projectId || !this.serviceAccount.client_email || !this.serviceAccount.private_key) {
      throw new Error('The Firestore bridge requires a project ID and service-account email/private key.');
    }
    this.base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/${encodeURIComponent(this.database)}/documents`;
    this.fetcher = options.fetcher ?? fetch;
    this.sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.maxRetries = Math.max(0, Math.min(options.maxRetries ?? 2, 5));
  }

  collection(path: string): CollectionReference { return new CollectionReference(this, path); }
  collectionGroup(id: string): Query { return new Query(this, id, true); }
  batch(): WriteBatch { return new WriteBatch(this); }

  async runTransaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T> {
    const maxAttempts = 5;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const begun = await this.request(`${this.base}:beginTransaction`, {
        method: 'POST', body: { options: { readWrite: {} } }, retryable: true,
      }) as JsonRecord;
      const transactionId = typeof begun.transaction === 'string' ? begun.transaction : '';
      if (!transactionId) throw new Error('Firestore did not start a transaction.');
      const transaction = new Transaction(this, transactionId);
      try {
        const result = await callback(transaction);
        const writes = transaction.takeWrites();
        if (writes.length) {
          await this.request(`${this.base}:commit`, {
            method: 'POST', body: { writes, transaction: transactionId }, transactionCommit: true,
          });
        } else {
          await this.request(`${this.base}:rollback`, { method: 'POST', body: { transaction: transactionId } }).catch(() => undefined);
        }
        return result;
      } catch (cause) {
        await this.request(`${this.base}:rollback`, { method: 'POST', body: { transaction: transactionId } }).catch(() => undefined);
        if (cause instanceof FirestoreRestError && cause.code === 'ABORTED' && attempt < maxAttempts - 1) {
          await this.sleep(Math.min(25 * (2 ** attempt), 400));
          continue;
        }
        throw cause;
      }
    }
    throw new Error('Firestore transaction could not be completed.');
  }

  async getDocument(path: string, transaction?: string): Promise<JsonRecord | null> {
    const query = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    try {
      return await this.request(`${this.base}/${encodePath(path)}${query}`, { retryable: true }) as JsonRecord;
    } catch (cause) {
      if (cause instanceof FirestoreRestError && cause.status === 404) return null;
      throw cause;
    }
  }

  async query(query: Query, transaction?: string): Promise<QuerySnapshot> {
    const structuredQuery = query.toStructuredQuery();
    const parent = query.collectionGroup ? '' : query.path.split('/').slice(0, -1).join('/');
    const collectionId = query.collectionGroup ? query.path : query.path.split('/').at(-1) ?? '';
    const endpoint = `${this.base}${parent ? `/${encodePath(parent)}` : ''}:runQuery`;
    const body: JsonRecord = {
      structuredQuery: { from: [{ collectionId, ...(query.collectionGroup ? { allDescendants: true } : {}) }], ...structuredQuery },
      ...(transaction ? { transaction } : {}),
    };
    const rows = await this.request(endpoint, { method: 'POST', body, retryable: true, responseMode: 'json-sequence' }) as unknown[];
    const docs = rows.flatMap((row) => {
      if (!row || typeof row !== 'object') return [];
      const document = (row as JsonRecord).document as JsonRecord | undefined;
      if (!document?.name) return [];
      const path = relativeDocumentPath(String(document.name));
      return [snapshotData(document, this.document(path))];
    });
    return new QuerySnapshot(docs);
  }

  async commit(writes: JsonRecord[]): Promise<void> {
    if (!writes.length) return;
    await this.request(`${this.base}:commit`, { method: 'POST', body: { writes } });
  }

  document(path: string): DocumentReference { return new DocumentReference(this, path); }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) return this.token;
    if (!this.signingKey) {
      this.signingKey = await crypto.subtle.importKey(
        'pkcs8', decodePem(String(this.serviceAccount.private_key)),
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
      );
    }
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64Url(JSON.stringify({
      iss: this.serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }));
    const unsigned = `${header}.${claims}`;
    const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', this.signingKey, new TextEncoder().encode(unsigned)));
    const assertion = `${unsigned}.${base64Url(signature)}`;
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const response = await this.fetcher('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
        });
        const body = await response.json().catch(() => ({})) as JsonRecord;
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          lastError = new Error('Google service-account authentication failed. Check the Edge Function secret and account permissions.');
          if (retryable && attempt < this.maxRetries) {
            await this.sleep(Math.min(100 * (2 ** attempt), 1000));
            continue;
          }
          throw lastError;
        }
        if (typeof body.access_token !== 'string' || !body.access_token) throw new Error('Google did not return a Firestore access token.');
        this.token = body.access_token;
        this.tokenExpiresAt = Date.now() + Number(body.expires_in ?? 3600) * 1000;
        return this.token;
      } catch (cause) {
        if (cause === lastError) throw cause;
        lastError = cause instanceof Error ? cause : new Error('Google service-account authentication failed.');
        if (attempt >= this.maxRetries) throw lastError;
        await this.sleep(Math.min(100 * (2 ** attempt), 1000));
      }
    }
    throw lastError ?? new Error('Google service-account authentication failed.');
  }

  async request(url: string, options: RequestOptions = {}): Promise<unknown> {
    const method = options.method ?? 'GET';
    const retryable = options.retryable ?? method === 'GET';
    let attempt = 0;
    let refreshed = false;
    while (true) {
      const token = await this.accessToken();
      let response: Response;
      try {
        response = await this.fetcher(url, {
          method,
          headers: { Authorization: `Bearer ${token}`, ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        });
      } catch (cause) {
        if (retryable && attempt < this.maxRetries) {
          await this.sleep(Math.min(100 * (2 ** attempt), 1000));
          attempt += 1;
          continue;
        }
        throw new FirestoreRestError('The Firestore request could not reach the service.', 0, 'Network Error', 'UNAVAILABLE', cause);
      }
      if (response.status === 401 && !refreshed) {
        this.token = null;
        this.tokenExpiresAt = 0;
        refreshed = true;
        continue;
      }
      if (response.status === 204) return {};
      const text = await response.text();
      let parsed: unknown = {};
      if (text) {
        try {
          parsed = response.ok && options.responseMode === 'json-sequence'
            ? parseJsonSequence(text)
            : JSON.parse(text) as unknown;
        } catch (cause) {
          if (response.ok) throw new FirestoreRestError('Firestore returned malformed JSON.', response.status, response.statusText, 'INVALID_RESPONSE', cause);
          parsed = {};
        }
      }
      if (!response.ok) {
        const error = parsed && typeof parsed === 'object' ? (parsed as JsonRecord).error as JsonRecord | undefined : undefined;
        const code = typeof error?.status === 'string' ? error.status : '';
        const message = typeof error?.message === 'string' ? error.message : `Firestore request failed with HTTP ${response.status}.`;
        const failure = new FirestoreRestError(message, response.status, response.statusText, code, error?.details);
        const transient = TRANSIENT_CODES.has(code) || response.status === 429 || response.status >= 500;
        if (retryable && transient && attempt < this.maxRetries) {
          await this.sleep(Math.min(100 * (2 ** attempt), 1000));
          attempt += 1;
          continue;
        }
        throw failure;
      }
      if (options.transactionCommit && parsed && typeof parsed === 'object') return parsed;
      return parsed;
    }
  }
}

function encodePath(path: string): string {
  const segments = path.split('/');
  if (!path || segments.some((segment) => !segment)) throw new Error('Invalid Firestore document path.');
  return segments.map((part) => encodeURIComponent(part)).join('/');
}

export class DocumentReference {
  readonly id: string;
  readonly parent: CollectionReference;
  constructor(readonly db: FirestoreRest, readonly path: string) {
    this.id = documentIdFromName(path);
    this.parent = new CollectionReference(db, path.split('/').slice(0, -1).join('/'));
  }
  collection(id: string): CollectionReference { return new CollectionReference(this.db, `${this.path}/${id}`); }
  async get(): Promise<DocumentSnapshot> { return snapshotData(await this.db.getDocument(this.path), this); }
  async set(data: JsonRecord, options?: { merge?: boolean }): Promise<void> {
    await this.db.commit([makeWrite(this.db, this.path, data, options?.merge ? 'merge' : 'set')]);
  }
  async update(data: JsonRecord): Promise<void> { await this.db.commit([makeWrite(this.db, this.path, data, 'update')]); }
  async create(data: JsonRecord): Promise<void> { await this.db.commit([makeWrite(this.db, this.path, data, 'create')]); }
  async delete(): Promise<void> { await this.db.commit([{ delete: documentName(this.db, this.path) }]); }
}

export class Query {
  protected filters: Array<{ field: string; op: string; value: unknown }> = [];
  protected orders: Array<{ field: string; direction: string }> = [];
  protected maxResults: number | undefined;
  protected cursor: DocumentSnapshot | undefined;
  constructor(readonly db: FirestoreRest, readonly path: string, readonly collectionGroup = false) {}
  where(field: string, op: string, value: unknown): Query {
    const next = this.copy();
    next.filters.push({ field, op, value });
    return next;
  }
  orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): Query {
    const next = this.copy();
    next.orders.push({ field, direction: direction === 'desc' ? 'DESCENDING' : 'ASCENDING' });
    return next;
  }
  limit(value: number): Query {
    if (!Number.isInteger(value) || value < 0) throw new Error('Firestore query limits must be non-negative integers.');
    const next = this.copy();
    next.maxResults = value;
    return next;
  }
  startAfter(snapshot: DocumentSnapshot): Query {
    const next = this.copy();
    next.cursor = snapshot;
    return next;
  }
  async get(transaction?: string): Promise<QuerySnapshot> { return this.db.query(this, transaction); }
  toStructuredQuery(): JsonRecord {
    const structured: JsonRecord = {};
    if (this.filters.length === 1) {
      const filter = this.filters[0];
      structured.where = { fieldFilter: { field: { fieldPath: fieldPath(filter.field) }, op: firestoreOperator(filter.op), value: encodeQueryValue(this.db, this.path, this.collectionGroup, filter.field, filter.value) } };
    } else if (this.filters.length > 1) {
      structured.where = { compositeFilter: { op: 'AND', filters: this.filters.map((filter) => ({ fieldFilter: { field: { fieldPath: fieldPath(filter.field) }, op: firestoreOperator(filter.op), value: encodeQueryValue(this.db, this.path, this.collectionGroup, filter.field, filter.value) } })) } };
    }
    const orders = [...this.orders];
    const inequalityFields = new Set(this.filters.filter((filter) => ['<', '<=', '>', '>=', '!=', 'not-in'].includes(filter.op)).map((filter) => fieldPath(filter.field)));
    if (this.cursor && inequalityFields.size && [...inequalityFields].some((field) => !orders.some((order) => fieldPath(order.field) === field))) {
      throw new Error('Cursor pagination with an inequality filter requires an explicit orderBy for each inequality field.');
    }
    if (this.cursor && !orders.some((order) => fieldPath(order.field) === DOCUMENT_ID)) {
      orders.push({ field: DOCUMENT_ID, direction: orders.at(-1)?.direction ?? 'ASCENDING' });
    }
    if (orders.length) structured.orderBy = orders.map((order) => ({ field: { fieldPath: fieldPath(order.field) }, direction: order.direction }));
    if (this.maxResults !== undefined) structured.limit = this.maxResults;
    if (this.cursor) {
      const values = orders.map((order) => order.field === DOCUMENT_ID
        ? { referenceValue: documentName(this.db, this.cursor!.ref.path) }
        : encodeValue(this.cursor!.get(order.field)));
      structured.startAt = { values, before: false };
    }
    return structured;
  }
  protected copy(): Query {
    const next = new Query(this.db, this.path, this.collectionGroup);
    next.filters = [...this.filters];
    next.orders = [...this.orders];
    next.maxResults = this.maxResults;
    next.cursor = this.cursor;
    return next;
  }
}

function encodeQueryValue(db: FirestoreRest, queryPath: string, collectionGroup: boolean, field: string, value: unknown): JsonRecord {
  if (field !== DOCUMENT_ID) return encodeValue(value);
  const reference = (item: unknown): JsonRecord => {
    if (typeof item !== 'string' || !item.trim()) throw new Error('Document ID filters require a document ID or document path.');
    if (item.startsWith('projects/')) return { referenceValue: item };
    if (collectionGroup && !item.includes('/')) throw new Error('Collection-group document ID filters require a full document path.');
    const path = item.includes('/') ? item.replace(/^\/+/, '') : `${queryPath}/${item}`;
    return { referenceValue: documentName(db, path) };
  };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(reference) } };
  return reference(value);
}

export class CollectionReference extends Query {
  get parent(): DocumentReference | null {
    const parentPath = this.path.split('/').slice(0, -1).join('/');
    return parentPath ? this.db.document(parentPath) : null;
  }
  doc(id?: string): DocumentReference {
    const key = id || crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    return this.db.document(`${this.path}/${key}`);
  }
  async add(data: JsonRecord): Promise<DocumentReference> {
    const ref = this.doc();
    await this.db.commit([makeWrite(this.db, ref.path, data, 'create')]);
    return ref;
  }
  protected override copy(): CollectionReference {
    const next = new CollectionReference(this.db, this.path);
    next.filters = [...this.filters];
    next.orders = [...this.orders];
    next.maxResults = this.maxResults;
    next.cursor = this.cursor;
    return next;
  }
}

export class Transaction {
  private writes: JsonRecord[] = [];
  constructor(private readonly db: FirestoreRest, private readonly transactionId: string) {}
  async get(ref: DocumentReference): Promise<DocumentSnapshot>;
  async get(ref: Query): Promise<QuerySnapshot>;
  async get(ref: DocumentReference | Query): Promise<DocumentSnapshot | QuerySnapshot> {
    if (this.writes.length) throw new Error('Firestore transactions must perform all reads before writes.');
    if (ref instanceof DocumentReference) return snapshotData(await this.db.getDocument(ref.path, this.transactionId), ref);
    return ref.get(this.transactionId);
  }
  set(ref: DocumentReference, data: JsonRecord, options?: { merge?: boolean }): this {
    this.writes.push(makeWrite(this.db, ref.path, data, options?.merge ? 'merge' : 'set'));
    return this;
  }
  update(ref: DocumentReference, data: JsonRecord): this { this.writes.push(makeWrite(this.db, ref.path, data, 'update')); return this; }
  create(ref: DocumentReference, data: JsonRecord): this { this.writes.push(makeWrite(this.db, ref.path, data, 'create')); return this; }
  delete(ref: DocumentReference): this { this.writes.push({ delete: documentName(this.db, ref.path) }); return this; }
  takeWrites(): JsonRecord[] { return this.writes; }
}

export class WriteBatch {
  private writes: JsonRecord[] = [];
  constructor(private readonly db: FirestoreRest) {}
  set(ref: DocumentReference, data: JsonRecord, options?: { merge?: boolean }): this { this.writes.push(makeWrite(this.db, ref.path, data, options?.merge ? 'merge' : 'set')); return this; }
  update(ref: DocumentReference, data: JsonRecord): this { this.writes.push(makeWrite(this.db, ref.path, data, 'update')); return this; }
  create(ref: DocumentReference, data: JsonRecord): this { this.writes.push(makeWrite(this.db, ref.path, data, 'create')); return this; }
  delete(ref: DocumentReference): this { this.writes.push({ delete: documentName(this.db, ref.path) }); return this; }
  async commit(): Promise<void> { await this.db.commit(this.writes); }
}

function firestoreOperator(op: string): string {
  const operators: Record<string, string> = {
    '==': 'EQUAL', '!=': 'NOT_EQUAL', '<': 'LESS_THAN', '<=': 'LESS_THAN_OR_EQUAL', '>': 'GREATER_THAN', '>=': 'GREATER_THAN_OR_EQUAL',
    in: 'IN', 'not-in': 'NOT_IN', 'array-contains': 'ARRAY_CONTAINS', 'array-contains-any': 'ARRAY_CONTAINS_ANY',
  };
  const result = operators[op];
  if (!result) throw new Error(`Firestore query operator ${op} is not supported by this bridge.`);
  return result;
}

function documentName(db: FirestoreRest, path: string): string {
  return `projects/${db.projectId}/databases/(default)/documents/${path}`;
}

function makeWrite(db: FirestoreRest, path: string, input: JsonRecord, mode: 'set' | 'merge' | 'update' | 'create'): JsonRecord {
  const { fields, mask, transforms } = collectWriteFields(input, mode);
  if ((mode === 'merge' || mode === 'update') && !mask.length && !transforms.length) {
    throw new Error('A merge or update write must include at least one field.');
  }
  const update: FieldValueRecord = { name: documentName(db, path), fields };
  const write: JsonRecord = { update, ...(transforms.length ? { updateTransforms: transforms } : {}) };
  if (mode === 'create') write.currentDocument = { exists: false };
  else if (mode === 'update') write.currentDocument = { exists: true };
  if (mode === 'merge' || mode === 'update') write.updateMask = { fieldPaths: mask };
  return write;
}
