import { render, screen } from '@testing-library/react'
import GettingStartedPage from '@/app/getting-started/page'

describe('GettingStartedPage', () => {
  it('shows only the before-you-start chapter and a sign-in route', () => {
    render(<GettingStartedPage />)

    expect(screen.getByRole('heading', { level: 1, name: 'Getting started with Primap' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: /before you start/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Create your account' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Wait for approval' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Complete your profile' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Under 18? Add a guardian' })).toBeInTheDocument()

    expect(screen.queryByText('Find and join a walk')).toBeNull()
    expect(screen.getAllByRole('link', { name: /sign in or sign up/i }).length).toBeGreaterThan(0)
  })
})
