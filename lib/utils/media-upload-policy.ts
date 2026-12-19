import {
  OBSERVATION_MEDIA_BUCKET,
  INCIDENT_MEDIA_BUCKET,
  type MediaBucket,
} from '@/lib/utils/storage'

export type MediaParentType = 'observation' | 'sighting' | 'incident'

export const PARENT_BUCKET: Record<MediaParentType, MediaBucket> = {
  observation: OBSERVATION_MEDIA_BUCKET,
  sighting: OBSERVATION_MEDIA_BUCKET,
  incident: INCIDENT_MEDIA_BUCKET,
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isMediaParentType(value: unknown): value is MediaParentType {
  return value === 'observation' || value === 'sighting' || value === 'incident'
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null)
  return isRecord(body) ? body : null
}
