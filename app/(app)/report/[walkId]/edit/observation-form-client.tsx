'use client'

import { useState, useRef, useEffect, useMemo, useCallback, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { Plus, Trash2, Loader2, ChevronDown, ChevronRight } from 'lucide-react'
import { formatDate, formatTime_HH_MM, wallClockTime } from '@/lib/utils/format-date'
import { saveDraft, submitObservation, getMediaBySightingIds, getObservationMeta, getObservationFull } from '@/lib/actions/observation-actions'
import { LocationPicker } from '@/components/map/location-picker'
import { TimeInput } from '@/components/report/time-input'
import type { PhotoDetails } from '@/components/report/media-uploader'
import { ReportMediaBudgetProvider } from '@/components/report/report-media-budget'
import { MediaUploader, type MediaItem } from '@/components/report/media-uploader'
import { StepIndicator } from '@/components/report/step-indicator'
import { SlotAttendanceCard, type AttendanceMember } from '@/components/report/slot-attendance-card'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { sightingHasData, sightingProblem } from '@/lib/utils/sighting'
import { getSpeciesDisplayName } from '@/lib/constants/species'
import { Breadcrumb } from '@/components/ui/breadcrumb'
import { getDraft, putDraft, deleteDraft, clearSyncStateForWalk, getMediaByClientParent, updateMediaResolvedParentId } from '@/lib/offline/db'
import { processOutbox } from '@/lib/offline/sync-engine'
import { type SightingForm } from '@/lib/types/observation'
import { DEFAULT_MAX_MEDIA_PER_REPORT } from '@/lib/constants/settings'
import { MISSING_COORDINATE, fromStoredCoordinate, formatCoordinatePair } from '@/lib/utils/coordinates'

interface Props {
  slot: {
    id: string
    locationName: string
    walkDate: string
    startTime: string
    endTime: string
    roundName: string
  }
  maxMediaPerReport?: number
  members?: AttendanceMember[]
  canMarkAttendance?: boolean
  existingObservation: {
    id: string
    walkCompletion: 'COMPLETED' | 'PARTIAL' | 'ABORTED'
    completionComment: string | null
    outcome: 'SIGHTED' | 'NOT_SIGHTED'
    notes: string | null
    lat: number | null
    lng: number | null
    locationAccuracyM?: number | null
    serverUpdatedAt: string
    sightings: {
      id: string
      species: 'RBL' | 'LTM' | 'DUSKY' | 'OTHER'
      speciesOther: string | null
      count: string
      observedAt: string | null
      lat: number
      lng: number
      locationAccuracyM?: number | null
      notes: string | null
      media: MediaItem[]
    }[]
    media: MediaItem[]
  } | null
}

const WALK_COMPLETION_OPTIONS = [
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'PARTIAL', label: 'Partial' },
  { value: 'ABORTED', label: 'Aborted' },
] as const;

const SPECIES_OPTIONS = [
  { value: 'RBL', label: "Raffles' Banded Langur" },
  { value: 'LTM', label: 'Long-tailed Macaque' },
  { value: 'DUSKY', label: 'Dusky Langur' },
  { value: 'OTHER', label: 'Other (specify)' },
]

const subscribeNothing = () => () => {}

const SAVE_RETRY_BASE_MS = 2_000
const SAVE_RETRY_MAX_MS = 30_000

// 'retrying': the request never got an answer, so it is tried again. 'failed': the server refused it.
type SaveStatus =
  | { kind: 'idle' | 'saving' | 'retrying' | 'failed' }
  | { kind: 'saved' | 'local'; at: string }

const SAVE_STATUS_COLOR: Record<SaveStatus['kind'], string> = {
  idle: 'text-gray-500',
  saving: 'text-gray-500',
  saved: 'text-green-700',
  local: 'text-amber-700',
  retrying: 'text-red-600',
  failed: 'text-red-600',
}

function saveStatusText(status: SaveStatus) {
  switch (status.kind) {
    case 'saving': return 'Saving…'
    case 'saved': return `Saved ${status.at}`
    case 'local': return `Saved locally ${status.at}`
    case 'retrying': return 'Save failed. Retrying...'
    case 'failed': return 'Not saved: An error occurred'
    default: return ''
  }
}

function isTextEntry(target: EventTarget) {
  return target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button', 'submit'].includes(target.type))
}

function formatCoordinates(lat: number | null, lng: number | null) {
  return lat !== null && lng !== null ? formatCoordinatePair(lat, lng) : 'not set'
}

function photoChangeLines(sighting: SightingForm, photo: PhotoDetails) {
  const oldTime = wallClockTime(sighting.observedAt) || 'not set'
  const oldLocation = formatCoordinates(sighting.lat, sighting.lng)
  return [
    photo.time
      ? `Time: ${oldTime} → ${photo.time}`
      : `Time stays ${oldTime} (the photo has no time)`,
    photo.lat !== null && photo.lng !== null
      ? `Location: ${oldLocation} → ${formatCoordinates(photo.lat, photo.lng)}`
      : `Location stays ${oldLocation} (the photo has no location)`,
  ]
}

