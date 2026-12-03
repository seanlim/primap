'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { acknowledgeGuardianAssignment } from '@/lib/actions/guardian-actions'
import { useToast } from '@/components/ui/toast'
import { formatPhoneForDisplay } from '@/lib/utils/phone'

interface Participant {
  userId: string
  name: string
  email: string
  guardianName: string
  guardianEmail: string
  guardianPhone: string
  accompanimentAcknowledged: boolean
  guardianAccount: { name: string; email: string; phone: string; status: string } | null
  assignmentAcknowledgedAt: string | null
}

export function RoundParticipantsClient({
  roundId,
  participants,
}: {
  roundId: string
  participants: Participant[]
}) {
  const [savingUserId, setSavingUserId] = useState<string | null>(null)
  const router = useRouter()
  const { showToast } = useToast()

  const setAcknowledgement = async (participant: Participant, acknowledged: boolean) => {
    setSavingUserId(participant.userId)
    const result = await acknowledgeGuardianAssignment(roundId, participant.userId, acknowledged)
    setSavingUserId(null)
    if (result.error) showToast(result.error, 'error')
    else router.refresh()
  }

  if (participants.length === 0) {
    return (
      <div className="rounded-2xl bg-white p-6 text-sm text-gray-500 shadow-sm">
        No under-18 volunteers are currently signed up for walks in this round.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {participants.map(participant => {
        const headingId = `participant-${participant.userId}`
        const saved = Boolean(participant.guardianName && participant.guardianEmail)
        const busy = savingUserId === participant.userId

        return (
          <section key={participant.userId} aria-labelledby={headingId} className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
            <div>
              <h2 id={headingId} className="font-semibold text-gray-900">{participant.name}</h2>
              <p className="text-xs text-gray-500">{participant.email}</p>
            </div>

            {!saved ? (
              <p className="text-xs text-gray-500">Guardian details not saved yet</p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <GuardianPanel title="Entered by the volunteer" className="border-gray-200 bg-gray-50">
                    <GuardianDetails
                      name={participant.guardianName}
                      email={participant.guardianEmail}
                      phone={participant.guardianPhone}
                    />
                    {participant.accompanimentAcknowledged ? (
                      <p className="text-xs text-green-700">Volunteer confirmed guardian accompaniment</p>
                    ) : (
                      <p className="text-xs text-amber-700">Volunteer confirmation still required</p>
                    )}
                  </GuardianPanel>

                  <GuardianPanel
                    title="Primap account"
                    className={participant.guardianAccount ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}
                  >
                    {participant.guardianAccount ? (
                      <>
                        <GuardianDetails
                          name={participant.guardianAccount.name}
                          email={participant.guardianAccount.email}
                          phone={participant.guardianAccount.phone}
                        />
                        <div className="text-xs">
                          <span className="font-medium text-gray-500">Account status </span>
                          <span className="font-medium text-gray-900">{participant.guardianAccount.status}</span>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-amber-700">No Primap account with this email yet</p>
                    )}
                  </GuardianPanel>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {participant.assignmentAcknowledgedAt ? (
                    <>
                      <span className="text-xs font-medium text-green-700">Guardian assignment acknowledged</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setAcknowledgement(participant, false)}
                        className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                      >
                        Withdraw acknowledgement
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || !participant.guardianAccount}
                      onClick={() => setAcknowledgement(participant, true)}
                      className="rounded-lg bg-green-600 px-3 py-2 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50"
                    >
                      Acknowledge guardian assignment
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )
      })}
    </div>
  )
}

function GuardianPanel({ title, className, children }: { title: string; className: string; children: React.ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={`space-y-3 rounded-xl border p-4 ${className}`}>
      <h3 id={titleId} className="text-xs font-semibold uppercase tracking-wide text-gray-600">{title}</h3>
      {children}
    </section>
  )
}

// Both panels use the same rows in the same order so an admin can compare them line by line.
function GuardianDetails({ name, email, phone }: { name: string; email: string; phone: string }) {
  return (
    <dl className="space-y-2 text-sm">
      <div>
        <dt className="text-xs font-medium text-gray-500">Name</dt>
        <dd className="text-gray-900">{name}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-gray-500">Email</dt>
        <dd className="break-all text-gray-900">{email}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-gray-500">Phone</dt>
        <dd className="text-gray-900">{phone ? formatPhoneForDisplay(phone) : 'Not provided'}</dd>
      </div>
    </dl>
  )
}
