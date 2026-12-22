'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { MapPin, AlertTriangle, ArrowLeft, Pencil } from 'lucide-react'
import { submitObservation } from '@/lib/actions/observation-actions'
import { formatDate, formatSightingTime } from '@/lib/utils/format-date'
import { fromStoredCoordinate, formatCoordinatePair } from '@/lib/utils/coordinates'
import { useToast } from '@/components/ui/toast'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Breadcrumb } from '@/components/ui/breadcrumb'
import { MediaGallery } from '@/components/report/media-gallery'
import { SlotAttendanceCard, type AttendanceMember } from '@/components/report/slot-attendance-card'
import { INCIDENT_TYPE_LABELS, type IncidentType } from '@/lib/constants/incident-types'
import { getQueuedMediaCountForWalk } from '@/lib/offline/db'
import { IncidentModal } from './incident-modal'

interface SightingData {
  id: string
  species: string
  speciesOther: string | null
  count: string
  observedAt: string | null
  lat: number
  lng: number
  notes: string | null
  media: { id: string; file_path: string; file_name: string; media_type: string }[]
}

interface ObservationData {
  id: string
  userId: string
  userName: string
  walkCompletion: string | null
  completionComment: string | null
  outcome: string | null
  notes: string | null
  lat: number | null
  lng: number | null
  status: string
  submittedAt: string | null
  sightings: SightingData[]
  media: { id: string; file_path: string; file_name: string; media_type: string }[]
}

interface Props {
  slot: {
    id: string
    locationName: string
    walkDate: string
    startTime: string
    endTime: string
    roundName: string
  }
  observation: ObservationData
  members: AttendanceMember[]
  incidents: {
    id: string
    type: string
    description: string
    reportedBy: string
    createdAt: string
    resolved: boolean
    media: { id: string; file_path: string; file_name: string; media_type: string }[]
  }[]
  currentUserId: string
  backHref?: string
  backLabel?: string
  canReportIncident?: boolean
  canMarkAttendance?: boolean
}

const SPECIES_LABELS: Record<string, string> = {
  RBL: "Raffles' Banded Langur",
  LTM: 'Long-tailed Macaque',
  DUSKY: 'Dusky Langur',
  OTHER: 'Other',
}


