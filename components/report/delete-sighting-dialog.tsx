'use client'

import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { getSpeciesDisplayName } from '@/lib/constants/species'

interface DeleteSightingDialogProps {
  index: number | null
  sighting: { species: string; speciesOther: string } | undefined
  onConfirm: (index: number) => void
  onCancel: () => void
}

export function DeleteSightingDialog({ index, sighting, onConfirm, onCancel }: DeleteSightingDialogProps) {
  const species = sighting ? getSpeciesDisplayName(sighting.species, sighting.speciesOther) ?? 'no species' : ''
  return (
    <ConfirmationDialog
      open={index !== null && sighting !== undefined}
      title="Delete sighting?"
      message={index === null ? '' : `Sighting #${index + 1} (${species}) and everything entered for it, including photos, will be removed.`}
      confirmLabel="Delete"
      destructive
      onConfirm={() => {
        if (index !== null) onConfirm(index)
      }}
      onCancel={onCancel}
    />
  )
}
