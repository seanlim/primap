import { DEFAULT_MAX_MEDIA_PER_REPORT } from '@/lib/constants/settings'
import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import {
  isSupportedMediaType,
  MAX_MEDIA_FILE_BYTES,
  MEDIA_FILE_EXTENSION,
  MEDIA_TOO_LARGE_MESSAGE,
  UNSUPPORTED_MEDIA_MESSAGE,
} from '@/lib/constants/media'
import {
  isMediaParentType,
  PARENT_BUCKET,
  readJsonObject,
  UUID_PATTERN,
  type MediaParentType,
} from '@/lib/utils/media-upload-policy'

type ServerSupabase = Awaited<ReturnType<typeof createClient>>

/** Fails fast on the report media limit; the `enforce_max_media_per_report` trigger stays authoritative. */
async function getMediaQuotaError(
  supabase: ServerSupabase,
  parentType: MediaParentType,
  parentId: string
): Promise<{ error: string; status: number } | null> {
  const { data: settings } = await supabase
    .from('app_settings')
    .select('max_media_per_report')
    .limit(1)
    .single()
  const maxMedia = settings?.max_media_per_report ?? DEFAULT_MAX_MEDIA_PER_REPORT

  const { data: count, error: countError } = await supabase.rpc('get_report_media_count', {
    p_parent_type: parentType,
    p_parent_id: parentId,
  })

  if (countError) return { error: 'Failed to check media count', status: 500 }
  if ((count ?? 0) >= maxMedia) {
    return { error: `Maximum of ${maxMedia} media files allowed per report`, status: 422 }
  }
  return null
}

// Vercel caps function request bodies at 4.5 MB, so photos go straight to
// Storage with a signed upload URL; this route only authorizes the upload.
export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const body = await readJsonObject(request)
  if (!body) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  const { parentType, parentId, fileType, fileSize } = body

  if (!isMediaParentType(parentType)) {
    return NextResponse.json({ error: 'Invalid parentType' }, { status: 400 })
  }
  if (typeof parentId !== 'string' || !UUID_PATTERN.test(parentId)) {
    return NextResponse.json({ error: 'Invalid parentId' }, { status: 400 })
  }
  if (typeof fileType !== 'string' || !isSupportedMediaType(fileType)) {
    return NextResponse.json({ error: UNSUPPORTED_MEDIA_MESSAGE }, { status: 415 })
  }
  if (typeof fileSize !== 'number' || fileSize <= 0) {
    return NextResponse.json({ error: 'Invalid fileSize' }, { status: 400 })
  }
  if (fileSize > MAX_MEDIA_FILE_BYTES) {
    return NextResponse.json({ error: MEDIA_TOO_LARGE_MESSAGE }, { status: 413 })
  }

  const quotaError = await getMediaQuotaError(supabase, parentType, parentId)
  if (quotaError) return NextResponse.json({ error: quotaError.error }, { status: quotaError.status })

  const bucket = PARENT_BUCKET[parentType]
  const extension = MEDIA_FILE_EXTENSION[fileType]
  const path = `${user.id}/${parentId}/${crypto.randomUUID()}.${extension}`

  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path)
  if (error || !data) {
    // A Storage 4xx (policy or bucket config) is final; passing it through
    // keeps the client from queueing the photo as if it were offline.
    const storageStatus = error && 'status' in error ? Number(error.status) : NaN
    const status = storageStatus >= 400 && storageStatus < 500 ? storageStatus : 500
    return NextResponse.json({ error: error?.message ?? 'Failed to create upload URL' }, { status })
  }

  return NextResponse.json({ bucket, path: data.path, token: data.token })
}
