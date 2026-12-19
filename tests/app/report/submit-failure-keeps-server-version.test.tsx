import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { ObservationFormClient } from '@/app/(app)/report/[walkId]/edit/observation-form-client'

vi.mock('@/lib/actions/observation-actions', () => ({
  saveDraft: vi.fn(async () => ({ success: true, observationId: 'obs-1', sightingIds: [], serverUpdatedAt: 'after-save' })),
  getObservationMeta: vi.fn(async () => null),
  getObservationFull: vi.fn(async () => null),
  getMediaBySightingIds: vi.fn(async () => []),
  submitObservation: vi.fn(async () => ({ error: 'new row violates row-level security policy for table "observations"' })),
  deleteMedia: vi.fn(),
}))

// getDraft returns whatever putDraft last stored, like IndexedDB would
const store = vi.hoisted(() => ({ draft: null as null | { data: unknown; serverUpdatedAt: string | null; lastModified: number } }))
vi.mock('@/lib/offline/db', () => ({
  getDraft: vi.fn(async () => store.draft),
  putDraft: vi.fn(async (_walkId: string, data: unknown, serverUpdatedAt?: string | null) => {
    store.draft = { data, serverUpdatedAt: serverUpdatedAt ?? null, lastModified: Date.now() }
  }),
  deleteDraft: vi.fn(async () => { store.draft = null }),
  clearSyncStateForWalk: vi.fn(async () => {}),
  getMediaByClientParent: vi.fn(async () => []),
  updateMediaResolvedParentId: vi.fn(async () => {}),
}))

vi.mock('@/lib/offline/sync-engine', () => ({ processOutbox: vi.fn(async () => 0) }))
vi.mock('@/components/map/location-picker', () => ({ LocationPicker: () => null }))
vi.mock('@/components/report/use-media-urls', () => ({ useMediaUrls: () => ({}) }))
vi.mock('@/lib/utils/exif', () => ({ extractExifData: vi.fn(async () => ({})) }))

import { saveDraft, submitObservation } from '@/lib/actions/observation-actions'

beforeEach(() => {
  vi.clearAllMocks()
  store.draft = null
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('after a failed submit, the next save uses the new server version so no false conflict banner appears', async () => {
  render(
    <ObservationFormClient
      slot={{ id: 'walk-1', locationName: 'Test', walkDate: '2026-11-28', startTime: '08:00', endTime: '10:00', roundName: 'Test' }}
      existingObservation={null}
    />
  )
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })

  fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(submitObservation).toHaveBeenCalled())
  await screen.findByText(/row-level security/)

  fireEvent.click(screen.getByRole('button', { name: 'Save Draft' }))
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2))
  expect(vi.mocked(saveDraft).mock.calls[1][0]).toMatchObject({ observationId: 'obs-1', expectedUpdatedAt: 'after-save' })
  expect(screen.queryByText(/edited on another device/)).not.toBeInTheDocument()
})
