import { render, screen, fireEvent, waitFor, cleanup, act, within } from '@testing-library/react'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { useRouter } from 'next/navigation'
import { ObservationFormClient } from '@/app/(app)/report/[walkId]/edit/observation-form-client'
import { getDraft, putDraft } from '@/lib/offline/db'
import { saveDraft } from '@/lib/actions/observation-actions'

vi.mock('@/lib/actions/observation-actions', () => ({
  saveDraft: vi.fn(async () => ({ observationId: 'obs-1', sightingIds: ['s-1'] })),
  getObservationMeta: vi.fn(async () => null),
  getObservationFull: vi.fn(async () => null),
  getMediaBySightingIds: vi.fn(async () => []),
  submitObservation: vi.fn(),
}))
vi.mock('@/lib/offline/db', () => ({
  getDraft: vi.fn(async () => null), putDraft: vi.fn(async () => {}), deleteDraft: vi.fn(),
  clearSyncStateForWalk: vi.fn(), getMediaByClientParent: vi.fn(async () => []), updateMediaResolvedParentId: vi.fn(),
}))
vi.mock('@/lib/offline/sync-engine', () => ({ processOutbox: vi.fn() }))
vi.mock('@/components/map/location-picker', () => ({
  LocationPicker: ({ onLocationChange }: { onLocationChange: (lat: number, lng: number, accuracy: number | null) => void }) => (
    <button type="button" onClick={() => onLocationChange(1.36, 103.81, 6)}>Stub GPS lock</button>
  ),
}))
vi.mock('@/components/report/media-uploader', () => ({ MediaUploader: () => null }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useRouter).mockReturnValue({ push: vi.fn() } as unknown as ReturnType<typeof useRouter>)
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  vi.mocked(getDraft).mockResolvedValue(null)
  vi.mocked(putDraft).mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function openEditor() {
  render(<ObservationFormClient slot={{ id: 'walk-1', locationName: 'Test', walkDate: '2026-10-25', startTime: '08:00', endTime: '10:00', roundName: 'Test' }} existingObservation={null} />)
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
}

async function addSightingWithSpecies(species = 'RBL') {
  fireEvent.click(screen.getByRole('button', { name: /Add Sighting/ }))
  const selects = screen.getAllByRole('combobox')
  fireEvent.change(selects[selects.length - 1], { target: { value: species } })
  await waitFor(() => expect(saveDraft).toHaveBeenCalled())
  const counts = await screen.findAllByPlaceholderText('e.g. 3, 5-8, Unknown')
  return counts[counts.length - 1]
}

// A pre-filled "1" made "2" typed on a phone become "12".
it('starts a new sighting with an empty count so typing 2 records 2', async () => {
  await openEditor()
  const count = await addSightingWithSpecies()
  expect(count).toHaveValue('')
  fireEvent.change(count, { target: { value: '2' } })
  expect(count).toHaveValue('2')
})

it('saves an untouched count as empty instead of inventing 1', async () => {
  await openEditor()
  await addSightingWithSpecies()
  expect(vi.mocked(saveDraft).mock.calls.at(-1)?.[0].sightings?.[0].count).toBe('')
})

const existingSighting = {
  id: 's-1', species: 'LTM' as const, speciesOther: null, count: '3', observedAt: '2026-10-25T08:10',
  lat: 0, lng: 0, notes: null, media: [],
}
const existingDraft = {
  id: 'obs-1', walkCompletion: 'COMPLETED' as const, completionComment: null, outcome: 'SIGHTED' as const,
  notes: null, lat: null, lng: null, serverUpdatedAt: '2026-10-25T00:00:00Z', media: [],
  sightings: [{ ...existingSighting, id: 's-0', species: 'RBL' as const, lat: 1.35, lng: 103.8 }, existingSighting],
}

async function openExistingDraft() {
  render(<ObservationFormClient slot={{ id: 'walk-1', locationName: 'Test', walkDate: '2026-10-25', startTime: '08:00', endTime: '10:00', roundName: 'Test' }} existingObservation={existingDraft} />)
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
}

// Drafts store a missing location as 0,0 because the columns are NOT NULL.
it('treats a stored 0,0 location as missing and flags that sighting', async () => {
  await openExistingDraft()
  expect(screen.getAllByText(/Location missing/)).toHaveLength(1)
})

it('names the sighting without a location when submit is blocked', async () => {
  const { submitObservation } = await import('@/lib/actions/observation-actions')
  await openExistingDraft()
  fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
  expect(await screen.findByText('Sighting #2 (Long-tailed Macaque) needs a GPS location.')).toBeInTheDocument()
  expect(submitObservation).not.toHaveBeenCalled()
})

it('saves the accuracy of a locked GPS fix with the sighting', async () => {
  await openEditor()
  await addSightingWithSpecies()
  const card = document.querySelector('[id^="sighting-"]') as HTMLElement
  fireEvent.click(within(card).getByRole('button', { name: 'Stub GPS lock' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Draft' }))
  await waitFor(() => expect(vi.mocked(saveDraft).mock.calls.at(-1)?.[0].sightings?.[0]).toMatchObject({ lat: 1.36, lng: 103.81, location_accuracy_m: 6 }))
})

it('saves the accuracy of a locked walk location for a Not Sighted report', async () => {
  await openEditor()
  fireEvent.click(screen.getByRole('button', { name: 'Stub GPS lock' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Draft' }))
  await waitFor(() => expect(vi.mocked(saveDraft).mock.calls.at(-1)?.[0]).toMatchObject({ lat: 1.36, lng: 103.81, locationAccuracyM: 6 }))
})
