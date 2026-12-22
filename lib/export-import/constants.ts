export const TABLE_ORDER = [
  'profiles',
  'survey_rounds',
  'walk_slots',
  'slot_memberships',
  'slot_attendance',
  'observations',
  'sightings',
  'media',
  'incidents',
  'app_settings',
] as const

export type TableName = (typeof TABLE_ORDER)[number]

export const TABLE_COLUMNS: Record<TableName, string[]> = {
  profiles: ['id', 'email', 'full_name', 'avatar_url', 'role', 'status', 'created_at', 'updated_at'],
  survey_rounds: ['id', 'name', 'description', 'start_date', 'end_date', 'status', 'created_by', 'created_at', 'updated_at'],
  walk_slots: ['id', 'round_id', 'location_name', 'walk_date', 'start_time', 'end_time', 'max_volunteers', 'reminder_sent_at', 'created_at', 'updated_at'],
  slot_memberships: ['id', 'slot_id', 'user_id', 'status', 'joined_at', 'cancelled_at'],
  slot_attendance: ['id', 'slot_id', 'user_id', 'status', 'marked_by', 'marked_at', 'created_at', 'updated_at'],
  observations: ['id', 'slot_id', 'status', 'outcome', 'walk_completion', 'lat', 'lng', 'notes', 'submitted_at', 'client_draft_id', 'last_user_agent', 'created_at', 'updated_at', 'completion_comment', 'location_accuracy_m'],
  sightings: ['id', 'observation_id', 'species', 'count', 'lat', 'lng', 'observed_at', 'notes', 'created_at', 'species_other', 'location_accuracy_m'],
  media: ['id', 'observation_id', 'sighting_id', 'incident_id', 'file_path', 'file_name', 'file_size', 'media_type', 'exif_lat', 'exif_lng', 'exif_datetime', 'created_at'],
  incidents: ['id', 'slot_id', 'reported_by', 'incident_type', 'description', 'lat', 'lng', 'resolved', 'resolved_notes', 'created_at', 'updated_at'],
  app_settings: ['id', 'required_walks_per_round', 'high_participation_threshold', 'max_media_per_report', 'reminder_send_weekday', 'reminder_send_time', 'reminder_window_start_offset_days', 'reminder_window_length_days', 'created_at', 'updated_at'],
}

// Re-exported from lib/utils/storage to keep the default export/import bucket
// reference in sync. View/backup exports can handle incident media explicitly.
export { OBSERVATION_MEDIA_BUCKET as STORAGE_BUCKET } from '@/lib/utils/storage'
export const EXPORT_XLSX_FILENAME = 'primap-data.xlsx'
export const MEDIA_DIR = 'media'

export const LEGACY_REQUIRED_COLUMNS = [
  'round_name',
  'location_name',
  'walk_date',
  'start_time',
  'end_time',
  'observer_email',
  'walk_completion',
  'outcome',
] as const

export const LEGACY_OPTIONAL_COLUMNS = [
  'observation_notes',
  'observation_lat',
  'observation_lng',
  'species',
  'count',
  'sighting_lat',
  'sighting_lng',
  'observed_at',
  'sighting_notes',
] as const

export const VALID_SPECIES = ['RBL', 'LTM', 'DUSKY'] as const
export const VALID_OUTCOMES = ['SIGHTED', 'NOT_SIGHTED'] as const
export const VALID_WALK_COMPLETIONS = ['COMPLETED', 'PARTIAL', 'ABORTED'] as const
export const VALID_INCIDENT_TYPES = ['INJURED_ANIMAL', 'DEAD_ANIMAL', 'HUMAN_WILDLIFE_CONFLICT', 'HABITAT_DAMAGE', 'OTHER'] as const

export const BATCH_SIZE = 100
export const PAGE_SIZE = 1000
