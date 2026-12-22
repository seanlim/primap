import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { LocationPicker } from '@/components/map/location-picker'

const mapProps = vi.hoisted(() => ({ points: [] as unknown[], rendered: false, dragging: undefined as boolean | undefined }))
vi.mock('@/lib/config/onemap', () => ({
  default: (props: { points: unknown[]; dragging?: boolean }) => { mapProps.points = props.points; mapProps.dragging = props.dragging; mapProps.rendered = true; return null },
  SINGAPORE_LAT_LNG: [1.3521, 103.8198],
}))

type Fix = { coords: { latitude: number; longitude: number; accuracy: number } }
let emitFix: (fix: Fix) => void = () => {}
let emitError: (error: { code: number; message: string }) => void = () => {}
const clearWatch = vi.fn()
const watchPosition = vi.fn((success: (fix: Fix) => void, failure: (e: { code: number; message: string }) => void) => {
  emitFix = success
  emitError = failure
  return 7
})

beforeEach(() => {
  vi.clearAllMocks()
  mapProps.rendered = false
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition, clearWatch } })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function renderPicker(props: { lat?: number | null; lng?: number | null } = {}) {
  const onLocationChange = vi.fn()
  const view = render(<LocationPicker lat={props.lat ?? null} lng={props.lng ?? null} onLocationChange={onLocationChange} />)
  return { onLocationChange, view }
}

// Post-survey entry: coordinates come from another app, not from a guessed pin.
it('reports a location typed into the latitude and longitude fields', () => {
  const { onLocationChange } = renderPicker()
  fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '1.35252' } })
  fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '103.82039' } })
  expect(onLocationChange).toHaveBeenLastCalledWith(1.35252, 103.82039, null)
})

it('splits a pasted "lat, lng" pair across both fields', () => {
  const { onLocationChange } = renderPicker()
  const lat = screen.getByLabelText('Latitude')
  fireEvent.paste(lat, { clipboardData: { getData: () => '1.35252, 103.82039' } })
  expect(lat).toHaveValue('1.35252')
  expect(screen.getByLabelText('Longitude')).toHaveValue('103.82039')
  expect(onLocationChange).toHaveBeenLastCalledWith(1.35252, 103.82039, null)
})

it('does not report an out-of-range value and says why', () => {
  const { onLocationChange } = renderPicker()
  fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '135' } })
  fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '103.8' } })
  expect(onLocationChange).not.toHaveBeenCalled()
  expect(screen.getByText(/Latitude must be between -90 and 90/)).toBeInTheDocument()
})

it('warns about a point outside Singapore without blocking it', () => {
  const { onLocationChange } = renderPicker()
  fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '13.5' } })
  fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '103.8' } })
  expect(onLocationChange).toHaveBeenLastCalledWith(13.5, 103.8, null)
  expect(screen.getByText(/outside Singapore/)).toBeInTheDocument()
})

it('shows a location set elsewhere, such as a map tap, in the fields', () => {
  const { view, onLocationChange } = renderPicker()
  view.rerender(<LocationPicker lat={1.36} lng={103.83} onLocationChange={onLocationChange} />)
  expect(screen.getByLabelText('Latitude')).toHaveValue('1.36')
  expect(screen.getByLabelText('Longitude')).toHaveValue('103.83')
})

// A first fix is often off by tens of metres; volunteers wait for a good one.
it('shows the live GPS accuracy and only records the location once locked', () => {
  const { onLocationChange } = renderPicker()
  act(() => emitFix({ coords: { latitude: 1.36, longitude: 103.81, accuracy: 42 } }))
  act(() => emitFix({ coords: { latitude: 1.3601, longitude: 103.8102, accuracy: 7.6 } }))
  expect(screen.getByText('±8 m')).toBeInTheDocument()
  expect(onLocationChange).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Use current location' }))
  expect(onLocationChange).toHaveBeenCalledWith(1.3601, 103.8102, 7.6)
  expect(clearWatch).toHaveBeenCalledWith(7)
})

it('refreshes a locked location without replacing it until the new fix is locked', () => {
  const { onLocationChange } = renderPicker({ lat: 1.35, lng: 103.8 })
  expect(watchPosition).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Get current location' }))
  act(() => emitFix({ coords: { latitude: 1.37, longitude: 103.79, accuracy: 5 } }))
  expect(onLocationChange).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Use current location' }))
  expect(onLocationChange).toHaveBeenCalledWith(1.37, 103.79, 5)
})

