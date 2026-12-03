import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { RoundParticipantsClient } from '@/app/(app)/admin/rounds/[roundId]/participants/participants-client'

const mockAcknowledge = vi.fn()
const mockRefresh = vi.fn()
const mockShowToast = vi.fn()

vi.mock('@/lib/actions/guardian-actions', () => ({
  acknowledgeGuardianAssignment: (...args: unknown[]) => mockAcknowledge(...args),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }))
vi.mock('@/components/ui/toast', () => ({ useToast: () => ({ showToast: mockShowToast }) }))

type Participant = ComponentProps<typeof RoundParticipantsClient>['participants'][number]

function participant(overrides: Partial<Participant> = {}): Participant {
  return {
    userId: 'minor-1',
    name: 'Mia Minor',
    email: 'mia@example.com',
    guardianName: 'Pat Guardian',
    guardianEmail: 'pat@example.com',
    guardianPhone: '+6591234567',
    accompanimentAcknowledged: true,
    guardianAccount: null,
    assignmentAcknowledgedAt: null,
    ...overrides,
  }
}

function renderParticipants(participants: Participant[]) {
  render(<RoundParticipantsClient roundId="round-1" participants={participants} />)
  return screen.getByRole('region', { name: 'Mia Minor' })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('RoundParticipantsClient', () => {
  it('shows the guardian details the volunteer entered without letting admins edit them', () => {
    const card = renderParticipants([participant()])
    expect(within(card).getByText('Pat Guardian')).toBeInTheDocument()
    expect(within(card).getByText('pat@example.com')).toBeInTheDocument()
    expect(within(card).queryByRole('textbox')).toBeNull()
  })

  it('blocks acknowledgement until the guardian has created an account', () => {
    const card = renderParticipants([participant()])
    expect(within(card).getByText('No Primap account with this email yet')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Acknowledge guardian assignment' })).toBeDisabled()
  })

  it('acknowledges the assignment once the guardian account exists', async () => {
    mockAcknowledge.mockResolvedValueOnce({ success: true })
    const card = renderParticipants([participant({ guardianAccount: { name: 'Pat G', status: 'ACTIVE' } })])

    expect(within(card).getByText('Guardian account exists: Pat G (ACTIVE)')).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Acknowledge guardian assignment' }))
    })

    expect(mockAcknowledge).toHaveBeenCalledWith('round-1', 'minor-1', true)
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('lets an admin withdraw an acknowledgement', async () => {
    mockAcknowledge.mockResolvedValueOnce({ success: true })
    const card = renderParticipants([participant({
      guardianAccount: { name: 'Pat G', status: 'ACTIVE' },
      assignmentAcknowledgedAt: '2026-04-02T00:00:00Z',
    })])

    expect(within(card).getByText('Guardian assignment acknowledged')).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Withdraw acknowledgement' }))
    })

    expect(mockAcknowledge).toHaveBeenCalledWith('round-1', 'minor-1', false)
  })

  it('shows the error when acknowledgement fails', async () => {
    mockAcknowledge.mockResolvedValueOnce({ error: 'The guardian has not created a Primap account with this email yet.' })
    const card = renderParticipants([participant({ guardianAccount: { name: 'Pat G', status: 'ACTIVE' } })])
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Acknowledge guardian assignment' }))
    })
    expect(mockShowToast).toHaveBeenCalledWith('The guardian has not created a Primap account with this email yet.', 'error')
  })

  it('explains when the minor has not named a guardian yet', () => {
    const card = renderParticipants([participant({ guardianName: '', guardianEmail: '', guardianPhone: '', accompanimentAcknowledged: false })])
    expect(within(card).getByText('Guardian details not saved yet')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })
})
