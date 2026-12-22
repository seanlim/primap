import { StrictMode } from 'react'
import { render, screen, fireEvent, waitFor, cleanup, act, within } from '@testing-library/react'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { useRouter } from 'next/navigation'
import { ObservationFormClient } from '@/app/(app)/report/[walkId]/edit/observation-form-client'
import { getDraft, putDraft } from '@/lib/offline/db'
import { saveDraft, getObservationMeta, getObservationFull, submitObservation } from '@/lib/actions/observation-actions'

vi.mock('@/lib/actions/observation-actions', () => ({
  saveDraft: vi.fn(),
  getObservationMeta: vi.fn(async () => null),
  getObservationFull: vi.fn(async () => null),
  getMediaBySightingIds: vi.fn(async () => []),
  submitObservation: vi.fn(),
}))

vi.mock('@/lib/offline/db', () => ({
  getDraft: vi.fn(), putDraft: vi.fn(), deleteDraft: vi.fn(),
  clearSyncStateForWalk: vi.fn(), getMediaByClientParent: vi.fn(async () => []), updateMediaResolvedParentId: vi.fn(),
}))

vi.mock('@/lib/offline/sync-engine', () => ({ processOutbox: vi.fn() }))

const slot = { id: 'walk-1', locationName: 'Test', walkDate: '2026-10-25', startTime: '08:00', endTime: '10:00', roundName: 'Test' }
type SaveResult = Awaited<ReturnType<typeof saveDraft>>
const saved: SaveResult = { success: true, observationId: 'obs-1', sightingIds: [], serverUpdatedAt: '2026-10-25T01:00:00Z' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useRouter).mockReturnValue({ push: vi.fn() } as unknown as ReturnType<typeof useRouter>)
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  // IndexedDB stand-in: what was put can be read back.
  let stored: Awaited<ReturnType<typeof getDraft>> = null
  vi.mocked(putDraft).mockImplementation(async (walkId, data, serverUpdatedAt) => {
    stored = { walkId, data, serverUpdatedAt: serverUpdatedAt ?? null, lastModified: Date.now() }
  })
  vi.mocked(getDraft).mockImplementation(async () => stored)
  vi.mocked(saveDraft).mockResolvedValue(saved)
  vi.mocked(getObservationMeta).mockResolvedValue(null)
  vi.mocked(getObservationFull).mockResolvedValue(null)
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function openEditor(existingObservation: Parameters<typeof ObservationFormClient>[0]['existingObservation'] = null) {
  render(<ObservationFormClient slot={slot} existingObservation={existingObservation} />)
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
}

const bar = () => screen.getByRole('toolbar', { name: 'Report actions' })
const typeNotes = (text: string) =>
  fireEvent.change(screen.getByPlaceholderText('Any additional observations or notes...'), { target: { value: text } })

// Autosave existed but showed nothing where the volunteer was looking, so they kept tapping Save.
it('autosaves an edit and shows Saving… then the time it was saved', async () => {
  let finish: (value: SaveResult) => void = () => {}
  vi.mocked(saveDraft).mockImplementation(() => new Promise(resolve => { finish = resolve }))
  await openEditor()
  typeNotes('two adults')
  await waitFor(() => expect(saveDraft).toHaveBeenCalled(), { timeout: 3000 })
  expect(within(bar()).getByText('Saving…')).toBeInTheDocument()
  await act(async () => finish(saved))
  expect(within(bar()).getByText(/^Saved \d{2}:\d{2}$/)).toBeInTheDocument()
})

it('keeps the saved time on screen instead of fading it out', async () => {
  await openEditor()
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  await within(bar()).findByText(/^Saved \d{2}:\d{2}$/)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 3200)) })
  expect(within(bar()).getByText(/^Saved \d{2}:\d{2}$/)).toBeInTheDocument()
})

it('says the save is only on this device when offline', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  await openEditor()
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  expect(await within(bar()).findByText(/^Saved locally \d{2}:\d{2}$/)).toBeInTheDocument()
  expect(saveDraft).not.toHaveBeenCalled()
})

