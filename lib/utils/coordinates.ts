export type Axis = 'lat' | 'lng'

/** sightings.lat/lng are NOT NULL, so drafts store a not-yet-entered location as 0. */
export const MISSING_COORDINATE = 0

export function fromStoredCoordinate(value: number): number | null {
  return value === MISSING_COORDINATE ? null : value
}

const LIMIT: Record<Axis, number> = { lat: 90, lng: 180 }

const SINGAPORE_BOUNDS = { minLat: 1.15, maxLat: 1.48, minLng: 103.6, maxLng: 104.1 }

/** Parses one decimal-degree value, or returns null when it is not a number within the axis range. */
export function parseCoordinate(text: string, axis: Axis): number | null {
  const trimmed = text.trim()
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Math.abs(value) <= LIMIT[axis] ? value : null
}

/** Parses a pasted "lat, lng" or "lat lng" pair, or returns null when it is not exactly two in-range values. */
export function parseCoordinatePair(text: string): { lat: number; lng: number } | null {
  const parts = text.trim().split(/\s*,\s*|\s+/)
  if (parts.length !== 2) return null
  const lat = parseCoordinate(parts[0], 'lat')
  const lng = parseCoordinate(parts[1], 'lng')
  return lat === null || lng === null ? null : { lat, lng }
}

export function isOutsideSingapore(lat: number, lng: number): boolean {
  const b = SINGAPORE_BOUNDS
  return lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng
}

/** A coordinate pair as shown to volunteers, to 5 decimal places (about 1 m). */
export function formatCoordinatePair(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`
}
