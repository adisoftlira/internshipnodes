// Website content management API.
//
// A dedicated Supabase Edge Function for the public website CMS so the large
// app-api function does not need to be redeployed for content changes.
// Public reads use the anon key against the published-only views; every write
// requires a signed-in platform administrator and is recorded in audit_logs.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

type Dict = Record<string, unknown>;

const DEFAULT_ORIGINS = new Set([
  'https://aditernship.web.app', 'https://aditernship.firebaseapp.com',
  'http://localhost:5173', 'http://127.0.0.1:5173',
]);

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const fail = (status: number, code: string, message: string): never => { throw new ApiError(status, code, message); };

const env = (name: string): string => {
  const value = Deno.env.get(name)?.trim();
  if (!value) fail(503, 'SERVICE_NOT_CONFIGURED', 'Application services are not configured.');
  return value ?? '';
};
const client = (url: string, key: string): SupabaseClient => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const object = (value: unknown, label = 'Request body'): Dict => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'INVALID_INPUT', `${label} must be a JSON object.`);
  return value as Dict;
};
const text = (value: unknown, name: string, max = 2000, required = true): string => {
  if (value === undefined || value === null || value === '') {
    if (required) fail(400, 'INVALID_INPUT', `${name} is required.`);
    return '';
  }
  if (typeof value !== 'string') fail(400, 'INVALID_INPUT', `${name} must be text.`);
  const result = (value as string).trim();
  if (required && !result) fail(400, 'INVALID_INPUT', `${name} is required.`);
  if (result.length > max) fail(400, 'INVALID_INPUT', `${name} is too long.`);
  return result;
};
const uuid = (value: unknown, name: string): string => {
  const result = text(value, name, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result)) fail(400, 'INVALID_INPUT', `${name} is invalid.`);
  return result;
};
const integer = (value: unknown, name: string, min: number, max: number): number => {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) fail(400, 'INVALID_INPUT', `${name} must be a whole number between ${min} and ${max}.`);
  return number;
};
const enumValue = (value: unknown, name: string, values: string[]): string => {
  const result = text(value, name, 80);
  if (!values.includes(result)) fail(400, 'INVALID_INPUT', `${name} is not supported.`);
  return result;
};
const camel = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(camel);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Dict).map(([key, item]) => [key.replace(/_([a-z])/g, (_m, letter: string) => letter.toUpperCase()), camel(item)]));
};
const asDict = (value: unknown): Dict => (value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {});
const linkValue = (value: unknown, name: string, max = 500): string => {
  const result = text(value, name, max, false);
  if (result && !/^(\/|https:\/\/)/.test(result)) fail(400, 'INVALID_INPUT', `${name} must be a site path or an HTTPS address.`);
  return result;
};

type Actor = { id: string; profile: Dict };

async function authenticatedActor(request: Request, url: string, anonKey: string): Promise<Actor | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!token) return null;
  const db = client(url, anonKey);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile, error: profileError } = await db.from('profiles').select('id,role,status,protected_admin,institution_id').eq('id', data.user.id).maybeSingle();
  if (profileError) throw profileError;
  if (!profile) return null;
  return { id: data.user.id, profile: profile as Dict };
}

function requireAdmin(actor: Actor | null): Actor {
  if (!actor) fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  const a = actor as Actor;
  if (a.profile.status !== 'active' || a.profile.role !== 'platformAdmin') fail(403, 'FORBIDDEN', 'Your account is not authorized for this operation.');
  return a;
}

async function audit(service: SupabaseClient, actor: Actor, action: string, targetType: string, targetId: string | null, before: unknown, after: unknown): Promise<void> {
  const { error } = await service.from('audit_logs').insert({
    action, target_type: targetType, target_id: targetId,
    before_data: before ?? null, after_data: after ?? null,
    actor_id: actor.id, institution_id: actor.profile.institution_id ?? null,
  });
  if (error) throw error;
}

async function recordVersion(service: SupabaseClient, actor: Actor, entityType: string, entityId: string, pageKey: string | null, snapshot: Dict, changeSummary: string | null): Promise<void> {
  const prior = await service.from('site_content_versions').select('version').eq('entity_type', entityType).eq('entity_id', entityId).order('version', { ascending: false }).limit(1).maybeSingle();
  const nextVersion = Number((prior.data as Dict | null)?.version ?? 0) + 1;
  await service.from('site_content_versions').insert({ entity_type: entityType, entity_id: entityId, page_key: pageKey, version: nextVersion, snapshot, change_summary: changeSummary, created_by: actor.id });
}

