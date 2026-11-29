import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { ObservationFormClient } from '@/app/(app)/report/[walkId]/edit/observation-form-client'

vi.mock('@/lib/actions/observation-actions', () => ({
  // teammate synced their offline draft first, so ours can no longer be created
  saveDraft: vi.fn(async () => ({ error: 'You already have a report for this walk.' })),
  getObservationMeta: vi.fn(async () => null),
  getObservationFull: vi.fn(async () => ({
    id: 'obs-server',
    walkCompletion: 'COMPLETED',
    completionComment: null,
    outcome: 'NOT_SIGHTED',
    notes: 'server notes',
    lat: 1.35,
    lng: 103.82,
    serverUpdatedAt: '2026-11-28T00:00:00Z',
    sightings: [{
      id: 'srv-s1',
      species: 'LTM',
      speciesOther: null,
      count: '1',
      observedAt: null,
      lat: 1.36,
      lng: 103.83,
      notes: 'server sighting',
      media: [],
    }],
    media: [],
  })),
  getMediaBySightingIds: vi.fn(async () => []),
  submitObservation: vi.fn(),
  deleteMedia: vi.fn(),
}))

vi.mock('@/lib/offline/db', () => ({
  getDraft: vi.fn(async () => ({
    walkId: 'walk-1',
    data: {
      observationId: undefined,
      clientDraftId: 'client-1',
      walkCompletion: 'COMPLETED',
      completionComment: null,
      outcome: 'NOT_SIGHTED',
      notes: 'local notes',
      lat: 1.3,
      lng: 103.8,
      sightings: [{
        clientTempId: 'temp-1',
        species: 'RBL',
        speciesOther: '',
        count: '2',
        observedAt: '',
        lat: 1.36,
        lng: 103.83,
        notes: 'local sighting',
        media: [],
      }],
    },
    lastModified: Date.now(),
    // never synced: the server draft belongs to a teammate
    serverUpdatedAt: null,
  })),
  putDraft: vi.fn(async () => {}),
  deleteDraft: vi.fn(async () => {}),
  clearSyncStateForWalk: vi.fn(async () => {}),
  getMediaByClientParent: vi.fn(async () => []),
  updateMediaResolvedParentId: vi.fn(async () => {}),
}))

vi.mock('@/lib/offline/sync-engine', () => ({ processOutbox: vi.fn(async () => 0) }))
vi.mock('@/components/map/location-picker', () => ({ LocationPicker: () => null }))
vi.mock('@/components/report/use-media-urls', () => ({ useMediaUrls: () => ({}) }))
vi.mock('@/lib/utils/exif', () => ({ extractExifData: vi.fn(async () => ({})) }))

import { clearSyncStateForWalk } from '@/lib/offline/db'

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

it('offers keep-local / use-server instead of a dead-end when a teammate created the shared report first', async () => {
  render(
    <ObservationFormClient
      slot={{ id: 'walk-1', locationName: 'Test', walkDate: '2026-11-28', startTime: '08:00', endTime: '10:00', roundName: 'Test' }}
      existingObservation={null}
    />
  )
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })

  // the conflict dialog must surface, not the bare "Failed to sync" error
  expect(await screen.findByText('Keep my local changes')).toBeInTheDocument()
  expect(screen.getByText('Use server version')).toBeInTheDocument()
})

it('use-server adopts the shared report and clears the stranded local sync state', async () => {
  render(
    <ObservationFormClient
      slot={{ id: 'walk-1', locationName: 'Test', walkDate: '2026-11-28', startTime: '08:00', endTime: '10:00', roundName: 'Test' }}
      existingObservation={null}
    />
  )
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })

  fireEvent.click(await screen.findByText('Use server version'))

  expect(await screen.findByText('Loaded server version')).toBeInTheDocument()
  expect(clearSyncStateForWalk).toHaveBeenCalledWith('walk-1')
})
