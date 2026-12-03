'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { acknowledgeRoundIndemnity } from '@/lib/actions/indemnity-actions'
import { VolunteerIndemnityDialog } from '@/components/indemnity/volunteer-indemnity-form'

export function RoundIndemnityPrompt({ rounds }: { rounds: { id: string; name: string }[] }) {
  const [dismissedRoundIds, setDismissedRoundIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()
  const router = useRouter()

  const round = rounds.find(candidate => !dismissedRoundIds.includes(candidate.id))
  if (!round) return null

  const acknowledge = () => {
    setError('')
    startTransition(async () => {
      const result = await acknowledgeRoundIndemnity(round.id)
      if ('error' in result && result.error) {
        setError(result.error)
        return
      }
      router.refresh()
    })
  }

  return (
    <VolunteerIndemnityDialog
      key={round.id}
      open
      roundName={round.name}
      busy={isPending}
      error={error}
      onAcknowledge={acknowledge}
      onDismiss={() => {
        setError('')
        setDismissedRoundIds(current => [...current, round.id])
      }}
    />
  )
}
