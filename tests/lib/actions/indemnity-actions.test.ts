import { revalidatePath } from 'next/cache'

const { state, serverClient, adminClient } = vi.hoisted(() => {
  const state = {
    user: { id: 'volunteer-1' } as { id: string } | null,
    role: 'VOLUNTEER',
    round: { id: 'round-1', status: 'OPEN' } as { id: string; status: string } | null,
    requirement: null as null | { indemnity_acknowledged_at: string | null },
    upserts: [] as Array<{ value: unknown; options: unknown }>,
  }

  function query(table: string) {
    const builder = {
      select: () => builder,
      eq: () => builder,
      single: async () => ({ data: { role: state.role }, error: null }),
      maybeSingle: async () => ({
        data: table === 'survey_rounds' ? state.round : state.requirement,
        error: null,
      }),
      upsert: async (value: unknown, options: unknown) => {
        state.upserts.push({ value, options })
        return { error: null }
      },
    }
    return builder
  }

  const serverClient = {
    auth: { getUser: vi.fn(async () => ({ data: { user: state.user } })) },
    from: vi.fn((table: string) => query(table)),
  }
  const adminClient = { from: vi.fn((table: string) => query(table)) }
  return { state, serverClient, adminClient }
})

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => serverClient) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => adminClient) }))

import { acknowledgeRoundIndemnity } from '@/lib/actions/indemnity-actions'

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-03T02:00:00.000Z'))
  state.user = { id: 'volunteer-1' }
  state.role = 'VOLUNTEER'
  state.round = { id: 'round-1', status: 'OPEN' }
  state.requirement = null
  state.upserts = []
})

afterEach(() => {
  vi.useRealTimers()
})

describe('acknowledgeRoundIndemnity', () => {
  it('requires authentication', async () => {
    state.user = null
    expect(await acknowledgeRoundIndemnity('round-1')).toEqual({ error: 'Not authenticated' })
    expect(state.upserts).toEqual([])
  })

  it('records the signature for this volunteer and round only, leaving guardian details untouched', async () => {
    expect(await acknowledgeRoundIndemnity('round-1')).toEqual({ success: true })
    expect(state.upserts).toEqual([{
      value: {
        user_id: 'volunteer-1',
        round_id: 'round-1',
        indemnity_acknowledged_at: '2026-12-03T02:00:00.000Z',
      },
      options: { onConflict: 'user_id,round_id' },
    }])
    expect(revalidatePath).toHaveBeenCalledWith('/walk')
  })

  it('keeps the original signing time when the volunteer signs again', async () => {
    state.requirement = { indemnity_acknowledged_at: '2026-10-01T00:00:00.000Z' }
    expect(await acknowledgeRoundIndemnity('round-1')).toEqual({ success: true })
    expect(state.upserts).toEqual([])
  })

  it('refuses rounds that are not open for sign-up', async () => {
    state.round = { id: 'round-1', status: 'CLOSED' }
    expect(await acknowledgeRoundIndemnity('round-1')).toEqual({
      error: 'This survey round is not open for sign-up.',
    })
    expect(state.upserts).toEqual([])
  })

  it('refuses unknown rounds', async () => {
    state.round = null
    expect(await acknowledgeRoundIndemnity('round-x')).toEqual({ error: 'Survey round not found.' })
  })

  it('is only for volunteers, since admins are not gated by the form', async () => {
    state.role = 'ADMIN'
    expect(await acknowledgeRoundIndemnity('round-1')).toEqual({
      error: 'Only volunteers sign the indemnity form.',
    })
    expect(state.upserts).toEqual([])
  })
})