export function GroupViewClient({
  slot,
  observation,
  members,
  incidents,
  backHref = '/report',
  backLabel = 'Back to Reports',
  // Default fail-closed: callers must explicitly grant the permission. Both
  // current call sites pass `viewData.isParticipant`; this default protects
  // against future call sites that might forget.
  canReportIncident = false,
  canMarkAttendance = false,
}: Props) {
  const [showIncidentModal, setShowIncidentModal] = useState(false)
  const [showSubmitDialog, setShowSubmitDialog] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const router = useRouter()
  const { showToast } = useToast()
  const isAdminView = backHref.startsWith('/admin')

  const handleSubmit = () => {
    if (!observation) return
    setShowSubmitDialog(true)
  }

  const confirmSubmit = async () => {
    if (!observation) return
    if (submitting) return // guard against double-submit
    // RLS blocks media inserts once the report is submitted, so photos queued
    // offline on this device would be permanently stranded. A broken
    // IndexedDB means nothing could have been queued — treat it as 0.
    let queuedMediaCount = 0
    try {
      queuedMediaCount = await getQueuedMediaCountForWalk(slot.id)
    } catch {
      queuedMediaCount = 0
    }
    if (queuedMediaCount > 0) {
      setShowSubmitDialog(false)
      showToast(`${queuedMediaCount} photo${queuedMediaCount === 1 ? ' is' : 's are'} still queued or failed to upload on this device and cannot be added after submission. Let them upload, or remove them first.`)
      return
    }
    setSubmitting(true)
    const result = await submitObservation(observation.id, slot.id)
    if (result.error) {
      showToast(result.error, 'error')
    } else {
      if (result.attendanceWarning) {
        showToast(result.attendanceWarning, 'info')
      }
      router.refresh()
    }
    setShowSubmitDialog(false)
    setSubmitting(false)
  }

  return (
    <div className="space-y-6">
      {isAdminView ? (
        <div className="flex items-center gap-4">
          <Link href={backHref} className="text-gray-400 hover:text-gray-600">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-2xl font-bold text-gray-900">Reports</h1>
        </div>
      ) : (
        <Breadcrumb items={[
          { label: backLabel === 'Back to Reports' ? 'Reports' : 'Admin Reports', href: backHref },
          { label: slot.locationName },
        ]} />
      )}

      {/* Walk Header */}
      <div className="bg-white rounded-2xl p-5 shadow-sm">
        <p className="text-xs text-green-600 font-medium">{slot.roundName}</p>
        <h1 className="text-xl font-bold text-gray-900 mt-1">{slot.locationName}</h1>
        <p className="text-sm text-gray-500 mt-1">
          {formatDate(slot.walkDate, 'full')} &middot; {slot.startTime.slice(0, 5)} - {slot.endTime.slice(0, 5)}
        </p>
      </div>

      {/* Your Report */}
      {observation && (
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <p className="font-medium text-gray-900">Your Report</p>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  observation.status === 'SUBMITTED'
                    ? 'bg-green-100 text-green-700'
                    : 'bg-yellow-100 text-yellow-700'
                }`}>
                  {observation.status}
                </span>
              </div>
              {observation.status === 'DRAFT' && !isAdminView && (
                <div className="flex items-center gap-2">
                  <Link
                    href={`/report/${slot.id}/edit`}
                    className="text-sm bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200 font-medium transition-colors"
                  >
                    Edit
                  </Link>
                  <button
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="text-sm bg-green-600 text-white px-3 py-1.5 rounded-lg hover:bg-green-700 font-medium transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Submitting...' : 'Submit'}
                  </button>
                </div>
              )}
              {isAdminView && (
                <Link
                  href={`/admin/reports/${slot.id}/${observation.id}/edit`}
                  className="flex items-center gap-1 text-sm bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200 font-medium transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit
                </Link>
              )}
            </div>
            {observation.status === 'SUBMITTED' && observation.submittedAt && (
              <p className="text-xs text-gray-400 mt-0.5">
                Submitted {formatDate(observation.submittedAt)}
              </p>
            )}
          </div>
          <ObservationDetails observation={observation} />
        </div>
      )}

      {/* Attendance */}
      <SlotAttendanceCard
        slotId={slot.id}
        members={members}
        canEdit={canMarkAttendance}
      />

      {/* Incidents */}
      {incidents.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wider">Incidents</h2>
          {incidents.map(inc => (
            <div key={inc.id} className="bg-red-50 border border-red-200 rounded-xl p-4">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-red-800">
                    {INCIDENT_TYPE_LABELS[inc.type as IncidentType] || inc.type}
                  </p>
                  <p className="text-sm text-red-700 mt-1">{inc.description}</p>
                  <p className="text-xs text-red-400 mt-2">
                    Reported by {inc.reportedBy} &middot; {formatDate(inc.createdAt)}
                  </p>
                  <MediaGallery media={inc.media} bucket="incident-media" />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Report Incident Button */}
      {canReportIncident && (
        <button
          onClick={() => setShowIncidentModal(true)}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 font-medium transition-colors text-sm"
        >
          <AlertTriangle className="w-4 h-4" />
          Report Incident
        </button>
      )}

      {/* Incident Modal */}
      {showIncidentModal && canReportIncident && (
        <IncidentModal
          walkId={slot.id}
          onClose={() => setShowIncidentModal(false)}
          onSubmitted={() => {
            setShowIncidentModal(false)
            router.refresh()
          }}
        />
      )}

      <ConfirmationDialog
        open={showSubmitDialog}
        title="Submit Report"
        message="Submit this report? You won't be able to edit it after submission."
        confirmLabel="Submit"
        busy={submitting}
        onConfirm={confirmSubmit}
        onCancel={() => {
          if (submitting) return
          setShowSubmitDialog(false)
        }}
      />
    </div>
  )
}

function ObservationDetails({ observation }: { observation: ObservationData }) {
  return (
    <div className="p-4 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {observation.walkCompletion && (
          <div>
            <p className="text-xs text-gray-400">Walk Completion</p>
            <p className="text-sm font-medium text-gray-700">{observation.walkCompletion}</p>
          </div>
        )}
        {observation.outcome && (
          <div>
            <p className="text-xs text-gray-400">Outcome</p>
            <p className="text-sm font-medium text-gray-700">
              {observation.outcome === 'SIGHTED' ? 'Sighted' : 'Not Sighted'}
            </p>
          </div>
        )}
      </div>

      {observation.completionComment && (
        <div>
          <p className="text-xs text-gray-400">Completion Comment</p>
          <p className="text-sm text-gray-700 mt-1">{observation.completionComment}</p>
        </div>
      )}

      {observation.notes && (
        <div>
          <p className="text-xs text-gray-400">Notes</p>
          <p className="text-sm text-gray-700 mt-1">{observation.notes}</p>
        </div>
      )}

      {observation.outcome === 'NOT_SIGHTED' && observation.lat && observation.lng && (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <MapPin className="w-4 h-4" />
          {formatCoordinatePair(observation.lat, observation.lng)}
        </div>
      )}

      {/* Observation-level media (NOT_SIGHTED) */}
      {observation.outcome === 'NOT_SIGHTED' && observation.media.length > 0 && (
        <MediaGallery media={observation.media} />
      )}

      {observation.sightings.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-gray-400 font-medium">Sightings ({observation.sightings.length})</p>
          {observation.sightings.map((sighting, i) => (
            <div key={sighting.id} className="bg-gray-50 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-900">
                  #{i + 1} {sighting.species === 'OTHER' ? `Other: ${sighting.speciesOther || 'Unknown'}` : (SPECIES_LABELS[sighting.species] || sighting.species)}
                </p>
                <span className="text-xs text-gray-500">Count: {sighting.count}</span>
              </div>
              <div className="flex items-center gap-2 mt-1 text-xs text-gray-500">
                <MapPin className="w-3 h-3" />
                {fromStoredCoordinate(sighting.lat) === null || fromStoredCoordinate(sighting.lng) === null
                  ? 'Location missing'
                  : formatCoordinatePair(sighting.lat, sighting.lng)}
              </div>
              {sighting.observedAt && (
                <p className="text-xs text-gray-400 mt-1">
                  {formatSightingTime(sighting.observedAt)}
                </p>
              )}
              {sighting.notes && (
                <p className="text-xs text-gray-600 mt-1">{sighting.notes}</p>
              )}
              {/* Sighting-level media */}
              <MediaGallery media={sighting.media} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

