'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Badge, Button, Card, CardContent, Field, Note } from '../../../components/ui/index.ts'
import { IconExternal, IconImage, IconPlus, IconTrash } from '../../../components/icons.tsx'
import { ConfirmDialog } from '../../../components/confirm.tsx'
import {
  blankSlide,
  formatBytes,
  MAX_SLIDE_IMAGE_BYTES,
  SLIDE_IMAGE_TYPES,
  validateSlide,
  type SlideField,
  type SlideFields,
  type SlideProblem,
} from '../../../lib/hero-slides.ts'
import type { HeroSlide } from '../../../lib/zesty-hero-slides.ts'
import { deleteHeroSlide, saveHeroSlide } from './actions.ts'
import selectionControlsStyles from '../../../components/workspace-styles/selection-controls.module.css'
import styles from './slide-editor.module.css'

type Props = { slides: HeroSlide[]; preprodUrl: string }

/** The slide being edited: a new one (zuid null) or an unpublished draft. */
type Draft = {
  zuid: string | null
  version: number | null
  fields: SlideFields
  imageUrl: string | null
  contentLocked: boolean
  contentHtml: string
}

type Outcome = { ok: boolean; message: string }

const MAX_LABEL = formatBytes(MAX_SLIDE_IMAGE_BYTES)

function PreprodLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className={styles.externalLink} href={href} target="_blank" rel="noreferrer">
      {children} <IconExternal size={14} />
    </a>
  )
}

