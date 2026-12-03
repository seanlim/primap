import { revalidatePath } from 'next/cache'

const { mockSupabase, mockAdminSupabase, methods } = vi.hoisted(() => {
  const methods = {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    upsert: vi.fn(),
    eq: vi.fn(),
    neq: vi.fn(),
    in: vi.fn(),
    limit: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
    rpc: vi.fn(),
  }
  for (const key of Object.keys(methods) as (keyof typeof methods)[]) {
    if (key !== 'single' && key !== 'maybeSingle' && key !== 'rpc') methods[key].mockReturnThis()
  }
  const mockSupabase = {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
    },
    storage: {
      from: vi.fn(),
    },
    from: vi.fn().mockReturnValue(methods),
    rpc: vi.fn(),
  }
  const mockAdminSupabase = { from: vi.fn().mockReturnValue(methods) }
  return { mockSupabase, mockAdminSupabase, methods }
})

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => mockSupabase),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => mockAdminSupabase),
}))

vi.mock('@/lib/email', () => ({
  sendWalkCancellationEmail: vi.fn(),
  sendWalkParticipantUpdateEmail: vi.fn(),
  sendGuardianWalkJoinedEmail: vi.fn(async () => true),
  sendMinorRemovedFromWalkEmail: vi.fn(async () => true),
}))

import { joinWalk, cancelWalk } from '@/lib/actions/walk-actions'
import {
  sendGuardianWalkJoinedEmail,
  sendMinorRemovedFromWalkEmail,
  sendWalkCancellationEmail,
  sendWalkParticipantUpdateEmail,
} from '@/lib/email'

const SIGNED_REQUIREMENT = { indemnity_acknowledged_at: '2026-01-01T00:00:00Z' }

function resetChain() {
  methods.select.mockReturnThis()
  methods.insert.mockReturnThis()
  methods.update.mockReturnThis()
  methods.delete.mockReturnThis()
  methods.upsert.mockReturnThis()
  methods.eq.mockReturnThis()
  methods.neq.mockReturnThis()
  methods.in.mockReturnThis()
  methods.limit.mockReturnThis()
  methods.maybeSingle.mockResolvedValue({ data: SIGNED_REQUIREMENT, error: null })
  methods.single.mockResolvedValue({ data: null, error: null })
  mockSupabase.rpc.mockResolvedValue({ data: null, error: null })
  mockSupabase.from.mockReturnValue(methods)
  mockAdminSupabase.from.mockReturnValue(methods)
  mockSupabase.storage.from.mockReturnValue({
    remove: vi.fn().mockResolvedValue({ error: null }),
  })
}

function setupUser(userId = 'user-1') {
  mockSupabase.auth.getUser.mockResolvedValue({
    data: { user: { id: userId } },
  })
}

function mockProfilePhone(
  phone: string | null = '+6591234567',
  overrides: { birth_month?: string | null; role?: string; full_name?: string | null } = {}
) {
  methods.single.mockResolvedValueOnce({
    data: { phone_number: phone, birth_month: '2000-01-01', role: 'VOLUNTEER', ...overrides },
    error: null,
  })
}

function mockJoinableSlot(overrides?: Partial<{
  location_name: string
  reminder_sent_at: string | null
  walk_date: string
  start_time: string
  max_volunteers: number
  round_id: string
  survey_rounds: { id: string; status: string; start_date: string }
  slot_memberships: Array<{ user_id: string; status: string }>
}>) {
  methods.single.mockResolvedValueOnce({
    data: {
      location_name: 'Bukit Timah',
      reminder_sent_at: null,
      walk_date: '2099-04-15',
      start_time: '08:00',
      max_volunteers: 3,
      round_id: 'round-1',
      survey_rounds: {
        id: 'round-1',
        status: 'OPEN',
        start_date: '2026-04-01',
      },
      slot_memberships: [],
      ...overrides,
    },
    error: null,
  })
}

