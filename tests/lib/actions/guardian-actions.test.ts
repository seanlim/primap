import { revalidatePath } from 'next/cache'
import { sendGuardianAddedEmail } from '@/lib/email'

type Requirement = {
  guardian_name: string
  guardian_email: string
  guardian_phone_number?: string | null
  guardian_email_verified_at?: string | null
  guardian_phone_verified_at?: string | null
  guardian_assignment_acknowledged_at?: string | null
  guardian_accompaniment_acknowledged_at?: string | null
}

const { state, serverClient, adminClient } = vi.hoisted(() => {
  const state = {
    user: { id: 'volunteer-1' } as { id: string } | null,
    actor: { role: 'VOLUNTEER' as string },
    profile: {
      role: 'VOLUNTEER' as string,
      birth_month: '2010-05-01' as string | null,
      full_name: 'Mia Minor' as string | null,
      email: 'mia@example.com',
    },
    targetProfile: { role: 'VOLUNTEER' as string, birth_month: '2010-05-01' as string | null },
    guardianAccount: null as null | { id: string },
    round: { id: 'round-1', name: 'Round 2026A', start_date: '2026-04-01', status: 'OPEN' },
    requirement: null as null | Requirement,
    upserted: null as unknown,
    updated: null as unknown,
    updateError: null as { message: string } | null,
  }

  function query(table: string, source: 'server' | 'admin') {
    let selected = ''
    let isUpdate = false
    let updateEqCount = 0
    const filters: Record<string, unknown> = {}
    const builder = {
      select: (columns?: unknown) => {
        selected = String(columns ?? '')
        return builder
      },
      eq: (column: string, value: unknown) => {
        filters[column] = value
        if (isUpdate && ++updateEqCount >= 2) return Promise.resolve({ error: state.updateError })
        return builder
      },
      maybeSingle: async () => {
        if (table === 'survey_rounds') return { data: state.round, error: null }
        if (table === 'profiles' && 'email' in filters) return { data: state.guardianAccount, error: null }
        if (table === 'profiles') return { data: source === 'server' ? state.profile : state.targetProfile, error: null }
        return { data: state.requirement, error: null }
      },
      single: async () => ({
        data: source === 'server'
          ? table === 'profiles' && selected.includes('birth_month') ? state.profile : state.actor
          : state.targetProfile,
        error: null,
      }),
      upsert: async (value: unknown) => {
        state.upserted = value
        return { error: null }
      },
      update: (value: unknown) => {
        state.updated = value
        isUpdate = true
        return builder
      },
    }
    return builder
  }

  const serverClient = {
    auth: { getUser: vi.fn(async () => ({ data: { user: state.user } })) },
    from: vi.fn((table: string) => query(table, 'server')),
  }
  const adminClient = { from: vi.fn((table: string) => query(table, 'admin')) }
  return { state, serverClient, adminClient }
})

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => serverClient) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => adminClient) }))
vi.mock('@/lib/email', () => ({ sendGuardianAddedEmail: vi.fn(async () => true) }))

import { acknowledgeGuardianAssignment, saveRoundGuardianDetails } from '@/lib/actions/guardian-actions'

const PAT = { guardianName: 'Pat Guardian', guardianEmail: 'pat@example.com', guardianPhone: '', confirmsAccompaniment: true }

beforeEach(() => {
  vi.clearAllMocks()
  state.user = { id: 'volunteer-1' }
  state.actor = { role: 'VOLUNTEER' }
  state.profile = { role: 'VOLUNTEER', birth_month: '2010-05-01', full_name: 'Mia Minor', email: 'mia@example.com' }
  state.targetProfile = { role: 'VOLUNTEER', birth_month: '2010-05-01' }
  state.guardianAccount = null
  state.round = { id: 'round-1', name: 'Round 2026A', start_date: '2026-04-01', status: 'OPEN' }
  state.requirement = null
  state.upserted = null
  state.updated = null
  state.updateError = null
})

