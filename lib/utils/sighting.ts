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

interface SightingRequirements {
  species: string
  speciesOther: string
  count: string
  lat: number | null
  lng: number | null
}

/** What a sighting with a species still needs before submit, phrased to follow "needs"; null when complete. */
export function sightingProblem(sighting: SightingRequirements): string | null {
  if (!sighting.species) return null
  if (sighting.species === 'OTHER' && !sighting.speciesOther.trim()) return 'a species name'
  if (!sighting.count.trim()) return 'a count'
  if (sighting.lat === null || sighting.lng === null) return 'a GPS location'
  return null
}
