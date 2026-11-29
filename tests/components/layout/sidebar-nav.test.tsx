import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { SidebarNav } from '@/components/layout/sidebar-nav'
import { useAuth } from '@/lib/hooks/use-auth'
import { signOut } from '@/lib/actions/auth-actions'
import type { Profile } from '@/lib/types/supabase-helpers'

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/hooks/use-auth', () => ({
  useAuth: vi.fn(),
}))

vi.mock('@/lib/actions/auth-actions', () => ({
  signOut: vi.fn(),
}))

const mockedUseAuth = vi.mocked(useAuth)
const mockedSignOut = vi.mocked(signOut)

describe('SidebarNav', () => {
  it('shows Admin link when isAdmin is true', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      profile: null,
      loading: false,
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
    })

    render(<SidebarNav isAdmin={true} />)
    expect(screen.getByText('Admin Dashboard')).toBeInTheDocument()
  })

  it('hides Admin section when isAdmin is false', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      profile: null,
      loading: false,
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
    })

    render(<SidebarNav isAdmin={false} />)
    expect(screen.queryByText('Admin Dashboard')).not.toBeInTheDocument()
    expect(screen.queryByText('Admin')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /guide/i })).toHaveAttribute('href', '/guidance')
  })

  it('shows user avatar initial from full_name', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      profile: { full_name: 'Jane Doe', email: 'jane@example.com' } as Profile,
      loading: false,
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
    })

    render(<SidebarNav isAdmin={false} />)
    expect(screen.getByText('J')).toBeInTheDocument()
    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
  })

  it('shows ? when no profile info available', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      profile: null,
      loading: false,
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
    })

    render(<SidebarNav isAdmin={false} />)
    expect(screen.getByText('?')).toBeInTheDocument()
  })

  it('shows a loading state while signing out from the sidebar', async () => {
    let finishSignOut: () => void = () => {}
    mockedSignOut.mockImplementation(() => new Promise<void>((resolve) => {
      finishSignOut = resolve
    }))
    mockedUseAuth.mockReturnValue({
      user: null,
      profile: null,
      loading: false,
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
    })

    render(<SidebarNav isAdmin={false} />)
    const button = screen.getByRole('button', { name: 'Sign out' })
    fireEvent.click(button)

    expect(mockedSignOut).toHaveBeenCalledOnce()
    expect(button).toBeDisabled()

    await act(async () => {
      finishSignOut()
    })
  })

  it('shows an error when sidebar sign out fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockedSignOut.mockRejectedValue(new Error('network down'))
    mockedUseAuth.mockReturnValue({
      user: null,
      profile: null,
      loading: false,
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
    })

    render(<SidebarNav isAdmin={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign out.')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled()
    consoleError.mockRestore()
  })
})
