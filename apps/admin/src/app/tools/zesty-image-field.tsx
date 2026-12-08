'use client'
import { useRef, useState, type ReactNode } from 'react'
import { Button, Field, Note } from '../../components/ui/index.ts'
import { IconImage } from '../../components/icons.tsx'
import { formatBytes, MAX_SLIDE_IMAGE_BYTES, SLIDE_IMAGE_TYPES } from '../../lib/hero-slides.ts'
import selectionControlsStyles from '../../components/workspace-styles/selection-controls.module.css'
import styles from './zesty-image-field.module.css'

const MAX_LABEL = formatBytes(MAX_SLIDE_IMAGE_BYTES)

/** Uploads one JPEG, PNG or WebP of 1 MB or less to Zesty Media, warning that it must be optimized first. */
export function ZestyImageField({
  id,
  endpoint,
  previewLabel,
  imageUrl,
  currentImage,
  slideZuid,
  error,
  required = true,
  help,
  onUploaded,
}: {
  id: string
  /** The upload route; it enforces the size and type limits again. */
  endpoint: string
  previewLabel: string
  imageUrl: string | null
  /** The current image. A route that supports it overwrites the file in place when that is safe. */
  currentImage?: string | null
  slideZuid?: string | null
  error: string | undefined
  required?: boolean
  help?: ReactNode
  onUploaded: (image: { zuid: string; url: string }) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [replacedNote, setReplacedNote] = useState(false)

  async function upload(file: File) {
    setProblem(null)
    setReplacedNote(false)
    if (!(file.type in SLIDE_IMAGE_TYPES)) {
      setProblem('Choose a JPEG, PNG or WebP image.')
      return
    }
    if (file.size > MAX_SLIDE_IMAGE_BYTES) {
      setProblem(
        `This image is ${formatBytes(file.size)}. Images must be ${MAX_LABEL} or smaller. ` +
          'Optimize it for the web (resize it and export it as a compressed JPEG or WebP), then upload it again.',
      )
      return
    }
    setUploading(true)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        body: file,
        headers: {
          'content-type': file.type,
          'x-image-name': encodeURIComponent(file.name),
          ...(currentImage ? { 'x-replace-image': currentImage } : {}),
          ...(slideZuid ? { 'x-slide': slideZuid } : {}),
        },
      })
      const body = (await response.json().catch(() => null)) as {
        image?: { zuid: string; url: string }
        replaced?: boolean
        error?: { message?: string }
      } | null
      if (!response.ok || !body?.image) setProblem(body?.error?.message ?? 'The image could not be uploaded.')
      else {
        // A replaced file keeps its address, so the preview asks for the new bytes.
        onUploaded(body.replaced ? { ...body.image, url: `${body.image.url}?v=${Date.now()}` } : body.image)
        setReplacedNote(Boolean(body.replaced))
      }
    } catch {
      setProblem('The image could not be uploaded. Check the connection and try again.')
    } finally {
      setUploading(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <Field id={id} label="Image" required={required} help={help} error={problem ?? error}>
      <div className={styles.imageField}>
        <Note tone="warning">
          Optimize images for the web before uploading. The limit is {MAX_LABEL} per image (JPEG, PNG or WebP); larger
          files are refused.
        </Note>
        <div className={styles.imageRow}>
          <div className={styles.preview}>
            {imageUrl ? <img src={imageUrl} alt={previewLabel} /> : <IconImage size={24} />}
          </div>
          <div className={styles.imageActions}>
            <input
              ref={input}
              id={id}
              className={selectionControlsStyles.visuallyHidden}
              aria-describedby={problem || error ? `${id}-error` : undefined}
              type="file"
              accept={Object.keys(SLIDE_IMAGE_TYPES).join(',')}
              disabled={uploading}
              onChange={event => {
                const file = event.target.files?.[0]
                if (file) void upload(file)
              }}
            />
            {replacedNote && (
              <p className={styles.meta} role="status">
                Replaced the existing image in Zesty Media; no extra file was added.
              </p>
            )}
            <Button variant="secondary" size="s" loading={uploading} onClick={() => input.current?.click()}>
              {uploading ? 'Uploading…' : imageUrl ? 'Replace image' : 'Upload image'}
            </Button>
          </div>
        </div>
      </div>
    </Field>
  )
}
