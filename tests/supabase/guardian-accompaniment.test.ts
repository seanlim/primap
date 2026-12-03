// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

let db: PGlite

const roundId = '77777777-7777-4777-8777-777777777777'
const slotId = '11111111-1111-4111-8111-111111111111'
const minor = '22222222-2222-4222-8222-222222222222'
const guardian = '33333333-3333-4333-8333-333333333333'
const adult = '44444444-4444-4444-8444-444444444444'
const otherMinor = '55555555-5555-4555-8555-555555555555'

const MIGRATION = 'supabase/migrations/20261203110000_guardian_walk_accompaniment.sql'
const JOIN_MIGRATION = 'supabase/migrations/20261203120000_join_slot_caller_check.sql'

function extractFunction(sql: string, name: string): string {
  const match = sql.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`, 'i'))
  if (!match) throw new Error(`Could not find function ${name}`)
  return match[0]
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create type public.user_role as enum ('VOLUNTEER', 'ADMIN');
    create type public.user_status as enum ('PENDING', 'ACTIVE', 'REJECTED', 'DISABLED');
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table profiles (
      id uuid primary key,
      email text not null,
      phone_number text,
      birth_month date,
      role public.user_role not null default 'VOLUNTEER',
      status public.user_status not null default 'ACTIVE'
    );
    create table survey_rounds (id uuid primary key, start_date date not null);
    create table walk_slots (
      id uuid primary key,
      max_volunteers int,
      round_id uuid not null,
      walk_date date default '2099-01-01',
      start_time time default '08:00',
      location_name text default 'Trail',
      reminder_sent_at timestamptz
    );
    create table round_participation_requirements (
      round_id uuid not null,
      user_id uuid not null,
      indemnity_acknowledged_at timestamptz,
      guardian_name text,
      guardian_email text,
      guardian_accompaniment_acknowledged_at timestamptz,
      guardian_assignment_acknowledged_at timestamptz,
      primary key (round_id, user_id)
    );
    create table slot_memberships (
      id uuid primary key default gen_random_uuid(),
      slot_id uuid,
      user_id uuid,
      status text,
      cancelled_at timestamptz,
      joined_at timestamptz default now()
    );
    create table observations (id uuid primary key default gen_random_uuid(), slot_id uuid unique, status text);
    create table user_audit_logs (
      user_id uuid, actor_id uuid, event_type text, reason text, slot_id uuid,
      round_id uuid, metadata jsonb, occurred_at timestamptz
    );
  `)
  const guardianMigration = readFileSync(resolve('supabase/migrations/20261106120000_minor_guardian_workflow.sql'), 'utf8')
  await db.exec(extractFunction(guardianMigration, 'is_minor_at_round_start'))
  const migration = readFileSync(resolve(MIGRATION), 'utf8')
  const joinMigration = readFileSync(resolve(JOIN_MIGRATION), 'utf8')
  await db.exec(extractFunction(joinMigration, 'join_slot_with_observation'))
  await db.exec('create role anon; create role authenticated')
  await db.exec(joinMigration.match(/revoke[^;]*;|grant[^;]*;/gi)!.join('\n'))
  await db.exec(extractFunction(migration, 'cancel_slot_with_draft_cleanup'))
}, 30_000)

afterAll(async () => {
  await db?.close()
})

beforeEach(async () => {
  await db.exec('truncate profiles, survey_rounds, walk_slots, round_participation_requirements, slot_memberships, observations, user_audit_logs')
  await db.query(`insert into profiles (id, email, phone_number, birth_month) values
    ($1, 'mia@example.com', '+6591230001', '2010-05-01'),
    ($2, 'pat@example.com', '+6591230002', '1980-05-01'),
    ($3, 'ada@example.com', '+6591230003', '1990-05-01'),
    ($4, 'max@example.com', '+6591230004', '2011-05-01')`, [minor, guardian, adult, otherMinor])
  await db.query("insert into survey_rounds values ($1, '2026-04-01')", [roundId])
  await db.query('insert into walk_slots (id, max_volunteers, round_id) values ($1, 3, $2)', [slotId, roundId])
  await db.query(`insert into round_participation_requirements (round_id, user_id, indemnity_acknowledged_at)
    select $1, id, now() from profiles`, [roundId])
  await db.query(`update round_participation_requirements
    set guardian_name = 'Pat', guardian_email = 'pat@example.com',
      guardian_accompaniment_acknowledged_at = now(), guardian_assignment_acknowledged_at = now()
    where user_id = $1`, [minor])
  await db.query(`update round_participation_requirements
    set guardian_name = 'Other', guardian_email = 'other@example.com',
      guardian_accompaniment_acknowledged_at = now(), guardian_assignment_acknowledged_at = now()
    where user_id = $1`, [otherMinor])
})

async function signInAs(userId: string | null) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ''])
}

async function joinAs(callerId: string | null, userId: string) {
  await signInAs(callerId)
  const result = await db.query<{ result: Record<string, unknown> }>(
    'select public.join_slot_with_observation($1, $2) as result', [slotId, userId]
  )
  return result.rows[0].result
}

const join = (userId: string) => joinAs(userId, userId)

