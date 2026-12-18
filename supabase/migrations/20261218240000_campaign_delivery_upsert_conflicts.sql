begin;

-- PostgREST upsert needs a directly inferable unique constraint for its
-- onConflict columns. The earlier partial indexes still protect the same
-- non-null identities, but PostgreSQL cannot infer a partial index from the
-- column list used by the delivery worker. Nullable identity columns keep
-- account and newsletter rows isolated while allowing these indexes to cover
-- the complete table safely.
create unique index if not exists notification_deliveries_campaign_newsletter_upsert_idx
  on public.notification_deliveries (email_campaign_id, newsletter_subscription_email);
create unique index if not exists notification_deliveries_campaign_account_upsert_idx
  on public.notification_deliveries (email_campaign_id, recipient_id);

commit;
