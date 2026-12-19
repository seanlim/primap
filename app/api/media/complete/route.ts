import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextRequest, NextResponse } from 'next/server'
import { isSupportedMediaType, MEDIA_FILE_EXTENSION, UNSUPPORTED_MEDIA_MESSAGE } from '@/lib/constants/media'
import {
  isMediaParentType,
  PARENT_BUCKET,
  readJsonObject,
  UUID_PATTERN,
} from '@/lib/utils/media-upload-policy'

const ISSUED_EXTENSIONS: readonly string[] = Object.values(MEDIA_FILE_EXTENSION)

function isOwnUploadPath(path: string, userId: string, parentId: string) {
  const parts = path.split('/')
  if (parts.length !== 3 || parts[0] !== userId || parts[1] !== parentId) return false
  const dot = parts[2].lastIndexOf('.')
  return UUID_PATTERN.test(parts[2].slice(0, dot)) && ISSUED_EXTENSIONS.includes(parts[2].slice(dot + 1))
}

async function removeObject(storage: AdminStorage, path: string) {
  const { error } = await storage.remove([path])
  if (error) console.error('Failed to remove uploaded media object', path, error.message)
}

type AdminStorage = ReturnType<ReturnType<typeof createAdminClient>['storage']['from']>

function finiteOrNull(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

// Records a photo the browser already uploaded through a signed upload URL
// from /api/media/upload-url.
export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const body = await readJsonObject(request)
  if (!body) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  const { parentType, parentId, path, fileName, exifLat, exifLng, exifDatetime } = body

  if (!isMediaParentType(parentType)) {
    return NextResponse.json({ error: 'Invalid parentType' }, { status: 400 })
  }
  if (typeof parentId !== 'string' || !UUID_PATTERN.test(parentId)) {
    return NextResponse.json({ error: 'Invalid parentId' }, { status: 400 })
  }
  if (typeof path !== 'string' || !isOwnUploadPath(path, user.id, parentId)) {
    return NextResponse.json({ error: 'Invalid upload path' }, { status: 400 })
  }

  // storage.objects SELECT (and the read behind DELETE) requires a media row,
  // which doesn't exist yet, so the object is read and cleaned up as admin.
  const admin = createAdminClient()

  // Without this, a path already backing a row could be deleted as admin by
  // forcing the insert below to fail.
  const { data: existing, error: existingError } = await admin
    .from('media')
    .select('id')
    .eq('file_path', path)
    .limit(1)
    .maybeSingle()
  if (existingError) {
    return NextResponse.json({ error: 'Failed to check upload' }, { status: 500 })
  }
  if (existing) {
    return NextResponse.json({ error: 'This upload is already attached' }, { status: 409 })
  }

  const storage = admin.storage.from(PARENT_BUCKET[parentType])
  const { data: object, error: infoError } = await storage.info(path)
  if (infoError || !object) {
    const notFound = !infoError || ('status' in infoError && infoError.status === 404)
    return notFound
      ? NextResponse.json({ error: 'Uploaded file not found' }, { status: 400 })
      : NextResponse.json({ error: 'Failed to read uploaded file' }, { status: 500 })
  }

  const contentType = object.contentType ?? ''
  if (!isSupportedMediaType(contentType)) {
    await removeObject(storage, path)
    return NextResponse.json({ error: UNSUPPORTED_MEDIA_MESSAGE }, { status: 415 })
  }

  const parentColumn = parentType === 'observation'
    ? { observation_id: parentId }
    : parentType === 'sighting'
      ? { sighting_id: parentId }
      : { incident_id: parentId }

  const { data, error: insertError } = await supabase
    .from('media')
    .insert({
      file_path: path,
      file_name: typeof fileName === 'string' && fileName ? fileName : path.split('/')[2],
      media_type: 'PHOTO',
      file_size: object.size ?? 0,
      exif_lat: finiteOrNull(exifLat),
      exif_lng: finiteOrNull(exifLng),
      exif_datetime: typeof exifDatetime === 'string' && exifDatetime ? exifDatetime : null,
      ...parentColumn,
    })
    .select()
    .single()

  if (insertError) {
    // The `enforce_max_media_per_report` trigger serializes concurrent inserts
    // and may reject a row the upload-url pre-check allowed.
    await removeObject(storage, path)
    const status = insertError.message?.includes('media files allowed per report') ? 422 : 400
    return NextResponse.json({ error: insertError.message }, { status })
  }

  return NextResponse.json({ success: true, media: data })
}
