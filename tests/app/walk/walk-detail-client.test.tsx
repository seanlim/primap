import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { WalkDetailClient } from '@/app/(app)/walk/[walkId]/walk-detail-client'

const mockJoinWalk = vi.fn()
const mockGetWalkLateCancellationStatus = vi.fn()
const mockCancelWalk = vi.fn()
const mockShowToast = vi.fn()
const mockAcknowledgeIndemnity = vi.fn()
const mockSaveGuardianDetails = vi.fn()

vi.mock('@/lib/actions/guardian-actions', () => ({
  saveRoundGuardianDetails: (...args: unknown[]) => mockSaveGuardianDetails(...args),
}))

vi.mock('@/lib/actions/indemnity-actions', () => ({
  acknowledgeRoundIndemnity: (...args: unknown[]) => mockAcknowledgeIndemnity(...args),
}))

vi.mock('@/lib/actions/walk-actions', () => ({
  joinWalk: (...args: unknown[]) => mockJoinWalk(...args),
  getWalkLateCancellationStatus: (...args: unknown[]) => mockGetWalkLateCancellationStatus(...args),
  cancelWalk: (...args: unknown[]) => mockCancelWalk(...args),
}))

vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}))

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function renderWalkDetail(overrides: Partial<ComponentProps<typeof WalkDetailClient>> = {}) {
  return render(
    <WalkDetailClient
      walk={{
        id: 'slot-1',
        roundId: 'round-1',
        locationName: 'Bukit Timah',
        walkDate: '2099-04-15',
        startTime: '08:00',
        endTime: '10:00',
        maxVolunteers: 3,
        notes: null,
        roundName: 'Round A',
        joinBlockedInfo: null,
      }}
      members={[]}
      isJoined={false}
      isFull={false}
      currentUserId="user-1"
      hasSubmittedReport={false}
      {...overrides}
    />
  )
}

