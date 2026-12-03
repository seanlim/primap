'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

// Change the form's wording here; every place volunteers sign it renders this.
export const VOLUNTEER_INDEMNITY_TITLE = 'Volunteer Acknowledgement and Indemnity Form'

const INDEMNITY_INTRO = 'In consideration of the opportunity for me to participate in this citizen science programme ("Programme") for Raffles\' banded langurs in Singapore:'

const INDEMNITY_TERMS = [
  'My participation in this Programme is entirely voluntary.',
  'I am committed, to the best of my ability, to volunteer at least six times/slots during the six-month survey period in this current round.',
  'During my period of voluntary service, I confirm that I shall not be paid any travel allowance, wages or salary.',
  'I recognise that there may be certain inherent risks in the voluntary activities, and I assume full responsibility for any personal injury I may incur, and release and discharge the organiser(s) and all parties involved in the Raffles\' Banded Langur Working Group from responsibility for any loss, bodily injury, mishap, accident and/or loss of life arising directly or indirectly, as a result of, or, in connection with my participation as a volunteer.',
  'The organiser(s) and the Raffles\' Banded Langur Working Group shall not be held liable for any medical or insurance coverage during the period of volunteering.',
  'Before the end of this survey period, I will not disclose the data (whether orally or in writing, text, drawings, photographs, graphics, presentations or any other form whatsoever) at any time or to anyone.',
  'I will observe the rules and regulations of the Parks & Trees Act 2017, NParks Trail Etiquette, and Wildlife Act 2020 which include not causing harm or stress to wildlife.',
]

const AGREEMENT_LABEL = 'I have read, understood and agree to the terms above for this survey round.'

export function VolunteerIndemnityForm({
  agreed,
  onAgreedChange,
  disabled = false,
}: {
  agreed: boolean
  onAgreedChange: (agreed: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="space-y-3 text-sm text-gray-700">
      <p>{INDEMNITY_INTRO}</p>
      <ul className="list-disc space-y-2 pl-5">
        {INDEMNITY_TERMS.map(term => <li key={term}>{term}</li>)}
      </ul>
      <label className="flex items-start gap-2 rounded-lg bg-green-50 p-3 font-medium text-gray-900">
        <input
          type="checkbox"
          checked={agreed}
          disabled={disabled}
          onChange={event => onAgreedChange(event.target.checked)}
          className="mt-0.5 rounded border-gray-300 text-green-600 focus:ring-green-500"
        />
        <span>{AGREEMENT_LABEL}</span>
      </label>
    </div>
  )
}

interface VolunteerIndemnityDialogProps {
  open: boolean
  roundName: string
  busy: boolean
  error: string
  onAcknowledge: () => void
}

const subscribeToNothing = () => () => {}

export function VolunteerIndemnityDialog({ open, ...props }: VolunteerIndemnityDialogProps) {
  // The server has no document to portal into, so the dialog appears once the page hydrates.
  const isClient = useSyncExternalStore(subscribeToNothing, () => true, () => false)
  // Mounting only while open gives each opening a fresh, unticked agreement.
  if (!open || !isClient) return null
  // Page content animates with a CSS transform, which would trap a fixed overlay inside it.
  return createPortal(<OpenIndemnityDialog {...props} />, document.body)
}

function OpenIndemnityDialog({
  roundName,
  busy,
  error,
  onAcknowledge,
}: Omit<VolunteerIndemnityDialogProps, 'open'>) {
  const titleId = useId()
  const [agreed, setAgreed] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  // z-40 keeps the sidebar and bottom navigation (z-50) above the backdrop, so leaving the page stays possible.
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 pb-24 md:pb-4 md:pl-68">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl outline-none"
      >
        <div className="border-b border-gray-100 p-6 pb-4">
          <h3 id={titleId} className="text-lg font-semibold text-gray-900">{VOLUNTEER_INDEMNITY_TITLE}</h3>
          <p className="mt-1 text-xs text-gray-500">
            Sign once for {roundName} before joining its walks.
          </p>
        </div>
        <div className="overflow-y-auto p-6">
          <VolunteerIndemnityForm agreed={agreed} onAgreedChange={setAgreed} disabled={busy} />
          {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}
        </div>
        <div className="border-t border-gray-100 p-6 pt-4">
          <button
            type="button"
            onClick={onAcknowledge}
            disabled={busy || !agreed}
            className="w-full rounded-xl bg-green-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'Signing…' : 'Sign and continue'}
          </button>
        </div>
      </div>
    </div>
  )
}