it('says so when location permission is denied', () => {
  renderPicker()
  act(() => emitError({ code: 1, message: 'User denied Geolocation' }))
  expect(screen.getByText(/Location permission is off/)).toBeInTheDocument()
})

// A pin at the default map centre looked like a real fix.
it('draws no pin until there is a location or a GPS fix', () => {
  renderPicker()
  fireEvent.click(screen.getByRole('button', { name: 'Show on map' }))
  expect(mapProps.points).toEqual([])
  act(() => emitFix({ coords: { latitude: 1.36, longitude: 103.81, accuracy: 9 } }))
  expect(mapProps.points).toEqual([{ position: [1.36, 103.81] }])
})

// iOS reports POSITION_UNAVAILABLE while the signal drops for a moment.
it('keeps waiting for a fix after a transient GPS error', () => {
  const { onLocationChange } = renderPicker()
  act(() => emitError({ code: 2, message: 'Position unavailable' }))
  expect(clearWatch).not.toHaveBeenCalled()
  expect(screen.getByText(/GPS signal lost/)).toBeInTheDocument()
  act(() => emitFix({ coords: { latitude: 1.36, longitude: 103.81, accuracy: 9 } }))
  expect(screen.queryByText(/GPS signal lost/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Use current location' }))
  expect(onLocationChange).toHaveBeenCalledWith(1.36, 103.81, 9)
})

// Each sighting's map hijacked the page scroll on phones.
it('keeps the map closed until asked for', () => {
  renderPicker({ lat: 1.35, lng: 103.8 })
  expect(mapProps.rendered).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Show on map' }))
  expect(mapProps.rendered).toBe(true)
  expect(mapProps.points).toEqual([{ position: [1.35, 103.8] }])
  expect(screen.getByRole('button', { name: 'Hide map' })).toBeInTheDocument()
})

// A one-finger swipe over an open map panned it instead of scrolling the page.
it.each([
  [true, false],
  [false, true],
])('lets one finger scroll the page on touch screens (coarse pointer: %s)', (coarse, dragging) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' && coarse }))
  renderPicker({ lat: 1.35, lng: 103.8 })
  fireEvent.click(screen.getByRole('button', { name: 'Show on map' }))
  expect(mapProps.dragging).toBe(dragging)
})

// Collapsed sightings stay mounted; each kept a high-accuracy GPS watch running and drained the battery.
it('watches GPS only while its sighting is open', () => {
  const { rerender } = render(<LocationPicker lat={null} lng={null} active={false} onLocationChange={vi.fn()} />)
  expect(watchPosition).not.toHaveBeenCalled()
  rerender(<LocationPicker lat={null} lng={null} active onLocationChange={vi.fn()} />)
  expect(watchPosition).toHaveBeenCalledTimes(1)
  rerender(<LocationPicker lat={null} lng={null} active={false} onLocationChange={vi.fn()} />)
  expect(clearWatch).toHaveBeenCalledWith(7)
})

// User decision: a blank coordinate field means no location, not the old one kept out of sight.
it('clears the location when a coordinate field is emptied', () => {
  const onLocationChange = vi.fn()
  const { rerender } = render(<LocationPicker lat={1.35252} lng={103.82039} onLocationChange={onLocationChange} />)
  fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '' } })
  expect(onLocationChange).toHaveBeenLastCalledWith(null, null, null)
  rerender(<LocationPicker lat={null} lng={null} onLocationChange={onLocationChange} />)
  expect(screen.getByLabelText('Longitude')).toHaveValue('103.82039')
})

// Closing the sighting stops GPS; reopening must not offer a fix from before it closed.
it('drops the old GPS fix when its sighting closes', () => {
  const { rerender } = render(<LocationPicker lat={1.35} lng={103.8} onLocationChange={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Get current location' }))
  act(() => emitFix({ coords: { latitude: 1.36, longitude: 103.81, accuracy: 9 } }))
  rerender(<LocationPicker lat={1.35} lng={103.8} active={false} onLocationChange={vi.fn()} />)
  rerender(<LocationPicker lat={1.35} lng={103.8} active onLocationChange={vi.fn()} />)
  expect(screen.queryByRole('button', { name: 'Use current location' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Get current location' })).toBeInTheDocument()
})