async function runAction(action: string, payload: Dict, ctx: { actor: Actor | null; service: () => SupabaseClient; anon: () => SupabaseClient }): Promise<unknown> {
  switch (action) {
    // ── Public reads ────────────────────────────────────────────────────────
    case 'getPublicSiteSections': {
      const pageKey = text(payload.pageKey, 'Page', 80);
      const { data, error } = await ctx.anon().from('public_site_sections').select('*').eq('page_key', pageKey).order('sort_order');
      if (error) throw error;
      return { sections: (data ?? []).map(camel) };
    }
    case 'getPublicSiteFeatures': {
      const { data, error } = await ctx.anon().from('public_site_features').select('*').order('sort_order');
      if (error) throw error;
      return { features: (data ?? []).map(camel) };
    }
    case 'getPublicSiteAnnouncements': {
      const { data, error } = await ctx.anon().from('public_site_announcements').select('*').order('updated_at', { ascending: false }).limit(5);
      if (error) throw error;
      return { announcements: (data ?? []).map(camel) };
    }
    case 'getPublicSiteNavigation': {
      const { data, error } = await ctx.anon().from('public_site_navigation').select('*').order('sort_order');
      if (error) throw error;
      return { items: (data ?? []).map(camel) };
    }

    // ── Sections ────────────────────────────────────────────────────────────
    case 'adminListSiteSections': {
      requireAdmin(ctx.actor);
      const pageKey = payload.pageKey ? text(payload.pageKey, 'Page', 80) : null;
      let query = ctx.service().from('site_sections').select('*').order('page_key').order('sort_order');
      if (pageKey) query = query.eq('page_key', pageKey);
      const { data, error } = await query;
      if (error) throw error;
      return { sections: (data ?? []).map(camel) };
    }
    case 'saveSiteSection': {
      const actor = requireAdmin(ctx.actor);
      const input = object(payload.data, 'Section data');
      const id = payload.id ? uuid(payload.id, 'Section ID') : null;
      const pageKey = text(input.pageKey, 'Page', 80);
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pageKey)) fail(400, 'INVALID_INPUT', 'Page key must use lowercase letters, numbers and hyphens.');
      const sectionKey = text(input.sectionKey, 'Section key', 80);
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(sectionKey)) fail(400, 'INVALID_INPUT', 'Section key must use lowercase letters, numbers and hyphens.');
      const status = enumValue(input.status ?? 'draft', 'Section status', ['draft', 'published', 'archived']);
      const row: Dict = {
        page_key: pageKey, section_key: sectionKey,
        label: text(input.label, 'Section label', 160),
        heading: text(input.heading ?? '', 'Heading', 240, false) || null,
        body: text(input.body ?? '', 'Body', 20000, false) || null,
        image_slot: text(input.imageSlot ?? '', 'Image slot', 120, false) || null,
        cta_label: text(input.ctaLabel ?? '', 'Button label', 120, false) || null,
        cta_href: linkValue(input.ctaHref, 'Button link') || null,
        sort_order: integer(input.sortOrder ?? 0, 'Order', 0, 9999),
        status, updated_at: new Date().toISOString(), updated_by: actor.id,
      };
      if (status === 'published') row.published_at = new Date().toISOString();
      const prior = id ? await ctx.service().from('site_sections').select('*').eq('id', id).maybeSingle() : { data: null, error: null };
      if (prior.error) throw prior.error;
      if (id && !prior.data) fail(404, 'NOT_FOUND', 'The section was not found.');
      const saved = id
        ? await ctx.service().from('site_sections').update(row).eq('id', id).select('*').single()
        : await ctx.service().from('site_sections').insert(row).select('*').single();
      if (saved.error) throw saved.error;
      const record = saved.data as Dict;
      await recordVersion(ctx.service(), actor, 'section', String(record.id), pageKey, record, text(payload.changeSummary ?? '', 'Change note', 500, false) || null);
      await audit(ctx.service(), actor, id ? 'site_section_updated' : 'site_section_created', 'site_section', String(record.id), prior.data, { status, page_key: pageKey });
      return { section: camel(record) };
    }
    case 'deleteSiteSection': {
      const actor = requireAdmin(ctx.actor);
      const id = uuid(payload.id, 'Section ID');
      const prior = await ctx.service().from('site_sections').select('*').eq('id', id).maybeSingle();
      if (prior.error) throw prior.error;
      if (!prior.data) fail(404, 'NOT_FOUND', 'The section was not found.');
      const result = await ctx.service().from('site_sections').delete().eq('id', id);
      if (result.error) throw result.error;
      await audit(ctx.service(), actor, 'site_section_deleted', 'site_section', id, prior.data, null);
      return { ok: true };
    }
    case 'reorderSiteSections': {
      const actor = requireAdmin(ctx.actor);
      const pageKey = text(payload.pageKey, 'Page', 80);
      if (!Array.isArray(payload.ids) || payload.ids.length > 200) fail(400, 'INVALID_INPUT', 'Provide the section order as a list.');
      const ids = (payload.ids as unknown[]).map((value) => uuid(value, 'Section ID'));
      for (let index = 0; index < ids.length; index += 1) {
        const result = await ctx.service().from('site_sections').update({ sort_order: (index + 1) * 10, updated_at: new Date().toISOString(), updated_by: actor.id }).eq('id', ids[index]).eq('page_key', pageKey);
        if (result.error) throw result.error;
      }
      await audit(ctx.service(), actor, 'site_sections_reordered', 'site_page', pageKey, null, { order: ids });
      return { ok: true };
    }

    // ── Features ────────────────────────────────────────────────────────────
    case 'adminListSiteFeatures': {
      requireAdmin(ctx.actor);
      const { data, error } = await ctx.service().from('site_features').select('*').order('sort_order').order('name');
      if (error) throw error;
      return { features: (data ?? []).map(camel) };
    }
    case 'saveSiteFeature': {
      const actor = requireAdmin(ctx.actor);
      const input = object(payload.data, 'Feature data');
      const id = payload.id ? uuid(payload.id, 'Feature ID') : null;
      const status = enumValue(input.status ?? 'draft', 'Feature status', ['draft', 'published', 'archived']);
      const row: Dict = {
        name: text(input.name, 'Feature name', 160),
        category: text(input.category ?? 'general', 'Category', 80),
        description: text(input.description, 'Description', 2000),
        icon: text(input.icon ?? '', 'Icon', 60, false) || null,
        image_slot: text(input.imageSlot ?? '', 'Image slot', 120, false) || null,
        link_label: text(input.linkLabel ?? '', 'Link label', 120, false) || null,
        link_href: linkValue(input.linkHref, 'Link') || null,
        sort_order: integer(input.sortOrder ?? 0, 'Order', 0, 9999),
        status, updated_at: new Date().toISOString(), updated_by: actor.id,
      };
      if (status === 'published') row.published_at = new Date().toISOString();
      const prior = id ? await ctx.service().from('site_features').select('*').eq('id', id).maybeSingle() : { data: null, error: null };
      if (prior.error) throw prior.error;
      if (id && !prior.data) fail(404, 'NOT_FOUND', 'The feature was not found.');
      const saved = id
        ? await ctx.service().from('site_features').update(row).eq('id', id).select('*').single()
        : await ctx.service().from('site_features').insert(row).select('*').single();
      if (saved.error) throw saved.error;
      const record = saved.data as Dict;
      await recordVersion(ctx.service(), actor, 'feature', String(record.id), 'features', record, text(payload.changeSummary ?? '', 'Change note', 500, false) || null);
      await audit(ctx.service(), actor, id ? 'site_feature_updated' : 'site_feature_created', 'site_feature', String(record.id), prior.data, { status });
      return { feature: camel(record) };
    }
    case 'deleteSiteFeature': {
      const actor = requireAdmin(ctx.actor);
      const id = uuid(payload.id, 'Feature ID');
      const prior = await ctx.service().from('site_features').select('*').eq('id', id).maybeSingle();
      if (prior.error) throw prior.error;
      if (!prior.data) fail(404, 'NOT_FOUND', 'The feature was not found.');
      const result = await ctx.service().from('site_features').delete().eq('id', id);
      if (result.error) throw result.error;
      await audit(ctx.service(), actor, 'site_feature_deleted', 'site_feature', id, prior.data, null);
      return { ok: true };
    }

    // ── Announcements ───────────────────────────────────────────────────────
    case 'adminListSiteAnnouncements': {
      requireAdmin(ctx.actor);
      const { data, error } = await ctx.service().from('site_announcements').select('*').order('updated_at', { ascending: false });
      if (error) throw error;
      return { announcements: (data ?? []).map(camel) };
    }
    case 'saveSiteAnnouncement': {
      const actor = requireAdmin(ctx.actor);
      const input = object(payload.data, 'Announcement data');
      const id = payload.id ? uuid(payload.id, 'Announcement ID') : null;
      const status = enumValue(input.status ?? 'draft', 'Announcement status', ['draft', 'published', 'archived']);
      const row: Dict = {
        title: text(input.title, 'Title', 200),
        body: text(input.body, 'Message', 4000),
        tone: enumValue(input.tone ?? 'info', 'Tone', ['info', 'success', 'warning']),
        link_label: text(input.linkLabel ?? '', 'Link label', 120, false) || null,
        link_href: linkValue(input.linkHref, 'Link') || null,
        starts_at: input.startsAt ? new Date(String(input.startsAt)).toISOString() : null,
        ends_at: input.endsAt ? new Date(String(input.endsAt)).toISOString() : null,
        status, updated_at: new Date().toISOString(), updated_by: actor.id,
      };
      if (status === 'published') row.published_at = new Date().toISOString();
      const prior = id ? await ctx.service().from('site_announcements').select('*').eq('id', id).maybeSingle() : { data: null, error: null };
      if (prior.error) throw prior.error;
      if (id && !prior.data) fail(404, 'NOT_FOUND', 'The announcement was not found.');
      const saved = id
        ? await ctx.service().from('site_announcements').update(row).eq('id', id).select('*').single()
        : await ctx.service().from('site_announcements').insert(row).select('*').single();
      if (saved.error) throw saved.error;
      await audit(ctx.service(), actor, id ? 'site_announcement_updated' : 'site_announcement_created', 'site_announcement', String((saved.data as Dict).id), prior.data, { status });
      return { announcement: camel(saved.data) };
    }
    case 'deleteSiteAnnouncement': {
      const actor = requireAdmin(ctx.actor);
      const id = uuid(payload.id, 'Announcement ID');
      const prior = await ctx.service().from('site_announcements').select('*').eq('id', id).maybeSingle();
      if (prior.error) throw prior.error;
      if (!prior.data) fail(404, 'NOT_FOUND', 'The announcement was not found.');
      const result = await ctx.service().from('site_announcements').delete().eq('id', id);
      if (result.error) throw result.error;
      await audit(ctx.service(), actor, 'site_announcement_deleted', 'site_announcement', id, prior.data, null);
      return { ok: true };
    }

    // ── Navigation ──────────────────────────────────────────────────────────
    case 'adminListSiteNavigation': {
      requireAdmin(ctx.actor);
      const { data, error } = await ctx.service().from('site_navigation_items').select('*').order('area').order('sort_order');
      if (error) throw error;
      return { items: (data ?? []).map(camel) };
    }
    case 'saveSiteNavigationItem': {
      const actor = requireAdmin(ctx.actor);
      const input = object(payload.data, 'Navigation item');
      const id = payload.id ? uuid(payload.id, 'Navigation item ID') : null;
      const status = enumValue(input.status ?? 'draft', 'Item status', ['draft', 'published', 'archived']);
      const href = linkValue(input.href, 'Link');
      if (!href) fail(400, 'INVALID_INPUT', 'Link is required.');
      const row: Dict = {
        area: enumValue(input.area ?? 'header', 'Area', ['header', 'footer']),
        group_label: text(input.groupLabel ?? '', 'Group', 80, false) || null,
        label: text(input.label, 'Label', 120),
        href, sort_order: integer(input.sortOrder ?? 0, 'Order', 0, 9999),
        status, updated_at: new Date().toISOString(), updated_by: actor.id,
      };
      if (status === 'published') row.published_at = new Date().toISOString();
      const prior = id ? await ctx.service().from('site_navigation_items').select('*').eq('id', id).maybeSingle() : { data: null, error: null };
      if (prior.error) throw prior.error;
      if (id && !prior.data) fail(404, 'NOT_FOUND', 'The navigation item was not found.');
      const saved = id
        ? await ctx.service().from('site_navigation_items').update(row).eq('id', id).select('*').single()
        : await ctx.service().from('site_navigation_items').insert(row).select('*').single();
      if (saved.error) throw saved.error;
      await audit(ctx.service(), actor, id ? 'site_navigation_updated' : 'site_navigation_created', 'site_navigation_item', String((saved.data as Dict).id), prior.data, { status });
      return { item: camel(saved.data) };
    }
    case 'deleteSiteNavigationItem': {
      const actor = requireAdmin(ctx.actor);
      const id = uuid(payload.id, 'Navigation item ID');
      const prior = await ctx.service().from('site_navigation_items').select('*').eq('id', id).maybeSingle();
      if (prior.error) throw prior.error;
      if (!prior.data) fail(404, 'NOT_FOUND', 'The navigation item was not found.');
      const result = await ctx.service().from('site_navigation_items').delete().eq('id', id);
      if (result.error) throw result.error;
      await audit(ctx.service(), actor, 'site_navigation_deleted', 'site_navigation_item', id, prior.data, null);
      return { ok: true };
    }

    // ── Version history ─────────────────────────────────────────────────────
    case 'listSiteContentVersions': {
      requireAdmin(ctx.actor);
      const entityType = enumValue(payload.entityType, 'Content type', ['page', 'section', 'feature', 'announcement', 'navigation']);
      const entityId = text(payload.entityId, 'Content ID', 80);
      const { data, error } = await ctx.service().from('site_content_versions').select('id,entity_type,entity_id,page_key,version,snapshot,change_summary,created_at,created_by').eq('entity_type', entityType).eq('entity_id', entityId).order('version', { ascending: false }).limit(50);
      if (error) throw error;
      return { versions: (data ?? []).map(camel) };
    }
    case 'restoreSiteContentVersion': {
      const actor = requireAdmin(ctx.actor);
      const versionId = uuid(payload.versionId, 'Version ID');
      const found = await ctx.service().from('site_content_versions').select('*').eq('id', versionId).maybeSingle();
      if (found.error) throw found.error;
      if (!found.data) fail(404, 'NOT_FOUND', 'The version was not found.');
      const version = found.data as Dict;
      const snapshot = asDict(version.snapshot);
      const entityType = String(version.entity_type);
      const table = entityType === 'section' ? 'site_sections' : entityType === 'feature' ? 'site_features' : entityType === 'announcement' ? 'site_announcements' : entityType === 'navigation' ? 'site_navigation_items' : null;
      if (!table) fail(400, 'INVALID_INPUT', 'This content type cannot be restored from history.');
      const restore: Dict = { ...snapshot, updated_at: new Date().toISOString(), updated_by: actor.id };
      delete restore.id;
      delete restore.created_at;
      const result = await ctx.service().from(table as string).update(restore).eq('id', String(version.entity_id)).select('*').single();
      if (result.error) throw result.error;
      await audit(ctx.service(), actor, 'site_content_restored', entityType, String(version.entity_id), null, { version: version.version });
      return { record: camel(result.data) };
    }

    default:
      fail(404, 'UNKNOWN_ACTION', 'This content operation is not supported.');
  }
}

