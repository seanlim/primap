'use client'

import { useState } from 'react'
import { signOut as signOutAction } from '@/lib/actions/auth-actions'

export function useSignOut() {
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')

  const signOut = async () => {
    setIsSigningOut(true)
    setSignOutError('')

    try {
      await signOutAction()
    } catch (error) {
      // redirect() unwinds with NEXT_REDIRECT; that means sign-out worked.
      if (error instanceof Error && error.message.includes('NEXT_REDIRECT')) {
        return
      }
      console.error('Error signing out:', error)
      setSignOutError('Could not sign out. Please try again.')
      setIsSigningOut(false)
    }
  }

  return { isSigningOut, signOutError, signOut }
}
