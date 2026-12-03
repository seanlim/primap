import { stubClaimsFromUser } from '@/tests/mocks/session'
import { render, screen } from '@testing-library/react'

const { mockSupabase, mockRedirect, mockAdminFrom } = vi.hoisted(() => {
  const mockSupabase = {
    auth: {
      getUser: vi.fn(),
      getClaims: vi.fn(),
    },
    from: vi.fn(),
  }
  const mockRedirect = vi.fn()
  const mockAdminFrom = vi.fn()
  return { mockSupabase, mockRedirect, mockAdminFrom }
})

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => mockSupabase),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: mockAdminFrom }),
}))

vi.mock('next/navigation', async () => {
  const actual = await vi.importActual<typeof import('next/navigation')>('next/navigation')
  return {
    ...actual,
    redirect: (...args: unknown[]) => mockRedirect(...args),
    useRouter: () => ({ refresh: vi.fn() }),
  }
})

vi.mock('@/app/(app)/walk/walk-filters-client', () => ({
  WalkFilters: () => <div data-testid="walk-filters" />,
}))

import WalkPage from '@/app/(app)/walk/page'

function createQuery(result: { data?: unknown; count?: number | null; error?: { message: string } | null }) {
  const query = {
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    ilike: vi.fn(() => query),
    order: vi.fn(() => query),
    select: vi.fn(() => query),
    not: vi.fn(() => query),
    single: vi.fn(async () => ({ data: result.data ?? null, error: result.error ?? null })),
    then: vi.fn((resolve: (value: unknown) => unknown) =>
      Promise.resolve(resolve({
        data: result.data ?? null,
        count: result.count ?? null,
        error: result.error ?? null,
      }))
    ),
  }

  return query
}