function corsHeaders(request: Request): Headers {
  const origin = request.headers.get('origin') ?? '';
  const allowed = DEFAULT_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.(web\.app|firebaseapp\.com)$/i.test(origin);
  const headers = new Headers({
    'access-control-allow-headers': 'authorization, apikey, content-type, x-request-id',
    'access-control-allow-methods': 'POST, OPTIONS',
    'vary': 'origin',
  });
  if (allowed) headers.set('access-control-allow-origin', origin);
  return headers;
}

Deno.serve(async (request: Request) => {
  const cors = corsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'Use POST for content requests.' }), { status: 405, headers: { ...Object.fromEntries(cors), 'content-type': 'application/json' } });
  let payload: Dict;
  try {
    payload = object(JSON.parse(await request.text()));
  } catch (error) {
    const message = error instanceof ApiError ? error.message : 'The request body must be valid JSON.';
    return new Response(JSON.stringify({ error: message }), { status: 400, headers: { ...Object.fromEntries(cors), 'content-type': 'application/json' } });
  }
  try {
    const url = env('SUPABASE_URL');
    const anonKey = env('SUPABASE_ANON_KEY');
    const actor = await authenticatedActor(request, url, anonKey);
    let serviceClient: SupabaseClient | null = null;
    const data = await runAction(text(payload.action, 'Action', 80), payload, {
      actor,
      anon: () => client(url, anonKey),
      service: () => {
        if (serviceClient) return serviceClient;
        serviceClient = client(url, env('SUPABASE_SERVICE_ROLE_KEY'));
        return serviceClient;
      },
    });
    return new Response(JSON.stringify({ data }), { status: 200, headers: { ...Object.fromEntries(cors), 'content-type': 'application/json', 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const message = error instanceof ApiError ? error.message : 'The content service could not complete the request.';
    return new Response(JSON.stringify({ error: message }), { status, headers: { ...Object.fromEntries(cors), 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
});
