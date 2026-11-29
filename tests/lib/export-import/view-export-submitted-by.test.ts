import { describe, it, expect } from 'vitest'
import { buildViewExportData } from '@/lib/export-import/build-view-export-data'
import { TABLE_ORDER, type TableName } from '@/lib/export-import/constants'

// Fixtures mirror what fetchAllRows returns from the live schema: observations
// carry submitted_by (no user_id — that column was dropped in
// 20260719122751_change_observation_schema.sql).
function makeTableData(overrides: Partial<Record<TableName, Record<string, unknown>[]>> = {}) {
  const data = {} as Record<TableName, Record<string, unknown>[]>
  for (const table of TABLE_ORDER) {
    data[table] = overrides[table] ?? []
  }
  return data
}

describe('view export observer provenance', () => {
  it('resolves the observer from submitted_by and leaves legacy rows blank', () => {
    const data = makeTableData({
      profiles: [
        { id: 'u1', email: 'volunteer@example.com', full_name: 'Tan Wei Ming' },
      ],
      survey_rounds: [
        { id: 'r1', name: 'Round 1' },
      ],
      walk_slots: [
        { id: 'w1', round_id: 'r1', location_name: 'Pasir Ris Park', walk_date: '2026-03-14', start_time: '07:00', end_time: '09:00', max_volunteers: 8 },
        { id: 'w2', round_id: 'r1', location_name: 'MacRitchie Trail', walk_date: '2026-03-15', start_time: '07:00', end_time: '09:00', max_volunteers: 8 },
      ],
      slot_memberships: [
        { id: 'm1', slot_id: 'w1', user_id: 'u1', status: 'ACTIVE' },
      ],
      observations: [
        { id: 'o1', slot_id: 'w1', submitted_by: 'u1', status: 'SUBMITTED', outcome: 'SIGHTED', walk_completion: 'COMPLETED', notes: 'Saw movement', submitted_at: '2026-03-14T09:15:00Z' },
        // legacy row predating the submitted_by column
        { id: 'o2', slot_id: 'w2', submitted_by: null, status: 'SUBMITTED', outcome: 'NOT_SIGHTED', walk_completion: 'COMPLETED', notes: '', submitted_at: '2026-03-15T09:15:00Z' },
      ],
      sightings: [
        { id: 's1', observation_id: 'o1', species: 'RBL', count: 2, observed_at: '2026-03-14T08:10:00Z', notes: 'Near the boardwalk' },
        { id: 's2', observation_id: 'o2', species: 'LTM', count: 1, observed_at: '2026-03-15T08:10:00Z', notes: '' },
      ],
      media: [
        { id: 'md1', observation_id: 'o1', file_path: 'u1/o1/photo.jpg', file_name: 'photo.jpg', media_type: 'image/jpeg', file_size: 1024 },
      ],
      incidents: [],
    })

    const result = buildViewExportData(data)

    expect(result.observationRows[0]).toEqual(expect.objectContaining({
      observerName: 'Tan Wei Ming',
      observerEmail: 'volunteer@example.com',
    }))
    expect(result.sightingRows[0]).toEqual(expect.objectContaining({
      observerName: 'Tan Wei Ming',
      observerEmail: 'volunteer@example.com',
    }))
    // legacy rows export blank, not a misleading "Unknown User"
    expect(result.observationRows[1]).toEqual(expect.objectContaining({
      observerName: '',
      observerEmail: '',
    }))
    expect(result.sightingRows[1]).toEqual(expect.objectContaining({
      observerName: '',
      observerEmail: '',
    }))
    // media zip paths are grouped under the submitter's name
    expect(result.observationRows[0].mediaFiles).toContain('Tan Wei Ming')
    expect(result.observationRows[0].mediaFiles).not.toContain('Unknown User')
    expect(result.sightingRows[0].mediaFiles).toContain('Tan Wei Ming')
    expect(result.sightingRows[0].mediaFiles).not.toContain('Unknown User')
  })
})