// A failed silent autosave used to read "Saved locally", hiding that the server never got it.
// User decision: a failure retries by itself, backing off, instead of waiting for a tap.
const FAILED = 'Save failed. Retrying...'

it('shows a failed autosave and retries it without a tap', async () => {
  vi.mocked(saveDraft).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await openEditor()
  typeNotes('two adults')
  expect(await within(bar()).findByText(FAILED, {}, { timeout: 3000 })).toBeInTheDocument()
  expect(await within(bar()).findByText(/^Saved \d{2}:\d{2}$/, {}, { timeout: 4000 })).toBeInTheDocument()
  expect(saveDraft).toHaveBeenCalledTimes(2)
})

it('keeps saying it failed while an automatic save runs', async () => {
  vi.mocked(saveDraft).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await openEditor()
  typeNotes('two adults')
  await within(bar()).findByText(FAILED, {}, { timeout: 3000 })
  vi.mocked(saveDraft).mockImplementationOnce(() => new Promise(() => {}))
  typeNotes('two adults, one infant')
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2), { timeout: 3000 })
  expect(within(bar()).getByText(FAILED)).toBeInTheDocument()
  expect(within(bar()).queryByText('Saving…')).not.toBeInTheDocument()
})

it('shows Saving… again when the volunteer taps Save Now after a failure', async () => {
  vi.mocked(saveDraft).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await openEditor()
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  await within(bar()).findByText(FAILED)
  vi.mocked(saveDraft).mockImplementationOnce(() => new Promise(() => {}))
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  expect(await within(bar()).findByText('Saving…')).toBeInTheDocument()
})

it('waits longer after each failure, up to 30 s, until a save succeeds', async () => {
  const retryDelays: number[] = []
  const realSetTimeout = window.setTimeout
  vi.spyOn(window, 'setTimeout').mockImplementation(((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
    if (delay !== undefined && delay >= 2000 && delay <= 30000 && delay !== 5000) retryDelays.push(delay)
    return realSetTimeout(handler, delay, ...args)
  }) as typeof window.setTimeout)
  vi.mocked(saveDraft).mockRejectedValue(new TypeError('Failed to fetch'))
  await openEditor()
  const saveNow = async () => {
    const calls = vi.mocked(saveDraft).mock.calls.length
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(calls + 1))
    await waitFor(() => expect(within(bar()).getByRole('button', { name: 'Save Now' })).toBeEnabled())
  }
  for (let i = 0; i < 6; i++) await saveNow()
  expect(retryDelays).toEqual([2000, 4000, 8000, 16000, 30000, 30000])

  vi.mocked(saveDraft).mockResolvedValueOnce(saved)
  await saveNow()
  await saveNow()
  expect(retryDelays.at(-1)).toBe(2000)
})

// User decision: while a retry is waiting, typing must not send extra requests to a struggling server.
it('keeps edits on the device while a retry is waiting', async () => {
  vi.mocked(saveDraft).mockRejectedValue(new TypeError('Failed to fetch'))
  await openEditor()
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  await within(bar()).findByText(FAILED)
  const serverCalls = vi.mocked(saveDraft).mock.calls.length
  typeNotes('three adults')
  await waitFor(() => expect(putDraft).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ notes: 'three adults' }), null), { timeout: 3000 })
  expect(saveDraft).toHaveBeenCalledTimes(serverCalls)
  expect(within(bar()).getByText(FAILED)).toBeInTheDocument()
})

// User decision: a save the server refused won't succeed by retrying, so say so instead.
it('stops and explains when the server refuses a save', async () => {
  vi.mocked(saveDraft).mockResolvedValue({ error: 'Not authenticated' })
  await openEditor()
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  expect(await within(bar()).findByText('Not saved: An error occurred')).toBeInTheDocument()
  const card = screen.getByRole('alert')
  expect(card).toHaveTextContent('Your changes were not saved')
  expect(card).toHaveTextContent('Not authenticated')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 2500)) })
  expect(saveDraft).toHaveBeenCalledTimes(1)
})