async function cancelAs(userId: string) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])
  const result = await db.query<{ result: Record<string, unknown> }>(
    'select public.cancel_slot_with_draft_cleanup($1) as result', [slotId]
  )
  return result.rows[0].result
}

async function activeMembers() {
  const result = await db.query<{ user_id: string }>(
    "select user_id from slot_memberships where status = 'ACTIVE' order by user_id"
  )
  return result.rows.map(row => row.user_id)
}

describe('a minor joining a walk', () => {
  it('signs their guardian up for the same walk', async () => {
    expect(await join(minor)).toMatchObject({ success: true, guardian_user_id: guardian, guardian_joined: true })
    expect(await activeMembers()).toEqual([minor, guardian].sort())
  })

  it('takes one seat when the guardian has already joined', async () => {
    await db.query('update walk_slots set max_volunteers = 2')
    expect(await join(guardian)).toMatchObject({ success: true })
    expect(await join(minor)).toMatchObject({ success: true, guardian_joined: false })
    expect(await activeMembers()).toEqual([minor, guardian].sort())
  })

  it('is refused when the walk has room for only one of them', async () => {
    await db.query('update walk_slots set max_volunteers = 2')
    await join(adult)

    expect(await join(minor)).toEqual({ error: 'This walk does not have room for you and your guardian.' })
    expect(await activeMembers()).toEqual([adult])
  })

  it('reactivates a guardian who had cancelled earlier', async () => {
    await join(guardian)
    await cancelAs(guardian)

    expect(await join(minor)).toMatchObject({ success: true, guardian_joined: true })
    expect((await db.query('select count(*)::int as total from slot_memberships where user_id = $1', [guardian])).rows)
      .toEqual([{ total: 1 }])
  })

  it('requires the guardian to have a Primap account', async () => {
    await db.query("update profiles set email = 'someone-else@example.com' where id = $1", [guardian])
    expect(await join(minor)).toEqual({
      error: 'Your guardian needs a Primap account with the email you entered before you can join a walk.',
      code: 'GUARDIAN_ACCOUNT_REQUIRED',
    })
    expect(await activeMembers()).toEqual([])
  })

  it('requires the guardian account to be approved', async () => {
    await db.query("update profiles set status = 'PENDING' where id = $1", [guardian])
    expect(await join(minor)).toMatchObject({ code: 'GUARDIAN_NOT_ACTIVE' })
  })

  it('requires the guardian to have a phone number', async () => {
    await db.query('update profiles set phone_number = null where id = $1', [guardian])
    expect(await join(minor)).toMatchObject({ code: 'GUARDIAN_PHONE_REQUIRED' })
  })

  it('requires the guardian to have signed the round indemnity form', async () => {
    await db.query('update round_participation_requirements set indemnity_acknowledged_at = null where user_id = $1', [guardian])
    expect(await join(minor)).toMatchObject({ code: 'GUARDIAN_INDEMNITY_REQUIRED' })
    expect(await activeMembers()).toEqual([])
  })
})

describe('a guardian joining a walk', () => {
  it('does not pull their minor in', async () => {
    expect(await join(guardian)).toMatchObject({ success: true })
    expect(await activeMembers()).toEqual([guardian])
  })
})

describe('cancelling a walk', () => {
  it('removes the minor when their guardian cancels, and reports who was removed', async () => {
    await join(minor)

    expect(await cancelAs(guardian)).toMatchObject({ success: true, removed_minor_ids: [minor] })
    expect(await activeMembers()).toEqual([])
  })

  it('keeps the guardian when the minor cancels', async () => {
    await join(minor)

    expect(await cancelAs(minor)).toMatchObject({ success: true, removed_minor_ids: [] })
    expect(await activeMembers()).toEqual([guardian])
  })

  it('removes only the cancelling guardian’s minors', async () => {
    await join(minor)
    await join(adult)
    await db.query("insert into slot_memberships (slot_id, user_id, status) values ($1, $2, 'ACTIVE')", [slotId, otherMinor])

    await cancelAs(guardian)

    expect(await activeMembers()).toEqual([adult, otherMinor].sort())
  })
})

// The function runs with elevated rights and is reachable from the public API, so it must only act for its caller.
describe('who may call join_slot_with_observation', () => {
  it('refuses to sign up someone other than the signed-in volunteer', async () => {
    expect(await joinAs(adult, minor)).toEqual({
      error: 'You can only join walks for yourself.',
      code: 'NOT_ALLOWED',
    })
    expect(await activeMembers()).toEqual([])
  })

  it('refuses callers who are not signed in', async () => {
    expect(await joinAs(null, adult)).toMatchObject({ code: 'NOT_ALLOWED' })
    expect(await activeMembers()).toEqual([])
  })

  it('cannot be called with the public anon key', async () => {
    const result = await db.query<{ allowed: boolean }>(
      "select has_function_privilege('anon', 'public.join_slot_with_observation(uuid, uuid)', 'execute') as allowed"
    )
    expect(result.rows[0].allowed).toBe(false)
  })

  it('stays callable by signed-in users', async () => {
    const result = await db.query<{ allowed: boolean }>(
      "select has_function_privilege('authenticated', 'public.join_slot_with_observation(uuid, uuid)', 'execute') as allowed"
    )
    expect(result.rows[0].allowed).toBe(true)
  })
})
