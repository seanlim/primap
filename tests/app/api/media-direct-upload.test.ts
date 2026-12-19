import { NextRequest } from 'next/server'

const mockStorage = {
  createSignedUploadUrl: vi.fn(),
  info: vi.fn(),
  remove: vi.fn(),
}

const mockSupabase = {
  auth: { getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn().mockReturnValue(mockStorage) },
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => mockSupabase),
}))

// storage.objects SELECT requires a matching media row, which doesn't exist
// until /complete inserts it, so object reads and cleanup run as admin
const mockAdminStorage = {
  info: vi.fn(),
  remove: vi.fn().mockResolvedValue({ error: null }),
}
const mockAdminClient = { from: vi.fn(), storage: { from: vi.fn().mockReturnValue(mockAdminStorage) } }

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => mockAdminClient),
}))

import { POST as prepareUpload } from '@/app/api/media/upload-url/route'
import { POST as completeUpload } from '@/app/api/media/complete/route'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const OBJECT_ID = '33333333-3333-4333-8333-333333333333'
const OWN_PATH = `${USER_ID}/${PARENT_ID}/${OBJECT_ID}.jpg`
const FIFTY_MIB = 50 * 1024 * 1024

function jsonRequest(url: string, body: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function signIn() {
  mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } } })
}

function setupQuota(count: number, maxMedia = 10) {
  mockSupabase.rpc.mockResolvedValue({ data: count, error: null })
  mockSupabase.from.mockImplementation(() => ({
    select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { max_media_per_report: maxMedia }, error: null }),
  }))
}

function setupExistingRow(row: { id: string } | null) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
  }
  mockAdminClient.from.mockReturnValue(chain)
  return chain
}

function setupInsert(result: { data?: unknown; error?: { message: string } | null }) {
  const chain = {
    insert: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }),
  }
  mockSupabase.from.mockReturnValue(chain)
  return chain
}

const prepareBody = (overrides: Record<string, unknown> = {}) => ({
  parentType: 'sighting',
  parentId: PARENT_ID,
  fileType: 'image/jpeg',
  fileSize: 6_400_000,
  ...overrides,
})

const completeBody = (overrides: Record<string, unknown> = {}) => ({
  parentType: 'sighting',
  parentId: PARENT_ID,
  path: OWN_PATH,
  fileName: 'monkey.jpg',
  exifLat: 1.35,
  exifLng: 103.8,
  exifDatetime: '2026-12-19T08:30:00',
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })
  mockSupabase.storage.from.mockReturnValue(mockStorage)
  mockAdminClient.storage.from.mockReturnValue(mockAdminStorage)
  mockAdminStorage.remove.mockResolvedValue({ error: null })
  setupExistingRow(null)
})

describe('POST /api/media/upload-url', () => {
  const url = 'http://localhost:3000/api/media/upload-url'

  it('requires a signed-in user', async () => {
    const response = await prepareUpload(jsonRequest(url, prepareBody()))
    expect(response.status).toBe(401)
    expect(mockStorage.createSignedUploadUrl).not.toHaveBeenCalled()
  })

  // parentId becomes a storage path segment, so anything but a UUID could
  // escape the caller's folder
  it('rejects a parentId that is not a UUID', async () => {
    signIn()
    const response = await prepareUpload(jsonRequest(url, prepareBody({ parentId: '../other-user' })))
    expect(response.status).toBe(400)
    expect(mockStorage.createSignedUploadUrl).not.toHaveBeenCalled()
  })

  it('rejects unsupported media types before issuing a URL', async () => {
    signIn()
    const response = await prepareUpload(jsonRequest(url, prepareBody({ fileType: 'video/mp4' })))
    expect(response.status).toBe(415)
    expect(mockStorage.createSignedUploadUrl).not.toHaveBeenCalled()
  })

  it('rejects files over the 50 MiB bucket limit', async () => {
    signIn()
    const response = await prepareUpload(jsonRequest(url, prepareBody({ fileSize: FIFTY_MIB + 1 })))
    expect(response.status).toBe(413)
    expect(mockStorage.createSignedUploadUrl).not.toHaveBeenCalled()
  })

  it('refuses a URL once the report is at its media limit', async () => {
    signIn()
    setupQuota(10, 10)
    const response = await prepareUpload(jsonRequest(url, prepareBody()))
    expect(response.status).toBe(422)
    expect(mockStorage.createSignedUploadUrl).not.toHaveBeenCalled()
  })

  // the photo that triggered this route: over Vercel's 4.5 MB body limit,
  // well under the bucket's 50 MiB
  it('issues a signed upload URL for a 6.4 MB photo inside the caller\'s folder', async () => {
    signIn()
    setupQuota(1)
    mockStorage.createSignedUploadUrl.mockImplementation(async (path: string) => ({
      data: { path, token: 'signed-token', signedUrl: 'https://storage/sign' },
      error: null,
    }))

    const response = await prepareUpload(jsonRequest(url, prepareBody({ fileType: 'image/png' })))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(mockSupabase.storage.from).toHaveBeenCalledWith('observation-media')
    expect(body.bucket).toBe('observation-media')
    expect(body.token).toBe('signed-token')
    expect(body.path).toMatch(new RegExp(`^${USER_ID}/${PARENT_ID}/[0-9a-f-]{36}\\.png$`))
    expect(mockStorage.createSignedUploadUrl).toHaveBeenCalledWith(body.path)
  })

  // a refused URL (policy or bucket config) is final; a 500 would be retried
  // and show the photo as "Queued" while online
  it('passes a Storage 4xx refusal through instead of a retryable 500', async () => {
    signIn()
    setupQuota(0)
    mockStorage.createSignedUploadUrl.mockResolvedValue({
      data: null,
      error: { message: 'new row violates row-level security policy', status: 403 },
    })

    const response = await prepareUpload(jsonRequest(url, prepareBody()))

    expect(response.status).toBe(403)
  })

  it('uses the incident bucket for incident media', async () => {
    signIn()
    setupQuota(0)
    mockStorage.createSignedUploadUrl.mockImplementation(async (path: string) => ({
      data: { path, token: 't', signedUrl: 's' },
      error: null,
    }))

    const response = await prepareUpload(jsonRequest(url, prepareBody({ parentType: 'incident' })))

    expect(response.status).toBe(200)
    expect(mockSupabase.storage.from).toHaveBeenCalledWith('incident-media')
  })
})