function sightingSummary(sighting: SightingForm) {
  const location = sighting.locationAccuracyM !== null
    ? `GPS ±${Math.round(sighting.locationAccuracyM)} m`
    : sighting.lat !== null && sighting.lng !== null ? 'GPS set' : 'No GPS'
  return [
    getSpeciesDisplayName(sighting.species, sighting.speciesOther) ?? 'No species',
    sighting.count.trim() && `Count ${sighting.count.trim()}`,
    wallClockTime(sighting.observedAt),
    location,
    sighting.media.length > 0 && `${sighting.media.length} photo${sighting.media.length === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ')
}

export function ObservationFormClient({ slot, maxMediaPerReport = DEFAULT_MAX_MEDIA_PER_REPORT, members = [], canMarkAttendance = false, existingObservation }: Props) {
  const [walkCompletion, setWalkCompletion] = useState(existingObservation?.walkCompletion ?? 'PARTIAL')
  const [completionComment, setCompletionComment] = useState(existingObservation?.completionComment ?? '')
  const [notes, setNotes] = useState(existingObservation?.notes ?? '')
  const [lat, setLat] = useState<number | null>(existingObservation?.lat ?? null)
  const [lng, setLng] = useState<number | null>(existingObservation?.lng ?? null)
  const [locationAccuracyM, setLocationAccuracyM] = useState<number | null>(existingObservation?.locationAccuracyM ?? null)
  const [observationId, setObservationId] = useState<string | undefined>(existingObservation?.id)
  const [clientDraftId, setClientDraftId] = useState(() => existingObservation?.id || crypto.randomUUID())
  const [sightings, setSightings] = useState<SightingForm[]>(
    existingObservation?.sightings.map(s => ({
      id: s.id,
      clientTempId: s.id,
      species: s.species,
      speciesOther: s.speciesOther || '',
      count: s.count,
      observedAt: s.observedAt || '',
      lat: fromStoredCoordinate(s.lat),
      lng: fromStoredCoordinate(s.lng),
      locationAccuracyM: s.locationAccuracyM ?? null,
      notes: s.notes || '',
      media: s.media || [],
    })) ?? []
  )
  const [pendingDeleteIndex, setPendingDeleteIndex] = useState<number | null>(null)
  // On touch screens the keyboard leaves little room; the action bar would cover the field being typed in.
  const [typing, setTyping] = useState(false)
  const isClient = useSyncExternalStore(subscribeNothing, () => true, () => false)
  const saveRetryAttemptRef = useRef(0)
  const mountedRef = useRef(true)
  const submittingRef = useRef(false)
  const saveRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [pendingPhoto, setPendingPhoto] = useState<{ index: number; details: PhotoDetails } | null>(null)
  const pendingPhotoSighting = pendingPhoto ? sightings[pendingPhoto.index] : undefined
  const [expandedId, setExpandedId] = useState<string | null>(
    () => sightings.find(s => !s.species || sightingProblem(s))?.clientTempId ?? null
  )
  const pendingDelete = pendingDeleteIndex === null ? undefined : sightings[pendingDeleteIndex]
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: 'idle' })
  const [showSubmitDialog, setShowSubmitDialog] = useState(false)
  const [activeStep, setActiveStep] = useState('walk-completion')
  const [isOnline, setIsOnline] = useState(true)
  const [mediaSyncKey, setMediaSyncKey] = useState(0)
  const [observationMedia, setObservationMedia] = useState<MediaItem[]>(existingObservation?.media ?? [])
  const [conflictState, setConflictState] = useState<{
    serverUpdatedAt: string
    localLastModified: number
  } | null>(null)
  const syncingRef = useRef(false)
  const wasOfflineRef = useRef(false)
  const leavingRef = useRef(false)
  const pendingUploadsRef = useRef(new Set<string>())
  const [justAddedId, setJustAddedId] = useState<string | null>(null)
  const router = useRouter()

  const trackUploads = useCallback((count: number, uploaderId: string) => {
    if (count > 0) pendingUploadsRef.current.add(uploaderId)
    else pendingUploadsRef.current.delete(uploaderId)
  }, [])

  // Step indicator setup
  const hasSightingsForSteps = sightings.some(s => s.species)
  const steps = useMemo(() => {
    const base = [
      { id: 'walk-completion', label: 'Completion' },
      { id: 'sightings', label: 'Sightings' },
      { id: 'notes', label: 'Notes' },
    ]
    if (!hasSightingsForSteps) {
      base.push({ id: 'location', label: 'Location' })
      base.push({ id: 'photos', label: 'Photos' })
    }
    return base
  }, [hasSightingsForSteps])

  // IntersectionObserver to track active step
  useEffect(() => {
    const stepIds = steps.map(s => s.id)
    const elements = stepIds.map(id => document.getElementById(`step-${id}`)).filter(Boolean) as HTMLElement[]
    if (elements.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter(e => e.isIntersecting)
        if (visible.length > 0) {
          visible.sort((a, b) => b.intersectionRatio - a.intersectionRatio)
          const id = visible[0].target.id.replace('step-', '')
          setActiveStep(id)
        }
      },
      { threshold: 0.3, rootMargin: '-80px 0px -50% 0px' }
    )

    elements.forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [steps])

  const scrollToStep = (stepId: string) => {
    document.getElementById(`step-${stepId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Ref that always holds current form state
  const formStateRef = useRef({ walkCompletion, completionComment, notes, lat, lng, locationAccuracyM, observationId, clientDraftId, sightings })
  formStateRef.current = { walkCompletion, completionComment, notes, lat, lng, locationAccuracyM, observationId, clientDraftId, sightings }

  // --- DIRTY STATE TRACKING (two-tier) ---
  const lastLocalSnapshotRef = useRef<string>('')
  const lastServerSnapshotRef = useRef<string>('')

  const serializeFormState = useCallback((state: typeof formStateRef.current) => {
    return JSON.stringify({
      wc: state.walkCompletion,
      cc: state.completionComment,
      n: state.notes,
      la: state.lat,
      ln: state.lng,
      a: state.locationAccuracyM,
      s: state.sightings.map(s => ({
        sp: s.species, so: s.speciesOther, c: s.count, o: s.observedAt, la: s.lat, ln: s.lng, a: s.locationAccuracyM, n: s.notes,
      })),
    })
  }, [])

  const getDirtyState = useCallback(() => {
    const current = serializeFormState(formStateRef.current)
    return {
      localDirty: lastLocalSnapshotRef.current !== '' && current !== lastLocalSnapshotRef.current,
      serverDirty: lastServerSnapshotRef.current !== '' && current !== lastServerSnapshotRef.current,
    }
  }, [serializeFormState])

  const updateLocalSnapshot = useCallback((snapshot?: string) => {
    lastLocalSnapshotRef.current = snapshot ?? serializeFormState(formStateRef.current)
  }, [serializeFormState])

  const updateServerSnapshot = useCallback((snapshot?: string) => {
    lastServerSnapshotRef.current = snapshot ?? serializeFormState(formStateRef.current)
  }, [serializeFormState])

  const updateBothSnapshots = useCallback(() => {
    const snap = serializeFormState(formStateRef.current)
    lastLocalSnapshotRef.current = snap
    lastServerSnapshotRef.current = snap
  }, [serializeFormState])

  // --- LOCAL-FIRST INITIALIZATION ---
  useEffect(() => {
    async function initializeFromLocalFirst() {
      const draft = await getDraft(slot.id)

      if (draft) {
        // IndexedDB has data — use it as source of truth
        const data = draft.data
        setWalkCompletion(data.walkCompletion)
        setCompletionComment(data.completionComment ?? '')
        setNotes(data.notes ?? '')
        setLat(data.lat ?? null)
        setLng(data.lng ?? null)
        setLocationAccuracyM(data.locationAccuracyM ?? null)
        setObservationId(data.observationId)
        if (data.observationId) setClientDraftId(data.observationId)
        // Merge media from server props (media can't be stored in IndexedDB)
        setSightings((data.sightings ?? []).map(ds => {
          const withOther = { ...ds, speciesOther: ds.speciesOther || '' }
          if (ds.id && existingObservation?.sightings) {
            const ss = existingObservation.sightings.find(s => s.id === ds.id)
            if (ss) return { ...withOther, media: ss.media || [] }
          }
          return { ...withOther, media: ds.media ?? [] }
        }))
      } else if (existingObservation) {
        // No local draft, server has data — seed IndexedDB from server
        await putDraft(slot.id, {
          observationId: existingObservation.id,
          clientDraftId: existingObservation.id,
          walkCompletion: existingObservation.walkCompletion,
          completionComment: existingObservation.completionComment ?? undefined,
          outcome: existingObservation.outcome,
          notes: existingObservation.notes ?? undefined,
          lat: existingObservation.lat ?? undefined,
          lng: existingObservation.lng ?? undefined,
          locationAccuracyM: existingObservation.locationAccuracyM ?? undefined,
          sightings: existingObservation.sightings.map(s => ({
            id: s.id,
            clientTempId: s.id,
            species: s.species,
            speciesOther: s.speciesOther || '',
            count: s.count,
            observedAt: s.observedAt || '',
            lat: fromStoredCoordinate(s.lat),
            lng: fromStoredCoordinate(s.lng),
            locationAccuracyM: s.locationAccuracyM ?? null,
            notes: s.notes || '',
            media: s.media || [],
          })),
        }, existingObservation.serverUpdatedAt)
        // State already initialized from props
      }
      // If neither: empty defaults (new observation or offline first visit)
    }
    initializeFromLocalFirst().then(async () => {
      // Initialize dirty-state snapshots after form state is loaded
      // Use requestAnimationFrame to ensure state updates have flushed
      requestAnimationFrame(() => {
        updateBothSnapshots()
      })

      // If there's a local draft and we're online, push to server
      // (covers case where tab-close save wrote to IndexedDB but server push didn't complete)
      const draft = await getDraft(slot.id)
      if (draft && navigator.onLine) {
        // Check for conflicts before pushing (same logic as syncOnReconnect)
        const serverMeta = await getObservationMeta(slot.id)
        if (serverMeta && draft.serverUpdatedAt) {
          const serverTime = new Date(serverMeta.updatedAt).getTime()
          const localKnownServerTime = new Date(draft.serverUpdatedAt).getTime()
          if (serverTime > localKnownServerTime) {
            if (serverMeta.lastUserAgent && serverMeta.lastUserAgent !== navigator.userAgent) {
              setConflictState({
                serverUpdatedAt: serverMeta.updatedAt,
                localLastModified: draft.lastModified,
              })
              return
            }
          }
        }
        pushLocalToServer()
      }
    })
  }, [slot.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // --- ONLINE/OFFLINE DETECTION + RECONNECT ---
  // a CONFLICT or a teammate-first insert means the shared report moved on
  // without us; offer the keep-local/use-server dialog instead of a dead-end
  const surfaceSaveConflict = async () => {
    const serverData = await getObservationFull(slot.id)
    if (serverData) {
      const draft = await getDraft(slot.id)
      setConflictState({
        serverUpdatedAt: serverData.serverUpdatedAt,
        localLastModified: draft?.lastModified ?? Date.now(),
      })
    } else {
      setError('Failed to sync: the report changed on the server. Reload the page to continue.')
    }
  }

  /** Resolves true only when the server accepted the local draft. */
  const pushLocalToServer = async (opts?: { ignoreConflictGuard?: boolean }): Promise<boolean> => {
    const draft = await getDraft(slot.id)
    if (!draft) return false

    const draftSightings = (draft.data.sightings ?? []).filter(s => s.species)
    const hasSightings = draftSightings.length > 0
    const saveResult = await saveDraft({
      walkId: slot.id,
      observationId: draft.data.observationId,
      walkCompletion: draft.data.walkCompletion,
      completionComment: draft.data.completionComment,
      outcome: draft.data.outcome ?? (hasSightings ? 'SIGHTED' : 'NOT_SIGHTED'),
      notes: draft.data.notes,
      lat: draft.data.lat,
      lng: draft.data.lng,
      locationAccuracyM: draft.data.locationAccuracyM,
      sightings: draftSightings.map(s => ({
        id: s.id,
        species: s.species as 'RBL' | 'LTM' | 'DUSKY' | 'OTHER',
        species_other: s.speciesOther || undefined,
        count: s.count,
        observed_at: s.observedAt || undefined,
        lat: s.lat ?? MISSING_COORDINATE,
        lng: s.lng ?? MISSING_COORDINATE,
        location_accuracy_m: s.locationAccuracyM ?? null,
        notes: s.notes || undefined,
      })),
      userAgent: navigator.userAgent,
      // stale writes fail with CONFLICT; ignoreConflictGuard is the explicit
      // keep-local override from the conflict dialog
      expectedUpdatedAt: opts?.ignoreConflictGuard ? undefined : (draft.serverUpdatedAt ?? undefined),
    })

    if (saveResult.error === 'CONFLICT' || saveResult.error === 'You already have a report for this walk.') {
      await surfaceSaveConflict()
      return false
    }

    if (saveResult.error) {
      setError('Failed to sync: ' + saveResult.error)
      return false
    }

    updateServerSnapshot()

    // Map sighting IDs → media-queue
    const freshSightingIds = saveResult.sightingIds || []
    for (let i = 0; i < draftSightings.length && i < freshSightingIds.length; i++) {
      const tempId = draftSightings[i].clientTempId
      const serverId = freshSightingIds[i]
      const queued = await getMediaByClientParent(tempId)
      for (const mq of queued) {
        await updateMediaResolvedParentId(mq.id, serverId)
      }
    }

    // Remap observation-level media (NOT_SIGHTED case)
    const newObservationId = saveResult.observationId || draft.data.observationId
    if (newObservationId && draft.data.clientDraftId && draft.data.clientDraftId !== newObservationId) {
      const obsMedia = await getMediaByClientParent(draft.data.clientDraftId)
      for (const mq of obsMedia) {
        await updateMediaResolvedParentId(mq.id, newObservationId)
      }
    }

    // Upload queued media
    await processOutbox()

    // Update draft with server IDs + serverUpdatedAt
    const updatedSightings = draftSightings.map((s, i) => ({
      ...s,
      id: i < freshSightingIds.length ? freshSightingIds[i] : s.id,
    }))
    const newObsId = saveResult.observationId || draft.data.observationId
    await putDraft(slot.id, {
      ...draft.data,
      observationId: newObsId,
      clientDraftId: newObsId || draft.data.clientDraftId,
      sightings: updatedSightings,
    }, saveResult.serverUpdatedAt ?? null)

    // Update React state
    if (saveResult.observationId) setObservationId(saveResult.observationId)
    if (freshSightingIds.length > 0) {
      // Fetch media via server action
      const mediaItems = await getMediaBySightingIds(freshSightingIds)
      const mediaBySighting = new Map<string, MediaItem[]>()
      for (const m of mediaItems) {
        const sid = m.sighting_id as string
        if (!mediaBySighting.has(sid)) mediaBySighting.set(sid, [])
        mediaBySighting.get(sid)!.push(m as MediaItem)
      }
      setSightings(prev => {
        const validIndexes: number[] = []
        prev.forEach((s, i) => { if (s.species) validIndexes.push(i) })
        return prev.map((s, i) => {
          const validIdx = validIndexes.indexOf(i)
          if (validIdx >= 0 && validIdx < freshSightingIds.length) {
            const serverId = freshSightingIds[validIdx]
            return { ...s, id: serverId, media: mediaBySighting.get(serverId) || s.media }
          }
          return s
        })
      })
    }
    const refreshed = await getObservationFull(slot.id)
    if (refreshed) setObservationMedia(refreshed.media)
    setMediaSyncKey(k => k + 1)

    // Only the worker acknowledges successful uploads. Keep failed files for retry.
    const parentIds = new Set([draft.data.clientDraftId, draft.data.observationId, ...draftSightings.map(s => s.clientTempId)].filter(Boolean) as string[])
    for (const parentId of parentIds) {
      if ((await getMediaByClientParent(parentId)).length > 0) {
        throw new Error('Some photos are still queued or failed to upload. Let them upload, or remove them before submitting.')
      }
    }
    return true
  }

  const markServerSaved = () => {
    if (saveRetryTimerRef.current) clearTimeout(saveRetryTimerRef.current)
    saveRetryTimerRef.current = null
    saveRetryAttemptRef.current = 0
    setError('')
    setSaveStatus({ kind: 'saved', at: formatTime_HH_MM(new Date()) })
  }

  const syncOnReconnectRef = useRef<() => Promise<void>>(async () => {})
  const syncOnReconnect = async () => {
    if (syncingRef.current) return
    syncingRef.current = true
    setError('')
    try {
      // Write current form state to IndexedDB
      const fs = formStateRef.current
      const filteredSightings = fs.sightings.filter(s => s.species)
      const hasSightings = filteredSightings.length > 0
      const existingDraft = await getDraft(slot.id)

      await putDraft(slot.id, {
        observationId: fs.observationId,
        clientDraftId: fs.clientDraftId,
        walkCompletion: fs.walkCompletion as 'COMPLETED' | 'PARTIAL' | 'ABORTED',
        completionComment: fs.completionComment || undefined,
        outcome: hasSightings ? 'SIGHTED' : 'NOT_SIGHTED',
        notes: fs.notes || undefined,
        lat: fs.lat ?? undefined,
        lng: fs.lng ?? undefined,
        locationAccuracyM: fs.locationAccuracyM ?? undefined,
        sightings: filteredSightings,
      }, existingDraft?.serverUpdatedAt ?? null)

      // Check for conflicts
      const serverMeta = await getObservationMeta(slot.id)
      const freshDraft = await getDraft(slot.id)

      if (!freshDraft && !serverMeta) {
        // Nothing anywhere — nothing to sync
        syncingRef.current = false
        return
      }

      if (serverMeta && freshDraft?.serverUpdatedAt) {
        const serverTime = new Date(serverMeta.updatedAt).getTime()
        const localKnownServerTime = new Date(freshDraft.serverUpdatedAt).getTime()

        if (serverTime > localKnownServerTime) {
          // Server changed since our last sync
          if (serverMeta.lastUserAgent && serverMeta.lastUserAgent !== navigator.userAgent) {
            // Different device — show conflict dialog
            setConflictState({
              serverUpdatedAt: serverMeta.updatedAt,
              localLastModified: freshDraft.lastModified,
            })
            syncingRef.current = false
            return
          }
          // Same device — push local (user's latest intent)
        }
      }

      // No conflict — push local to server
      if (await pushLocalToServer()) markServerSaved()
      else setSaveStatus({ kind: 'local', at: formatTime_HH_MM(new Date()) })
    } catch (err) {
      console.error('[offline-sync] sync on reconnect failed:', err)
      setError('Failed to sync: ' + String(err))
    } finally {
      syncingRef.current = false
    }
  }
  syncOnReconnectRef.current = syncOnReconnect

  // Conflict resolution handlers
  const handleKeepLocal = async () => {
    setConflictState(null)
    syncingRef.current = true
    try {
      // a teammate may have created the shared report while we were offline;
      // adopt its id so the push updates that row instead of re-attempting the
      // insert. keep clientDraftId as-is so queued observation-level photos
      // stay attached and get remapped by the push.
      const serverData = await getObservationFull(slot.id)
      const draft = await getDraft(slot.id)
      if (serverData && draft && !draft.data.observationId) {
        setObservationId(serverData.id)
        await putDraft(slot.id, {
          ...draft.data,
          observationId: serverData.id,
        }, serverData.serverUpdatedAt)
      }
      // explicit user override: push without the optimistic-concurrency
      // guard, same semantics the dialog promises
      if (await pushLocalToServer({ ignoreConflictGuard: true })) markServerSaved()
      else setSaveStatus({ kind: 'local', at: formatTime_HH_MM(new Date()) })
    } catch (err) {
      setError('Failed to sync: ' + String(err))
    } finally {
      syncingRef.current = false
    }
  }

  const handleUseServer = async () => {
    setConflictState(null)
    try {
      const serverData = await getObservationFull(slot.id)
      if (!serverData) {
        setError('Failed to fetch server data')
        return
      }
      // Overwrite IndexedDB + form state with server data
      const serverSightings: SightingForm[] = serverData.sightings.map(s => ({
        id: s.id,
        clientTempId: s.id,
        species: s.species as SightingForm['species'],
        speciesOther: s.speciesOther || '',
        count: s.count,
        observedAt: s.observedAt || '',
        lat: fromStoredCoordinate(s.lat),
        lng: fromStoredCoordinate(s.lng),
        locationAccuracyM: s.locationAccuracyM ?? null,
        notes: s.notes || '',
        media: s.media || [],
      }))
      await putDraft(slot.id, {
        observationId: serverData.id,
        clientDraftId: serverData.id,
        walkCompletion: serverData.walkCompletion as 'COMPLETED' | 'PARTIAL' | 'ABORTED',
        completionComment: serverData.completionComment ?? undefined,
        outcome: serverData.outcome as 'SIGHTED' | 'NOT_SIGHTED',
        notes: serverData.notes ?? undefined,
        lat: serverData.lat ?? undefined,
        lng: serverData.lng ?? undefined,
        locationAccuracyM: serverData.locationAccuracyM ?? undefined,
        sightings: serverSightings,
      }, serverData.serverUpdatedAt)

      setWalkCompletion(serverData.walkCompletion)
      setCompletionComment(serverData.completionComment ?? '')
      setNotes(serverData.notes ?? '')
      setLat(serverData.lat ?? null)
      setLng(serverData.lng ?? null)
      setLocationAccuracyM(serverData.locationAccuracyM ?? null)
      setObservationId(serverData.id)
      setSightings(serverSightings)
      setObservationMedia(serverData.media)

      // Clean up any queued offline items
      await clearSyncStateForWalk(slot.id)
      setMediaSyncKey(k => k + 1)
      setSaveStatus({ kind: 'saved', at: formatTime_HH_MM(new Date()) })

      // Reset dirty-state snapshots after applying server data
      requestAnimationFrame(() => updateBothSnapshots())
    } catch (err) {
      setError('Failed to load server version: ' + String(err))
    }
  }

  useEffect(() => {
    setIsOnline(navigator.onLine)
    wasOfflineRef.current = !navigator.onLine
    const goOnline = () => {
      setIsOnline(true)
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false
        syncOnReconnectRef.current()
      }
    }
    const goOffline = () => {
      setIsOnline(false)
      wasOfflineRef.current = true
    }
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  // --- UNSAVED CHANGES ON NAVIGATION ---
  const hasUnsavedChanges = useCallback(() => {
    if (leavingRef.current) return false
    if (pendingUploadsRef.current.size > 0) return true
    const { localDirty, serverDirty } = getDirtyState()
    return localDirty || (navigator.onLine && serverDirty)
  }, [getDirtyState])

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges()) return
      event.preventDefault()
      event.returnValue = ''
    }
    // Restore the current editor entry on Stay before Next handles traversal.
    const editorUrl = window.location.href
    const editorState = window.history.state
    const onPopState = (event: PopStateEvent) => {
      if (!hasUnsavedChanges()) return
      if (window.confirm('Leave without saving your latest report changes?')) {
        leavingRef.current = true
        return
      }
      event.stopImmediatePropagation()
      window.history.pushState(editorState, '', editorUrl)
    }
    window.addEventListener('popstate', onPopState, true)
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('popstate', onPopState, true)
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [hasUnsavedChanges])
  // Ref for handleSaveDraft (assigned after function is defined below)
  const handleSaveDraftRef = useRef<(silent?: boolean) => Promise<void>>(() => Promise.resolve())

  // Full save (IndexedDB + server) on page background / tab close (best-effort)
  useEffect(() => {
    const handler = () => {
      if (document.visibilityState === 'hidden') {
        const { localDirty } = getDirtyState()
        if (localDirty && !leavingRef.current) {
          handleSaveDraftRef.current(true)
        }
      }
    }
    document.addEventListener('visibilitychange', handler)
    return () => document.removeEventListener('visibilitychange', handler)
  }, [getDirtyState])

  // Ask before internal navigation; Leave explicitly permits unsaved changes.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const anchor = (e.target as Element).closest('a')
      if (!anchor || e.defaultPrevented) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return
      const href = anchor.getAttribute('href')
      if (!href || href.startsWith('#')) return
      const destination = new URL(href, window.location.href)
      if (destination.origin !== window.location.origin) return // beforeunload handles external links
      if (destination.pathname === window.location.pathname && destination.search === window.location.search) return
      if (!hasUnsavedChanges()) return

      e.preventDefault()
      e.stopPropagation()
      if (!window.confirm('Leave without saving your latest report changes?')) return
      leavingRef.current = true
      router.push(destination.pathname + destination.search + destination.hash)
    }
    document.addEventListener('click', handler, true)
    return () => document.removeEventListener('click', handler, true)
  }, [hasUnsavedChanges, router])

  // Component unmount: fire-and-forget full save (covers browser back, programmatic navigation)
  // Page doesn't unload during Next.js client-side nav, so the async operation completes.
  useEffect(() => {
    return () => {
      const { localDirty } = getDirtyState()
      if (localDirty && !leavingRef.current) {
        handleSaveDraftRef.current(true)
      }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // --- SIGHTING MANAGEMENT ---
  const onWalkDate = (time: string) => (time ? `${slot.walkDate}T${time}` : '')

  const addSighting = () => {
    const now = new Date()
    const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const lastSighting = sightings.at(-1)
    const previousTime = lastSighting && wallClockTime(lastSighting.observedAt)
    const clientTempId = crypto.randomUUID()
    setJustAddedId(clientTempId)
    setExpandedId(clientTempId)

    setSightings(prev => [...prev, {
      clientTempId,
      species: '',
      speciesOther: '',
      count: '',
      observedAt: onWalkDate(previousTime || nowTime),
      lat: null,
      lng: null,
      locationAccuracyM: null,
      notes: '',
      media: [],
    }])
  }

  useEffect(() => {
    if (!justAddedId) return
    const card = document.getElementById(`sighting-${justAddedId}`)
    card?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    card?.querySelector('select')?.focus({ preventScroll: true })
    setJustAddedId(null)
  }, [justAddedId])

  const applyPendingPhoto = () => {
    if (!pendingPhoto) return
    const { index, details } = pendingPhoto
    if (details.time) updateSighting(index, 'observedAt', onWalkDate(details.time))
    if (details.lat !== null && details.lng !== null) {
      updateSighting(index, 'lat', details.lat)
      updateSighting(index, 'lng', details.lng)
      updateSighting(index, 'locationAccuracyM', null)
    }
    setPendingPhoto(null)
  }

  const removeSighting = (index: number) => {
    setSightings(prev => prev.filter((_, i) => i !== index))
  }

  const requestRemoveSighting = (index: number) => {
    if (sightingHasData(sightings[index])) setPendingDeleteIndex(index)
    else removeSighting(index)
  }

  const [autoSaveCounter, setAutoSaveCounter] = useState(0)
  const [autoSavingIndexes, setAutoSavingIndexes] = useState<Set<number>>(new Set())
  const debouncedSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const triggerDebouncedSave = () => {
    if (debouncedSaveRef.current) clearTimeout(debouncedSaveRef.current)
    debouncedSaveRef.current = setTimeout(() => {
      setAutoSaveCounter(c => c + 1)
    }, 1500)
  }

  const updateSighting = (index: number, field: keyof SightingForm, value: string | number | null) => {
    setSightings(prev => {
      const updated = prev.map((s, i) => i === index ? { ...s, [field]: value } : s)
      if (field === 'species' && value && !prev[index].id) {
        setAutoSavingIndexes(prev => new Set(prev).add(index))
        setAutoSaveCounter(c => c + 1)
      } else if (field !== 'media') {
        triggerDebouncedSave()
      }
      return updated
    })
  }

  const buildSightingsPayload = (fromSightings?: SightingForm[]) => {
    return (fromSightings ?? sightings).filter(s => s.species).map(s => ({
      id: s.id,
      species: s.species as 'RBL' | 'LTM' | 'DUSKY' | 'OTHER',
      species_other: s.speciesOther || undefined,
      count: s.count,
      observed_at: s.observedAt || undefined,
      lat: s.lat ?? MISSING_COORDINATE,
      lng: s.lng ?? MISSING_COORDINATE,
      location_accuracy_m: s.locationAccuracyM ?? null,
      notes: s.notes || undefined,
    }))
  }

  // --- SAVE DRAFT (LOCAL-FIRST) ---
  const buildDraftData = () => {
    const hasSightings = sightings.some(s => s.species)
    return {
      observationId,
      clientDraftId,
      walkCompletion: walkCompletion as 'COMPLETED' | 'PARTIAL' | 'ABORTED',
      completionComment: completionComment || undefined,
      outcome: (hasSightings ? 'SIGHTED' : 'NOT_SIGHTED') as 'SIGHTED' | 'NOT_SIGHTED',
      notes: notes || undefined,
      lat: lat ?? undefined,
      lng: lng ?? undefined,
      locationAccuracyM: locationAccuracyM ?? undefined,
      sightings: sightings.filter(s => s.species),
    }
  }

  // Never deletes the draft: only a confirmed submit does that.
  const applySaveResult = async (
    formData: ReturnType<typeof buildDraftData>,
    result: { observationId?: string; sightingIds?: string[]; serverUpdatedAt?: string },
  ) => {
    const newSightingIds = result.sightingIds || []

    if (result.observationId) {
      setObservationId(result.observationId)
      setClientDraftId(result.observationId)
    }
    if (newSightingIds.length > 0) {
      setSightings(prev => {
        const validIndexes: number[] = []
        prev.forEach((s, i) => { if (s.species) validIndexes.push(i) })
        return prev.map((s, i) => {
          const validIdx = validIndexes.indexOf(i)
          if (validIdx >= 0 && validIdx < newSightingIds.length) {
            return { ...s, id: newSightingIds[validIdx] }
          }
          return s
        })
      })
    }

    await putDraft(slot.id, {
      ...formData,
      observationId: result.observationId || formData.observationId,
      sightings: formData.sightings.map((s, i) => ({
        ...s,
        id: i < newSightingIds.length ? newSightingIds[i] : s.id,
      })),
    }, result.serverUpdatedAt ?? null)
  }

  // Backs off so a struggling server isn't hammered; only a successful save resets it.
  const scheduleSaveRetry = () => {
    // The unmount save may fail after the editor is gone; nothing should retry for it.
    if (!mountedRef.current) return
    if (saveRetryTimerRef.current) clearTimeout(saveRetryTimerRef.current)
    setSaveStatus({ kind: 'retrying' })
    const delay = Math.min(SAVE_RETRY_MAX_MS, SAVE_RETRY_BASE_MS * 2 ** saveRetryAttemptRef.current)
    saveRetryAttemptRef.current += 1
    saveRetryTimerRef.current = setTimeout(() => {
      saveRetryTimerRef.current = null
      handleSaveDraftRef.current(true)
    }, delay)
  }

  const handleSaveDraft = async (silent = false): Promise<void> => {
    if (syncingRef.current || leavingRef.current || submittingRef.current) return // Don't save during sync, submit or after intentional departure
    const savingSnapshot = serializeFormState(formStateRef.current)
    setSaving(true)
    if (!silent) setError('')
    if (saveRetryTimerRef.current) clearTimeout(saveRetryTimerRef.current)
    saveRetryTimerRef.current = null
    // An automatic save keeps showing the failure until one gets through.
    setSaveStatus(prev => silent && (prev.kind === 'retrying' || prev.kind === 'failed') ? prev : { kind: 'saving' })

    try {
      const validSightings = buildSightingsPayload()
      const formData = buildDraftData()

      // 1. Always write to IndexedDB first (local-first)
      const existingDraft = await getDraft(slot.id)
      const cachedServerUpdatedAt = existingDraft?.serverUpdatedAt ?? null
      await putDraft(slot.id, formData, cachedServerUpdatedAt)
      updateLocalSnapshot(savingSnapshot)
      const savedLocally: SaveStatus = { kind: 'local', at: formatTime_HH_MM(new Date()) }

      if (!navigator.onLine) {
        setSaveStatus(savedLocally)
        return
      }

      const result = await saveDraft({
        walkId: slot.id,
        observationId,
        walkCompletion: walkCompletion,
        completionComment: completionComment || undefined,
        outcome: formData.outcome,
        notes: notes || undefined,
        lat: lat ?? undefined,
        lng: lng ?? undefined,
        locationAccuracyM: locationAccuracyM ?? undefined,
        sightings: validSightings,
        userAgent: navigator.userAgent,
        expectedUpdatedAt: cachedServerUpdatedAt ?? undefined,
      })

      if (result.error === 'CONFLICT' || result.error === 'You already have a report for this walk.') {
        // server moved on or a teammate created the shared report: surface the
        // keep-local/use-server dialog instead of a bare dead-end error
        await surfaceSaveConflict()
        setSaveStatus(savedLocally)
      } else if (result.error) {
        setSaveStatus({ kind: 'failed' })
        setError(result.error)
      } else {
        await applySaveResult(formData, result)
        updateServerSnapshot(savingSnapshot)
        markServerSaved()
      }
    } catch (err) {
      console.error('[save] draft save failed:', err)
      scheduleSaveRetry()
    } finally {
      setSaving(false)
    }
  }
  handleSaveDraftRef.current = handleSaveDraft

  const saveDraftOnDevice = async () => {
    const snapshot = serializeFormState(formStateRef.current)
    const existingDraft = await getDraft(slot.id)
    await putDraft(slot.id, buildDraftData(), existingDraft?.serverUpdatedAt ?? null)
    updateLocalSnapshot(snapshot)
  }

  // Auto-save
  const autoSaveRef = useRef(0)
  useEffect(() => {
    if (autoSaveCounter > 0 && autoSaveCounter !== autoSaveRef.current) {
      autoSaveRef.current = autoSaveCounter
      // While a retry is waiting, the edit stays on the device; the retry sends it.
      const save = saveRetryTimerRef.current ? saveDraftOnDevice : () => handleSaveDraft(true)
      save().then(() => setAutoSavingIndexes(new Set()))
    }
  }, [autoSaveCounter]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (debouncedSaveRef.current) clearTimeout(debouncedSaveRef.current)
      if (saveRetryTimerRef.current) clearTimeout(saveRetryTimerRef.current)
    }
  }, [])

  // --- SUBMIT ---
  const handleSubmit = () => {
    setShowSubmitDialog(true)
  }

  // Submit saves the draft itself; an autosave or retry in between would race it with the same version.
  const confirmSubmit = async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    if (debouncedSaveRef.current) clearTimeout(debouncedSaveRef.current)
    if (saveRetryTimerRef.current) clearTimeout(saveRetryTimerRef.current)
    saveRetryTimerRef.current = null
    try {
      await submitReport()
    } finally {
      submittingRef.current = false
    }
  }

  const submitReport = async () => {
    if (submitting) return // guard against double-submit
    setSaving(true)
    setSubmitting(true)
    setError('')

    const validSightings = buildSightingsPayload()
    const hasSightingsNow = validSightings.length > 0
    const outcome = hasSightingsNow ? 'SIGHTED' : 'NOT_SIGHTED'

    const blockedIndex = sightings.findIndex(s => sightingProblem(s) !== null)
    if (blockedIndex >= 0) {
      const blocked = sightings[blockedIndex]
      setError(`Sighting #${blockedIndex + 1} (${getSpeciesDisplayName(blocked.species, blocked.speciesOther)}) needs ${sightingProblem(blocked)}.`)
      setExpandedId(blocked.clientTempId)
      document.getElementById(`sighting-${blocked.clientTempId}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
      setShowSubmitDialog(false)
      setSaving(false)
      setSubmitting(false)
      return
    }

    // RLS blocks media uploads once the report is submitted, so anything still
    // uploading or queued offline would be permanently stranded — abort before
    // saveDraft/submitObservation touch the server.
    if (pendingUploadsRef.current.size > 0) {
      setError('Photos are still uploading. Wait for them to finish before submitting so none are left queued.')
      setShowSubmitDialog(false)
      setSaving(false)
      setSubmitting(false)
      return
    }
    const draftForSubmit = await getDraft(slot.id)
    const submitParentIds = new Set(
      [
        clientDraftId,
        observationId,
        draftForSubmit?.data.clientDraftId,
        draftForSubmit?.data.observationId,
        ...sightings.flatMap(s => [s.clientTempId, s.id]),
        ...(draftForSubmit?.data.sightings ?? []).flatMap(s => [s.clientTempId, s.id]),
      ].filter(Boolean) as string[]
    )
    for (const parentId of submitParentIds) {
      if ((await getMediaByClientParent(parentId)).length > 0) {
        setError('Some photos on this device are still queued or failed to upload, and cannot be added after submission. Let them upload, or remove them before submitting.')
        setShowSubmitDialog(false)
        setSaving(false)
        setSubmitting(false)
        return
      }
    }

    const saveResult = await saveDraft({
      walkId: slot.id,
      observationId,
      walkCompletion: walkCompletion,
      completionComment: completionComment || undefined,
      outcome,
      notes: notes || undefined,
      lat: lat ?? undefined,
      lng: lng ?? undefined,
      locationAccuracyM: locationAccuracyM ?? undefined,
      sightings: validSightings,
      userAgent: navigator.userAgent,
      expectedUpdatedAt: draftForSubmit?.serverUpdatedAt ?? undefined,
    })

    if (saveResult.error === 'CONFLICT' || saveResult.error === 'You already have a report for this walk.') {
      // the shared report moved on: surface the conflict dialog and abort the
      // submit so the user can resolve it and try again
      await surfaceSaveConflict()
      setShowSubmitDialog(false)
      setSaving(false)
      setSubmitting(false)
      return
    }

    if (saveResult.error) {
      setError(saveResult.error)
      setShowSubmitDialog(false)
      setSaving(false)
      setSubmitting(false)
      return
    }

    const obsId = saveResult.observationId || observationId
    if (!obsId) {
      setError('Failed to save observation')
      setShowSubmitDialog(false)
      setSaving(false)
      setSubmitting(false)
      return
    }

    // The save advanced the server version; record it before submitting so a
    // failed submit does not leave a stale version that the next sync reports as a conflict.
    await applySaveResult(buildDraftData(), saveResult)
    updateServerSnapshot()

    const submitResult = await submitObservation(obsId, slot.id)
    if (submitResult.error) {
      setError(submitResult.error)
      setShowSubmitDialog(false)
    } else {
      // Only time we delete the draft — observation is finalized
      await deleteDraft(slot.id)
      await clearSyncStateForWalk(slot.id)
      leavingRef.current = true
      router.push(`/report/${slot.id}`)
    }
    setSaving(false)
    setSubmitting(false)
  }

  const hasSightings = sightings.some(s => s.species)

  return (
    <ReportMediaBudgetProvider maxFiles={maxMediaPerReport} parents={[
      { key: 'observation', clientParentId: clientDraftId, count: observationMedia.length },
      ...sightings.map(s => ({ key: s.clientTempId, clientParentId: s.clientTempId, count: s.media.length })),
    ]}>
    <div
      className="space-y-6 pb-16"
      onFocusCapture={(e) => setTyping(isTextEntry(e.target) && Boolean(window.matchMedia?.('(pointer: coarse)').matches))}
      onBlurCapture={() => setTyping(false)}
    >
      <Breadcrumb
        items={[
          { label: 'Reports', href: '/report' },
          { label: slot.locationName, href: `/report/${slot.id}` },
          { label: 'Edit' },
        ]}
      />

      <div>
        <h1 className="text-xl font-bold text-gray-900">Edit Report</h1>
        <p className="text-sm text-gray-500 mt-1">
          {slot.locationName} &middot; {formatDate(slot.walkDate, 'compact')}
        </p>
      </div>

      <StepIndicator steps={steps} activeStepId={activeStep} onStepClick={scrollToStep} />

      {/* Conflict resolution dialog */}
      {conflictState && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
          <p className="text-sm text-amber-800 font-medium">
            This report was edited on another device, or a teammate already created the shared report, while you were offline.
          </p>
          <div className="flex gap-3">
            <button
              onClick={handleKeepLocal}
              className="flex-1 py-2 px-3 bg-amber-600 text-white rounded-xl text-sm font-medium hover:bg-amber-700"
            >
              Keep my local changes
            </button>
            <button
              onClick={handleUseServer}
              className="flex-1 py-2 px-3 border border-amber-300 text-amber-800 rounded-xl text-sm font-medium hover:bg-amber-100"
            >
              Use server version
            </button>
          </div>
        </div>
      )}

      {/* Step 1: Walk Completion */}
      <div id="step-walk-completion" className="bg-white rounded-2xl p-5 shadow-sm space-y-3 scroll-mt-20">
        <h2 className="text-sm font-semibold text-gray-900">1. Walk Completion</h2>
        <div className="grid grid-cols-3 gap-2">
          {WALK_COMPLETION_OPTIONS.map(opt => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setWalkCompletion(opt.value)
                if (opt.value === 'COMPLETED') setCompletionComment('')
                triggerDebouncedSave()
              }}
              className={`py-2.5 px-3 rounded-xl text-sm font-medium transition-colors ${
                walkCompletion === opt.value
                  ? 'bg-green-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {(walkCompletion === 'PARTIAL' || walkCompletion === 'ABORTED') && (
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              Comment <span className="text-gray-400">(reason for {walkCompletion === 'PARTIAL' ? 'partial' : 'aborted'} walk)</span>
            </label>
            <textarea
              value={completionComment}
              onChange={(e) => { setCompletionComment(e.target.value); triggerDebouncedSave() }}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
              rows={2}
              placeholder="Why was the walk not completed?"
            />
          </div>
        )}
      </div>

      {/* Step 2: Sightings */}
      <div id="step-sightings" className="bg-white rounded-2xl p-5 shadow-sm space-y-4 scroll-mt-20">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-900">2. Sightings</h2>
        </div>

        {sightings.length === 0 && (
          <p className="text-sm text-gray-400 text-center py-4">
            No sightings yet
          </p>
        )}

        {sightings.map((sighting, index) => {
          const expanded = expandedId === sighting.clientTempId
          const incomplete = !sighting.species || sightingProblem(sighting) !== null
          const summary = sightingSummary(sighting)
          return (
            <div key={sighting.clientTempId} id={`sighting-${sighting.clientTempId}`} className="border border-gray-200 rounded-xl p-4 scroll-mt-20">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : sighting.clientTempId)}
                  aria-expanded={expanded}
                  aria-label={`Sighting ${index + 1}: ${summary}`}
                  className="flex-1 min-w-0 flex items-start gap-2 text-left"
                >
                  {expanded
                    ? <ChevronDown className="w-4 h-4 mt-0.5 shrink-0 text-gray-500" />
                    : <ChevronRight className="w-4 h-4 mt-0.5 shrink-0 text-gray-500" />}
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2 text-sm font-medium text-gray-700">
                      Sighting #{index + 1}
                      {!expanded && incomplete && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                          <span className="w-2 h-2 rounded-full bg-amber-500" />
                          Incomplete
                        </span>
                      )}
                    </span>
                    {!expanded && <span className="block text-xs text-gray-500 mt-1">{summary}</span>}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => requestRemoveSighting(index)}
                  aria-label={`Delete sighting ${index + 1}`}
                  className="-m-3.5 p-3.5 text-red-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div hidden={!expanded} className="mt-3 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Species *</label>
                  <select
                    value={sighting.species}
                    onChange={(e) => updateSighting(index, 'species', e.target.value)}
                    className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-500"
                  >
                    <option value="">Select species...</option>
                    {SPECIES_OPTIONS.map(s => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>

                {sighting.species === 'OTHER' && (
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">Species Name *</label>
                    <input
                      type="text"
                      value={sighting.speciesOther}
                      onChange={(e) => updateSighting(index, 'speciesOther', e.target.value)}
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                      placeholder="Enter species name..."
                    />
                  </div>
                )}

                {sighting.species && autoSavingIndexes.has(index) && (
                  <div className="flex items-center justify-center py-4">
                    <Loader2 className="w-5 h-5 text-gray-400 animate-spin" />
                  </div>
                )}

                {sighting.species && !autoSavingIndexes.has(index) && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-500 mb-1">Count *</label>
                        <input
                          type="text"
                          value={sighting.count}
                          onChange={(e) => updateSighting(index, 'count', e.target.value)}
                          className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                          placeholder="e.g. 3, 5-8, Unknown"
                        />
                      </div>
                      <div>
                        <label htmlFor={`time-${sighting.clientTempId}`} className="block text-xs font-medium text-gray-500 mb-1">Time</label>
                        <TimeInput
                          id={`time-${sighting.clientTempId}`}
                          value={wallClockTime(sighting.observedAt)}
                          onChange={(time) => {
                            updateSighting(index, 'observedAt', onWalkDate(time))
                          }}
                          className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">GPS Location *</label>
                      <LocationPicker
                        lat={sighting.lat}
                        lng={sighting.lng}
                        accuracy={sighting.locationAccuracyM}
                        active={expanded}
                        onLocationChange={(newLat, newLng, accuracy) => {
                          updateSighting(index, 'lat', newLat)
                          updateSighting(index, 'lng', newLng)
                          updateSighting(index, 'locationAccuracyM', accuracy)
                        }}
                      />
                      {(sighting.lat == null || sighting.lng == null) && (
                        <p className="text-xs text-amber-700 bg-amber-50 px-3 py-2 rounded-lg mt-2">
                          Location missing. Use current location or enter coordinates before submitting.
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Notes</label>
                      <textarea
                        value={sighting.notes}
                        onChange={(e) => updateSighting(index, 'notes', e.target.value)}
                        rows={2}
                        className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm resize-none focus:outline-none focus:ring-2 focus:ring-green-500"
                        placeholder="Describe behaviors and counts by age group (e.g. 2 adults, 1 juvenile, 1 infant)..."
                      />
                    </div>

                    {/* Media for this sighting */}
                    <div>
                      <MediaUploader
                        label="Photos"
                        parentType="sighting"
                        parentId={sighting.id ?? null}
                        clientParentId={sighting.clientTempId}
                        existingMedia={sighting.media}
                        onUploadingChange={trackUploads}
                        onMediaChange={media => setSightings(prev => prev.map(s => s.clientTempId === sighting.clientTempId && s.media !== media ? { ...s, media } : s))}
                        maxFiles={maxMediaPerReport}
                        onUsePhotoDetails={(details) => setPendingPhoto({ index, details })}
                        offline={!isOnline}
                        syncKey={mediaSyncKey}
                      />
                    </div>
                  </>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setExpandedId(null)}
                    className="px-3 py-1.5 text-sm font-medium text-green-600 hover:text-green-700"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          )
        })}

        <button
          type="button"
          onClick={addSighting}
          className="w-full flex items-center justify-center gap-1 py-2.5 border border-dashed border-green-300 rounded-xl text-sm text-green-600 font-medium hover:bg-green-50 hover:text-green-700"
        >
          <Plus className="w-4 h-4" />
          Add Sighting
        </button>
      </div>

      {/* Step 3: Additional Notes */}
      <div id="step-notes" className="bg-white rounded-2xl p-5 shadow-sm space-y-3 scroll-mt-20">
        <h2 className="text-sm font-semibold text-gray-900">3. Additional Notes</h2>
        <textarea
          value={notes}
          onChange={(e) => { setNotes(e.target.value); triggerDebouncedSave() }}
          rows={3}
          className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm resize-none focus:outline-none focus:ring-2 focus:ring-green-500"
          placeholder="Any additional observations or notes..."
        />
      </div>

      {/* Step 4: Walk Location (only when no sightings for NOT_SIGHTED) */}
      {!hasSightings && (
        <div id="step-location" className="bg-white rounded-2xl p-5 shadow-sm space-y-3 scroll-mt-20">
          <h2 className="text-sm font-semibold text-gray-900">4. Walk Location</h2>
          <p className="text-xs text-gray-400">Required when submitting with no sightings</p>
          <LocationPicker
            lat={lat}
            lng={lng}
            accuracy={locationAccuracyM}
            onLocationChange={(newLat, newLng, accuracy) => {
              setLat(newLat)
              setLng(newLng)
              setLocationAccuracyM(accuracy)
              triggerDebouncedSave()
            }}
          />
        </div>
      )}

      {/* Step 5: Observation-level media (only when no sightings for NOT_SIGHTED) */}
      {!hasSightings && (
        <div id="step-photos" className="bg-white rounded-2xl p-5 shadow-sm space-y-3 scroll-mt-20">
          <h2 className="text-sm font-semibold text-gray-900">5. Photos</h2>
          <MediaUploader
            label="Photos"
            parentType="observation"
            parentId={observationId ?? null}
            clientParentId={clientDraftId}
            existingMedia={observationMedia}
            onUploadingChange={trackUploads}
            onMediaChange={setObservationMedia}
            maxFiles={maxMediaPerReport}
            offline={!isOnline}
            syncKey={mediaSyncKey}
          />
        </div>
      )}

      {!isOnline && (
        <p className="text-sm text-amber-700 bg-amber-50 p-3 rounded-lg flex items-center gap-2">
          <span className="w-2 h-2 bg-amber-600 rounded-full"></span>
          You are offline. Changes will be saved locally and synced when you reconnect.
        </p>
      )}

      <SlotAttendanceCard
        slotId={slot.id}
        members={members}
        canEdit={canMarkAttendance}
        disabled={!isOnline}
      />

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-semibold">{saveStatus.kind === 'failed' ? 'Your changes were not saved' : 'An error occurred'}</p>
          <p className="mt-1 break-words">{error}</p>
        </div>
      )}

      {/* Portalled: a transformed ancestor (page fade-in) would pin a fixed bar to the page instead of the screen. */}
      {isClient && !typing && createPortal(
        <div
          role="toolbar"
          aria-label="Report actions"
          className="fixed left-0 right-0 bottom-[var(--bottom-nav-h)] md:left-64 md:bottom-0 z-40 bg-white/95 backdrop-blur-sm border-t border-gray-200"
        >
          <div className="max-w-lg md:max-w-6xl mx-auto px-4 py-2 flex items-center gap-2">
            <div aria-live="polite" className="flex-1 min-w-0 text-xs">
              {error && saveStatus.kind !== 'failed' ? (
                <p className="text-red-600">An error occurred. See details below.</p>
              ) : (
                <p className={SAVE_STATUS_COLOR[saveStatus.kind]}>{saveStatusText(saveStatus)}</p>
              )}
            </div>
            <button
              onClick={() => handleSaveDraft()}
              disabled={saving}
              className="shrink-0 py-2 px-3 rounded-xl border border-gray-300 text-gray-700 hover:bg-gray-50 text-sm font-medium transition-colors disabled:opacity-50"
            >
              Save Now
            </button>
            <button
              onClick={handleSubmit}
              disabled={!isOnline || saving || !walkCompletion}
              className="shrink-0 bg-green-600 text-white py-2 px-3 rounded-xl hover:bg-green-700 disabled:opacity-50 text-sm font-medium transition-colors"
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </div>,
        document.body,
      )}

      <ConfirmationDialog
        open={pendingDelete !== undefined}
        title="Delete sighting?"
        message={pendingDelete ? `Sighting #${(pendingDeleteIndex ?? 0) + 1} (${getSpeciesDisplayName(pendingDelete.species, pendingDelete.speciesOther) ?? 'no species'}) and everything entered for it, including photos, will be removed.` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (pendingDeleteIndex !== null) removeSighting(pendingDeleteIndex)
          setPendingDeleteIndex(null)
        }}
        onCancel={() => setPendingDeleteIndex(null)}
      />

      <ConfirmationDialog
        open={pendingPhotoSighting !== undefined}
        title="Use photo details?"
        message={pendingPhoto && pendingPhotoSighting ? (
          <>
            <span className="block">Sighting #{pendingPhoto.index + 1} ({getSpeciesDisplayName(pendingPhotoSighting.species, pendingPhotoSighting.speciesOther) ?? 'no species'}) will change:</span>
            {photoChangeLines(pendingPhotoSighting, pendingPhoto.details).map(line => (
              <span key={line} className="block mt-1 font-medium text-gray-700">{line}</span>
            ))}
          </>
        ) : ''}
        confirmLabel="Confirm change"
        cancelLabel="Discard change"
        onConfirm={applyPendingPhoto}
        onCancel={() => setPendingPhoto(null)}
      />

      <ConfirmationDialog
        open={showSubmitDialog}
        title="Submit Report"
        message={
          sightings.some(s => s.species)
            ? "Submit this report? You won't be able to edit it after submission."
            : "You haven't added any sightings. Submit? You won't be able to edit it after submission."
        }
        confirmLabel="Submit"
        busy={submitting}
        onConfirm={confirmSubmit}
        onCancel={() => {
          if (submitting) return
          setShowSubmitDialog(false)
        }}
      />

    </div>
    </ReportMediaBudgetProvider>
  )
}
