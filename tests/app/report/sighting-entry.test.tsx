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
vi.mock('@/components/report/media-uploader', () => ({
  MediaUploader: ({ onUsePhotoDetails }: { onUsePhotoDetails?: (details: { time: string | null; lat: number | null; lng: number | null }) => void }) => (
    <>
      <button type="button" onClick={() => onUsePhotoDetails?.({ time: '07:42', lat: 1.37645, lng: 103.78452 })}>Stub use photo 07:42</button>
      <button type="button" onClick={() => onUsePhotoDetails?.({ time: '07:51', lat: null, lng: null })}>Stub use photo 07:51 no location</button>
    </>
  ),
}))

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
  fireEvent.click(screen.getByRole('button', { name: 'Save Now' }))
  await waitFor(() => expect(vi.mocked(saveDraft).mock.calls.at(-1)?.[0].sightings?.[0]).toMatchObject({ lat: 1.36, lng: 103.81, location_accuracy_m: 6 }))
})

it('saves the accuracy of a locked walk location for a Not Sighted report', async () => {
  await openEditor()
  fireEvent.click(screen.getByRole('button', { name: 'Stub GPS lock' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Now' }))
  await waitFor(() => expect(vi.mocked(saveDraft).mock.calls.at(-1)?.[0]).toMatchObject({ lat: 1.36, lng: 103.81, locationAccuracyM: 6 }))
})

function lastSavedSighting(index: number) {
  return vi.mocked(saveDraft).mock.calls.at(-1)?.[0].sightings?.[index]
}

// Volunteers scrolled a full date wheel for every sighting; the date is the walk's.
it('asks only for a time and stores it on the walk date', async () => {
  await openEditor()
  await addSightingWithSpecies()
  const time = screen.getByLabelText('Time')
  expect(time).toHaveAttribute('placeholder', 'HH:MM')
  fireEvent.change(time, { target: { value: '08:15' } })
  await waitFor(() => expect(lastSavedSighting(0)?.observed_at).toBe('2026-10-25T08:15'), { timeout: 3000 })
})

it('starts the next sighting at the previous sighting time', async () => {
  await openEditor()
  await addSightingWithSpecies()
  fireEvent.change(screen.getByLabelText('Time'), { target: { value: '07:40' } })
  await addSightingWithSpecies('LTM')
  const times = screen.getAllByLabelText('Time')
  expect(times[1]).toHaveValue('07:40')
})

// User decisions on #148: a photo only changes the form after the volunteer confirms it,
// and only the values the photo has.
describe('using a photo time and location', () => {
  async function sightingAt0730() {
    await openEditor()
    await addSightingWithSpecies()
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '07:30' } })
  }

  it('shows the sighting and its old and new values before changing anything', async () => {
    await sightingAt0730()
    fireEvent.click(screen.getByRole('button', { name: 'Stub use photo 07:42' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Sighting #1')
    expect(dialog).toHaveTextContent('Time: 07:30 → 07:42')
    expect(dialog).toHaveTextContent('Location: not set → 1.37645, 103.78452')
    expect(screen.getByLabelText('Time')).toHaveValue('07:30')
  })

  it('applies the photo values on Confirm change', async () => {
    await sightingAt0730()
    fireEvent.click(screen.getByRole('button', { name: 'Stub use photo 07:42' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm change' }))
    expect(screen.getByLabelText('Time')).toHaveValue('07:42')
    await waitFor(() => expect(lastSavedSighting(0)).toMatchObject({
      observed_at: '2026-10-25T07:42', lat: 1.37645, lng: 103.78452, location_accuracy_m: null,
    }), { timeout: 3000 })
  })

  it('keeps the form as it was on Discard change', async () => {
    await sightingAt0730()
    fireEvent.click(screen.getByRole('button', { name: 'Stub use photo 07:42' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard change' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Time')).toHaveValue('07:30')
  })

  it('keeps an existing location when the photo has none', async () => {
    await sightingAt0730()
    fireEvent.click(screen.getByRole('button', { name: 'Stub GPS lock' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stub use photo 07:51 no location' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Location stays 1.36000, 103.81000 (the photo has no location)')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm change' }))
    await waitFor(() => expect(lastSavedSighting(0)).toMatchObject({
      observed_at: '2026-10-25T07:51', lat: 1.36, lng: 103.81, location_accuracy_m: 6,
    }), { timeout: 3000 })
  })
})

// Add Sighting sat ~40 px above Sighting #1's trash icon; a volunteer nearly deleted one.
it('puts Add Sighting after the last sighting', async () => {
  await openEditor()
  await addSightingWithSpecies()
  const lastCard = screen.getByText('Sighting #1')
  const add = screen.getByRole('button', { name: /Add Sighting/ })
  expect(lastCard.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('asks before deleting a sighting that has data', async () => {
  await openEditor()
  await addSightingWithSpecies()
  fireEvent.click(screen.getByRole('button', { name: 'Delete sighting 1' }))
  expect(screen.getByRole('dialog')).toHaveTextContent("Sighting #1 (Raffles' Banded Langur)")
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByText('Sighting #1')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Delete sighting 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(screen.queryByText('Sighting #1')).not.toBeInTheDocument()
})

it('deletes an empty sighting without asking', async () => {
  await openEditor()
  fireEvent.click(screen.getByRole('button', { name: /Add Sighting/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete sighting 1' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText('Sighting #1')).not.toBeInTheDocument()
})

// The new card appeared off-screen below the fold with nothing focused.
it('focuses the new sighting species after Add Sighting', async () => {
  await openEditor()
  await addSightingWithSpecies()
  fireEvent.click(screen.getByRole('button', { name: /Add Sighting/ }))
  const selects = screen.getAllByRole('combobox')
  await waitFor(() => expect(selects[selects.length - 1]).toHaveFocus())
})

// One full card per sighting made a 3-sighting report about five phone screens long.
describe('collapsing sightings', () => {
  it('collapses the previous sighting into a summary when adding another', async () => {
    await openEditor()
    const count = await addSightingWithSpecies()
    fireEvent.change(count, { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '07:42' } })
    await addSightingWithSpecies('LTM')

    const summary = screen.getByRole('button', { name: /^Sighting 1/ })
    expect(summary).toHaveTextContent("Raffles' Banded Langur")
    expect(summary).toHaveTextContent('3')
    expect(summary).toHaveTextContent('07:42')
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
  })

  it('expands one sighting at a time', async () => {
    await openEditor()
    await addSightingWithSpecies()
    await addSightingWithSpecies('LTM')
    fireEvent.click(screen.getByRole('button', { name: /^Sighting 1/ }))
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(screen.getByRole('combobox')).toHaveValue('RBL')
    expect(screen.getByRole('button', { name: /^Sighting 2/ })).toBeInTheDocument()
  })

  it('collapses a sighting with Done', async () => {
    await openEditor()
    await addSightingWithSpecies()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Sighting 1/ })).toBeInTheDocument()
  })

  // User decision on #153: the chevron header opens and closes a card; no separate Edit link.
  it('opens and closes a sighting from its header', async () => {
    await openEditor()
    await addSightingWithSpecies()
    const header = screen.getByRole('button', { name: /^Sighting 1/ })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(header).not.toHaveTextContent('Edit')
    fireEvent.click(header)
    expect(screen.getByRole('combobox')).toHaveValue('RBL')
  })

  it('marks a collapsed sighting that still needs required fields', async () => {
    await openEditor()
    await addSightingWithSpecies()
    await addSightingWithSpecies('LTM')
    expect(screen.getByRole('button', { name: /^Sighting 1/ })).toHaveTextContent('Incomplete')
  })

  it('opens the sighting that blocks submit', async () => {
    const { submitObservation } = await import('@/lib/actions/observation-actions')
    await openEditor()
    await addSightingWithSpecies()
    fireEvent.click(screen.getByRole('button', { name: 'Stub GPS lock' }))
    await addSightingWithSpecies('LTM')
    fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
    expect(await screen.findByText("Sighting #1 (Raffles' Banded Langur) needs a count.")).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveValue('RBL')
    expect(submitObservation).not.toHaveBeenCalled()
  })
})

// Save and Submit sat below Additional Notes and Attendance, screens away on a phone.
describe('action bar', () => {
  it('keeps one Save and one Submit in the bar', async () => {
    await openEditor()
    const bar = screen.getByRole('toolbar', { name: 'Report actions' })
    expect(within(bar).getByRole('button', { name: /Save/ })).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: 'Submit Report' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Submit Report' })).toHaveLength(1)
  })

  it('shows why submit was blocked in the bar', async () => {
    await openEditor()
    await addSightingWithSpecies()
    fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
    const bar = screen.getByRole('toolbar', { name: 'Report actions' })
    expect(await within(bar).findByText("Sighting #1 (Raffles' Banded Langur) needs a count.")).toBeInTheDocument()
  })

  it('steps aside while the volunteer types on a touch screen', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    await openEditor()
    const count = await addSightingWithSpecies()
    fireEvent.focus(count)
    expect(screen.queryByRole('toolbar', { name: 'Report actions' })).not.toBeInTheDocument()
    fireEvent.blur(count)
    expect(screen.getByRole('toolbar', { name: 'Report actions' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('stays put while typing with a mouse and keyboard', async () => {
    await openEditor()
    fireEvent.focus(await addSightingWithSpecies())
    expect(screen.getByRole('toolbar', { name: 'Report actions' })).toBeInTheDocument()
  })
})

// A drop that missed the photo area made the browser open the image and leave the unsaved form.
it('ignores a file dropped outside the photo area', async () => {
  await openEditor()
  expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['Files'] } })).toBe(false)
  expect(fireEvent.drop(document.body, { dataTransfer: { files: [], types: ['Files'] } })).toBe(false)
})
