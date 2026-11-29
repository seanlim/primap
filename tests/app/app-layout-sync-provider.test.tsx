import { render, waitFor, cleanup } from '@testing-library/react'
import { useEffect, type ReactNode } from 'react'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'

const { mockHeaders } = vi.hoisted(() => ({
  mockHeaders: vi.fn(async () => ({ get: (key: string) => (key === 'x-pathname' ? '/home' : null) })),
}))

vi.mock('next/headers', () => ({ headers: mockHeaders }))

vi.mock('@/lib/supabase/session', () => ({
  requireSession: vi.fn(async () => ({})),
  getCurrentProfile: vi.fn(async () => ({
    profile: { role: 'VOLUNTEER', status: 'ACTIVE', phone_number: '91234567' },
    error: null,
  })),
}))

vi.mock('@/components/layout/app-shell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock('@/components/ui/toast', () => ({
  ToastProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock('@/lib/offline/sync-engine', () => ({ processOutbox: vi.fn(async () => 0) }))
vi.mock('@/lib/offline/db', () => ({ getOutboxItems: vi.fn(async () => []) }))

import AppLayout from '@/app/(app)/layout'
import { useSyncStatus } from '@/lib/offline/sync-status'
import { processOutbox } from '@/lib/offline/sync-engine'

// probe: runs a sync from inside the layout's context
function SyncProbe() {
  const { syncNow } = useSyncStatus()
  useEffect(() => {
    void syncNow()
  }, [syncNow])
  return null
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('mounts SyncStatusProvider so the outbox drains app-wide', async () => {
  render(await AppLayout({ children: <SyncProbe /> }))

  await waitFor(() => {
    expect(processOutbox).toHaveBeenCalledOnce()
  })
})
