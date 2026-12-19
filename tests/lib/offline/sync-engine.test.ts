import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getOutboxItems, removeFromOutbox, incrementRetry, getQueuedMediaById, removeMediaFromQueue, markMediaUploadFailed } from '@/lib/offline/db'
import { uploadMedia } from '@/lib/utils/upload-media'
import type { Database } from '@/lib/types/database'

vi.mock('@/lib/offline/db', () => ({
  getOutboxItems: vi.fn(),
  removeFromOutbox: vi.fn(),
  incrementRetry: vi.fn(),
  getQueuedMediaById: vi.fn(),
  removeMediaFromQueue: vi.fn(),
  markMediaUploadFailed: vi.fn(),
}))

vi.mock('@/lib/utils/upload-media', () => ({
  uploadMedia: vi.fn(),
}))

const mockGetOutboxItems = vi.mocked(getOutboxItems)
const mockRemoveFromOutbox = vi.mocked(removeFromOutbox)
const mockIncrementRetry = vi.mocked(incrementRetry)
const mockGetQueuedMediaById = vi.mocked(getQueuedMediaById)
const mockRemoveMediaFromQueue = vi.mocked(removeMediaFromQueue)
const mockMarkMediaUploadFailed = vi.mocked(markMediaUploadFailed)
const mockUploadMedia = vi.mocked(uploadMedia)

const mockChain: Record<string, ReturnType<typeof vi.fn>> = {
  eq: vi.fn(),
  update: vi.fn(),
  from: vi.fn(),
}
mockChain.from.mockReturnValue(mockChain)
mockChain.update.mockReturnValue(mockChain)
mockChain.eq.mockReturnValue(mockChain)

vi.mock('@/lib/supabase/client', () => ({
  createClient: vi.fn(() => ({
    from: mockChain.from,
  })),
}))

function makeOutboxItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    action: 'UPLOAD_MEDIA' as const,
    payload: { mediaQueueId: 'mq-1' },
    clientDraftId: 'client-1',
    createdAt: Date.now(),
    retries: 0,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockChain.from.mockReturnValue(mockChain)
  mockChain.update.mockReturnValue(mockChain)
  mockChain.eq.mockReturnValue(mockChain)
})

