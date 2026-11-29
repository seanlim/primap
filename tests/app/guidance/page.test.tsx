import { stubClaimsFromUser } from '@/tests/mocks/session'
import { render, screen } from '@testing-library/react'
import type { AnchorHTMLAttributes, ReactNode } from 'react'

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string
  children: ReactNode
}

const { mockSupabase, mockRedirect } = vi.hoisted(() => {
  const mockSupabase = {
    auth: {
      getUser: vi.fn(),
      getClaims: vi.fn(),
    },
  }
  const mockRedirect = vi.fn()
  return { mockSupabase, mockRedirect }
})

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: LinkProps) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => mockSupabase),
}))

vi.mock('next/navigation', async () => {
  const actual = await vi.importActual<typeof import('next/navigation')>('next/navigation')
  return {
    ...actual,
    redirect: (...args: unknown[]) => mockRedirect(...args),
  }
})

import GuidancePage from '@/app/(app)/guidance/page'

describe('GuidancePage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stubClaimsFromUser(mockSupabase.auth)
  })

  it('renders beginner guidance with volunteer terminology', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
    })

    render(await GuidancePage())

    expect(screen.getAllByText('Beginner Guide').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Getting started').length).toBe(2)
    expect(screen.getByRole('link', { name: /back to home/i })).toHaveAttribute('href', '/home')
    expect(screen.getAllByText(/join a walk/i).length).toBeGreaterThan(0)
    expect(screen.getByText('Browse the walks that are currently available and open one that still has space.')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/\bslots?\b/i)
    expect(screen.getByText('If you need to cancel, cancel as early as possible so another volunteer can take the place.')).toBeInTheDocument()
    expect(screen.getByText('Under 18? Your guardian needs to be added first')).toBeInTheDocument()
    expect(screen.getByText('Some rounds also need guardian workshop confirmation')).toBeInTheDocument()
    expect(screen.getByText('Add guardian details to join')).toBeInTheDocument()
    expect(screen.getByText('Want to write your report offline during the walk?')).toBeInTheDocument()
    expect(screen.getByText('Find the report for the walk.')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /reports/i }).some((link) => link.getAttribute('href') === '/report')).toBe(true)
    expect(screen.getByText('Mark completion status.')).toBeInTheDocument()
    expect(screen.getByText('Add sighting.')).toBeInTheDocument()
    expect(screen.getByText('Add additional notes.')).toBeInTheDocument()
    expect(screen.getByText('Seen an incident?')).toBeInTheDocument()
    expect(screen.getByText('How do I submit a report with no sighting?')).toBeInTheDocument()
    expect(screen.getAllByText('Still need help?').length).toBe(2)
    expect(screen.getByRole('navigation', { name: /chapters/i })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: /chapters/i })).toHaveTextContent('More help')
    expect(screen.getByRole('link', { name: '1. Join a walk' })).toHaveAttribute('href', '#1-join-a-walk')
    expect(screen.getByRole('link', { name: 'Still need help?' })).toHaveAttribute('href', '#still-need-help')
    expect(document.querySelectorAll('article hr').length).toBe(2)
    expect(screen.getByText('Submitted reports are read-only in the app. If you need a change after submitting, contact an admin.')).toBeInTheDocument()
    expect(screen.getByText('COMPLETED')).toBeInTheDocument()
    expect(screen.getByText('PARTIAL')).toBeInTheDocument()
    expect(screen.getByText('ABORTED')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /beginner guide pdf/i })).toHaveAttribute('href', '/primap_beginner_guide.pdf')
  })

  it('redirects unauthenticated users to login', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: null },
    })

    await GuidancePage()

    expect(mockRedirect).toHaveBeenCalledWith('/login')
  })
})
