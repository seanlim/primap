import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { MediaUploader } from '@/components/report/media-uploader'
import { saveMediaToQueue, addToOutbox, getMediaByClientParent } from '@/lib/offline/db'
import { uploadMedia } from '@/lib/utils/upload-media'
import type { Database } from '@/lib/types/database'

vi.mock('@/lib/actions/observation-actions', () => ({ deleteMedia: vi.fn(async () => ({ success: true })) }))
vi.mock('@/lib/utils/exif', () => ({ extractExifData: vi.fn(async () => ({})) }))
vi.mock('@/lib/offline/db', () => ({
  saveMediaToQueue: vi.fn(async () => {}), addToOutbox: vi.fn(async () => {}),
  getMediaByClientParent: vi.fn(async () => []), removeMediaFromQueue: vi.fn(),
}))
vi.mock('@/components/report/use-media-urls', () => ({ useMediaUrls: () => ({ uploaded: '/photo.png' }) }))
vi.mock('@/lib/utils/upload-media', () => ({ uploadMedia: vi.fn() }))

const mockUploadMedia = vi.mocked(uploadMedia)

function uploadedRow(overrides: Partial<Database['public']['Tables']['media']['Row']> = {}): Database['public']['Tables']['media']['Row'] {
  return {
    id: 'uploaded', file_path: 'path', file_name: 'test', media_type: 'PHOTO', created_at: '2026-12-19T00:00:00Z',
    file_size: 4, exif_datetime: null, exif_lat: null, exif_lng: null,
    incident_id: null, observation_id: 'parent-1', sighting_id: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:queued')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
function picker(offline = false, parentType: 'observation' | 'sighting' | 'incident' = 'observation') {
  const { container } = render(<MediaUploader parentType={parentType} parentId="parent-1" existingMedia={[]} offline={offline} label="Photos" />)
  return container.querySelector('input[type=file]')!
}
it.each([
  [false, 'video/webm'], [true, 'video/webm'],
  [false, 'video/mp4'], [true, 'video/mp4'],
  [false, 'video/quicktime'], [true, 'video/quicktime'],
] as const)('rejects unsupported files without uploading or queuing (offline=%s, type=%s)', async (offline, type) => {
  fireEvent.change(picker(offline), { target: { files: [new File(['data'], 'test', { type })] } })
  await screen.findByText(/unsupported.*format/i)
  expect(mockUploadMedia).not.toHaveBeenCalled()
  expect(saveMediaToQueue).not.toHaveBeenCalled()
  expect(addToOutbox).not.toHaveBeenCalled()
  expect(screen.getByText('0/10')).toBeInTheDocument()
})
// a rejection retrying can't fix (too large, wrong type, report full) must
// surface now; queueing it is what hid the 413 behind a "Queued" badge
it('shows a server rejection without queuing it', async () => {
  mockUploadMedia.mockResolvedValue({ ok: false, retryable: false, error: 'Upload rejected by server' })
  fireEvent.change(picker(), { target: { files: [new File(['photo'], 'test.png', { type: 'image/png' })] } })
  await screen.findByText('Upload rejected by server')
  expect(saveMediaToQueue).not.toHaveBeenCalled()
  expect(screen.getByText('0/10')).toBeInTheDocument()
})
it('still queues supported files on a connectivity failure', async () => {
  mockUploadMedia.mockResolvedValue({ ok: false, retryable: true, error: 'Failed to fetch' })
  fireEvent.change(picker(), { target: { files: [new File(['photo'], 'test.png', { type: 'image/png' })] } })
  await waitFor(() => expect(saveMediaToQueue).toHaveBeenCalled())
  await screen.findByText('1/10')
  expect(addToOutbox).toHaveBeenCalled()
})
it.each(['image/jpeg', 'image/png', 'image/webp'])('uploads supported %s without queuing', async type => {
  mockUploadMedia.mockResolvedValue({ ok: true, media: uploadedRow() })
  const file = new File(['data'], 'test', { type })
  fireEvent.change(picker(), { target: { files: [file] } })
  await screen.findByText('1/10')
  expect(saveMediaToQueue).not.toHaveBeenCalled()
  expect(mockUploadMedia).toHaveBeenCalledWith(expect.objectContaining({ file, parentType: 'observation', parentId: 'parent-1' }))
})
it('keeps incident connectivity failures visible without offline fallback', async () => {
  mockUploadMedia.mockResolvedValue({ ok: false, retryable: true, error: 'Failed to fetch' })
  fireEvent.change(picker(false, 'incident'), { target: { files: [new File(['photo'], 'test.png', { type: 'image/png' })] } })
  await screen.findByText(/Failed to upload incident media/)
  expect(saveMediaToQueue).not.toHaveBeenCalled()
})

it('shares capacity across sightings, reserves pending files, and frees a place after deletion', async () => {
  // The report form supplies one budget to all its uploaders.
  const { ReportMediaBudgetProvider } = await import('@/components/report/report-media-budget')
  const uploaded = uploadedRow({ file_name: 'one.png' })
  let finish!: (result: Awaited<ReturnType<typeof uploadMedia>>) => void
  const fetchMock = mockUploadMedia.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { container } = render(
    <ReportMediaBudgetProvider maxFiles={2} parents={[
      { key: 'a', clientParentId: 'a', count: 1 }, { key: 'b', clientParentId: 'b', count: 0 },
    ]}>
      <MediaUploader parentType="sighting" parentId="a" clientParentId="a" existingMedia={[{ ...uploaded, id: 'existing' }]} label="A" />
      <MediaUploader parentType="sighting" parentId="b" clientParentId="b" existingMedia={[]} label="B" />
    </ReportMediaBudgetProvider>
  )
  await screen.findAllByText('1/2 in report')
  const [a, b] = Array.from(container.querySelectorAll('input[type=file]'))
  fireEvent.change(b, { target: { files: [new File(['photo'], 'two.png', { type: 'image/png' })] } })
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  // A second picker cannot claim the place reserved by B's in-flight upload.
  fireEvent.change(a, { target: { files: [new File(['photo'], 'three.png', { type: 'image/png' })] } })
  expect(fetchMock).toHaveBeenCalledTimes(1)
  finish({ ok: true, media: uploaded })
  await screen.findAllByText('2/2 in report')
  expect(screen.queryByRole('button', { name: 'Add Photos' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Email Dr. Andie' })).toHaveLength(2)
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove one.png' })[0])
  await screen.findAllByText('1/2 in report')
  expect(screen.getAllByRole('button', { name: 'Add Photos' })).toHaveLength(2)
})

it('offers only supported photos and an email link for videos and extra photos', async () => {
  const input = picker()
  expect(input).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp')
  expect(screen.getByRole('button', { name: 'Add Photos' })).toBeInTheDocument()
  expect(screen.getByText(/For videos and additional photos beyond the report limit, email Dr\. Andie directly at/)).toHaveTextContent('primatewatching@gmail.com')
  expect(screen.getByRole('link', { name: 'Email Dr. Andie' })).toHaveAttribute('href', 'mailto:primatewatching@gmail.com')
  await waitFor(() => expect(screen.getByText('0/10')).toBeInTheDocument())
})

it('queues files under the stable client parent so reload counts them after ID assignment', async () => {
  const { container } = render(<MediaUploader parentType="sighting" parentId="server-id" clientParentId="client-id" existingMedia={[]} offline label="Photos" />)
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['photo'], 'test.png', { type: 'image/png' })] } })
  await waitFor(() => expect(saveMediaToQueue).toHaveBeenCalledWith(expect.objectContaining({ clientParentId: 'client-id', resolvedParentId: 'server-id' })))
})

