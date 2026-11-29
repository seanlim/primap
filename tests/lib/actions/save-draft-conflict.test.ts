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

import { saveDraft } from '@/lib/actions/observation-actions'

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

const baseDraftInput = {
  walkId: 'slot-1',
  observationId: 'obs-1',
  walkCompletion: 'COMPLETED' as const,
  outcome: 'NOT_SIGHTED' as const,
  notes: 'All clear',
  lat: 1.35,
  lng: 103.82,
}

describe('saveDraft optimistic concurrency', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockSupabase.from.mockReturnValue(methods)
    mockSupabase.storage.from.mockReturnValue(mockStorage)
    resetChain()
    setupUser()
  })

  it('rejects a stale update as CONFLICT without touching sightings', async () => {
    // maybeSingle default returns no row, i.e. the server draft moved on
    const result = await saveDraft({
      ...baseDraftInput,
      expectedUpdatedAt: '2026-11-01T08:00:00Z',
    })

    expect(result).toEqual({ error: 'CONFLICT' })
    expect(methods.eq).toHaveBeenCalledWith('updated_at', '2026-11-01T08:00:00Z')
    expect(methods.delete).not.toHaveBeenCalled()
    expect(methods.insert).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('saves when the server version matches and returns the real updated_at', async () => {
    methods.maybeSingle.mockResolvedValueOnce({
      data: { id: 'obs-1', updated_at: '2026-11-29T09:00:00Z' },
      error: null,
    })

    const result = await saveDraft({
      ...baseDraftInput,
      expectedUpdatedAt: '2026-11-01T08:00:00Z',
    })

    expect(result).toEqual(expect.objectContaining({
      success: true,
      observationId: 'obs-1',
      serverUpdatedAt: '2026-11-29T09:00:00Z',
    }))
    expect(methods.eq).toHaveBeenCalledWith('updated_at', '2026-11-01T08:00:00Z')
  })

  it('returns the database updated_at when creating a draft', async () => {
    methods.single.mockResolvedValueOnce({
      data: { id: 'obs-1', updated_at: '2026-11-29T09:00:00Z' },
      error: null,
    })

    const result = await saveDraft({
      ...baseDraftInput,
      observationId: undefined,
    })

    expect(result).toEqual(expect.objectContaining({
      success: true,
      observationId: 'obs-1',
      serverUpdatedAt: '2026-11-29T09:00:00Z',
    }))
  })

  it('keeps the legacy behaviour when expectedUpdatedAt is not provided', async () => {
    methods.maybeSingle.mockResolvedValueOnce({ data: { id: 'obs-1' }, error: null })

    const result = await saveDraft({ ...baseDraftInput })

    expect(result).toEqual(expect.objectContaining({ success: true, observationId: 'obs-1' }))
    expect(methods.eq).not.toHaveBeenCalledWith('updated_at', expect.anything())
  })
})
