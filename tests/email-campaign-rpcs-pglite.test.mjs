import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261219110000_atomic_email_campaign_launch.sql', import.meta.url), 'utf8');
const campaignId = '10000000-0000-4000-8000-000000000001';
const actorId = '20000000-0000-4000-8000-000000000001';
const recipientId = '30000000-0000-4000-8000-000000000001';
const deliveryId = '40000000-0000-4000-8000-000000000001';

async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role;
    create table public.email_campaigns (
      id uuid primary key,
      status text not null,
      approved_by uuid,
      approved_at timestamptz,
      metadata jsonb not null default '{}'::jsonb,
      category_key text not null,
      template_id uuid,
      launched_by uuid,
      launched_at timestamptz,
      completed_at timestamptz,
      updated_by uuid
    );
    create table public.notification_deliveries (
      id uuid primary key default gen_random_uuid(),
      recipient_id uuid,
      newsletter_subscription_email text,
      channel text not null,
      status text not null,
      attempt_count integer not null default 0,
      email_category_key text,
      email_template_id uuid,
      email_campaign_id uuid,
      next_attempt_at timestamptz,
      last_error text,
      failure_code text,
      updated_at timestamptz
    );
    insert into public.email_campaigns(id, status, approved_by, approved_at, metadata, category_key)
    values ('${campaignId}', 'approved', '${actorId}', now(), '{"reviewState":"approved"}', 'weekly_placement_updates');
  `);
  await db.exec(migration);
  return db;
}

async function asServiceRole(db, operation) {
  await db.exec('set role service_role');
  try { return await operation(); }
  finally { await db.exec('reset role'); }
}

test('campaign RPC migration applies and privileged functions are executable by service_role only', async () => {
  const db = await fixture();
  try {
    const permissions = await db.query(`
      select
        has_function_privilege('service_role', 'public.launch_email_campaign_with_deliveries(uuid,uuid,jsonb)', 'EXECUTE') as launch_service,
        has_function_privilege('authenticated', 'public.launch_email_campaign_with_deliveries(uuid,uuid,jsonb)', 'EXECUTE') as launch_authenticated,
        has_function_privilege('anon', 'public.request_email_delivery_retry_atomic(uuid,uuid)', 'EXECUTE') as retry_anon,
        has_function_privilege('service_role', 'public.finalize_email_campaign_if_settled(uuid)', 'EXECUTE') as finalize_service,
        has_function_privilege('anon', 'public.finalize_email_campaign_if_settled(uuid)', 'EXECUTE') as finalize_anon
      `);
    assert.deepEqual(permissions.rows[0], { launch_service: true, launch_authenticated: false, retry_anon: false, finalize_service: true, finalize_anon: false });
  } finally { await db.close(); }
});

test('launch atomically transitions an approved campaign and materializes its audience', async () => {
  const db = await fixture();
  try {
    await asServiceRole(db, () => db.query(
      'select public.launch_email_campaign_with_deliveries($1, $2, $3::jsonb) as result',
      [campaignId, actorId, JSON.stringify([{ recipient_id: recipientId }, { newsletter_subscription_email: 'person@example.test' }])],
    ));
    const campaign = await db.query('select status, launched_by from public.email_campaigns where id = $1', [campaignId]);
    const deliveries = await db.query('select channel, status, attempt_count, email_campaign_id from public.notification_deliveries order by recipient_id nulls last');
    assert.deepEqual(campaign.rows[0], { status: 'sending', launched_by: actorId });
    assert.equal(deliveries.rows.length, 2);
    assert.ok(deliveries.rows.every((row) => row.channel === 'email' && row.status === 'queued' && row.attempt_count === 0 && row.email_campaign_id === campaignId));
  } finally { await db.close(); }
});

test('a failed recipient insert rolls back the campaign transition and all audience rows', async () => {
  const db = await fixture();
  try {
    await assert.rejects(() => asServiceRole(db, () => db.query(
      'select public.launch_email_campaign_with_deliveries($1, $2, $3::jsonb)',
      [campaignId, actorId, JSON.stringify([{ recipient_id: 'not-a-uuid' }])],
    )));
    const campaign = await db.query('select status, launched_at from public.email_campaigns where id = $1', [campaignId]);
    const deliveries = await db.query('select id from public.notification_deliveries');
    assert.deepEqual(campaign.rows[0], { status: 'approved', launched_at: null });
    assert.equal(deliveries.rows.length, 0);
  } finally { await db.close(); }
});

test('explicit retry reopens only a partially failed campaign and clears failure state', async () => {
  const db = await fixture();
  try {
    await db.query("update public.email_campaigns set status = 'partially_failed' where id = $1", [campaignId]);
    await db.query(`
      insert into public.notification_deliveries(id, channel, status, attempt_count, email_campaign_id, last_error, failure_code)
      values ($1, 'email', 'failed', 2, $2, 'transient provider error', 'provider_transient')
    `, [deliveryId, campaignId]);
    await asServiceRole(db, () => db.query('select public.request_email_delivery_retry_atomic($1, $2)', [deliveryId, actorId]));
    const campaign = await db.query('select status, completed_at, updated_by from public.email_campaigns where id = $1', [campaignId]);
    const delivery = await db.query('select status, attempt_count, last_error, failure_code, next_attempt_at from public.notification_deliveries where id = $1', [deliveryId]);
    assert.deepEqual(campaign.rows[0], { status: 'sending', completed_at: null, updated_by: actorId });
    assert.deepEqual(delivery.rows[0], { status: 'queued', attempt_count: 2, last_error: null, failure_code: null, next_attempt_at: delivery.rows[0].next_attempt_at });
    assert.ok(delivery.rows[0].next_attempt_at);
  } finally { await db.close(); }
});

test('campaign settlement remains open for queued work and finalizes only after all delivery work settles', async () => {
  const db = await fixture();
  try {
    await db.query("update public.email_campaigns set status = 'sending' where id = $1", [campaignId]);
    await db.query(`insert into public.notification_deliveries(id, channel, status, attempt_count, email_campaign_id)
      values ($1, 'email', 'queued', 0, $2)`, [deliveryId, campaignId]);
    await asServiceRole(db, () => db.query('select public.finalize_email_campaign_if_settled($1)', [campaignId]));
    let campaign = await db.query('select status, completed_at from public.email_campaigns where id = $1', [campaignId]);
    assert.deepEqual(campaign.rows[0], { status: 'sending', completed_at: null });

    await db.query("update public.notification_deliveries set status = 'delivered' where id = $1", [deliveryId]);
    await asServiceRole(db, () => db.query('select public.finalize_email_campaign_if_settled($1)', [campaignId]));
    campaign = await db.query('select status, completed_at from public.email_campaigns where id = $1', [campaignId]);
    assert.equal(campaign.rows[0].status, 'completed');
    assert.ok(campaign.rows[0].completed_at);
  } finally { await db.close(); }
});

test('settled failures produce partially_failed rather than completed campaigns', async () => {
  const db = await fixture();
  try {
    await db.query("update public.email_campaigns set status = 'sending' where id = $1", [campaignId]);
    await db.query(`insert into public.notification_deliveries(id, channel, status, attempt_count, email_campaign_id)
      values ($1, 'email', 'failed', 1, $2)`, [deliveryId, campaignId]);
    await asServiceRole(db, () => db.query('select public.finalize_email_campaign_if_settled($1)', [campaignId]));
    const campaign = await db.query('select status from public.email_campaigns where id = $1', [campaignId]);
    assert.equal(campaign.rows[0].status, 'partially_failed');
  } finally { await db.close(); }
});

test('cancelled campaigns cannot be revived by an explicit delivery retry', async () => {
  const db = await fixture();
  try {
    await db.query("update public.email_campaigns set status = 'cancelled' where id = $1", [campaignId]);
    await db.query(`insert into public.notification_deliveries(id, channel, status, attempt_count, email_campaign_id)
      values ($1, 'email', 'failed', 1, $2)`, [deliveryId, campaignId]);
    await assert.rejects(() => asServiceRole(db, () => db.query('select public.request_email_delivery_retry_atomic($1, $2)', [deliveryId, actorId])));
    const campaign = await db.query('select status from public.email_campaigns where id = $1', [campaignId]);
    const delivery = await db.query('select status from public.notification_deliveries where id = $1', [deliveryId]);
    assert.equal(campaign.rows[0].status, 'cancelled');
    assert.equal(delivery.rows[0].status, 'failed');
  } finally { await db.close(); }
});
