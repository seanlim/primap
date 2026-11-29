import { revalidatePath } from 'next/cache'

const { mockSupabase, methods, mockStorage, adminFrom, adminBucket } = vi.hoisted(() => {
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
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  }
  for (const key of Object.keys(methods) as (keyof typeof methods)[]) {
    if (key !== 'single' && key !== 'maybeSingle') methods[key].mockReturnThis()
  }
  const mockStorage = {
    upload: vi.fn().mockResolvedValue({ error: null }),
    remove: vi.fn().mockResolvedValue({ error: null }),
    getPublicUrl: vi.fn().mockReturnValue({
      data: { publicUrl: 'https://example.com/public/file.jpg' },
    }),
  }
  const adminStorage = { remove: vi.fn().mockResolvedValue({ error: null }) }
  const adminMethods = {
    select: vi.fn(), delete: vi.fn(), eq: vi.fn(), in: vi.fn(),
  }
  const adminFrom = vi.fn(() => adminMethods)
  const adminBucket = vi.fn(() => adminStorage)
  const mockSupabase = {
    rpc: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
    },
    from: vi.fn().mockReturnValue(methods),
    storage: {
      from: vi.fn().mockReturnValue(mockStorage),
    },
  }
  return { mockSupabase, methods, mockStorage, adminFrom, adminMethods, adminBucket, adminStorage }
})

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => mockSupabase),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({ from: adminFrom, storage: { from: adminBucket } })),
}))

vi.mock('@/lib/email', () => ({ sendReportSubmittedEmail: vi.fn() }))

import { submitObservation } from '@/lib/actions/observation-actions'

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
  methods.single.mockResolvedValue({ data: null, error: null })
  methods.maybeSingle.mockResolvedValue({ data: null, error: null })
}

function setupUser(userId = 'user-1') {
  mockSupabase.auth.getUser.mockResolvedValue({
    data: { user: { id: userId } },
  })
}

describe('submitObservation provenance', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockSupabase.from.mockReturnValue(methods)
    mockSupabase.storage.from.mockReturnValue(mockStorage)
    resetChain()
    setupUser()
  })

  it('records submitted_by from the authenticated user', async () => {
    methods.single.mockResolvedValueOnce({
      data: {
        id: 'obs-1',
        updated_at: '2026-11-28T07:00:00Z',
        walk_completion: 'COMPLETED',
        outcome: 'NOT_SIGHTED',
        lat: 1.35,
        lng: 103.82,
        sightings: [],
      },
      error: null,
    })
    methods.maybeSingle.mockResolvedValueOnce({ data: { id: 'obs-1' }, error: null })

    const result = await submitObservation('obs-1', 'slot-1')

    expect(result).toEqual(expect.objectContaining({ success: true }))
    expect(methods.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'SUBMITTED', submitted_by: 'user-1' })
    )
    expect(revalidatePath).toHaveBeenCalledWith('/report')
  })
})
