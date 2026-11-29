import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { BottomNav } from '@/components/layout/bottom-nav'
import { signOut } from '@/lib/actions/auth-actions'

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

vi.mock('@/lib/actions/auth-actions', () => ({
  signOut: vi.fn(),
}))

const mockedSignOut = vi.mocked(signOut)

describe('BottomNav', () => {
  it('renders 4 nav items for non-admin', () => {
    render(<BottomNav isAdmin={false} />)
    expect(screen.getByText('Home')).toBeInTheDocument()
    expect(screen.getByText('Walks')).toBeInTheDocument()
    expect(screen.getByText('Reports')).toBeInTheDocument()
    expect(screen.getByText('Profile')).toBeInTheDocument()
    expect(screen.queryByText('Admin')).not.toBeInTheDocument()
  })

  it('renders 5 nav items for admin including Admin', () => {
    render(<BottomNav isAdmin={true} />)
    expect(screen.getByText('Home')).toBeInTheDocument()
    expect(screen.getByText('Walks')).toBeInTheDocument()
    expect(screen.getByText('Reports')).toBeInTheDocument()
    expect(screen.getByText('Profile')).toBeInTheDocument()
    expect(screen.getByText('Admin')).toBeInTheDocument()
  })

  it('active link has green class when pathname matches', () => {
    // usePathname returns '/home' from global setup
    render(<BottomNav isAdmin={false} />)
    const homeLink = screen.getByText('Home').closest('a')
    expect(homeLink?.className).toContain('text-green-600')
  })

  it('non-active links have gray class', () => {
    // usePathname returns '/home', so /walk should be inactive
    render(<BottomNav isAdmin={false} />)
    const walkLink = screen.getByText('Walks').closest('a')
    expect(walkLink?.className).toContain('text-gray-400')
  })

  it('shows a loading state while signing out', async () => {
    let finishSignOut: () => void = () => {}
    mockedSignOut.mockImplementation(() => new Promise<void>((resolve) => {
      finishSignOut = resolve
    }))

    render(<BottomNav isAdmin={false} />)
    const button = screen.getByRole('button', { name: 'Sign out' })
    fireEvent.click(button)

    expect(mockedSignOut).toHaveBeenCalledOnce()
    expect(button).toBeDisabled()

    await act(async () => {
      finishSignOut()
    })
  })

  it('shows an error when sign out fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockedSignOut.mockRejectedValue(new Error('network down'))

    render(<BottomNav isAdmin={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign out.')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled()
    consoleError.mockRestore()
  })
})
