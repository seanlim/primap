import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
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
vi.mock('@/components/map/location-picker', () => ({ LocationPicker: () => null }))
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