describe('POST /api/media/complete', () => {
  const url = 'http://localhost:3000/api/media/complete'

  it('requires a signed-in user', async () => {
    const response = await completeUpload(jsonRequest(url, completeBody()))
    expect(response.status).toBe(401)
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  // the path is client-supplied, so it must not let a caller attach someone
  // else's object or an object filed under a different parent
  it.each([
    ['another user\'s folder', `44444444-4444-4444-8444-444444444444/${PARENT_ID}/${OBJECT_ID}.jpg`],
    ['a different parent', `${USER_ID}/55555555-5555-4555-8555-555555555555/${OBJECT_ID}.jpg`],
    ['a nested path', `${USER_ID}/${PARENT_ID}/../${OBJECT_ID}.jpg`],
  ])('rejects a path in %s without touching storage or the database', async (_label, path) => {
    signIn()
    const response = await completeUpload(jsonRequest(url, completeBody({ path })))
    expect(response.status).toBe(400)
    expect(mockAdminStorage.info).not.toHaveBeenCalled()
    expect(mockAdminStorage.remove).not.toHaveBeenCalled()
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  // the admin client could otherwise delete a photo another media row
  // already points at, by forcing the insert to fail
  it('refuses a path that already backs a media row, without removing anything', async () => {
    signIn()
    setupExistingRow({ id: 'existing-media' })

    const response = await completeUpload(jsonRequest(url, completeBody()))

    expect(response.status).toBe(409)
    expect(mockAdminStorage.info).not.toHaveBeenCalled()
    expect(mockAdminStorage.remove).not.toHaveBeenCalled()
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  it('rejects when the uploaded object does not exist', async () => {
    signIn()
    mockAdminStorage.info.mockResolvedValue({ data: null, error: { message: 'Object not found', status: 404 } })
    const response = await completeUpload(jsonRequest(url, completeBody()))
    expect(response.status).toBe(400)
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  // the bucket still allows videos for legacy rows; new uploads are photos only
  it('removes and rejects a stored object whose type is not a supported photo', async () => {
    signIn()
    mockAdminStorage.info.mockResolvedValue({ data: { size: 1000, contentType: 'video/mp4' }, error: null })
    const response = await completeUpload(jsonRequest(url, completeBody()))
    expect(response.status).toBe(415)
    expect(mockAdminStorage.remove).toHaveBeenCalledWith([OWN_PATH])
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  it('reads the object as admin but inserts the media row with the caller\'s session', async () => {
    signIn()
    mockAdminStorage.info.mockResolvedValue({ data: { size: 1000, contentType: 'image/jpeg' }, error: null })
    setupInsert({ data: { id: 'media-1' } })

    await completeUpload(jsonRequest(url, completeBody()))

    expect(mockAdminClient.storage.from).toHaveBeenCalledWith('observation-media')
    expect(mockAdminStorage.info).toHaveBeenCalledWith(OWN_PATH)
    expect(mockStorage.info).not.toHaveBeenCalled()
    expect(mockSupabase.from).toHaveBeenCalledWith('media')
  })

  it('records the media row using the size Storage reports, not the client', async () => {
    signIn()
    mockAdminStorage.info.mockResolvedValue({ data: { size: 6_411_140, contentType: 'image/jpeg' }, error: null })
    const insertChain = setupInsert({ data: { id: 'media-1', file_path: OWN_PATH } })

    const response = await completeUpload(jsonRequest(url, completeBody({ fileSize: 1 })))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toEqual({ success: true, media: { id: 'media-1', file_path: OWN_PATH } })
    expect(insertChain.insert).toHaveBeenCalledWith({
      file_path: OWN_PATH,
      file_name: 'monkey.jpg',
      media_type: 'PHOTO',
      file_size: 6_411_140,
      exif_lat: 1.35,
      exif_lng: 103.8,
      exif_datetime: '2026-12-19T08:30:00',
      sighting_id: PARENT_ID,
    })
  })

  it('returns 422 and removes the object when the report limit trigger rejects the row', async () => {
    signIn()
    mockAdminStorage.info.mockResolvedValue({ data: { size: 1000, contentType: 'image/jpeg' }, error: null })
    setupInsert({ error: { message: 'Maximum of 10 media files allowed per report' } })

    const response = await completeUpload(jsonRequest(url, completeBody()))

    expect(response.status).toBe(422)
    expect(mockAdminStorage.remove).toHaveBeenCalledWith([OWN_PATH])
  })

  it('returns 400 and removes the object when the row insert fails', async () => {
    signIn()
    mockAdminStorage.info.mockResolvedValue({ data: { size: 1000, contentType: 'image/jpeg' }, error: null })
    setupInsert({ error: { message: 'new row violates row-level security policy for table "media"' } })

    const response = await completeUpload(jsonRequest(url, completeBody()))

    expect(response.status).toBe(400)
    expect(mockAdminStorage.remove).toHaveBeenCalledWith([OWN_PATH])
  })
})
