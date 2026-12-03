'use server'

import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { normalizePhone } from '@/lib/utils/phone'
import { isMinorAtRoundStart } from '@/lib/utils/minor-status'
import { sendGuardianAddedEmail } from '@/lib/email'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface GuardianDetailsInput {
  guardianName: string
  guardianEmail: string
  guardianPhone: string
  confirmsAccompaniment: boolean
}

export async function saveRoundGuardianDetails(roundId: string, input: GuardianDetailsInput) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }
  if (!roundId) return { error: 'Survey round is required.' }

  const [{ data: profile }, admin] = await Promise.all([
    supabase
      .from('profiles')
      .select('role, birth_month, full_name, email')
      .eq('id', user.id)
      .single(),
    Promise.resolve(createAdminClient()),
  ])

  if (profile?.role !== 'VOLUNTEER') return { error: 'Guardian details are only for volunteers.' }
  if (!profile.birth_month) {
    return { error: 'Add your birth month and year to your profile first.', code: 'BIRTH_MONTH_REQUIRED' as const }
  }

  const { data: round } = await admin
    .from('survey_rounds')
    .select('id, name, start_date')
    .eq('id', roundId)
    .maybeSingle()
  if (!round) return { error: 'Survey round not found.' }
  if (!isMinorAtRoundStart(profile.birth_month, round.start_date)) {
    return { error: 'Guardian details are not required for this survey round.' }
  }

  const guardianName = input.guardianName.trim()
  const guardianEmail = input.guardianEmail.trim().toLowerCase()
  if (!guardianName) return { error: 'Enter your guardian’s name.' }
  if (!EMAIL_PATTERN.test(guardianEmail)) return { error: 'Enter a valid guardian email address.' }
  if (guardianEmail === profile.email?.trim().toLowerCase()) {
    return { error: 'Your guardian’s email must be different from your own.' }
  }
  if (!input.confirmsAccompaniment) {
    return { error: 'Confirm that this guardian will accompany you on walks in this round.' }
  }

  const rawPhone = input.guardianPhone.trim()
  const guardianPhone = rawPhone ? normalizePhone(rawPhone) : null
  if (guardianPhone && !guardianPhone.ok) return { error: guardianPhone.error }

  const { data: previous } = await admin
    .from('round_participation_requirements')
    .select('guardian_name, guardian_email, guardian_phone_number, guardian_email_verified_at, guardian_phone_verified_at, guardian_assignment_acknowledged_at')
    .eq('user_id', user.id)
    .eq('round_id', roundId)
    .maybeSingle()

  const normalizedPhone = guardianPhone?.ok ? guardianPhone.e164 : null
  const guardianChanged = !previous
    || previous.guardian_name !== guardianName
    || previous.guardian_email !== guardianEmail
    || previous.guardian_phone_number !== normalizedPhone
  const assignmentAcknowledgedAt = guardianChanged
    ? null
    : previous.guardian_assignment_acknowledged_at ?? null

  const { error } = await admin
    .from('round_participation_requirements')
    .upsert({
      user_id: user.id,
      round_id: roundId,
      guardian_name: guardianName,
      guardian_email: guardianEmail,
      guardian_phone_number: normalizedPhone,
      guardian_email_verified_at: previous?.guardian_email === guardianEmail
        ? previous.guardian_email_verified_at
        : null,
      guardian_phone_verified_at: previous?.guardian_phone_number === normalizedPhone
        ? previous.guardian_phone_verified_at
        : null,
      guardian_accompaniment_acknowledged_at: new Date().toISOString(),
      guardian_assignment_acknowledged_at: assignmentAcknowledgedAt,
    }, { onConflict: 'user_id,round_id' })

  if (error) return { error: error.message }

  let warning: string | undefined
  if (previous?.guardian_email !== guardianEmail) {
    const sent = await sendGuardianAddedEmail(guardianEmail, {
      guardianName,
      volunteerName: profile.full_name || profile.email || 'A volunteer',
      roundName: round.name,
    })
    if (!sent) warning = 'Guardian details saved, but we could not email your guardian. Ask them to create a Primap account.'
  }

  revalidatePath('/walk')
  revalidatePath('/admin/rounds')
  revalidatePath(`/admin/rounds/${roundId}/participants`)
  return {
    success: true as const,
    assignmentAcknowledged: Boolean(assignmentAcknowledgedAt),
    ...(warning ? { warning } : {}),
  }
}

export async function acknowledgeGuardianAssignment(
  roundId: string,
  userId: string,
  acknowledged: boolean
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: actor } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()
  if (actor?.role !== 'ADMIN') return { error: 'Not authorized' }
  if (!roundId || !userId) return { error: 'Round and volunteer are required.' }

  const admin = createAdminClient()
  const [{ data: round }, { data: profile }, { data: requirement }] = await Promise.all([
    admin
      .from('survey_rounds')
      .select('id, start_date')
      .eq('id', roundId)
      .maybeSingle(),
    admin
      .from('profiles')
      .select('birth_month, role')
      .eq('id', userId)
      .maybeSingle(),
    admin
      .from('round_participation_requirements')
      .select('guardian_name, guardian_email')
      .eq('round_id', roundId)
      .eq('user_id', userId)
      .maybeSingle(),
  ])

  if (!round) return { error: 'Survey round not found.' }
  if (profile?.role !== 'VOLUNTEER' || !isMinorAtRoundStart(profile.birth_month, round.start_date)) {
    return { error: 'Guardian acknowledgement only applies to minor volunteers in this round.' }
  }
  if (!requirement?.guardian_name || !requirement.guardian_email) {
    return { error: 'The volunteer has not saved guardian details for this round.' }
  }

  if (acknowledged) {
    const { data: guardianAccount } = await admin
      .from('profiles')
      .select('id')
      .eq('email', requirement.guardian_email)
      .maybeSingle()
    if (!guardianAccount) {
      return { error: 'The guardian has not created a Primap account with this email yet.' }
    }
  }

  const { error } = await admin
    .from('round_participation_requirements')
    .update({ guardian_assignment_acknowledged_at: acknowledged ? new Date().toISOString() : null })
    .eq('round_id', roundId)
    .eq('user_id', userId)

  if (error) return { error: error.message }
  revalidatePath(`/admin/rounds/${roundId}/participants`)
  revalidatePath('/walk')
  return { success: true as const }
}
