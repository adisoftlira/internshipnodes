type JsonRecord = Record<string, unknown>;

type FirestoreSentinel = { __firestoreSentinel: 'serverTimestamp' | 'delete' };

const SERVER_TIMESTAMP: FirestoreSentinel = { __firestoreSentinel: 'serverTimestamp' };
const DELETE_FIELD: FirestoreSentinel = { __firestoreSentinel: 'delete' };
const DOCUMENT_ID = '__name__';

export const FieldValue = {
  serverTimestamp: () => SERVER_TIMESTAMP,
  delete: () => DELETE_FIELD,
};

export const FieldPath = {
  documentId: () => DOCUMENT_ID,
};

export class FirestoreRestError extends Error {
  constructor(message: string, readonly status: number, readonly statusText: string) {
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
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----/g, '').replace(/-----END PRIVATE KEY-----/g, '').replace(/\s/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

function isSentinel(value: unknown): value is FirestoreSentinel {
  return Boolean(value && typeof value === 'object' && '__firestoreSentinel' in value);
}

function encodeValue(value: unknown): JsonRecord {
  if (value === null) return { nullValue: null };
  if (value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) && Number.isSafeInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') {
    const fields = Object.fromEntries(Object.entries(value as JsonRecord).map(([key, nested]) => [key, encodeValue(nested)]));
    return { mapValue: { fields } };
  }
  throw new Error('This value cannot be stored in Firestore.');
}

function decodeValue(value: JsonRecord | undefined): unknown {
  if (!value) return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return new Date(String(value.timestampValue));
  if ('referenceValue' in value) return value.referenceValue;
  if ('bytesValue' in value) return value.bytesValue;
  if ('geoPointValue' in value) return value.geoPointValue;
  if ('arrayValue' in value) {
    const values = (value.arrayValue as JsonRecord)?.values;
    return Array.isArray(values) ? values.map((item) => decodeValue(item as JsonRecord)) : [];
  }
  if ('mapValue' in value) {
    const fields = ((value.mapValue as JsonRecord)?.fields ?? {}) as Record<string, JsonRecord>;
    return Object.fromEntries(Object.entries(fields).map(([key, nested]) => [key, decodeValue(nested)]));
  }
  return undefined;
}

function resourceFields(fields: Record<string, JsonRecord> | undefined): JsonRecord {
  return Object.fromEntries(Object.entries(fields ?? {}).map(([key, value]) => [key, decodeValue(value)]));
}

function fieldPath(path: string): string {
  if (path === DOCUMENT_ID) return DOCUMENT_ID;
  return path.split('.').map((part) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part) ? part : `\\`${part.replace(/`/g, '\\`')}\\``).join('.');
}

function collectFields(input: JsonRecord, prefix = ''): { fields: Record<string, JsonRecord>; mask: string[]; transforms: JsonRecord[] } {
  const fields: Record<string, JsonRecord> = {};
  const mask: string[] = [];
  const transforms: JsonRecord[] = [];
  const encodedChildren: Record<string, JsonRecord> = {};

  for (const [key, value] of Object.entries(input)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isSentinel(value)) {
      if (value.__firestoreSentinel === 'serverTimestamp') transforms.push({ fieldPath: path, setToServerValue: 'REQUEST_TIME' });
      else mask.push(path);
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      const nested = collectFields(value as JsonRecord, path);
      transforms.push(...nested.transforms);
      mask.push(...nested.mask);
      if (Object.keys(nested.fields).length) {
        encodedChildren[key] = { mapValue: { fields: nested.fields } };
        mask.push(path);
      }
      continue;
    }
    encodedChildren[key] = encodeValue(value);
    mask.push(path);
  }

  Object.assign(fields, encodedChildren);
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
    return path.split('.').reduce<unknown>((current, key) => current && typeof current === 'object' ? (current as JsonRecord)[key] : undefined, value);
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

  constructor(serviceAccountJson: string, projectId?: string) {
    try {
      this.serviceAccount = JSON.parse(serviceAccountJson);
    } catch {
      throw new Error('The Firebase service-account secret is not valid JSON.');
    }
    this.projectId = projectId || this.serviceAccount.project_id || '';
    if (!this.projectId || !this.serviceAccount.client_email || !this.serviceAccount.private_key) {
      throw new Error('The Firestore bridge requires a project ID and service-account email/private key.');
    }
    this.base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/${encodeURIComponent(this.database)}/documents`;
  }

  collection(path: string): CollectionReference { return new CollectionReference(this, path); }
  collectionGroup(id: string): Query { return new Query(this, id, true); }
  batch(): WriteBatch { return new WriteBatch(this); }

  async runTransaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const begun = await this.request(`${this.base}:beginTransaction`, { method: 'POST', body: { options: { readWrite: {} } } });
      const transactionId = String(begun.transaction ?? '');
      if (!transactionId) throw new Error('Firestore did not start a transaction.');
      const transaction = new Transaction(this, transactionId);
      try {
        const result = await callback(transaction);
        const writes = transaction.takeWrites();
        if (writes.length) await this.request(`${this.base}:commit`, { method: 'POST', body: { writes, transaction: transactionId } });
        else await this.request(`${this.base}:rollback`, { method: 'POST', body: { transaction: transactionId } }).catch(() => undefined);
        return result;
      } catch (cause) {
        await this.request(`${this.base}:rollback`, { method: 'POST', body: { transaction: transactionId } }).catch(() => undefined);
        if (cause instanceof FirestoreRestError && cause.status === 409 && attempt < 2) continue;
        throw cause;
      }
    }
    throw new Error('Firestore transaction could not be completed.');
  }

  async getDocument(path: string, transaction?: string): Promise<JsonRecord | null> {
    const query = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    try {
      return await this.request(`${this.base}/${encodePath(path)}${query}`);
    } catch (cause) {
      if (cause instanceof FirestoreRestError && cause.status === 404) return null;
      throw cause;
    }
  }

  async query(query: Query, transaction?: string): Promise<QuerySnapshot> {
    const request = query.toStructuredQuery();
    if (transaction) request.transaction = transaction;
    const parent = query.collectionGroup ? '' : query.path.split('/').slice(0, -1).join('/');
    const collectionId = query.collectionGroup ? query.path : query.path.split('/').at(-1) ?? '';
    const endpoint = `${this.base}${parent ? `/${encodePath(parent)}` : ''}:runQuery`;
    const result = await this.request(endpoint, { method: 'POST', body: { structuredQuery: { from: [{ collectionId, ...(query.collectionGroup ? { allDescendants: true } : {}) }], ...request } } });
    const rows = Array.isArray(result) ? result : [];
    const docs = rows.flatMap((row) => {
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
    if (!this.signingKey) this.signingKey = await crypto.subtle.importKey('pkcs8', decodePem(String(this.serviceAccount.private_key)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64Url(JSON.stringify({ iss: this.serviceAccount.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
    const unsigned = `${header}.${claims}`;
    const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', this.signingKey, new TextEncoder().encode(unsigned)));
    const assertion = `${unsigned}.${base64Url(signature)}`;
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    if (!response.ok) throw new Error('Google service-account authentication failed. Check the Edge Function secret and account permissions.');
    const body = await response.json() as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('Google did not return a Firestore access token.');
    this.token = body.access_token;
    this.tokenExpiresAt = Date.now() + Number(body.expires_in ?? 3600) * 1000;
    return this.token;
  }

  async request(url: string, options: { method?: string; body?: unknown } = {}): Promise<any> {
    const token = await this.accessToken();
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    if (response.status === 204) return {};
    const text = await response.text();
    let parsed: any = {};
    try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = {}; }
    if (!response.ok) {
      const message = String(parsed?.error?.message ?? 'Firestore request failed.');
      throw new FirestoreRestError(message, response.status, response.statusText);
    }
    return parsed;
  }
}

function encodePath(path: string): string {
  return path.split('/').map((part) => encodeURIComponent(part)).join('/');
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
    const write = makeWrite(this.db, this.path, data, options?.merge ? 'merge' : 'set');
    await this.db.commit([write]);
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
    next.orders.push({ field: fieldPath(field), direction: direction === 'desc' ? 'DESCENDING' : 'ASCENDING' });
    return next;
  }
  limit(value: number): Query {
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
      structured.where = { fieldFilter: { field: { fieldPath: fieldPath(filter.field) }, op: firestoreOperator(filter.op), value: encodeValue(filter.value) } };
    } else if (this.filters.length > 1) {
      structured.where = { compositeFilter: { op: 'AND', filters: this.filters.map((filter) => ({ fieldFilter: { field: { fieldPath: fieldPath(filter.field) }, op: firestoreOperator(filter.op), value: encodeValue(filter.value) } })) } };
    }
    const orders = [...this.orders];
    if (this.cursor && !orders.some((order) => order.field === DOCUMENT_ID)) orders.push({ field: DOCUMENT_ID, direction: orders.at(-1)?.direction ?? 'ASCENDING' });
    if (orders.length) structured.orderBy = orders.map((order) => ({ field: { fieldPath: order.field }, direction: order.direction }));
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
    await this.db.commit([makeWrite(ref.path, data, 'create')]);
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
  async get(ref: DocumentReference | Query): Promise<DocumentSnapshot | QuerySnapshot> {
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
  const { fields, mask, transforms } = collectFields(input);
  const update: JsonRecord = { name: documentName(db, path), fields };
  const write: JsonRecord = { update, ...(transforms.length ? { updateTransforms: transforms } : {}) };
  if (mode === 'create') write.currentDocument = { exists: false };
  else if (mode === 'update') write.currentDocument = { exists: true };
  if (mode === 'merge' || mode === 'update') write.updateMask = { fieldPaths: mask.map(fieldPath) };
  return write;
}
