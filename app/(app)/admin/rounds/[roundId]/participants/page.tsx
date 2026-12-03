import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireSession, getCurrentProfile } from '@/lib/supabase/session'
import { isMinorAtRoundStart } from '@/lib/utils/minor-status'
import { RoundParticipantsClient } from './participants-client'

export const dynamic = 'force-dynamic'

export default async function RoundParticipantsPage({
  params,
}: {
  params: Promise<{ roundId: string }>
}) {
  const { roundId } = await params
  await requireSession()

  // Cached per render: app/(app)/layout.tsx already read this profile.
  const { profile } = await getCurrentProfile()
  if (profile?.role !== 'ADMIN') redirect('/home')

  const admin = createAdminClient()
  const { data: round } = await admin
    .from('survey_rounds')
    .select('id, name, start_date')
    .eq('id', roundId)
    .maybeSingle()
  if (!round) notFound()

  const [{ data: slots, error: slotsError }, { data: roundRequirements, error: requirementsError }] = await Promise.all([
    admin
      .from('walk_slots')
      .select('id')
      .eq('round_id', roundId),
    admin
      .from('round_participation_requirements')
      .select('user_id, guardian_name, guardian_email, guardian_phone_number, guardian_accompaniment_acknowledged_at, guardian_assignment_acknowledged_at')
      .eq('round_id', roundId),
  ])
  if (slotsError) throw new Error(slotsError.message)
  if (requirementsError) throw new Error(requirementsError.message)
  const slotIds = (slots ?? []).map(slot => slot.id)

  const membershipsResult = slotIds.length > 0
    ? await admin
        .from('slot_memberships')
        .select('user_id')
        .in('slot_id', slotIds)
        .eq('status', 'ACTIVE')
    : { data: [], error: null }
  if (membershipsResult.error) throw new Error(membershipsResult.error.message)

  const userIds = [...new Set([
    ...(membershipsResult.data ?? []).map(row => row.user_id),
    ...(roundRequirements ?? []).map(row => row.user_id),
  ])]
  const profilesResult = userIds.length > 0
    ? await admin
        .from('profiles')
        .select('id, full_name, email, birth_month')
        .in('id', userIds)
    : { data: [], error: null }

  if (profilesResult.error) throw new Error(profilesResult.error.message)

  const guardianEmails = [...new Set((roundRequirements ?? [])
    .map(requirement => requirement.guardian_email)
    .filter((email): email is string => Boolean(email)))]
  const guardianAccountsResult = guardianEmails.length > 0
    ? await admin
        .from('profiles')
        .select('email, full_name, phone_number, status')
        .in('email', guardianEmails)
    : { data: [], error: null }
  if (guardianAccountsResult.error) throw new Error(guardianAccountsResult.error.message)
  const guardianAccountsByEmail = new Map(
    (guardianAccountsResult.data ?? []).map(account => [account.email, account])
  )
  const guardianAccountFor = (email: string | null | undefined) => {
    const account = email ? guardianAccountsByEmail.get(email) : undefined
    return account
      ? { name: account.full_name || account.email, email: account.email, phone: account.phone_number ?? '', status: account.status }
      : null
  }

  const requirementsByUserId = new Map(
    (roundRequirements ?? []).map(requirement => [requirement.user_id, requirement])
  )
  const participants = (profilesResult.data ?? [])
    .filter(profile => isMinorAtRoundStart(profile.birth_month, round.start_date))
    .map(profile => {
      const requirement = requirementsByUserId.get(profile.id)
      return {
        userId: profile.id,
        name: profile.full_name || profile.email,
        email: profile.email,
        guardianName: requirement?.guardian_name ?? '',
        guardianEmail: requirement?.guardian_email ?? '',
        guardianPhone: requirement?.guardian_phone_number ?? '',
        accompanimentAcknowledged: Boolean(requirement?.guardian_accompaniment_acknowledged_at),
        guardianAccount: guardianAccountFor(requirement?.guardian_email),
        assignmentAcknowledgedAt: requirement?.guardian_assignment_acknowledged_at ?? null,
      }
    })
    .sort((left, right) => left.name.localeCompare(right.name))

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/admin/rounds" className="text-sm text-green-700 hover:underline">← Back to rounds</Link>
      <div>
        <h1 className="text-2xl font-bold text-gray-900">{round.name} · Participants</h1>
        <p className="mt-1 text-sm text-gray-500">
          Minor volunteers and their round-specific guardian details. Guardian contact information is admin-only.
        </p>
        <p className="mt-2 text-sm font-medium text-amber-800">
          Minors can join walks only after you acknowledge their guardian. The guardian must first create a Primap account with the email the minor entered.
        </p>
      </div>
      <RoundParticipantsClient
        roundId={round.id}
        participants={participants}
      />
    </div>
  )
}