describe('WalkPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stubClaimsFromUser(mockSupabase.auth)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-11T12:00:00+08:00'))
    mockAdminFrom.mockImplementation(() => ({ select: () => createQuery({ data: [] }) }))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([{}, { date: '2026-04-12' }, { date: '2026-04-12', page: '99' }])('keeps joined-only walks visible with filters %j', async searchParams => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    const results: Record<string, unknown> = {
      survey_rounds: [{ id: 'round-1', name: 'Round Alpha', status: 'OPEN', start_date: '2026-04-01', end_date: '2026-04-30' }],
      walk_slots: [{ id: 'joined-only', round_id: 'round-1', location_name: 'Joined Forest Walk', walk_date: '2026-04-12', start_time: '08:00:00', end_time: '10:00:00', max_volunteers: 3, slot_memberships: [{ user_id: 'user-1', status: 'ACTIVE' }] }],
      slot_memberships: [{ slot_id: 'joined-only' }],
      profiles: { role: 'ADMIN' },
    }
    mockSupabase.from.mockImplementation((table: string) => ({ select: () => createQuery({ data: results[table] }) }))
    render(await WalkPage({ searchParams: Promise.resolve(searchParams) }))
    expect(screen.getByText('Joined Forest Walk')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Joined Forest Walk/ })).toHaveAttribute('href', '/walk/joined-only')
    expect(screen.queryByText('No walks match your filters')).not.toBeInTheDocument()
    expect(screen.getByText('My Walks')).toBeInTheDocument()
  })

  it('groups available and joined walks by round', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
    })

    const tableResults: Record<string, Array<{ data?: unknown; count?: number | null }>> = {
      survey_rounds: [
        {
          data: [
            { id: 'round-1', name: 'Round Alpha', status: 'OPEN', start_date: '2026-04-01', end_date: '2026-04-30' },
            { id: 'round-2', name: 'Round Beta', status: 'OPEN', start_date: '2026-05-01', end_date: '2026-05-31' },
          ],
        },
      ],
      walk_slots: [
        {
          data: [
            {
              id: 'slot-1',
              round_id: 'round-1',
              location_name: 'Hill Park',
              walk_date: '2026-04-12',
              start_time: '08:00:00',
              end_time: '10:00:00',
              max_volunteers: 3,
              slot_memberships: [{ user_id: 'user-1', status: 'ACTIVE' }],
            },
            {
              id: 'slot-past',
              round_id: 'round-1',
              location_name: 'Old Trail',
              walk_date: '2026-04-08',
              start_time: '08:00:00',
              end_time: '10:00:00',
              max_volunteers: 3,
              slot_memberships: [],
            },
            {
              id: 'slot-2',
              round_id: 'round-1',
              location_name: 'River Bend',
              walk_date: '2026-04-13',
              start_time: '08:00:00',
              end_time: '10:00:00',
              max_volunteers: 3,
              slot_memberships: [],
            },
            {
              id: 'slot-3',
              round_id: 'round-2',
              location_name: 'Coast Trail',
              walk_date: '2026-05-03',
              start_time: '08:00:00',
              end_time: '10:00:00',
              max_volunteers: 4,
              slot_memberships: [],
            },
          ],
          count: 4,
        },
      ],
      slot_memberships: [
        {
          data: [{ slot_id: 'slot-1' }],
        },
      ],
      profiles: [{ data: { role: 'ADMIN' } }],
    }

    const callCounts = new Map<string, number>()
    mockSupabase.from.mockImplementation((table: string) => ({
      select: () => {
        const index = callCounts.get(table) ?? 0
        callCounts.set(table, index + 1)
        const result = tableResults[table]?.[index]
        if (!result) throw new Error(`Unexpected query for table ${table} at call ${index + 1}`)
        return createQuery(result)
      },
    }))

    render(await WalkPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByText('My Walks')).toBeInTheDocument()
    expect(screen.getByText('Round Alpha')).toBeInTheDocument()
    expect(screen.getByText('Round Beta')).toBeInTheDocument()
    expect(screen.getByText('Current Round')).toBeInTheDocument()
    expect(screen.getAllByText('Joined').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Available').length).toBeGreaterThan(0)
    expect(screen.getByText('Coast Trail')).toBeInTheDocument()
  })

  it('shows round available counts for the current page slice', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
    })

    const roundOneSlots = Array.from({ length: 12 }, (_, index) => ({
      id: `slot-${index + 1}`,
      round_id: 'round-1',
      location_name: `Round One Walk ${index + 1}`,
      walk_date: `2026-04-${String(12 + index).padStart(2, '0')}`,
      start_time: '08:00:00',
      end_time: '10:00:00',
      max_volunteers: 3,
      slot_memberships: [],
    }))

    const tableResults: Record<string, Array<{ data?: unknown; count?: number | null }>> = {
      survey_rounds: [
        {
          data: [
            { id: 'round-1', name: 'Round Alpha', status: 'OPEN', start_date: '2026-04-01', end_date: '2026-04-30' },
          ],
        },
      ],
      walk_slots: [
        {
          data: roundOneSlots,
          count: 12,
        },
      ],
      slot_memberships: [
        {
          data: [],
        },
      ],
      profiles: [{ data: { role: 'ADMIN' } }],
    }

    const callCounts = new Map<string, number>()
    mockSupabase.from.mockImplementation((table: string) => ({
      select: () => {
        const index = callCounts.get(table) ?? 0
        callCounts.set(table, index + 1)
        const result = tableResults[table]?.[index]
        if (!result) throw new Error(`Unexpected query for table ${table} at call ${index + 1}`)
        return createQuery(result)
      },
    }))

    render(await WalkPage({ searchParams: Promise.resolve({ page: '2' }) }))

    expect(screen.getByText('Round Alpha')).toBeInTheDocument()
    expect(screen.getByText('Round One Walk 11')).toBeInTheDocument()
    expect(screen.getByText('Round One Walk 12')).toBeInTheDocument()
    expect(screen.queryByText('Round One Walk 1')).not.toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
  })

  describe('round indemnity prompt', () => {
    const CURRENT_ROUND = { id: 'round-1', name: 'Round Alpha', status: 'OPEN', start_date: '2026-04-01', end_date: '2026-04-30' }
    const ENDED_OPEN_ROUND = { id: 'round-0', name: 'Round Zero', status: 'OPEN', start_date: '2026-01-01', end_date: '2026-03-31' }
    const UPCOMING_ROUND = { id: 'round-2', name: 'Round Beta', status: 'OPEN', start_date: '2026-05-01', end_date: '2026-05-31' }

    function mockOpenRound(role: string, signedRoundIds: string[], rounds = [CURRENT_ROUND]) {
      mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
      const results: Record<string, unknown> = {
        survey_rounds: rounds,
        walk_slots: [],
        slot_memberships: [],
        profiles: { role },
      }
      mockSupabase.from.mockImplementation((table: string) => ({ select: () => createQuery({ data: results[table] }) }))
      mockAdminFrom.mockImplementation(() => ({
        select: () => createQuery({ data: signedRoundIds.map(round_id => ({ round_id })) }),
      }))
    }

    it('asks a volunteer to sign the form for an open round they have not signed', async () => {
      mockOpenRound('VOLUNTEER', [])
      render(await WalkPage({ searchParams: Promise.resolve({}) }))
      expect(screen.getByRole('dialog', { name: 'Volunteer Acknowledgement and Indemnity Form' })).toHaveTextContent('Round Alpha')
    })

    // Admins may leave an ended round open or open the next one early; the prompt is for the round under way.
    it('asks only for the current round when other rounds are also open', async () => {
      mockOpenRound('VOLUNTEER', [], [UPCOMING_ROUND, CURRENT_ROUND, ENDED_OPEN_ROUND])
      render(await WalkPage({ searchParams: Promise.resolve({}) }))
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
      expect(screen.getByRole('dialog')).toHaveTextContent('Round Alpha')
    })

    it('does not ask when no open round is under way today', async () => {
      mockOpenRound('VOLUNTEER', [], [UPCOMING_ROUND, ENDED_OPEN_ROUND])
      render(await WalkPage({ searchParams: Promise.resolve({}) }))
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('does not ask again once the volunteer has signed for the round', async () => {
      mockOpenRound('VOLUNTEER', ['round-1'])
      render(await WalkPage({ searchParams: Promise.resolve({}) }))
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('does not ask admins', async () => {
      mockOpenRound('ADMIN', [])
      render(await WalkPage({ searchParams: Promise.resolve({}) }))
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })
})