describe('WalkDetailClient', () => {
  it('shows "Joining..." while join request is pending', async () => {
    const deferred = createDeferred<{ success: true }>()
    mockJoinWalk.mockReturnValueOnce(deferred.promise)

    renderWalkDetail()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Join Walk' }))
      await Promise.resolve()
    })

    expect(screen.getByRole('button', { name: 'Joining...' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel Participation' })).not.toBeInTheDocument()

    await act(async () => {
      deferred.resolve({ success: true })
      await Promise.resolve()
    })
  })

  it('shows "Cancelling..." while cancel request is pending', async () => {
    const deferred = createDeferred<{ success: true }>()
    mockGetWalkLateCancellationStatus.mockResolvedValueOnce({ isLateCancellation: false })
    mockCancelWalk.mockReturnValueOnce(deferred.promise)

    renderWalkDetail({
      isJoined: true,
      members: [{
        userId: 'user-1',
        fullName: 'June',
        email: 'june@example.com',
        joinedAt: '2099-04-01T08:00:00.000Z',
      }],
    })
    
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Participation' }))
    expect(screen.getByRole('button', { name: 'Cancelling...' })).toBeInTheDocument()
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByRole('button', { name: 'Cancel Participation' })).toBeInTheDocument()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, Cancel' }))
      await Promise.resolve()
    })

    expect(screen.getByRole('button', { name: 'Cancelling...' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join Walk' })).not.toBeInTheDocument()

    await act(async () => {
      deferred.resolve({ success: true })
      await Promise.resolve()
    })
  })

  it('shows submitted-report cancellation lock message instead of the cancel button', () => {
    renderWalkDetail({
      isJoined: true,
      hasSubmittedReport: true,
      members: [{
        userId: 'user-1',
        fullName: 'June',
        email: 'june@example.com',
        joinedAt: '2099-04-01T08:00:00.000Z',
      }],
    })

    expect(screen.getByText("You can't cancel this walk after submitting your report.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel Participation' })).not.toBeInTheDocument()
  })

  // Regression: clicking "Yes, Cancel" twice in rapid succession used to fire
  // two concurrent cancelWalk requests. Two-layered defense:
  //   1. UI: dialog's busy prop disables both confirm/cancel buttons mid-flight.
  //   2. Logic: a synchronous cancellingRef gate in confirmCancel prevents
  //      the underlying server action from firing twice even if the button's
  //      disabled state is bypassed (e.g., keyboard event, browser quirk).
  it('disables the cancel-confirm button while a cancellation is in flight', async () => {
    // Reset mock state — other tests in this file share mockCancelWalk and
    // there's no beforeEach(clearAllMocks) at the top level.
    mockGetWalkLateCancellationStatus.mockResolvedValueOnce({ isLateCancellation: false })
    mockCancelWalk.mockClear()

    const deferred = createDeferred<{ success: true }>()
    mockCancelWalk.mockReturnValueOnce(deferred.promise)

    renderWalkDetail({
      isJoined: true,
      members: [{
        userId: 'user-1',
        fullName: 'June',
        email: 'june@example.com',
        joinedAt: '2099-04-01T08:00:00.000Z',
      }],
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Participation' }))
      await Promise.resolve()
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, Cancel' }))
      await Promise.resolve()
    })

    // Both confirm and cancel buttons inside the dialog are disabled while
    // the cancel request is mid-flight, blocking double-clicks at the UI layer.
    expect(screen.getByRole('button', { name: 'Yes, Cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Keep' })).toBeDisabled()
    // The first click correctly fired exactly one cancelWalk call.
    expect(mockCancelWalk).toHaveBeenCalledTimes(1)

    await act(async () => {
      deferred.resolve({ success: true })
      await Promise.resolve()
    })
  })

  it('requires a reason in the late cancellation dialog', async () => {
    mockGetWalkLateCancellationStatus.mockResolvedValueOnce({ isLateCancellation: true })

    renderWalkDetail({
      isJoined: true,
      members: [{
        userId: 'user-1',
        fullName: 'June',
        email: 'june@example.com',
        joinedAt: '2099-04-01T08:00:00.000Z',
      }],
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Participation' }))
      await Promise.resolve()
    })

    expect(screen.getByText('Reason for late cancellation')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yes, Cancel' })).toBeDisabled()

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Work emergency' },
    })

    expect(screen.getByRole('button', { name: 'Yes, Cancel' })).not.toBeDisabled()
  })

  it('passes the late cancellation reason to cancelWalk', async () => {
    mockGetWalkLateCancellationStatus.mockResolvedValueOnce({ isLateCancellation: true })
    mockCancelWalk.mockClear()
    mockCancelWalk.mockResolvedValueOnce({ success: true })

    renderWalkDetail({
      isJoined: true,
      members: [{
        userId: 'user-1',
        fullName: 'June',
        email: 'june@example.com',
        joinedAt: '2099-04-01T08:00:00.000Z',
      }],
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Participation' }))
      await Promise.resolve()
    })

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Work emergency' },
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, Cancel' }))
      await Promise.resolve()
    })

    expect(mockCancelWalk).toHaveBeenCalledWith('slot-1', 'Work emergency')
  })

  it('keeps non-late cancellation confirmation reason-free', async () => {
    mockGetWalkLateCancellationStatus.mockResolvedValueOnce({ isLateCancellation: false })
    
    renderWalkDetail({
      isJoined: true,
      members: [{
        userId: 'user-1',
        fullName: 'June',
        email: 'june@example.com',
        joinedAt: '2099-04-01T08:00:00.000Z',
      }],
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Participation' }))
      await Promise.resolve()
    })

    expect(screen.queryByText('Reason for late cancellation')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yes, Cancel' })).not.toBeDisabled()
  })

  it('shows clearer blocked join status and explanation', () => {
    renderWalkDetail({
      walk: {
        id: 'slot-1',
        roundId: 'round-1',
        locationName: 'Bukit Timah',
        walkDate: '2099-04-15',
        startTime: '08:00',
        endTime: '10:00',
        maxVolunteers: 3,
        notes: null,
        roundName: 'Round A',
        joinBlockedInfo: {
          label: 'Round Closed',
          description: 'This survey round is no longer open for volunteer signup.',
        },
      },
    })

    expect(screen.getByRole('button', { name: 'Round Closed' })).toBeDisabled()
    expect(screen.getByText('This survey round is no longer open for volunteer signup.')).toBeInTheDocument()
  })

  it('shows a profile CTA instead of the join button when a phone is missing', () => {
    renderWalkDetail({ missingPhone: true })

    expect(screen.getByRole('link', { name: 'Add phone number to join' })).toHaveAttribute(
      'href',
      '/profile?phone=required'
    )
    expect(screen.queryByRole('button', { name: 'Join Walk' })).not.toBeInTheDocument()
    expect(screen.getByText('A phone number is required so organisers can reach you in an emergency.')).toBeInTheDocument()
  })

  describe('round indemnity form', () => {
    it('asks for the indemnity form instead of joining when the volunteer has not signed for this round', () => {
      renderWalkDetail({ needsIndemnity: true })
      expect(screen.queryByRole('button', { name: 'Join Walk' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Sign indemnity form to join' }))
      expect(screen.getByRole('dialog', { name: 'Volunteer Acknowledgement and Indemnity Form' })).toHaveTextContent('Round A')
    })

    it('signs for the round and then joins the walk in one step', async () => {
      mockAcknowledgeIndemnity.mockResolvedValueOnce({ success: true })
      mockJoinWalk.mockResolvedValueOnce({ success: true })
      renderWalkDetail({ needsIndemnity: true })

      fireEvent.click(screen.getByRole('button', { name: 'Sign indemnity form to join' }))
      fireEvent.click(screen.getByRole('checkbox', { name: /I have read, understood and agree/ }))
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Sign and continue' }))
      })

      expect(mockAcknowledgeIndemnity).toHaveBeenCalledWith('round-1')
      expect(mockJoinWalk).toHaveBeenCalledWith('slot-1')
    })

    it('does not join when signing fails', async () => {
      mockAcknowledgeIndemnity.mockResolvedValueOnce({ error: 'This survey round is not open for sign-up.' })
      mockJoinWalk.mockClear()
      renderWalkDetail({ needsIndemnity: true })

      fireEvent.click(screen.getByRole('button', { name: 'Sign indemnity form to join' }))
      fireEvent.click(screen.getByRole('checkbox', { name: /I have read, understood and agree/ }))
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Sign and continue' }))
      })

      expect(screen.getByText('This survey round is not open for sign-up.')).toBeInTheDocument()
      expect(mockJoinWalk).not.toHaveBeenCalled()
    })

    it('shows a minor the guardian form after signing, before any join', async () => {
      mockAcknowledgeIndemnity.mockResolvedValueOnce({ success: true })
      mockJoinWalk.mockClear()
      renderWalkDetail({ needsIndemnity: true, isMinor: true })

      fireEvent.click(screen.getByRole('button', { name: 'Sign indemnity form to join' }))
      fireEvent.click(screen.getByRole('checkbox', { name: /I have read, understood and agree/ }))
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Sign and continue' }))
      })

      expect(screen.getByText('Guardian details for this round')).toBeInTheDocument()
      expect(mockJoinWalk).not.toHaveBeenCalled()
    })
  })

  describe('minor guardian acknowledgement', () => {
    const savedGuardian = {
      guardianName: 'Pat Guardian',
      guardianEmail: 'pat@example.com',
      guardianPhone: '',
      accompanimentAcknowledged: true,
      assignmentAcknowledged: false,
    }

    it('tells a minor to wait for an admin to acknowledge their guardian instead of offering to join', () => {
      renderWalkDetail({ isMinor: true, guardianDetails: savedGuardian })
      expect(screen.getByText('Waiting for an admin to acknowledge your guardian')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Join Walk' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Update guardian details' })).toBeInTheDocument()
    })

    it('lets a minor join once the admin has acknowledged their guardian', () => {
      renderWalkDetail({ isMinor: true, guardianDetails: { ...savedGuardian, assignmentAcknowledged: true } })
      expect(screen.getByRole('button', { name: 'Join Walk' })).toBeEnabled()
    })

    it('saves new guardian details without joining while acknowledgement is pending', async () => {
      mockSaveGuardianDetails.mockResolvedValueOnce({ success: true, assignmentAcknowledged: false })
      mockJoinWalk.mockClear()
      renderWalkDetail({ isMinor: true })

      fireEvent.change(screen.getByLabelText('Guardian name'), { target: { value: 'Pat Guardian' } })
      fireEvent.change(screen.getByLabelText('Guardian email'), { target: { value: 'pat@example.com' } })
      fireEvent.click(screen.getByRole('checkbox'))
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Save guardian details' }))
      })

      expect(mockSaveGuardianDetails).toHaveBeenCalled()
      expect(mockJoinWalk).not.toHaveBeenCalled()
      expect(mockShowToast).toHaveBeenCalledWith(
        'Guardian details saved. We emailed your guardian; an admin will acknowledge them once their account exists.',
        'info'
      )
    })
  })
})
