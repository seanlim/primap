import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }))

vi.mock('@/lib/actions/observation-actions', () => ({
  submitObservation: vi.fn(async () => ({ error: 'should not have been called' })),
}))

vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ showToast }),
}))

vi.mock('@/components/report/media-gallery', () => ({
  MediaGallery: () => <div data-testid="media-gallery" />,
}))

vi.mock('@/app/(app)/report/[walkId]/incident-modal', () => ({
  IncidentModal: () => <div data-testid="incident-modal" />,
}))

// two photos from offline editing are still queued on this device
vi.mock('@/lib/offline/db', () => ({
  getQueuedMediaCountForWalk: vi.fn(async () => 2),
}))

import { GroupViewClient } from '@/app/(app)/report/[walkId]/group-view-client'
import { submitObservation } from '@/lib/actions/observation-actions'

const defaultSlot = {
  id: 'slot-1',
  locationName: 'MacRitchie Trail',
  walkDate: '2026-11-28',
  startTime: '08:00:00',
  endTime: '10:00:00',
  roundName: 'Round 1',
}

const draftObservation = {
  id: 'obs-1',
  userId: 'user-1',
  userName: 'Alice',
  walkCompletion: 'COMPLETED',
  completionComment: null,
  outcome: 'NOT_SIGHTED',
  notes: null,
  lat: 1.36,
  lng: 103.83,
  status: 'DRAFT',
  submittedAt: null,
  sightings: [],
  media: [],
}

const defaultMembers = [
  {
    userId: 'user-1',
    fullName: 'Alice',
    email: 'alice@test.com',
    attendance: null,
    attendanceMarkedAt: null,
    requiresGuardian: false,
    guardianPresent: null,
  },
]

beforeEach(() => {
  vi.clearAllMocks()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('blocks submit from the group view while photos are still queued', async () => {
  render(
    <GroupViewClient
      slot={defaultSlot}
      observation={draftObservation}
      members={defaultMembers}
      incidents={[]}
      currentUserId="user-1"
      canReportIncident={false}
      canMarkAttendance={false}
    />
  )

  fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
  await screen.findByText(/Submit this report\?/i)

  const submitButtons = screen.getAllByRole('button', { name: 'Submit' })
  fireEvent.click(submitButtons[submitButtons.length - 1])

  await waitFor(() => {
    expect(submitObservation).not.toHaveBeenCalled()
  })
  expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/queued/i))
})
