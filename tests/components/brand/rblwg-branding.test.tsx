import { render, screen } from '@testing-library/react'
import LoginPage from '@/app/(auth)/login/page'
import GettingStartedPage from '@/app/getting-started/page'
import { SidebarNav } from '@/components/layout/sidebar-nav'

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { signUp: vi.fn(), signInWithPassword: vi.fn() } }),
}))

vi.mock('@/lib/hooks/use-auth', () => ({
  useAuth: () => ({ user: null, profile: null, loading: false, signOut: vi.fn(), refreshProfile: vi.fn() }),
}))

vi.mock('@/lib/actions/auth-actions', () => ({ signOut: vi.fn() }))

vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const LOGO_NAME = "Raffles' Banded Langur Working Group logo"

// RBLWG owns Primap, so every entry point a volunteer sees credits the organisation.
it.each([
  ['login page', () => render(<LoginPage />), 'rblwg-logo.png'],
  ['getting-started page', () => render(<GettingStartedPage />), 'rblwg-logo.png'],
  ['app sidebar', () => render(<SidebarNav isAdmin={false} />), 'rblwg-logo.png'],
])('shows the RBLWG logo on the %s', (_surface, renderSurface, file) => {
  renderSurface()
  const logo = screen.getByRole('img', { name: LOGO_NAME })
  expect(decodeURIComponent(logo.getAttribute('src') ?? '')).toContain(`/brand/${file}`)
})

// The logo completes the sentence "Primate Survey Platform by ...", so it must come after the tagline.
it('credits RBLWG on the login page as "Primap, Primate Survey Platform by" followed by the logo', () => {
  render(<LoginPage />)
  const title = screen.getByText('Primap')
  const tagline = screen.getByText('Primate Survey Platform by')
  const logo = screen.getByRole('img', { name: LOGO_NAME })

  expect(title.compareDocumentPosition(tagline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(tagline.compareDocumentPosition(logo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

// The green sidebar header cannot carry the logo legibly, so it sits on white above the account footer.
it('shows the RBLWG logo at the foot of the sidebar, between the navigation and the account controls', () => {
  render(<SidebarNav isAdmin={false} />)
  const lastNavLink = screen.getByRole('link', { name: 'Profile' })
  const logo = screen.getByRole('img', { name: LOGO_NAME })
  const signOut = screen.getByRole('button', { name: 'Sign out' })

  expect(screen.getByText('Primate Survey Platform')).toBeInTheDocument()
  expect(lastNavLink.compareDocumentPosition(logo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(logo.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