// A long error wrapped to seven lines in the bar and covered the end of the form.
it('keeps the bar short and shows the full error at the end of the form', async () => {
  vi.mocked(submitObservation).mockResolvedValue({ error: 'Some photos on this device are still queued or failed to upload, and cannot be added after submission.' })
  await openEditor({
    id: 'obs-1', walkCompletion: 'COMPLETED', completionComment: null, outcome: 'NOT_SIGHTED',
    notes: null, lat: 1.35, lng: 103.8, serverUpdatedAt: '2026-10-25T00:00:00Z', media: [], sightings: [],
  })
  fireEvent.click(within(bar()).getByRole('button', { name: 'Submit Report' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
  expect(await within(bar()).findByText('An error occurred. See details below.')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Some photos on this device are still queued')
})

it('has one manual save button, named Save Now', async () => {
  await openEditor()
  expect(screen.getAllByRole('button', { name: 'Save Now' })).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Save Draft' })).not.toBeInTheDocument()
})

// Opening the editor pushed the unchanged draft back, bumping the server version, so another
// device's next save, or a second push from React's dev double-mount, hit a conflict.
it('sends nothing to the server when the opened draft matches it', async () => {
  const serverUpdatedAt = '2026-10-25T00:00:00.123456+00:00'
  vi.mocked(getObservationMeta).mockResolvedValue({ observationId: 'obs-1', updatedAt: serverUpdatedAt, lastUserAgent: 'another device' })
  render(
    <StrictMode>
      <ObservationFormClient slot={slot} existingObservation={{
        id: 'obs-1', walkCompletion: 'COMPLETED', completionComment: null, outcome: 'NOT_SIGHTED',
        notes: 'from the server', lat: 1.35, lng: 103.8, serverUpdatedAt, media: [], sightings: [],
      }} />
    </StrictMode>,
  )
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)) })
  expect(saveDraft).not.toHaveBeenCalled()
  expect(screen.queryByText('Use server version')).not.toBeInTheDocument()
})

// A change saved only on this device must still reach the server when the editor opens.
it('pushes a draft with local changes once when the editor opens', async () => {
  const serverUpdatedAt = '2026-10-25T00:00:00.123456+00:00'
  const server: Parameters<typeof ObservationFormClient>[0]['existingObservation'] = {
    id: 'obs-1', walkCompletion: 'COMPLETED', completionComment: null, outcome: 'NOT_SIGHTED',
    notes: 'from the server', lat: 1.35, lng: 103.8, serverUpdatedAt, media: [], sightings: [],
  }
  await putDraft(slot.id, { observationId: 'obs-1', clientDraftId: 'obs-1', walkCompletion: 'COMPLETED', outcome: 'NOT_SIGHTED', notes: 'typed offline', lat: 1.35, lng: 103.8, sightings: [] }, serverUpdatedAt)
  vi.mocked(getObservationMeta).mockResolvedValue({ observationId: 'obs-1', updatedAt: serverUpdatedAt, lastUserAgent: navigator.userAgent })
  render(<StrictMode><ObservationFormClient slot={slot} existingObservation={server} /></StrictMode>)
  await waitFor(() => expect(saveDraft).toHaveBeenCalled())
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
  expect(saveDraft).toHaveBeenCalledTimes(1)
  expect(vi.mocked(saveDraft).mock.calls[0][0].notes).toBe('typed offline')
})

// The bar must never say the server has the report when it rejected it.
it('does not claim Saved when the reconnect sync hits a conflict', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  await openEditor()
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  await within(bar()).findByText(/^Saved locally \d{2}:\d{2}$/)

  vi.mocked(saveDraft).mockResolvedValue({ error: 'CONFLICT' })
  vi.mocked(getObservationFull).mockResolvedValue({
    id: 'obs-1', walkCompletion: 'COMPLETED', completionComment: null, outcome: 'NOT_SIGHTED', notes: null,
    lat: null, lng: null, locationAccuracyM: null, serverUpdatedAt: '2026-10-25T02:00:00Z', sightings: [], media: [],
  })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  await act(async () => { window.dispatchEvent(new Event('online')) })
  await waitFor(() => expect(saveDraft).toHaveBeenCalled())
  await screen.findByText('Use server version')
  expect(within(bar()).queryByText(/^Saved \d{2}:\d{2}$/)).not.toBeInTheDocument()
  expect(within(bar()).getByText(/^Saved locally \d{2}:\d{2}$/)).toBeInTheDocument()
})

