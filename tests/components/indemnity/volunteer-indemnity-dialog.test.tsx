import { fireEvent, render, screen, within } from '@testing-library/react'
import { VolunteerIndemnityDialog } from '@/components/indemnity/volunteer-indemnity-form'

function renderDialog(overrides: Partial<Parameters<typeof VolunteerIndemnityDialog>[0]> = {}) {
  const props = {
    open: true,
    roundName: 'Round 2027A',
    busy: false,
    error: '',
    onAcknowledge: vi.fn(),
    onDismiss: vi.fn(),
    ...overrides,
  }
  render(<VolunteerIndemnityDialog {...props} />)
  return props
}

describe('VolunteerIndemnityDialog', () => {
  it('presents every term of the form as a bullet point for the named round', () => {
    renderDialog()
    const dialog = screen.getByRole('dialog', { name: 'Volunteer Acknowledgement and Indemnity Form' })
    expect(within(dialog).getByText(/Round 2027A/)).toBeInTheDocument()
    const terms = within(dialog).getAllByRole('listitem')
    expect(terms).toHaveLength(7)
    expect(terms[0]).toHaveTextContent('My participation in this Programme is entirely voluntary.')
    expect(terms[6]).toHaveTextContent('Parks & Trees Act 2017, NParks Trail Etiquette, and Wildlife Act 2020')
  })

  it('cannot be signed until the volunteer ticks the acknowledgement', () => {
    const props = renderDialog()
    const sign = screen.getByRole('button', { name: 'Sign and continue' })
    expect(sign).toBeDisabled()

    fireEvent.click(screen.getByRole('checkbox', { name: /I have read, understood and agree/ }))
    fireEvent.click(sign)

    expect(props.onAcknowledge).toHaveBeenCalledTimes(1)
  })

  it('lets the volunteer close it without signing', () => {
    const props = renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(props.onDismiss).toHaveBeenCalledTimes(1)
    expect(props.onAcknowledge).not.toHaveBeenCalled()
  })

  it('shows a failed signing attempt', () => {
    renderDialog({ error: 'This survey round is not open for sign-up.' })
    expect(screen.getByText('This survey round is not open for sign-up.')).toBeInTheDocument()
  })

  it('renders nothing while closed', () => {
    renderDialog({ open: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
