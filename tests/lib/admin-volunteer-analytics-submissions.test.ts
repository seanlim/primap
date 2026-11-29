import { describe, it, expect } from 'vitest'
import { getAdminUsersAnalytics } from '@/lib/admin-volunteer-analytics'

// The shared-report model has one slot-owned observation per walk; the old
// per-volunteer observations.user_id column is gone, so submissions must be
// credited through memberships joined to submitted slot reports.
function createQuery(result: { data?: unknown }) {
  const query = {
    eq: () => query,
    order: () => query,
    limit: () => query,
    in: () => query,
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(resolve({ data: result.data ?? null, error: null })),
  }

  return query
}

describe('getAdminUsersAnalytics submissions under the shared-report model', () => {
  it('credits a submission for every active walk whose shared report is submitted', async () => {
    const supabase = {
      from: (table: string) => ({
        select: () => {
          if (table === 'profiles') {
            return createQuery({ data: [{ id: 'user-1' }, { id: 'user-2' }] })
          }
          if (table === 'slot_memberships') {
            return createQuery({
              data: [
                { user_id: 'user-1', slot_id: 'slot-1', status: 'ACTIVE' },
                { user_id: 'user-1', slot_id: 'slot-2', status: 'ACTIVE' },
                {
                  user_id: 'user-2',
                  slot_id: 'slot-1',
                  status: 'CANCELLED',
                  walk_slots: { reminder_sent_at: null },
                  cancelled_at: '2026-11-20T05:00:00',
                },
              ],
            })
          }
          if (table === 'observations') {
            return createQuery({
              data: [
                { slot_id: 'slot-1', status: 'SUBMITTED' },
                { slot_id: 'slot-2', status: 'DRAFT' },
              ],
            })
          }
          throw new Error(`Unexpected table ${table}`)
        },
      }),
    }

    const snapshot = await getAdminUsersAnalytics(supabase as never)

    expect(snapshot.userStats['user-1']).toMatchObject({
      participations: 2,
      submissions: 1,
    })
    // cancelled members get no submission credit even if the report landed
    expect(snapshot.userStats['user-2']).toMatchObject({
      participations: 0,
      submissions: 0,
    })
  })
})