it('starts the retry wait again after a reconnect sync gets through', async () => {
  const retryDelays: number[] = []
  const realSetTimeout = window.setTimeout
  vi.spyOn(window, 'setTimeout').mockImplementation(((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
    if (delay !== undefined && delay >= 2000 && delay <= 30000 && delay !== 5000 && delay !== 3000) retryDelays.push(delay)
    return realSetTimeout(handler, delay, ...args)
  }) as typeof window.setTimeout)
  vi.mocked(saveDraft).mockRejectedValue(new TypeError('Failed to fetch'))
  await openEditor()
  const saveNow = async () => {
    const calls = vi.mocked(saveDraft).mock.calls.length
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(calls + 1))
    await waitFor(() => expect(within(bar()).getByRole('button', { name: 'Save Now' })).toBeEnabled())
  }
  await saveNow()
  await saveNow()
  expect(retryDelays).toEqual([2000, 4000])

  vi.mocked(saveDraft).mockResolvedValue(saved)
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  await act(async () => { window.dispatchEvent(new Event('offline')) })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  await act(async () => { window.dispatchEvent(new Event('online')) })
  await within(bar()).findByText(/^Saved \d{2}:\d{2}$/)

  vi.mocked(saveDraft).mockRejectedValue(new TypeError('Failed to fetch'))
  await saveNow()
  expect(retryDelays.at(-1)).toBe(2000)
})

it('replaces an old error with the save status once a save gets through', async () => {
  vi.mocked(submitObservation).mockResolvedValue({ error: 'Submission closed for this walk' })
  await openEditor({
    id: 'obs-1', walkCompletion: 'COMPLETED', completionComment: null, outcome: 'NOT_SIGHTED',
    notes: null, lat: 1.35, lng: 103.8, serverUpdatedAt: '2026-10-25T00:00:00Z', media: [], sightings: [],
  })
  fireEvent.click(within(bar()).getByRole('button', { name: 'Submit Report' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Submission closed for this walk')
  typeNotes('fixed it')
  expect(await within(bar()).findByText(/^Saved \d{2}:\d{2}$/, {}, { timeout: 3000 })).toBeInTheDocument()
})

// A retry outliving the editor would later write this stale form over a newer draft.
it('stops retrying once the editor is closed', async () => {
  vi.mocked(saveDraft).mockRejectedValue(new TypeError('Failed to fetch'))
  await openEditor()
  typeNotes('two adults')
  cleanup()
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 2500)) })
  expect(saveDraft).toHaveBeenCalledTimes(1)
})

// A retry landing mid-submit sent a second save with the same version and could abort the submit as a conflict.
it('holds automatic retries while the report is being submitted', async () => {
  vi.mocked(submitObservation).mockImplementation(() => new Promise(() => {}))
  await openEditor({
    id: 'obs-1', walkCompletion: 'COMPLETED', completionComment: null, outcome: 'NOT_SIGHTED',
    notes: null, lat: 1.35, lng: 103.8, serverUpdatedAt: '2026-10-25T00:00:00Z', media: [], sightings: [],
  })
  vi.mocked(saveDraft).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  fireEvent.click(within(bar()).getByRole('button', { name: 'Save Now' }))
  await within(bar()).findByText('Save failed. Retrying...')
  fireEvent.click(within(bar()).getByRole('button', { name: 'Submit Report' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(submitObservation).toHaveBeenCalled())
  const callsAtSubmit = vi.mocked(saveDraft).mock.calls.length
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 2500)) })
  expect(saveDraft).toHaveBeenCalledTimes(callsAtSubmit)
})
