// New uploads accept photos only. Storage retains support for existing videos.
export const SUPPORTED_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export const UNSUPPORTED_MEDIA_MESSAGE = 'Unsupported media format. Use JPEG, PNG or WebP photos only.'
export const HEIC_MEDIA_MESSAGE = "HEIC photos aren't supported yet. Export them as JPEG, then add them again."

/** iPhone and macOS Photos files; some browsers report no MIME type for them, so the name counts too. */
export function isHeicFile(file: File) {
  return /^image\/hei[cf]$/.test(file.type) || /\.hei[cf]$/i.test(file.name)
}

export type SupportedMediaType = (typeof SUPPORTED_MEDIA_TYPES)[number]

export function isSupportedMediaType(type: string): type is SupportedMediaType {
  return (SUPPORTED_MEDIA_TYPES as readonly string[]).includes(type)
}

export const MEDIA_FILE_EXTENSION: Record<SupportedMediaType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

// Mirrors file_size_limit on the media buckets
// (supabase/migrations/20260221103301_create_storage_buckets.sql).
export const MAX_MEDIA_FILE_BYTES = 50 * 1024 * 1024
export const MEDIA_TOO_LARGE_MESSAGE = 'Photo is larger than 50 MiB.'
