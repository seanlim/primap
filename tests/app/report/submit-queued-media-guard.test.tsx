import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { ObservationFormClient } from '@/app/(app)/report/[walkId]/edit/observation-form-client'

vi.mock('@/lib/actions/observation-actions', () => ({
  saveDraft: vi.fn(async () => ({ observationId: 'obs-1', sightingIds: [], serverUpdatedAt: '2026-11-28T00:00:00Z' })),
  getObservationMeta: vi.fn(async () => null),
  getObservationFull: vi.fn(async () => null),
  getMediaBySightingIds: vi.fn(async () => []),
  submitObservation: vi.fn(async () => ({ success: true })),
  deleteMedia: vi.fn(),
}))

// one photo still queued offline for this walk's draft parent
vi.mock('@/lib/offline/db', () => ({
  getDraft: vi.fn(async () => null),
  putDraft: vi.fn(async () => {}),
  deleteDraft: vi.fn(async () => {}),
  clearSyncStateForWalk: vi.fn(async () => {}),
  getMediaByClientParent: vi.fn(async () => ([{
    id: 'mq-1',
    clientParentId: 'client-1',
    parentType: 'sighting',
    resolvedParentId: null,
    blob: new Blob(['photo']),
    fileName: 'photo.png',
    fileSize: 5,
    mediaType: 'PHOTO',
    exifLat: null,
    exifLng: null,
    exifDatetime: null,
    createdAt: Date.now(),
  }])),
  updateMediaResolvedParentId: vi.fn(async () => {}),
}))

vi.mock('@/lib/offline/sync-engine', () => ({ processOutbox: vi.fn(async () => 0) }))
vi.mock('@/components/map/location-picker', () => ({ LocationPicker: () => null }))
vi.mock('@/components/report/use-media-urls', () => ({ useMediaUrls: () => ({}) }))
vi.mock('@/lib/utils/exif', () => ({ extractExifData: vi.fn(async () => ({})) }))

import { saveDraft, submitObservation } from '@/lib/actions/observation-actions'

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('blocks submission while photos are still queued, without deleting them', async () => {
  render(
    <ObservationFormClient
      slot={{ id: 'walk-1', locationName: 'Test', walkDate: '2026-11-28', startTime: '08:00', endTime: '10:00', roundName: 'Test' }}
      existingObservation={null}
    />
  )
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })

  fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))

  await waitFor(() => {
    expect(saveDraft).not.toHaveBeenCalled()
    expect(submitObservation).not.toHaveBeenCalled()
  })

  // the guard must explain itself; the copy contains "queued" in a paragraph
  expect(await screen.findByText(/queued/i, { selector: 'p' })).toBeInTheDocument()
})
