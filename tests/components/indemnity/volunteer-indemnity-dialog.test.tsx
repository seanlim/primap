import { fireEvent, render, screen, within } from '@testing-library/react'
import { VolunteerIndemnityDialog } from '@/components/indemnity/volunteer-indemnity-form'

function renderDialog(overrides: Partial<Parameters<typeof VolunteerIndemnityDialog>[0]> = {}) {
  const props = {
    open: true,
    roundName: 'Round 2027A',
    busy: false,
    error: '',
    onAcknowledge: vi.fn(),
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

  // Signing is required to take part, so the only way out is leaving the page through the navigation.
  it('offers no way to close it without signing', () => {
    renderDialog()
    const dialog = screen.getByRole('dialog')

    fireEvent.keyDown(dialog, { key: 'Escape' })

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(dialog).getAllByRole('button').map(button => button.textContent)).toEqual(['Sign and continue'])
  })

  // Page content animates with a CSS transform, which would confine a fixed overlay to that content box.
  it('renders outside the page content so its backdrop covers the whole screen', () => {
    const { container } = render(
      <div style={{ transform: 'translateY(0)' }}>
        <VolunteerIndemnityDialog open roundName="Round 2027A" busy={false} error="" onAcknowledge={vi.fn()} />
      </div>
    )
    const dialog = screen.getByRole('dialog')
    expect(container).not.toContainElement(dialog)
    expect(document.body).toContainElement(dialog)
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
