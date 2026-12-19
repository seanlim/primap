import { createClient } from '@/lib/supabase/client'
import { MAX_MEDIA_FILE_BYTES, MEDIA_TOO_LARGE_MESSAGE } from '@/lib/constants/media'
import { isRecord, type MediaParentType } from '@/lib/utils/media-upload-policy'
import { INCIDENT_MEDIA_BUCKET, OBSERVATION_MEDIA_BUCKET, type MediaBucket } from '@/lib/utils/storage'
import type { Database } from '@/lib/types/database'

type MediaRow = Database['public']['Tables']['media']['Row']

export interface UploadMediaInput {
  file: Blob
  fileName: string
  parentType: MediaParentType
  parentId: string
  exifLat?: number | null
  exifLng?: number | null
  exifDatetime?: string | null
}

/** `retryable` failures can succeed on a retry (offline, server error, expired session); others need the user to act. */
export type UploadMediaResult =
  | { ok: true; media: MediaRow }
  | { ok: false; error: string; retryable: boolean }

const RETRYABLE_STATUSES = new Set([401, 408, 429])

function isRetryableStatus(status: number) {
  return status >= 500 || RETRYABLE_STATUSES.has(status)
}

type UploadFailure = Extract<UploadMediaResult, { ok: false }>
type PostJsonResult = { ok: true; data: Record<string, unknown> } | UploadFailure

function isMediaBucket(value: unknown): value is MediaBucket {
  return value === OBSERVATION_MEDIA_BUCKET || value === INCIDENT_MEDIA_BUCKET
}

function isMediaRow(value: unknown): value is MediaRow {
  return isRecord(value) && typeof value.id === 'string' && typeof value.file_path === 'string'
}

const UNEXPECTED_RESPONSE: UploadFailure = { ok: false, error: 'Unexpected response from server', retryable: true }

async function postJson(url: string, body: unknown): Promise<PostJsonResult> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error', retryable: true }
  }

  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = isRecord(data) && typeof data.error === 'string' ? data.error : `Upload failed (HTTP ${response.status})`
    return { ok: false, error, retryable: isRetryableStatus(response.status) }
  }
  return isRecord(data) ? { ok: true, data } : UNEXPECTED_RESPONSE
}

/** Uploads a photo through a signed Storage URL; see app/api/media/upload-url/route.ts for why. */
export async function uploadMedia(input: UploadMediaInput): Promise<UploadMediaResult> {
  if (input.file.size > MAX_MEDIA_FILE_BYTES) {
    return { ok: false, error: MEDIA_TOO_LARGE_MESSAGE, retryable: false }
  }

  const prepared = await postJson('/api/media/upload-url', {
    parentType: input.parentType,
    parentId: input.parentId,
    fileType: input.file.type,
    fileSize: input.file.size,
  })
  if (!prepared.ok) return prepared
  const { bucket, path, token } = prepared.data
  if (!isMediaBucket(bucket) || typeof path !== 'string' || typeof token !== 'string') return UNEXPECTED_RESPONSE

  const { error: uploadError } = await createClient()
    .storage.from(bucket)
    .uploadToSignedUrl(path, token, input.file)
  if (uploadError) {
    const status = 'status' in uploadError && typeof uploadError.status === 'number' ? uploadError.status : null
    return { ok: false, error: uploadError.message, retryable: status === null || isRetryableStatus(status) }
  }

  const completed = await postJson('/api/media/complete', {
    parentType: input.parentType,
    parentId: input.parentId,
    path,
    fileName: input.fileName,
    exifLat: input.exifLat ?? null,
    exifLng: input.exifLng ?? null,
    exifDatetime: input.exifDatetime ?? null,
  })
  if (!completed.ok) return completed
  const { media } = completed.data
  return isMediaRow(media) ? { ok: true, media } : UNEXPECTED_RESPONSE
}