// the sync worker records why an upload failed; the badge must say so instead
// of a silent "Queued" that never clears
it('shows a failed queued photo with its reason instead of "Queued"', async () => {
  vi.mocked(getMediaByClientParent).mockResolvedValue([{
    id: 'mq-1', clientParentId: 'parent-1', parentType: 'observation', resolvedParentId: 'parent-1',
    blob: new Blob(['x'], { type: 'image/jpeg' }), fileName: 'big.jpg', fileSize: 1, mediaType: 'PHOTO',
    exifLat: null, exifLng: null, exifDatetime: null, createdAt: 0,
    uploadError: 'Maximum of 10 media files allowed per report',
  }])
  picker()
  await screen.findByText('Failed')
  expect(screen.queryByText('Queued')).not.toBeInTheDocument()
  expect(screen.getByText(/couldn't upload: Maximum of 10 media files allowed per report/i)).toBeInTheDocument()
})

// User decision: photo metadata must not change the form unless the volunteer asks.
describe('using a photo time and location', () => {
  function sightingPicker(onUsePhotoDetails = vi.fn()) {
    const { container } = render(
      <MediaUploader parentType="sighting" parentId="parent-1" existingMedia={[]} label="Photos" onUsePhotoDetails={onUsePhotoDetails} />
    )
    return { input: container.querySelector('input[type=file]')!, onUsePhotoDetails }
  }

  async function pickPhotos(input: Element, photos: Array<{ name: string; datetime: string | null; lat: number | null; lng: number | null }>) {
    const { extractExifData } = await import('@/lib/utils/exif')
    for (const photo of photos) {
      vi.mocked(extractExifData).mockResolvedValueOnce({ datetime: photo.datetime, lat: photo.lat, lng: photo.lng })
    }
    photos.forEach((photo, i) => mockUploadMedia.mockResolvedValueOnce({ ok: true, media: uploadedRow({ id: `m-${i}`, file_name: photo.name }) }))
    fireEvent.change(input, { target: { files: photos.map(p => new File(['data'], p.name, { type: 'image/jpeg' })) } })
  }

  it('lists each picked photo that has a time or location, without changing anything', async () => {
    const { input, onUsePhotoDetails } = sightingPicker()
    await pickPhotos(input, [
      { name: 'first.jpg', datetime: new Date(2026, 11, 22, 7, 42).toISOString(), lat: 1.376451, lng: 103.784521 },
      { name: 'plain.jpg', datetime: null, lat: null, lng: null },
      { name: 'second.jpg', datetime: new Date(2026, 11, 22, 7, 51).toISOString(), lat: null, lng: null },
    ])
    expect(await screen.findByText('07:42 · 1.37645, 103.78452')).toBeInTheDocument()
    expect(screen.getByText('07:51 · no location')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Use time and location from/ })).toHaveLength(2)
    expect(onUsePhotoDetails).not.toHaveBeenCalled()
  })

  it('applies the photo the volunteer picks', async () => {
    const { input, onUsePhotoDetails } = sightingPicker()
    await pickPhotos(input, [
      { name: 'first.jpg', datetime: new Date(2026, 11, 22, 7, 42).toISOString(), lat: 1.37645, lng: 103.78452 },
      { name: 'second.jpg', datetime: new Date(2026, 11, 22, 7, 51).toISOString(), lat: 1.377, lng: 103.785 },
    ])
    fireEvent.click(await screen.findByRole('button', { name: 'Use time and location from second.jpg' }))
    expect(onUsePhotoDetails).toHaveBeenCalledWith({ time: '07:51', lat: 1.377, lng: 103.785 })
  })

  it('drops a photo from the list when it is removed', async () => {
    const { input } = sightingPicker()
    await pickPhotos(input, [{ name: 'first.jpg', datetime: new Date(2026, 11, 22, 7, 42).toISOString(), lat: null, lng: null }])
    await screen.findByText('07:42 · no location')
    fireEvent.click(screen.getByRole('button', { name: 'Remove first.jpg' }))
    await waitFor(() => expect(screen.queryByText('07:42 · no location')).not.toBeInTheDocument())
  })
})

