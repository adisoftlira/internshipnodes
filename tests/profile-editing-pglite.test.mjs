import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

async function dbFixture() {
  const db = new PGlite();
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role;
    create schema if not exists auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table public.profiles (id uuid primary key, role text not null, display_name text, phone text, profile_revision bigint not null default 1, protected_admin boolean not null default false);
    create table public.profile_files (id bigint generated always as identity primary key, profile_id uuid not null references public.profiles(id), kind text not null, object_key text not null, active boolean not null default true);
    alter table public.profiles enable row level security;
    alter table public.profile_files enable row level security;
    insert into public.profiles(id, role, display_name) values
      ('${owner}', 'student', 'Owner'), ('${other}', 'hostSupervisor', 'Other');
    create function public.bump_profile_revision() returns trigger language plpgsql as $$ begin new.profile_revision := old.profile_revision + 1; return new; end $$;
    create trigger profiles_profile_revision_before_update before update on public.profiles for each row execute function public.bump_profile_revision();
    create unique index profile_files_one_active_picture_per_profile_idx on public.profile_files(profile_id) where kind = 'profilePicture' and active;
    create policy profile_owner_select on public.profiles for select to authenticated using (id = auth.uid());
    create policy profile_owner_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
    create policy files_owner_select on public.profile_files for select to authenticated using (profile_id = auth.uid());
    create policy files_owner_insert on public.profile_files for insert to authenticated with check (profile_id = auth.uid());
    grant usage on schema public to authenticated;
    grant select on public.profiles, public.profile_files to authenticated;
    grant update(display_name, phone) on public.profiles to authenticated;
    revoke update(role, protected_admin, profile_revision) on public.profiles from authenticated;
    create or replace function public.replace_profile_picture_metadata(p_profile_id uuid, p_object_key text)
    returns table(file_id bigint, replaced_object_keys text[]) language plpgsql security definer set search_path = pg_catalog, public as $$
    declare id_out bigint; old_keys text[];
    begin
      perform 1 from public.profiles where id = p_profile_id for update;
      if not found then raise exception 'Profile not found'; end if;
      select coalesce(array_agg(object_key), array[]::text[]) into old_keys from public.profile_files where profile_id = p_profile_id and kind = 'profilePicture' and active;
      update public.profile_files set active = false where profile_id = p_profile_id and kind = 'profilePicture' and active;
      insert into public.profile_files(profile_id, kind, object_key) values (p_profile_id, 'profilePicture', p_object_key) returning profile_files.id into id_out;
      return query select id_out, old_keys;
    end $$;
    revoke all on function public.replace_profile_picture_metadata(uuid,text) from public, anon, authenticated;
    grant execute on function public.replace_profile_picture_metadata(uuid,text) to service_role;
  `);
  return db;
}

async function asUser(db, id) {
  await db.exec(`select set_config('role', 'authenticated', false), set_config('request.jwt.claim.sub', '${id}', false);`);
}

test('PGlite RLS scopes profile reads and writes to verified owner for every scalar role', async () => {
  for (const role of ['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin', 'platformAdmin']) {
    const db = await dbFixture();
    await db.query('update public.profiles set role = $1 where id = $2', [role, owner]);
    await asUser(db, owner);
    const read = await db.query('select id, role, display_name, profile_revision from public.profiles');
    assert.equal(read.rows.length, 1);
    assert.equal(read.rows[0].id, owner);
    await assert.doesNotReject(() => db.query("update public.profiles set display_name = 'Changed' where id = $1", [owner]));
    await assert.rejects(() => db.query("update public.profiles set role = 'platformAdmin' where id = $1", [owner]));
    const crossOwner = await db.query("update public.profiles set display_name = 'Cross owner' where id = $1 returning id", [other]);
    assert.equal(crossOwner.rows.length, 0);
    await db.close();
  }
});

test('PGlite revision trigger increments and stale revision predicate updates zero rows', async () => {
  const db = await dbFixture();
  await asUser(db, owner);
  const first = await db.query("update public.profiles set display_name = 'First' where id = $1 and profile_revision = 1 returning profile_revision", [owner]);
  assert.equal(first.rows[0].profile_revision, 2);
  const stale = await db.query("update public.profiles set display_name = 'Stale' where id = $1 and profile_revision = 1 returning id", [owner]);
  assert.equal(stale.rows.length, 0);
  const fresh = await db.query('select display_name, profile_revision from public.profiles where id = $1', [owner]);
  assert.deepEqual(fresh.rows[0], { display_name: 'First', profile_revision: 2 });
  await db.close();
});

test('PGlite picture replacement deactivates exactly one prior row and unique index prevents active duplicates', async () => {
  const db = await dbFixture();
  const first = await db.query('select * from public.replace_profile_picture_metadata($1, $2)', [owner, 'profiles/one.jpg']);
  assert.deepEqual(first.rows[0].replaced_object_keys, []);
  const second = await db.query('select * from public.replace_profile_picture_metadata($1, $2)', [owner, 'profiles/two.jpg']);
  assert.deepEqual(second.rows[0].replaced_object_keys, ['profiles/one.jpg']);
  const active = await db.query("select object_key from public.profile_files where profile_id = $1 and kind = 'profilePicture' and active", [owner]);
  assert.deepEqual(active.rows, [{ object_key: 'profiles/two.jpg' }]);
  await assert.rejects(() => db.query("insert into public.profile_files(profile_id, kind, object_key) values ($1, 'profilePicture', 'profiles/three.jpg')", [owner]));
  await db.close();
});
