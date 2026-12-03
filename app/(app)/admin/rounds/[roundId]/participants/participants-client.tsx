'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { acknowledgeGuardianAssignment } from '@/lib/actions/guardian-actions'
import { useToast } from '@/components/ui/toast'
import { EmptyState } from '@/components/ui/empty-state'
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
  const [query, setQuery] = useState('')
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

  const normalizedQuery = query.trim().toLowerCase()
  const shownParticipants = participants.filter(participant =>
    participant.name.toLowerCase().includes(normalizedQuery) ||
    participant.email.toLowerCase().includes(normalizedQuery)
  )

  return (
    <div className="space-y-3">
      <div className="relative rounded-xl bg-white p-4 shadow-sm">
        <Search className="absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Search by name or email"
          aria-label="Search by name or email"
          className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-green-500"
        />
      </div>

      {shownParticipants.length === 0 && (
        <EmptyState icon={Search} title="No matching participants" description="Try a different name or email." />
      )}

      {shownParticipants.map(participant => {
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
