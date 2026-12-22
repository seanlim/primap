import { fromStoredCoordinate } from '@/lib/utils/coordinates'

interface SightingContent {
  species: string
  speciesOther: string
  count: string
  notes: string
  lat: number | null
  media: readonly unknown[]
}

/** True when deleting the sighting would throw away something the volunteer entered. */
export function sightingHasData(sighting: SightingContent): boolean {
  return Boolean(
    sighting.species ||
    sighting.speciesOther.trim() ||
    sighting.count.trim() ||
    sighting.notes.trim() ||
    (sighting.lat !== null && fromStoredCoordinate(sighting.lat) !== null) ||
    sighting.media.length > 0
  )
}
