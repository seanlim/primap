import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { LocationPicker } from '@/components/map/location-picker'

vi.mock('@/lib/config/onemap', () => ({
  default: () => null,
  SINGAPORE_LAT_LNG: [1.3521, 103.8198],
}))

afterEach(() => cleanup())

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
  expect(onLocationChange).toHaveBeenLastCalledWith(1.35252, 103.82039)
})

it('splits a pasted "lat, lng" pair across both fields', () => {
  const { onLocationChange } = renderPicker()
  const lat = screen.getByLabelText('Latitude')
  fireEvent.paste(lat, { clipboardData: { getData: () => '1.35252, 103.82039' } })
  expect(lat).toHaveValue('1.35252')
  expect(screen.getByLabelText('Longitude')).toHaveValue('103.82039')
  expect(onLocationChange).toHaveBeenLastCalledWith(1.35252, 103.82039)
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
  expect(onLocationChange).toHaveBeenLastCalledWith(13.5, 103.8)
  expect(screen.getByText(/outside Singapore/)).toBeInTheDocument()
})

it('shows a location set elsewhere, such as a map tap, in the fields', () => {
  const { view, onLocationChange } = renderPicker()
  view.rerender(<LocationPicker lat={1.36} lng={103.83} onLocationChange={onLocationChange} />)
  expect(screen.getByLabelText('Latitude')).toHaveValue('1.36')
  expect(screen.getByLabelText('Longitude')).toHaveValue('103.83')
})