describe('processOutbox', () => {
  it('shares one processor across overlapping reconnect callers', async () => {
    let release!: (items: never[]) => void
    mockGetOutboxItems.mockResolvedValue([])
    mockGetOutboxItems.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const first = processOutbox()
    const second = processOutbox()
    release([])
    await Promise.all([first, second])
    expect(mockGetOutboxItems).toHaveBeenCalledTimes(1)
  })

  it('empty outbox returns 0', async () => {
    mockGetOutboxItems.mockResolvedValue([])

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(0)
    expect(mockRemoveFromOutbox).not.toHaveBeenCalled()
  })

  it('skips items with retries >= 5 (MAX_RETRIES)', async () => {
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, retries: 5 }),
      makeOutboxItem({ id: 2, retries: 10 }),
    ])

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(0)
    expect(mockRemoveFromOutbox).not.toHaveBeenCalled()
  })

  it('UPLOAD_MEDIA with missing media-queue entry skips and removes from outbox', async () => {
    mockGetQueuedMediaById.mockResolvedValue(undefined)
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'nonexistent' } }),
    ])

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(1)
    expect(mockRemoveFromOutbox).toHaveBeenCalledWith(1)
  })

  it('FINALIZE_SUBMIT updates status to SUBMITTED', async () => {
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'FINALIZE_SUBMIT', payload: { observationId: 'obs-1' } }),
    ])

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    await processOutbox()

    expect(mockChain.from).toHaveBeenCalledWith('observations')
    expect(mockChain.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'SUBMITTED' })
    )
    expect(mockChain.eq).toHaveBeenCalledWith('id', 'obs-1')
    expect(mockRemoveFromOutbox).toHaveBeenCalledWith(1)
  })

  it('error during processing calls incrementRetry', async () => {
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({
        id: 1,
        action: 'FINALIZE_SUBMIT',
        payload: { observationId: 'obs-1' },
      }),
    ])
    mockChain.from.mockImplementation(() => {
      throw new Error('Network error')
    })

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(0)
    expect(mockIncrementRetry).toHaveBeenCalledWith(1)
    expect(mockRemoveFromOutbox).not.toHaveBeenCalled()
  })

  it('returns correct processed count (skips maxed retries)', async () => {
    mockGetQueuedMediaById.mockResolvedValue(undefined)
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'a' } }),
      makeOutboxItem({ id: 2, retries: 5, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'b' } }),
      makeOutboxItem({ id: 3, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'c' } }),
    ])

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(2)
  })

  it('multiple items processed - all removed from outbox', async () => {
    mockGetQueuedMediaById.mockResolvedValue(undefined)
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'a' } }),
      makeOutboxItem({ id: 2, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'b' } }),
      makeOutboxItem({ id: 3, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'c' } }),
    ])

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(3)
    expect(mockRemoveFromOutbox).toHaveBeenCalledTimes(3)
  })

  const uploadedRow: Database['public']['Tables']['media']['Row'] = {
    id: 'media-1',
    created_at: '2026-12-19T08:31:00Z',
    file_name: 'photo.png',
    file_path: 'user-1/obs-1/object-1.png',
    file_size: 3,
    media_type: 'PHOTO',
    exif_datetime: null,
    exif_lat: null,
    exif_lng: null,
    incident_id: null,
    observation_id: 'obs-1',
    sighting_id: null,
  }

  function queuedMedia(overrides: Record<string, unknown> = {}) {
    return {
      id: 'mq-1',
      clientParentId: 'local-uuid',
      parentType: 'observation' as const,
      resolvedParentId: 'obs-1',
      blob: new Blob(['img'], { type: 'image/png' }),
      fileName: 'photo.png',
      fileSize: 3,
      mediaType: 'PHOTO' as const,
      exifLat: 1.35,
      exifLng: 103.8,
      exifDatetime: '2026-12-19T08:30:00',
      createdAt: Date.now(),
      ...overrides,
    }
  }

  it('UPLOAD_MEDIA uploads through uploadMedia with the resolved parent id', async () => {
    const media = queuedMedia({ id: 'mq-obs', clientParentId: 'local-uuid-123', resolvedParentId: 'real-obs-id-456' })
    mockGetQueuedMediaById.mockResolvedValue(media)
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-obs' } }),
    ])
    mockUploadMedia.mockResolvedValue({ ok: true, media: uploadedRow })

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(1)
    expect(mockUploadMedia).toHaveBeenCalledWith({
      file: media.blob,
      fileName: 'photo.png',
      parentType: 'observation',
      parentId: 'real-obs-id-456',
      exifLat: 1.35,
      exifLng: 103.8,
      exifDatetime: '2026-12-19T08:30:00',
    })
    expect(mockRemoveMediaFromQueue).toHaveBeenCalledWith('mq-obs')
    expect(mockRemoveFromOutbox).toHaveBeenCalledWith(1)
  })

  it('UPLOAD_MEDIA falls back to clientParentId when resolvedParentId is null', async () => {
    mockGetQueuedMediaById.mockResolvedValue(queuedMedia({ clientParentId: 'local-uuid-789', resolvedParentId: null }))
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-1' } }),
    ])
    mockUploadMedia.mockResolvedValue({ ok: true, media: uploadedRow })

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    await processOutbox()

    expect(mockUploadMedia).toHaveBeenCalledWith(expect.objectContaining({ parentId: 'local-uuid-789' }))
  })

  // a report at its media limit can recover once another photo is removed,
  // so the file and its outbox entry stay for the next sync
  it('UPLOAD_MEDIA rejected at the media limit keeps the file, retries later, and records why', async () => {
    mockGetQueuedMediaById.mockResolvedValue(queuedMedia({ id: 'mq-limit' }))
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-limit' } }),
    ])
    mockUploadMedia.mockResolvedValue({ ok: false, retryable: false, error: 'Maximum of 10 media files allowed per report' })

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(0)
    expect(mockRemoveMediaFromQueue).not.toHaveBeenCalled()
    expect(mockRemoveFromOutbox).not.toHaveBeenCalled()
    expect(mockIncrementRetry).toHaveBeenCalledWith(1)
    expect(mockMarkMediaUploadFailed).toHaveBeenCalledWith('mq-limit', 'Maximum of 10 media files allowed per report')
  })

  // a flaky connection usually recovers on a later retry; showing "Failed"
  // on the first blip would look like a rejection
  it('UPLOAD_MEDIA network failure counts a retry but stays queued', async () => {
    mockGetQueuedMediaById.mockResolvedValue(queuedMedia({ id: 'mq-500' }))
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-500' } }),
    ])
    mockUploadMedia.mockResolvedValue({ ok: false, retryable: true, error: 'Failed to fetch' })

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(0)
    expect(mockIncrementRetry).toHaveBeenCalledWith(1)
    expect(mockRemoveFromOutbox).not.toHaveBeenCalled()
    expect(mockMarkMediaUploadFailed).not.toHaveBeenCalled()
  })

  it('UPLOAD_MEDIA records the reason on the attempt that exhausts its retries', async () => {
    mockGetQueuedMediaById.mockResolvedValue(queuedMedia({ id: 'mq-last' }))
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, retries: 4, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-last' } }),
    ])
    mockUploadMedia.mockResolvedValue({ ok: false, retryable: true, error: 'Failed to fetch' })

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    await processOutbox()

    expect(mockMarkMediaUploadFailed).toHaveBeenCalledWith('mq-last', 'Failed to fetch')
  })

  // items exhausted before this fix (the production 413) or by a tab still on
  // the old code would otherwise show "Queued" forever
  it('UPLOAD_MEDIA already out of retries is marked failed instead of skipped silently', async () => {
    mockGetQueuedMediaById.mockResolvedValue(queuedMedia({ id: 'mq-stuck' }))
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, retries: 5, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-stuck' } }),
    ])

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    await processOutbox()

    expect(mockUploadMedia).not.toHaveBeenCalled()
    expect(mockMarkMediaUploadFailed).toHaveBeenCalledWith('mq-stuck', 'Upload stopped after 5 attempts')
  })

  it('UPLOAD_MEDIA failure is not counted as processed in multi-item batch', async () => {
    mockGetQueuedMediaById
      .mockResolvedValueOnce(queuedMedia({ id: 'mq-1' }))
      .mockResolvedValueOnce(queuedMedia({ id: 'mq-2' }))
    mockGetOutboxItems.mockResolvedValue([
      makeOutboxItem({ id: 1, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-1' } }),
      makeOutboxItem({ id: 2, action: 'UPLOAD_MEDIA', payload: { mediaQueueId: 'mq-2' } }),
    ])
    mockUploadMedia
      .mockResolvedValueOnce({ ok: true, media: uploadedRow })
      .mockResolvedValueOnce({ ok: false, retryable: false, error: 'Limit' })

    const { processOutbox } = await import('@/lib/offline/sync-engine')
    const result = await processOutbox()

    expect(result).toBe(1)
    expect(mockRemoveFromOutbox).toHaveBeenCalledTimes(1)
    expect(mockRemoveMediaFromQueue).toHaveBeenCalledTimes(1)
  })
})
