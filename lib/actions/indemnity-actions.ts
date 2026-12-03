'use server'

import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

export async function acknowledgeRoundIndemnity(roundId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()
  if (profile?.role !== 'VOLUNTEER') return { error: 'Only volunteers sign the indemnity form.' }

  const admin = createAdminClient()
  const [{ data: round }, { data: existing }] = await Promise.all([
    admin
      .from('survey_rounds')
      .select('id, status')
      .eq('id', roundId)
      .maybeSingle(),
    admin
      .from('round_participation_requirements')
      .select('indemnity_acknowledged_at')
      .eq('user_id', user.id)
      .eq('round_id', roundId)
      .maybeSingle(),
  ])
  if (!round) return { error: 'Survey round not found.' }
  if (round.status !== 'OPEN') return { error: 'This survey round is not open for sign-up.' }
  if (existing?.indemnity_acknowledged_at) return { success: true as const }

  const { error } = await admin
    .from('round_participation_requirements')
    .upsert({
      user_id: user.id,
      round_id: roundId,
      indemnity_acknowledged_at: new Date().toISOString(),
    }, { onConflict: 'user_id,round_id' })
  if (error) return { error: error.message }

  revalidatePath('/walk')
  return { success: true as const }
}
