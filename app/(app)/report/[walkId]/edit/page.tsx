import { requireSession, getCurrentProfile } from '@/lib/supabase/session'
import { redirect, notFound } from 'next/navigation'
import { ObservationFormClient } from './observation-form-client'
import { getSlotMembersWithAttendance } from '@/lib/report-slot-data'
import { hasWalkStarted } from '@/lib/utils/walk-participation'
import { DEFAULT_MAX_MEDIA_PER_REPORT } from '@/lib/constants/settings'

export const dynamic = 'force-dynamic'

export default async function EditReportPage({
  params,
}: {
  params: Promise<{ walkId: string }>
}) {
  const { walkId } = await params
  const { supabase, userId } = await requireSession()
  const { profile } = await getCurrentProfile()

  // Attendance depends only on walkId/userId, so it joins the initial batch.
  const [walkResult, membershipResult, obsResult, settingsResult, attendanceData] = await Promise.all([
    supabase
      .from('walk_slots')
      .select('*, survey_rounds(name)')
      .eq('id', walkId)
      .single(),
    supabase
      .from('slot_memberships')
      .select('id')
      .eq('slot_id', walkId)
      .eq('user_id', userId)
      .eq('status', 'ACTIVE')
      .single(),
    supabase
      .from('observations')
      .select('*, sightings(*, media:media!media_sighting_id_fkey(*)), media:media!media_observation_id_fkey(*)')
      .eq('slot_id', walkId)
      .single(),
    supabase
      .from('app_settings')
      .select('max_media_per_report')
      .limit(1)
      .single(),
    getSlotMembersWithAttendance(supabase, walkId, userId, profile?.role),
  ])

  const walk = walkResult.data
  if (!walk) notFound()

  const membership = membershipResult.data
  if (!membership) redirect('/report')

  const existingObs = obsResult.data
  const maxMediaPerReport = settingsResult.data?.max_media_per_report ?? DEFAULT_MAX_MEDIA_PER_REPORT

  // Can't edit submitted observations
  if (existingObs?.status === 'SUBMITTED') {
    redirect(`/report/${walkId}`)
  }

  const canMarkAttendance = attendanceData.isAdmin
    || (attendanceData.isParticipant && hasWalkStarted(walk.walk_date, walk.start_time))

  return (
    <ObservationFormClient
      members={attendanceData.members}
      canMarkAttendance={canMarkAttendance}
      slot={{
        id: walk.id,
        locationName: walk.location_name,
        walkDate: walk.walk_date,
        startTime: walk.start_time,
        endTime: walk.end_time,
        roundName: walk.survey_rounds.name,
      }}
      maxMediaPerReport={maxMediaPerReport}
      existingObservation={existingObs ? {
        id: existingObs.id,
        walkCompletion: existingObs.walk_completion,
        completionComment: existingObs.completion_comment,
        outcome: existingObs.outcome,
        notes: existingObs.notes,
        lat: existingObs.lat,
        lng: existingObs.lng,
        locationAccuracyM: existingObs.location_accuracy_m,
        serverUpdatedAt: existingObs.updated_at,
        sightings: existingObs.sightings.map(s => ({
          id: s.id,
          species: s.species,
          speciesOther: s.species_other ?? '',
          count: s.count,
          observedAt: s.observed_at?.slice(0, 16) ?? null,
          lat: s.lat,
          lng: s.lng,
          locationAccuracyM: s.location_accuracy_m,
          notes: s.notes,
          media: s.media,
        })),
        media: existingObs.media,
      } : null}
    />
  )
}
