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

const rounds = [{ id: 'round-a', name: 'Round A' }, { id: 'round-b', name: 'Round B' }]

describe('RoundIndemnityPrompt', () => {
  it('opens by itself for the first open round the volunteer has not signed', () => {
    render(<RoundIndemnityPrompt rounds={rounds} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Round A')
  })

  it('records the signature for that round and refreshes so the next unsigned round can follow', async () => {
    mockAcknowledge.mockResolvedValue({ success: true })
    render(<RoundIndemnityPrompt rounds={rounds} />)

    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign and continue' }))
    })

    expect(mockAcknowledge).toHaveBeenCalledWith('round-a')
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('asks for the next unsigned round once the refreshed page drops the signed one', () => {
    const { rerender } = render(<RoundIndemnityPrompt rounds={rounds} />)
    fireEvent.click(screen.getByRole('checkbox'))

    rerender(<RoundIndemnityPrompt rounds={[rounds[1]]} />)

    expect(screen.getByRole('dialog')).toHaveTextContent('Round B')
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })

  it('stays closed when every open round is signed', () => {
    render(<RoundIndemnityPrompt rounds={[]} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