describe('saveRoundGuardianDetails', () => {
  it('requires authentication', async () => {
    state.user = null
    expect(await saveRoundGuardianDetails('round-1', PAT)).toEqual({ error: 'Not authenticated' })
  })

  it('normalizes and saves guardian details for a minor, pending admin acknowledgement', async () => {
    const result = await saveRoundGuardianDetails('round-1', {
      guardianName: ' Pat Guardian ',
      guardianEmail: 'PAT@Example.com ',
      guardianPhone: '9123 4567',
      confirmsAccompaniment: true,
    })

    expect(result).toEqual({ success: true, assignmentAcknowledged: false })
    expect(state.upserted).toMatchObject({
      user_id: 'volunteer-1',
      round_id: 'round-1',
      guardian_name: 'Pat Guardian',
      guardian_email: 'pat@example.com',
      guardian_phone_number: '+6591234567',
      guardian_accompaniment_acknowledged_at: expect.any(String),
      guardian_assignment_acknowledged_at: null,
    })
    expect(revalidatePath).toHaveBeenCalledWith('/admin/rounds/round-1/participants')
  })

  it('tells a newly named guardian they were added, so they can create their account', async () => {
    await saveRoundGuardianDetails('round-1', PAT)

    expect(sendGuardianAddedEmail).toHaveBeenCalledWith('pat@example.com', {
      guardianName: 'Pat Guardian',
      volunteerName: 'Mia Minor',
      roundName: 'Round 2026A',
    })
  })

  it('does not email the guardian again when the volunteer re-saves the same guardian', async () => {
    state.requirement = { guardian_name: 'Pat Guardian', guardian_email: 'pat@example.com', guardian_phone_number: null }
    await saveRoundGuardianDetails('round-1', PAT)
    expect(sendGuardianAddedEmail).not.toHaveBeenCalled()
  })

  it('keeps the admin acknowledgement when the guardian is unchanged', async () => {
    state.requirement = {
      guardian_name: 'Pat Guardian',
      guardian_email: 'pat@example.com',
      guardian_phone_number: null,
      guardian_assignment_acknowledged_at: '2026-04-02T00:00:00Z',
    }

    expect(await saveRoundGuardianDetails('round-1', PAT)).toEqual({ success: true, assignmentAcknowledged: true })
    expect(state.upserted).toMatchObject({ guardian_assignment_acknowledged_at: '2026-04-02T00:00:00Z' })
  })

  it('withdraws the admin acknowledgement when the volunteer names a different guardian', async () => {
    state.requirement = {
      guardian_name: 'Pat Guardian',
      guardian_email: 'pat@example.com',
      guardian_phone_number: null,
      guardian_assignment_acknowledged_at: '2026-04-02T00:00:00Z',
    }

    const result = await saveRoundGuardianDetails('round-1', { ...PAT, guardianEmail: 'sam@example.com' })

    expect(result).toEqual({ success: true, assignmentAcknowledged: false })
    expect(state.upserted).toMatchObject({ guardian_assignment_acknowledged_at: null })
    expect(sendGuardianAddedEmail).toHaveBeenCalledWith('sam@example.com', expect.anything())
  })

  it('still saves when the guardian email cannot be sent, and says so', async () => {
    vi.mocked(sendGuardianAddedEmail).mockResolvedValueOnce(false)
    expect(await saveRoundGuardianDetails('round-1', PAT)).toEqual({
      success: true,
      assignmentAcknowledged: false,
      warning: 'Guardian details saved, but we could not email your guardian. Ask them to create a Primap account.',
    })
  })

  it('refuses the volunteer’s own email as their guardian', async () => {
    expect(await saveRoundGuardianDetails('round-1', { ...PAT, guardianEmail: 'MIA@example.com' }))
      .toEqual({ error: 'Your guardian’s email must be different from your own.' })
    expect(state.upserted).toBeNull()
  })

  it('rejects invalid email and missing accompaniment confirmation', async () => {
    expect(await saveRoundGuardianDetails('round-1', { ...PAT, guardianEmail: 'not-an-email' }))
      .toEqual({ error: 'Enter a valid guardian email address.' })
    expect(await saveRoundGuardianDetails('round-1', { ...PAT, confirmsAccompaniment: false }))
      .toEqual({ error: 'Confirm that this guardian will accompany you on walks in this round.' })
    expect(state.upserted).toBeNull()
  })

  it('does not accept guardian details for an adult volunteer', async () => {
    state.profile.birth_month = '2000-05-01'
    expect(await saveRoundGuardianDetails('round-1', PAT))
      .toEqual({ error: 'Guardian details are not required for this survey round.' })
    expect(state.upserted).toBeNull()
  })
})

describe('acknowledgeGuardianAssignment', () => {
  beforeEach(() => {
    state.user = { id: 'admin-1' }
    state.actor = { role: 'ADMIN' }
    state.requirement = { guardian_name: 'Pat Guardian', guardian_email: 'pat@example.com' }
  })

  it('allows only admins', async () => {
    state.actor = { role: 'VOLUNTEER' }
    expect(await acknowledgeGuardianAssignment('round-1', 'volunteer-1', true))
      .toEqual({ error: 'Not authorized' })
    expect(state.updated).toBeNull()
  })

  it('cannot acknowledge a guardian who has no Primap account yet', async () => {
    expect(await acknowledgeGuardianAssignment('round-1', 'volunteer-1', true)).toEqual({
      error: 'The guardian has not created a Primap account with this email yet.',
    })
    expect(state.updated).toBeNull()
  })

  it('acknowledges once the guardian account exists', async () => {
    state.guardianAccount = { id: 'guardian-1' }

    expect(await acknowledgeGuardianAssignment('round-1', 'volunteer-1', true)).toEqual({ success: true })
    expect(state.updated).toEqual({ guardian_assignment_acknowledged_at: expect.any(String) })
    expect(revalidatePath).toHaveBeenCalledWith('/admin/rounds/round-1/participants')
  })

  it('lets an admin withdraw an acknowledgement', async () => {
    expect(await acknowledgeGuardianAssignment('round-1', 'volunteer-1', false)).toEqual({ success: true })
    expect(state.updated).toEqual({ guardian_assignment_acknowledged_at: null })
  })

  it('requires saved guardian details', async () => {
    state.requirement = null
    expect(await acknowledgeGuardianAssignment('round-1', 'volunteer-1', true)).toEqual({
      error: 'The volunteer has not saved guardian details for this round.',
    })
  })

  it('only applies to minor volunteers in the round', async () => {
    state.targetProfile = { role: 'VOLUNTEER', birth_month: '2000-05-01' }
    expect(await acknowledgeGuardianAssignment('round-1', 'volunteer-1', true)).toEqual({
      error: 'Guardian acknowledgement only applies to minor volunteers in this round.',
    })
  })
})
