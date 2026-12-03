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

const PAT_ACCOUNT = { name: 'Pat G', email: 'pat@example.com', phone: '+6598765432', status: 'ACTIVE' }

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
    const entered = within(card).getByRole('region', { name: 'Entered by the volunteer' })
    expect(within(entered).getByText('Pat Guardian')).toBeInTheDocument()
    expect(within(entered).getByText('pat@example.com')).toBeInTheDocument()
    expect(within(entered).getByText('+65 9123 4567')).toBeInTheDocument()
    expect(within(card).queryByRole('textbox')).toBeNull()
  })

  // Admins compare what the minor typed with the real account before vouching for the guardian.
  it('shows the matching Primap account beside the entered details so an admin can compare them', () => {
    const card = renderParticipants([participant({ guardianAccount: PAT_ACCOUNT })])
    const account = within(card).getByRole('region', { name: 'Primap account' })
    expect(within(account).getByText('Pat G')).toBeInTheDocument()
    expect(within(account).getByText('pat@example.com')).toBeInTheDocument()
    expect(within(account).getByText('+65 9876 5432')).toBeInTheDocument()
    expect(within(account).getByText('ACTIVE')).toBeInTheDocument()
  })

  it('says when the guardian account has no phone number', () => {
    const card = renderParticipants([participant({ guardianAccount: { ...PAT_ACCOUNT, phone: '' } })])
    const account = within(card).getByRole('region', { name: 'Primap account' })
    expect(within(account).getByText('Not provided')).toBeInTheDocument()
  })

  it('blocks acknowledgement until the guardian has created an account', () => {
    const card = renderParticipants([participant()])
    const account = within(card).getByRole('region', { name: 'Primap account' })
    expect(within(account).getByText('No Primap account with this email yet')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Acknowledge guardian assignment' })).toBeDisabled()
  })

  it('acknowledges the assignment once the guardian account exists', async () => {
    mockAcknowledge.mockResolvedValueOnce({ success: true })
    const card = renderParticipants([participant({ guardianAccount: PAT_ACCOUNT })])

    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Acknowledge guardian assignment' }))
    })

    expect(mockAcknowledge).toHaveBeenCalledWith('round-1', 'minor-1', true)
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('lets an admin withdraw an acknowledgement', async () => {
    mockAcknowledge.mockResolvedValueOnce({ success: true })
    const card = renderParticipants([participant({
      guardianAccount: PAT_ACCOUNT,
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
    const card = renderParticipants([participant({ guardianAccount: PAT_ACCOUNT })])
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Acknowledge guardian assignment' }))
    })
    expect(mockShowToast).toHaveBeenCalledWith('The guardian has not created a Primap account with this email yet.', 'error')
  })

  describe('search', () => {
    const roster = [
      participant(),
      participant({ userId: 'minor-2', name: 'Noah Young', email: 'noah@example.com' }),
    ]

    function search(text: string) {
      fireEvent.change(screen.getByRole('searchbox', { name: 'Search by name or email' }), { target: { value: text } })
    }

    it('narrows the list by volunteer name, ignoring case', () => {
      render(<RoundParticipantsClient roundId="round-1" participants={roster} />)
      search('noah')
      expect(screen.getByRole('region', { name: 'Noah Young' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Mia Minor' })).toBeNull()
    })

    it('narrows the list by volunteer email', () => {
      render(<RoundParticipantsClient roundId="round-1" participants={roster} />)
      search('mia@')
      expect(screen.getByRole('region', { name: 'Mia Minor' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Noah Young' })).toBeNull()
    })

    it('says so when nobody matches', () => {
      render(<RoundParticipantsClient roundId="round-1" participants={roster} />)
      search('zzz')
      expect(screen.getByText('No matching participants')).toBeInTheDocument()
    })
  })

  it('explains when the minor has not named a guardian yet', () => {
    const card = renderParticipants([participant({ guardianName: '', guardianEmail: '', guardianPhone: '', accompanimentAcknowledged: false })])
    expect(within(card).getByText('Guardian details not saved yet')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })
})
