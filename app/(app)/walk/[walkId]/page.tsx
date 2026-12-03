import { notFound } from 'next/navigation'
import { requireSession } from '@/lib/supabase/session'
import { WalkDetailClient } from './walk-detail-client'
import type { MembershipWithProfile } from '@/lib/types/supabase-helpers'
import { getJoinBlockInfo, getWalkStartDateTime } from '@/lib/utils/walk-participation'
import { createAdminClient } from '@/lib/supabase/admin'
import { isMinorAtRoundStart } from '@/lib/utils/minor-status'

export const dynamic = 'force-dynamic'

export default async function WalkDetailPage({
  params,
}: {
  params: Promise<{ walkId: string }>
}) {
  const { walkId } = await params
  const { supabase, userId } = await requireSession()

  const ownObservationQuery = supabase
    .from('observations')
    .select('id, status')
    .eq('slot_id', walkId)
    .limit(1)

  const [{ data: walk }, { data: ownObservations }, { data: profile }] = await Promise.all([
    supabase
      .from('walk_slots')
      .select(`
        *,
        survey_rounds (id, name, status, start_date, minor_workshop_required),
        slot_memberships (
          id,
          user_id,
          status,
          joined_at,
          profiles:user_id (full_name, email, avatar_url)
        )
      `)
      .eq('id', walkId)
      .single(),
    ownObservationQuery,
    supabase
      .from('profiles')
      .select('phone_number, birth_month, role')
      .eq('id', userId)
      .single(),
  ])

  if (!walk) notFound()

  const round = walk.survey_rounds as unknown as {
    id: string
    name: string
    status: string
    start_date: string
    minor_workshop_required: boolean
  }
  const isVolunteer = profile?.role === 'VOLUNTEER'
  const isMinor = isVolunteer && isMinorAtRoundStart(profile.birth_month, round?.start_date)
  const roundRequirement = isVolunteer
    ? await createAdminClient()
        .from('round_participation_requirements')
        .select('indemnity_acknowledged_at, guardian_name, guardian_email, guardian_phone_number, guardian_accompaniment_acknowledged_at, guardian_workshop_attended_at')
        .eq('user_id', userId)
        .eq('round_id', round.id)
        .maybeSingle()
    : { data: null, error: null }
  const memberships = (walk.slot_memberships as unknown as MembershipWithProfile[])
    .filter(m => m.status === 'ACTIVE')

  const userMembership = memberships.find(m => m.user_id === userId)
  const hasSubmittedReport = (ownObservations || []).some((observation) => observation.status === 'SUBMITTED')
  const slotStart = getWalkStartDateTime(walk.walk_date, walk.start_time)
  const isPastOrStarted = slotStart <= new Date()
  const isFull = memberships.length >= walk.max_volunteers

  const joinBlockedInfo = !userMembership
    ? getJoinBlockInfo({
        roundStatus: round?.status,
        hasStarted: isPastOrStarted,
        isFull,
      })
    : null

  return (
    <WalkDetailClient
      walk={{
        id: walk.id,
        roundId: round.id,
        locationName: walk.location_name,
        walkDate: walk.walk_date,
        startTime: walk.start_time,
        endTime: walk.end_time,
        maxVolunteers: walk.max_volunteers,
        notes: null,
        roundName: round?.name || '',
        minorWorkshopRequired: round?.minor_workshop_required ?? false,
        joinBlockedInfo,
      }}
      members={memberships.map(m => ({
        userId: m.user_id,
        fullName: m.profiles?.full_name || null,
        email: m.profiles?.email || '',
        joinedAt: m.joined_at,
      }))}
      isJoined={!!userMembership}
      isFull={isFull}
      currentUserId={userId}
      hasSubmittedReport={hasSubmittedReport}
      missingPhone={!profile?.phone_number?.trim()}
      missingBirthMonth={profile?.role === 'VOLUNTEER' && !profile.birth_month}
      needsIndemnity={isVolunteer && !roundRequirement.data?.indemnity_acknowledged_at}
      isMinor={isMinor}
      guardianDetails={isMinor && roundRequirement.data ? {
        guardianName: roundRequirement.data.guardian_name || '',
        guardianEmail: roundRequirement.data.guardian_email || '',
        guardianPhone: roundRequirement.data.guardian_phone_number || '',
        accompanimentAcknowledged: Boolean(roundRequirement.data.guardian_accompaniment_acknowledged_at),
        workshopAttended: Boolean(roundRequirement.data.guardian_workshop_attended_at),
      } : null}
    />
  )
}
