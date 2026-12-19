import {
  getOutboxItems,
  removeFromOutbox,
  incrementRetry,
  getQueuedMediaById,
  removeMediaFromQueue,
  markMediaUploadFailed,
} from './db'
import { createClient } from '@/lib/supabase/client'
import { uploadMedia } from '@/lib/utils/upload-media'

const MAX_RETRIES = 5

let processing: Promise<number> | null = null

export function processOutbox(): Promise<number> {
  if (!processing) {
    processing = drainOutbox().finally(() => { processing = null })
  }
  return processing
}

// Items exhausted before failures were recorded would otherwise show "Queued" forever.
async function markExhaustedMedia(payload: Record<string, unknown>) {
  const { mediaQueueId } = payload
  if (typeof mediaQueueId !== 'string') return
  const queuedMedia = await getQueuedMediaById(mediaQueueId)
  if (queuedMedia && !queuedMedia.uploadError) {
    await markMediaUploadFailed(mediaQueueId, `Upload stopped after ${MAX_RETRIES} attempts`)
  }
}

async function drainOutbox(): Promise<number> {
  const items = await getOutboxItems()
  if (items.length === 0) return 0

  const supabase = createClient()
  let processed = 0

  for (const item of items) {
    if (item.retries >= MAX_RETRIES) {
      if (item.action === 'UPLOAD_MEDIA') await markExhaustedMedia(item.payload)
      continue
    }

    try {
      switch (item.action) {
        case 'UPLOAD_MEDIA': {
          const { mediaQueueId } = item.payload as { mediaQueueId: string }
          const queuedMedia = await getQueuedMediaById(mediaQueueId)
          if (!queuedMedia) {
            // Already cleaned up or missing — skip
            break
          }

          const parentId = queuedMedia.resolvedParentId || queuedMedia.clientParentId
          if (!parentId) {
            throw new Error('No parent ID for media upload')
          }

          const result = await uploadMedia({
            file: queuedMedia.blob,
            fileName: queuedMedia.fileName,
            parentType: queuedMedia.parentType,
            parentId,
            exifLat: queuedMedia.exifLat,
            exifLng: queuedMedia.exifLng,
            exifDatetime: queuedMedia.exifDatetime,
          })

          if (!result.ok) {
            // A retryable blip usually recovers on a later pass, so it stays
            // "Queued" until the last attempt.
            if (!result.retryable || item.retries + 1 >= MAX_RETRIES) {
              await markMediaUploadFailed(mediaQueueId, result.error)
            }
            throw new Error(result.error)
          }

          await removeMediaFromQueue(mediaQueueId)
          break
        }

        case 'FINALIZE_SUBMIT': {
          const { observationId } = item.payload as { observationId: string }
          const { error: submitErr } = await supabase
            .from('observations')
            .update({
              status: 'SUBMITTED',
              submitted_at: new Date().toISOString(),
            })
            .eq('id', observationId)
          if (submitErr) throw new Error(`Submit failed: ${submitErr.message}`)
          break
        }
      }

      await removeFromOutbox(item.id!)
      processed++
    } catch (err) {
      console.error(`[sync-engine] Failed to process ${item.action} (id=${item.id}, retries=${item.retries}):`, err)
      await incrementRetry(item.id!)
    }
  }

  return processed
}
