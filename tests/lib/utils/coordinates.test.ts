import { describe, it, expect } from 'vitest'
import { parseCoordinatePair, parseCoordinate, isOutsideSingapore } from '@/lib/utils/coordinates'

// Volunteers paste fixes from GPS logger apps and Google Maps after the walk.
describe('parseCoordinatePair', () => {
  it.each([
    ['1.35252, 103.82039', { lat: 1.35252, lng: 103.82039 }],
    ['1.35252,103.82039', { lat: 1.35252, lng: 103.82039 }],
    ['1.35252 103.82039', { lat: 1.35252, lng: 103.82039 }],
    ['  1.35252 ,  103.82039  ', { lat: 1.35252, lng: 103.82039 }],
    ['-33.8688, 151.2093', { lat: -33.8688, lng: 151.2093 }],
  ])('reads %j', (text, expected) => {
    expect(parseCoordinatePair(text)).toEqual(expected)
  })

  it.each(['1.35252', '1.35, 103.8, 5', 'abc, def', '', '95, 103.8', '1.35, 181'])('rejects %j', text => {
    expect(parseCoordinatePair(text)).toBeNull()
  })
})

describe('parseCoordinate', () => {
  it('reads a single latitude within range', () => {
    expect(parseCoordinate('1.35252', 'lat')).toBe(1.35252)
  })

  it.each([['91', 'lat'], ['-181', 'lng'], ['', 'lat'], ['1.3.5', 'lat'], ['north', 'lat']] as const)('rejects %j as %s', (text, axis) => {
    expect(parseCoordinate(text, axis)).toBeNull()
  })
})

// A swapped pair (103.8, 1.35) is in range but lands far outside Singapore.
describe('isOutsideSingapore', () => {
  it('accepts a point in the Central Catchment', () => {
    expect(isOutsideSingapore(1.3525, 103.8204)).toBe(false)
  })

  it('flags swapped latitude and longitude', () => {
    expect(isOutsideSingapore(103.8204, 1.3525)).toBe(true)
  })
})
