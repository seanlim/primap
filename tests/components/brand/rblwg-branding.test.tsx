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
  ['app sidebar', () => render(<SidebarNav isAdmin={false} />), 'rblwg-logo-white.png'],
])('shows the RBLWG logo on the %s', (_surface, renderSurface, file) => {
  renderSurface()
  const logo = screen.getByRole('img', { name: LOGO_NAME })
  expect(decodeURIComponent(logo.getAttribute('src') ?? '')).toContain(`/brand/${file}`)
  expect(screen.getAllByText(/Raffles(’|')? Banded Langur Working Group/).length).toBeGreaterThan(0)
})