// Photos could only be added through the file picker; a file dragged onto the page was ignored.
describe('dropping photos', () => {
  beforeEach(() => { vi.mocked(getMediaByClientParent).mockResolvedValue([]) })
  const zone = () => screen.getByRole('group', { name: 'Photos drop zone' })
  const drop = (files: File[]) => fireEvent.drop(zone(), { dataTransfer: { files, types: ['Files'] } })

  it('uploads a dropped photo the same way as a picked one', async () => {
    mockUploadMedia.mockResolvedValue({ ok: true, media: uploadedRow() })
    picker()
    const file = new File(['data'], 'langur.jpg', { type: 'image/jpeg' })
    drop([file])
    await screen.findByText('1/10')
    expect(mockUploadMedia).toHaveBeenCalledWith(expect.objectContaining({ file, parentType: 'observation', parentId: 'parent-1' }))
  })

  it('invites the drop while a file is dragged over', () => {
    picker()
    const accepted = !fireEvent.dragOver(zone(), { dataTransfer: { types: ['Files'] } })
    expect(accepted).toBe(true)
    expect(zone()).toHaveTextContent('Drop photos here')
    fireEvent.dragLeave(zone())
    expect(zone()).not.toHaveTextContent('Drop photos here')
  })

  // A drop that missed the zone made the browser open the image and leave the unsaved form.
  it('ignores a file dropped outside the zone', () => {
    picker()
    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['Files'] } })).toBe(false)
    expect(fireEvent.drop(document.body, { dataTransfer: { files: [], types: ['Files'] } })).toBe(false)
  })

  // Photos from an iPhone or the macOS Photos app are often HEIC.
  it.each([
    new File(['data'], 'IMG_0001.HEIC', { type: 'image/heic' }),
    new File(['data'], 'IMG_0002.heic', { type: '' }),
  ])('explains that HEIC needs exporting as JPEG ($name)', async file => {
    picker()
    drop([file])
    expect(await screen.findByText("HEIC photos aren't supported yet. Export them as JPEG, then add them again.")).toBeInTheDocument()
    expect(mockUploadMedia).not.toHaveBeenCalled()
  })
})