export function SlideEditor({ slides, preprodUrl }: Props) {
  const router = useRouter()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [serverProblems, setServerProblems] = useState<SlideProblem[]>([])
  const [showProblems, setShowProblems] = useState(false)
  const [pending, startTransition] = useTransition()
  const drafts = slides.filter(slide => slide.draft).length
  const [deleting, setDeleting] = useState<HeroSlide | null>(null)
  const [deleteError, setDeleteError] = useState<string | undefined>()

  function confirmDelete() {
    const slide = deleting
    if (!slide) return
    startTransition(async () => {
      try {
        const result = await deleteHeroSlide({ zuid: slide.zuid, version: slide.version })
        if (!result.ok) {
          setDeleteError(result.message)
          return
        }
        setDeleting(null)
        if (draft?.zuid === slide.zuid) setDraft(null)
        setOutcome({ ok: true, message: `Deleted “${slide.fields.title || 'Untitled slide'}”.` })
        router.refresh()
      } catch {
        setDeleteError('The delete could not be confirmed. Reload to check Zesty before trying again.')
      }
    })
  }

  function open(next: Draft) {
    setDraft(next)
    setOutcome(null)
    setServerProblems([])
    setShowProblems(false)
  }
  function addSlide() {
    open({ zuid: null, version: null, fields: blankSlide(), imageUrl: null, contentLocked: false, contentHtml: '' })
  }
  function editSlide(slide: HeroSlide) {
    open({
      zuid: slide.zuid,
      version: slide.version,
      fields: slide.fields,
      imageUrl: slide.imageUrl,
      contentLocked: slide.contentLocked,
      contentHtml: slide.contentHtml,
    })
  }
  function save() {
    if (!draft) return
    setShowProblems(true)
    if (validateSlide(draft.fields).length) {
      setOutcome({ ok: false, message: 'Fix the highlighted fields before saving.' })
      return
    }
    startTransition(async () => {
      try {
        const result = await saveHeroSlide({ zuid: draft.zuid, version: draft.version, fields: draft.fields })
        setOutcome({ ok: result.ok, message: result.message })
        setServerProblems(result.ok ? [] : (result.problems ?? []))
        if (result.ok) {
          setDraft(null)
          setShowProblems(false)
          router.refresh()
        }
      } catch {
        setOutcome({
          ok: false,
          message: 'The save could not be confirmed. Reload to check Zesty before trying again.',
        })
      }
    })
  }

  return (
    <div className={styles.editor}>
      <Card density="compact">
        <CardContent>
          <div className={styles.toolbar}>
            <div className={styles.status}>
              <strong>
                {slides.length} national slides · {drafts} unpublished
              </strong>
              <span>Saved slides are drafts. Someone with Zesty publishing access makes them live.</span>
            </div>
            <div className={styles.toolbarActions}>
              <PreprodLink href={preprodUrl}>Open preprod site</PreprodLink>
              <Button variant="primary" onClick={addSlide} disabled={pending || draft?.zuid === null}>
                <IconPlus size={16} /> Add slide
              </Button>
            </div>
          </div>
          {outcome && !draft && (
            <div
              className={'notice ' + (outcome.ok ? 'notice-ok' : 'notice-error')}
              role={outcome.ok ? 'status' : 'alert'}
            >
              <p>{outcome.message}</p>
              {outcome.ok && <PreprodLink href={preprodUrl}>Check it on preprod</PreprodLink>}
            </div>
          )}
        </CardContent>
      </Card>

      {draft && (
        <Card density="compact">
          <CardContent>
            <SlideForm
              draft={draft}
              problems={showProblems ? [...validateSlide(draft.fields), ...serverProblems] : serverProblems}
              pending={pending}
              outcome={outcome}
              preprodUrl={preprodUrl}
              onChange={change => {
                setOutcome(null)
                setDraft(current => (current ? { ...current, ...change } : current))
              }}
              onSave={save}
              onCancel={() => {
                setDraft(null)
                setOutcome(null)
              }}
            />
          </CardContent>
        </Card>
      )}

      <ol className={styles.list} aria-label="National hero slides">
        {slides.map(slide => (
          <li key={slide.zuid} className={styles.item} data-published={!slide.draft || undefined}>
            <div className={styles.thumb} aria-hidden="true">
              {slide.imageUrl ? <img src={slide.imageUrl} alt="" loading="lazy" /> : <IconImage size={20} />}
            </div>
            <div className={styles.itemText}>
              <div className={styles.badges}>
                {slide.draft ? <Badge tone="pending">Unpublished draft</Badge> : <Badge>Published before</Badge>}
                {slide.createdHere && <Badge tone="info">Created in CMS</Badge>}
                {draft?.zuid === slide.zuid && <Badge tone="info">Editing</Badge>}
              </div>
              <h3 className={styles.title}>{slide.fields.title || 'Untitled slide'}</h3>
              <p className={styles.meta}>
                {[slide.fields.primaryName, slide.fields.secondaryName].filter(Boolean).join(' · ') || 'No buttons'}
                {slide.updatedAt ? ` · saved ${slide.updatedAt.slice(0, 10)}` : ''}
              </p>
            </div>
            <div className={styles.itemActions}>
              {slide.draft ? (
                <>
                  <Button variant="secondary" size="s" disabled={pending} onClick={() => editSlide(slide)}>
                    Edit
                  </Button>
                  {slide.createdHere && (
                    <Button
                      variant="tertiary"
                      size="s"
                      disabled={pending}
                      aria-label={`Delete ${slide.fields.title || 'untitled slide'}`}
                      onClick={() => {
                        setDeleteError(undefined)
                        setDeleting(slide)
                      }}
                    >
                      <IconTrash size={16} /> Delete
                    </Button>
                  )}
                </>
              ) : (
                <span className={styles.meta}>Change in Zesty</span>
              )}
            </div>
          </li>
        ))}
      </ol>

      {deleting && (
        <ConfirmDialog
          title="Delete this slide?"
          what={
            <>
              “{deleting.fields.title || 'Untitled slide'}” will be removed from Zesty’s Hero Sliders and will no longer
              show on preprod.
            </>
          }
          reassurance="It has never been published, so the live site is not affected. Its uploaded image stays in Zesty Media."
          confirmLabel="Delete slide"
          pending={pending}
          error={deleteError}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  )
}

function SlideForm({
  draft,
  problems,
  pending,
  outcome,
  preprodUrl,
  onChange,
  onSave,
  onCancel,
}: {
  draft: Draft
  problems: SlideProblem[]
  pending: boolean
  outcome: Outcome | null
  preprodUrl: string
  onChange: (change: Partial<Draft>) => void
  onSave: () => void
  onCancel: () => void
}) {
  const error = (field: SlideField) => problems.find(problem => problem.field === field)?.message
  const set = (change: Partial<SlideFields>) => onChange({ fields: { ...draft.fields, ...change } })
  const text = (field: Exclude<SlideField, 'image' | 'content'>, label: string, url = false) => (
    <Field id={`slide-${field}`} label={label} error={error(field)} required={field === 'title'}>
      <input
        value={draft.fields[field]}
        {...(url ? { type: 'url', inputMode: 'url' as const, placeholder: 'https://' } : {})}
        onChange={event => set({ [field]: event.target.value })}
      />
    </Field>
  )
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={event => {
        event.preventDefault()
        onSave()
      }}
    >
      <h2 className={styles.formHeading}>{draft.zuid ? 'Edit unpublished slide' : 'New national slide'}</h2>
      {text('title', 'Title')}
      {draft.contentLocked ? (
        <Field id="slide-content" label="Content" help="This content has formatting this editor can’t show.">
          <div className={styles.lockedContent}>
            <p>Kept exactly as it is in Zesty.</p>
            <Button variant="tertiary" size="s" onClick={() => onChange({ contentLocked: false })}>
              Replace with plain text
            </Button>
          </div>
        </Field>
      ) : (
        <Field
          id="slide-content"
          label="Content"
          error={error('content')}
          help="Plain text. Leave a blank line between paragraphs."
        >
          <textarea rows={4} value={draft.fields.content} onChange={event => set({ content: event.target.value })} />
        </Field>
      )}
      <ImageField
        imageUrl={draft.imageUrl}
        currentImage={draft.fields.image}
        slideZuid={draft.zuid}
        error={error('image')}
        onUploaded={image => onChange({ fields: { ...draft.fields, image: image.zuid }, imageUrl: image.url })}
      />
      <div className={styles.pair}>
        {text('primaryName', 'Primary CTA Name')}
        {text('primaryLink', 'Primary CTA Link', true)}
      </div>
      <div className={styles.pair}>
        {text('secondaryName', 'Secondary CTA Name')}
        {text('secondaryLink', 'Secondary CTA Link', true)}
      </div>
      {outcome && !outcome.ok && (
        <div className="notice notice-error" role="alert">
          <p>{outcome.message}</p>
        </div>
      )}
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" loading={pending}>
          Save draft
        </Button>
        <Button variant="tertiary" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <span className={styles.meta}>
          Saving does not publish. After saving, <PreprodLink href={preprodUrl}>check preprod</PreprodLink>.
        </span>
      </div>
    </form>
  )
}

function ImageField({
  imageUrl,
  currentImage,
  slideZuid,
  error,
  onUploaded,
}: {
  imageUrl: string | null
  /** The slide's current image. The server overwrites it in place when that is safe. */
  currentImage: string | null
  slideZuid: string | null
  error: string | undefined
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
      const response = await fetch('/api/tools/theater-images/images', {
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
    <Field id="slide-image" label="Image" required error={problem ?? error}>
      <div className={styles.imageField}>
        <Note tone="warning">
          Optimize images for the web before uploading. The limit is {MAX_LABEL} per image (JPEG, PNG or WebP); larger
          files are refused.
        </Note>
        <div className={styles.imageRow}>
          <div className={styles.preview}>
            {imageUrl ? <img src={imageUrl} alt="Slide image preview" /> : <IconImage size={24} />}
          </div>
          <div className={styles.imageActions}>
            <input
              ref={input}
              id="slide-image"
              className={selectionControlsStyles.visuallyHidden}
              aria-describedby={problem || error ? 'slide-image-error' : undefined}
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
