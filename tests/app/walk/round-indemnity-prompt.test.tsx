import { act, fireEvent, render, screen } from '@testing-library/react'
import { RoundIndemnityPrompt } from '@/app/(app)/walk/round-indemnity-prompt'

const mockAcknowledge = vi.fn()
const mockRefresh = vi.fn()

vi.mock('@/lib/actions/indemnity-actions', () => ({
  acknowledgeRoundIndemnity: (...args: unknown[]) => mockAcknowledge(...args),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

const round = { id: 'round-a', name: 'Round A' }

describe('RoundIndemnityPrompt', () => {
  it('opens by itself for the round it is given', () => {
    render(<RoundIndemnityPrompt round={round} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Round A')
  })

  it('records the signature for that round and refreshes the page', async () => {
    mockAcknowledge.mockResolvedValue({ success: true })
    render(<RoundIndemnityPrompt round={round} />)

    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign and continue' }))
    })

    expect(mockAcknowledge).toHaveBeenCalledWith('round-a')
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('closes once the refreshed page reports the round as signed', () => {
    const { rerender } = render(<RoundIndemnityPrompt round={round} />)
    rerender(<RoundIndemnityPrompt round={null} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('stays closed when there is no round to sign', () => {
    render(<RoundIndemnityPrompt round={null} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