function setupCancelMocks(overrides?: {
  rpcResult?: {
    success?: boolean
    error?: string
    deleted_draft_count?: number
    file_paths?: string[]
    removed_minor_ids?: string[]
  } | null
  rpcError?: { message: string } | null
  storageError?: { message: string } | null
  slot?: { walk_date: string; start_time: string; location_name: string; reminder_sent_at: string | null } | null
  profile?: { full_name: string | null; email: string | null } | null
  otherMembers?: Array<{ user_id: string; profiles: { full_name?: string | null; email: string | null } }>
}) {
  const rpcResult = overrides && 'rpcResult' in overrides
    ? overrides.rpcResult
    : { success: true, deleted_draft_count: 0, file_paths: [] }
  const rpcError = overrides?.rpcError ?? null
  const storageError = overrides?.storageError ?? null
  const slot = overrides && 'slot' in overrides
    ? overrides.slot
    : { walk_date: '2026-04-15', start_time: '08:00', location_name: 'Central Park', reminder_sent_at: null }
  const profile = overrides && 'profile' in overrides
    ? overrides.profile
    : { full_name: 'Test User', email: 'user@test.com' }
  const otherMembers = overrides && 'otherMembers' in overrides
    ? overrides.otherMembers
    : [{ user_id: 'other-1', profiles: { full_name: 'Other User', email: 'other@test.com' } }]

  mockSupabase.rpc.mockResolvedValue({
    data: rpcResult,
    error: rpcError,
  })
  mockSupabase.storage.from.mockReturnValue({
    remove: vi.fn().mockResolvedValue({ error: storageError }),
  })

  mockSupabase.from.mockImplementation((table: string) => {
    if (table === 'slot_memberships') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({
              data: otherMembers,
              error: null,
            }),
          }),
        }),
      }
    }

    if (table === 'walk_slots') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: slot,
              error: null,
            }),
          }),
        }),
      }
    }

    if (table === 'profiles') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: profile,
              error: null,
            }),
          }),
        }),
      }
    }

    return methods
  })
}

