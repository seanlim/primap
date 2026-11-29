'use client'

import { useCallback, useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    [query]
  )

  const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query])

  // Hydration uses the server snapshot so both sides render the same tree.
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}

export function useIsDesktop() {
  return useMediaQuery('(min-width: 768px)')
}
