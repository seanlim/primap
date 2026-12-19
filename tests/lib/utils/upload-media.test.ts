const mockUploadToSignedUrl = vi.fn()
const mockStorageFrom = vi.fn(() => ({ uploadToSignedUrl: mockUploadToSignedUrl }))

vi.mock('@/lib/supabase/client', () => ({
  createClient: vi.fn(() => ({ storage: { from: mockStorageFrom } })),
}))

import { uploadMedia, type UploadMediaInput } from '@/lib/utils/upload-media'

const PATH = 'user-1/parent-1/object-1.jpg'

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function input(overrides: Partial<UploadMediaInput> = {}): UploadMediaInput {
  return {
    file: new Blob(['photo-bytes'], { type: 'image/jpeg' }),
    fileName: 'monkey.jpg',
    parentType: 'sighting',
    parentId: 'parent-1',
    exifLat: 1.35,
    exifLng: 103.8,
    exifDatetime: '2026-12-19T08:30:00',
    ...overrides,
  }
}

const fetchMock = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('uploadMedia', () => {
  // the photo bytes must go to Storage, never through a Vercel function
  it('uploads the file straight to Storage and only sends JSON to the API', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { bucket: 'observation-media', path: PATH, token: 'tok' }))
      .mockResolvedValueOnce(jsonResponse(200, { success: true, media: { id: 'media-1', file_path: PATH } }))
    mockUploadToSignedUrl.mockResolvedValue({ data: { path: PATH }, error: null })
    const file = new Blob(['photo-bytes'], { type: 'image/jpeg' })

    const result = await uploadMedia(input({ file }))

    expect(result).toEqual({ ok: true, media: { id: 'media-1', file_path: PATH } })
    expect(mockStorageFrom).toHaveBeenCalledWith('observation-media')
    expect(mockUploadToSignedUrl).toHaveBeenCalledWith(PATH, 'tok', file)

    const [prepareUrl, prepareInit] = fetchMock.mock.calls[0]
    expect(prepareUrl).toBe('/api/media/upload-url')
    expect(JSON.parse(prepareInit.body)).toEqual({
      parentType: 'sighting', parentId: 'parent-1', fileType: 'image/jpeg', fileSize: file.size,
    })
    const [completeUrl, completeInit] = fetchMock.mock.calls[1]
    expect(completeUrl).toBe('/api/media/complete')
    expect(JSON.parse(completeInit.body)).toEqual({
      parentType: 'sighting', parentId: 'parent-1', path: PATH, fileName: 'monkey.jpg',
      exifLat: 1.35, exifLng: 103.8, exifDatetime: '2026-12-19T08:30:00',
    })
    for (const [, init] of fetchMock.mock.calls) expect(typeof init.body).toBe('string')
  })

  it('rejects files over 50 MiB before contacting the server', async () => {
    const tooBig = new Blob([], { type: 'image/jpeg' })
    Object.defineProperty(tooBig, 'size', { value: 50 * 1024 * 1024 + 1 })
    const result = await uploadMedia(input({ file: tooBig }))
    expect(result).toEqual({ ok: false, retryable: false, error: 'Photo is larger than 50 MiB.' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // a server rejection is final: queueing it for retry is what made the 413
  // look like an offline photo stuck in "Queued"
  it('reports a server rejection as a non-retryable error with the server message', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(422, { error: 'Maximum of 10 media files allowed per report' }))
    const result = await uploadMedia(input())
    expect(result).toEqual({ ok: false, retryable: false, error: 'Maximum of 10 media files allowed per report' })
    expect(mockUploadToSignedUrl).not.toHaveBeenCalled()
  })

  it('reports a non-JSON error response without throwing', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Request Entity Too Large', { status: 413 }))
    const result = await uploadMedia(input())
    expect(result).toEqual({ ok: false, retryable: false, error: 'Upload failed (HTTP 413)' })
  })

  it.each([
    ['a network failure', () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
    ['a server error', () => fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }))],
    ['an expired session', () => fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: 'Not authenticated' }))],
  ])('marks %s as retryable so the photo stays queued', async (_label, arrange) => {
    arrange()
    const result = await uploadMedia(input())
    expect(result.ok).toBe(false)
    expect(!result.ok && result.retryable).toBe(true)
  })

  it('marks a Storage rejection as non-retryable', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { bucket: 'observation-media', path: PATH, token: 'tok' }))
    mockUploadToSignedUrl.mockResolvedValue({ data: null, error: { message: 'mime type not supported', status: 415 } })
    const result = await uploadMedia(input())
    expect(result).toEqual({ ok: false, retryable: false, error: 'mime type not supported' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('marks a Storage network failure as retryable', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { bucket: 'observation-media', path: PATH, token: 'tok' }))
    mockUploadToSignedUrl.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
    const result = await uploadMedia(input())
    expect(result).toEqual({ ok: false, retryable: true, error: 'Failed to fetch' })
  })
})