describe('walk-actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-10T00:00:00.000Z'))
    resetChain()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('joinWalk', () => {
    it('returns error when not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({ error: 'Not authenticated' })
    })

    it('requires a phone number before calling the join RPC', async () => {
      setupUser()
      mockProfilePhone(null)

      const result = await joinWalk('slot-1')

      expect(result).toEqual({
        error: 'Add a phone number to your profile before joining a walk.',
        code: 'PHONE_REQUIRED',
      })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('treats a blank stored phone number as missing', async () => {
      setupUser()
      mockProfilePhone('   ')

      const result = await joinWalk('slot-1')

      expect(result).toEqual({
        error: 'Add a phone number to your profile before joining a walk.',
        code: 'PHONE_REQUIRED',
      })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('requires birth month for a volunteer before calling the join RPC', async () => {
      setupUser()
      mockProfilePhone('+6591234567', { birth_month: null })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({
        error: 'Add your birth month and year to your profile before joining a walk.',
        code: 'BIRTH_MONTH_REQUIRED',
      })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('requires the round indemnity form before calling the join RPC', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot()
      methods.maybeSingle.mockResolvedValueOnce({ data: null, error: null })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({
        error: 'Sign the volunteer acknowledgement and indemnity form for this survey round before joining a walk.',
        code: 'INDEMNITY_REQUIRED',
      })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('does not ask admins for the volunteer indemnity form', async () => {
      setupUser()
      mockProfilePhone('+6591234567', { role: 'ADMIN', birth_month: null })
      mockJoinableSlot()
      methods.maybeSingle.mockResolvedValue({ data: null, error: null })
      mockSupabase.rpc.mockResolvedValue({ data: { success: true }, error: null })

      expect(await joinWalk('slot-1')).toEqual({ success: true })
    })

    it('requires guardian details for minor volunteers', async () => {
      setupUser()
      mockProfilePhone('+6591234567', { birth_month: '2010-05-01' })
      mockJoinableSlot()

      const result = await joinWalk('slot-1')

      expect(result).toEqual({
        error: 'Add your guardian details for this survey round before joining a walk.',
        code: 'GUARDIAN_DETAILS_REQUIRED',
      })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('requires an admin to acknowledge the guardian before a minor joins', async () => {
      setupUser()
      mockProfilePhone('+6591234567', { birth_month: '2010-05-01' })
      mockJoinableSlot()
      methods.maybeSingle.mockResolvedValueOnce({
        data: {
          ...SIGNED_REQUIREMENT,
          guardian_name: 'Guardian One',
          guardian_email: 'guardian@example.com',
          guardian_accompaniment_acknowledged_at: '2026-01-01T00:00:00Z',
          guardian_assignment_acknowledged_at: null,
        },
        error: null,
      })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({
        error: 'An admin must acknowledge your guardian for this survey round before you can join a walk.',
        code: 'GUARDIAN_ASSIGNMENT_PENDING',
      })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('emails the guardian when a minor joins, since the guardian is signed up with them', async () => {
      setupUser()
      mockProfilePhone('+6591234567', { birth_month: '2010-05-01', full_name: 'Mia Minor' })
      mockJoinableSlot()
      methods.maybeSingle.mockResolvedValueOnce({
        data: {
          ...SIGNED_REQUIREMENT,
          guardian_name: 'Pat',
          guardian_email: 'pat@example.com',
          guardian_accompaniment_acknowledged_at: '2026-01-01T00:00:00Z',
          guardian_assignment_acknowledged_at: '2026-01-02T00:00:00Z',
        },
        error: null,
      })
      mockSupabase.rpc.mockResolvedValue({
        data: { success: true, guardian_user_id: 'guardian-1', guardian_joined: true },
        error: null,
      })
      methods.single.mockResolvedValueOnce({ data: { full_name: 'Pat G', email: 'pat@example.com' }, error: null })

      expect(await joinWalk('slot-1')).toEqual({ success: true })
      expect(sendGuardianWalkJoinedEmail).toHaveBeenCalledWith('pat@example.com', {
        guardianName: 'Pat G',
        volunteerName: 'Mia Minor',
        slotInfo: { date: '2099-04-15', time: '08:00', location: 'Bukit Timah' },
        guardianJoined: true,
      })
    })

    it('does not email a guardian when an adult joins', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot()
      mockSupabase.rpc.mockResolvedValue({ data: { success: true, guardian_user_id: null }, error: null })

      expect(await joinWalk('slot-1')).toEqual({ success: true })
      expect(sendGuardianWalkJoinedEmail).not.toHaveBeenCalled()
    })

    // TC-UNIT-WALK-01 (UC-03): Successful sign up for a walk slot
    it('calls RPC and returns success', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot()
      mockSupabase.rpc.mockResolvedValue({
        data: { success: true, membership_id: 'mem-1', observation_id: 'obs-1' },
        error: null,
      })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({ success: true })
      expect(mockSupabase.rpc).toHaveBeenCalledWith('join_slot_with_observation', {
        p_slot_id: 'slot-1',
        p_user_id: 'user-1',
      })
      expect(revalidatePath).toHaveBeenCalledWith('/walk')
      expect(revalidatePath).toHaveBeenCalledWith('/walk/slot-1')
      expect(revalidatePath).toHaveBeenCalledWith('/home')
      expect(revalidatePath).toHaveBeenCalledWith('/report')
      expect(revalidatePath).toHaveBeenCalledWith('/report/slot-1')
      expect(revalidatePath).toHaveBeenCalledWith('/profile')
    })

    // TC-UNIT-WALK-02 (UC-03 A1): Slot full prevents sign up
    it('returns "Slot is full" before calling RPC', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot({
        max_volunteers: 1,
        slot_memberships: [{ user_id: 'other-user', status: 'ACTIVE' }],
      })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({ error: 'This walk has reached its volunteer limit.' })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    // TC-UNIT-WALK-03 (UC-03 A2): Duplicate sign up is blocked
    it('returns "already joined" before calling RPC', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot({
        slot_memberships: [{ user_id: 'user-1', status: 'ACTIVE' }],
      })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({ error: 'You have already joined this walk.' })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('returns generic DB error from RPC', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot()
      mockSupabase.rpc.mockResolvedValue({
        data: null,
        error: { message: 'Unexpected error' },
      })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({ error: 'Unexpected error' })
    })

    it('handles re-join after cancel (RPC reactivates membership)', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot({
        slot_memberships: [{ user_id: 'user-1', status: 'CANCELLED' }],
      })
      mockSupabase.rpc.mockResolvedValue({
        data: { success: true, membership_id: 'mem-1', observation_id: 'obs-1' },
        error: null,
      })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({ success: true })
      expect(mockSupabase.rpc).toHaveBeenCalledWith('join_slot_with_observation', {
        p_slot_id: 'slot-1',
        p_user_id: 'user-1',
      })
    })

    it('sends a participant update email when joining a reminded walk', async () => {
      setupUser()
      mockProfilePhone()
      mockJoinableSlot({
        reminder_sent_at: '2026-04-09T05:00:00.000Z',
      })
      mockSupabase.rpc.mockResolvedValue({
        data: { success: true, membership_id: 'mem-1', observation_id: 'obs-1' },
        error: null,
      })
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'slot_memberships') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({
                  data: [
                    { user_id: 'user-1', profiles: { full_name: 'June', email: 'june@test.com' } },
                    { user_id: 'other-1', profiles: { full_name: 'Alex', email: 'alex@test.com' } },
                  ],
                  error: null,
                }),
              }),
            }),
          }
        }

        return methods
      })

      const result = await joinWalk('slot-1')

      expect(result).toEqual({ success: true })
      expect(sendWalkParticipantUpdateEmail).toHaveBeenCalledWith(
        ['june@test.com', 'alex@test.com'],
        { date: '2099-04-15', time: '08:00', location: 'Bukit Timah' },
        [
          { fullName: 'June', email: 'june@test.com' },
          { fullName: 'Alex', email: 'alex@test.com' },
        ],
        'join',
        'A volunteer'
      )
    })
  })

  describe('cancelWalk', () => {
    it('returns error when not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ error: 'Not authenticated' })
    })

    // TC-UNIT-WALK-04 (UC-04): Cancel participation successfully and notify peers
    it('cancels slot and sends email notification', async () => {
      setupUser()
      setupCancelMocks()

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ success: true })
      expect(mockSupabase.rpc).toHaveBeenCalledWith('cancel_slot_with_draft_cleanup', {
        p_slot_id: 'slot-1',
        p_cancellation_reason: undefined,
      })
      expect(sendWalkCancellationEmail).toHaveBeenCalledWith(
        ['other@test.com'],
        { date: '2026-04-15', time: '08:00', location: 'Central Park' },
        'Test User'
      )
      expect(revalidatePath).toHaveBeenCalledWith('/walk')
      expect(revalidatePath).toHaveBeenCalledWith('/report')
      expect(revalidatePath).toHaveBeenCalledWith('/report/slot-1')
      expect(revalidatePath).toHaveBeenCalledWith('/profile')
    })

    it('emails each minor who was removed because their guardian cancelled', async () => {
      setupUser('guardian-1')
      setupCancelMocks({
        rpcResult: { success: true, deleted_draft_count: 0, file_paths: [], removed_minor_ids: ['minor-1'] },
        profile: { full_name: 'Pat G', email: 'pat@example.com' },
        otherMembers: [],
      })
      mockAdminSupabase.from.mockImplementation(() => ({
        select: () => ({
          in: vi.fn().mockResolvedValue({ data: [{ full_name: 'Mia Minor', email: 'mia@example.com' }], error: null }),
        }),
      }))

      expect(await cancelWalk('slot-1')).toEqual({ success: true })
      expect(sendMinorRemovedFromWalkEmail).toHaveBeenCalledWith('mia@example.com', {
        volunteerName: 'Mia Minor',
        guardianName: 'Pat G',
        slotInfo: { date: '2026-04-15', time: '08:00', location: 'Central Park' },
      })
    })

    it('does not email anyone extra when no minor was removed', async () => {
      setupUser()
      setupCancelMocks()

      await cancelWalk('slot-1')

      expect(sendMinorRemovedFromWalkEmail).not.toHaveBeenCalled()
    })

    it('returns error when DB update fails', async () => {
      setupUser()
      setupCancelMocks({
        rpcError: { message: 'Update failed' },
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ error: 'Update failed' })
    })

    it('requires a reason for late cancellation before calling RPC', async () => {
      setupUser()
      setupCancelMocks({
        slot: {
          walk_date: '2026-04-15',
          start_time: '08:00',
          location_name: 'Central Park',
          reminder_sent_at: '2026-04-09T05:00:00.000Z',
        },
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ error: 'Please provide a reason for this late cancellation.' })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('passes a trimmed reason for late cancellation', async () => {
      setupUser()
      setupCancelMocks({
        slot: {
          walk_date: '2026-04-15',
          start_time: '08:00',
          location_name: 'Central Park',
          reminder_sent_at: '2026-04-09T05:00:00.000Z',
        },
      })

      const result = await cancelWalk('slot-1', '  medical appointment  ')

      expect(result).toEqual({ success: true })
      expect(mockSupabase.rpc).toHaveBeenCalledWith('cancel_slot_with_draft_cleanup', {
        p_slot_id: 'slot-1',
        p_cancellation_reason: 'medical appointment',
      })
    })

    it('rejects overlong cancellation reasons', async () => {
      setupUser()
      setupCancelMocks({
        slot: {
          walk_date: '2026-04-15',
          start_time: '08:00',
          location_name: 'Central Park',
          reminder_sent_at: '2026-04-09T05:00:00.000Z',
        },
      })

      const result = await cancelWalk('slot-1', 'a'.repeat(1001))

      expect(result).toEqual({ error: 'Cancellation reason must be 1000 characters or fewer.' })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
    })

    it('returns error when no active membership is cancelled', async () => {
      setupUser()
      setupCancelMocks({
        rpcResult: { error: 'You are not actively joined to this walk.' },
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ error: 'You are not actively joined to this walk.' })
    })

    it('returns error when a submitted report already exists', async () => {
      setupUser()
      setupCancelMocks({
        rpcResult: { error: "You can't cancel this walk after submitting your report." },
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ error: "You can't cancel this walk after submitting your report." })
    })

    it('returns error when RPC returns an unexpected empty payload', async () => {
      setupUser()
      setupCancelMocks({
        rpcResult: null,
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ error: 'Unexpected cancellation response.' })
    })

    it('returns error when the walk slot is not found before cancellation', async () => {
      setupUser()
      setupCancelMocks({
        slot: null,
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ error: 'Walk slot not found.' })
      expect(mockSupabase.rpc).not.toHaveBeenCalled()
      expect(sendWalkCancellationEmail).not.toHaveBeenCalled()
    })

    it('still succeeds when no other members', async () => {
      setupUser()
      setupCancelMocks({
        otherMembers: [],
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ success: true })
      expect(sendWalkCancellationEmail).not.toHaveBeenCalled()
    })

    it('still succeeds when recipients are empty after filter', async () => {
      setupUser()
      setupCancelMocks({
        otherMembers: [{ user_id: 'other-1', profiles: { email: null } }],
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({ success: true })
      expect(sendWalkCancellationEmail).not.toHaveBeenCalled()
    })

    // TC-UNIT-WALK-05 (UC-04 robustness): Cancellation still succeeds when email fails
    it('returns success with warning when email notification throws', async () => {
      setupUser()
      setupCancelMocks()
      vi.mocked(sendWalkCancellationEmail).mockRejectedValueOnce(
        new Error('Email service down')
      )

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({
        success: true,
        warning: 'Cancelled successfully, but failed to notify other members.',
      })
    })

    it('returns success with warning when draft cleanup fails', async () => {
      setupUser()
      setupCancelMocks({
        rpcResult: { success: true, deleted_draft_count: 1, file_paths: ['drafts/user-1/photo.jpg'] },
      })
      mockSupabase.storage.from.mockReturnValueOnce({
        remove: vi.fn().mockResolvedValue({ error: { message: 'Delete failed' } }),
      })

      const result = await cancelWalk('slot-1')

      expect(result).toEqual({
        success: true,
        warning: 'Cancelled successfully, but failed to remove your draft report media.',
      })
      expect(sendWalkCancellationEmail).toHaveBeenCalled()
    })

    it('sends participant update emails instead of cancellation emails for late cancellations', async () => {
      setupUser()
      setupCancelMocks({
        slot: {
          walk_date: '2026-04-15',
          start_time: '08:00',
          location_name: 'Central Park',
          reminder_sent_at: '2026-04-09T05:00:00.000Z',
        },
      })

      await cancelWalk('slot-1', 'Medical emergency')

      expect(sendWalkParticipantUpdateEmail).toHaveBeenCalledWith(
        ['other@test.com'],
        { date: '2026-04-15', time: '08:00', location: 'Central Park' },
        [{ fullName: 'Other User', email: 'other@test.com' }],
        'late-cancellation',
        'Test User'
      )
      expect(sendWalkCancellationEmail).not.toHaveBeenCalled()
    })

    it('uses full_name for cancellingName', async () => {
      setupUser()
      setupCancelMocks({
        profile: { full_name: 'Jane Doe', email: 'jane@test.com' },
      })

      await cancelWalk('slot-1')

      expect(sendWalkCancellationEmail).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'Jane Doe'
      )
    })

    it('falls back to email for cancellingName', async () => {
      setupUser()
      setupCancelMocks({
        profile: { full_name: null, email: 'jane@test.com' },
      })

      await cancelWalk('slot-1')

      expect(sendWalkCancellationEmail).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'jane@test.com'
      )
    })

    it('falls back to "A volunteer" for cancellingName', async () => {
      setupUser()
      setupCancelMocks({
        profile: { full_name: null, email: null },
      })

      await cancelWalk('slot-1')

      expect(sendWalkCancellationEmail).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'A volunteer'
      )
    })
  })
})
