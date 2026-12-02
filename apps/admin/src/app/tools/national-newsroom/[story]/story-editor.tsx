'use client'
import { useState, useTransition } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { sanitizeRichText } from '@cms/renderer/richtext'
import { Badge, Button, Card, CardContent, Field, Note } from '../../../../components/ui/index.ts'
import { IconExternal, IconTrash } from '../../../../components/icons.tsx'
import { ConfirmDialog } from '../../../../components/confirm.tsx'
import {
  META_DESCRIPTION_MAX,
  PAGE_LAYOUTS,
  storySlug,
  suggestedDescription,
  validateStory,
  type PageLayout,
  type StoryField,
  type StoryFields,
  type StoryProblem,
} from '../../../../lib/national-stories.ts'
import type { StoryRecord } from '../../../../lib/zesty-stories.ts'
import { ZestyImageField } from '../../zesty-image-field.tsx'
import { deleteNationalStory, publishNationalStory, saveNationalStory } from '../actions.ts'
import { SeoPanel } from './seo-panel.tsx'
import styles from '../newsroom.module.css'

const RichTextField = dynamic(
  () => import('../../../pages/[pageId]/rich-text-field.tsx').then(module => module.RichTextField),
  { ssr: false, loading: () => <div className="rich-editor-loading">Loading formatting tools…</div> },
)

type Props = {
  record: StoryRecord | null
  blank: StoryFields
  imageUrl: string | null
  liveUrl: string | null
  preprodUrl: string
}

type Outcome = { ok: boolean; message: string }

function External({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className={styles.externalLink} href={href} target="_blank" rel="noreferrer">
      {children} <IconExternal size={14} />
    </a>
  )
}

export function StoryEditor({ record, blank, imageUrl: initialImageUrl, liveUrl, preprodUrl }: Props) {
  const router = useRouter()
  const initial = record?.fields ?? blank
  const [fields, setFields] = useState<StoryFields>(initial)
  const [body, setBody] = useState(record?.body ?? '')
  const [bodyDirty, setBodyDirty] = useState(false)
  const [bodyMode, setBodyMode] = useState(record?.bodyMode ?? 'rich')
  const [confirmRich, setConfirmRich] = useState(false)
  const [imageUrl, setImageUrl] = useState(initialImageUrl)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [serverProblems, setServerProblems] = useState<StoryProblem[]>([])
  const [showProblems, setShowProblems] = useState(false)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [typed, setTyped] = useState('')
  const [dialogError, setDialogError] = useState<string | undefined>()
  const [pending, startTransition] = useTransition()

  const dirty = bodyDirty || JSON.stringify(fields) !== JSON.stringify(initial)
  const problems = showProblems
    ? [...validateStory(fields, bodyDirty ? body : null, bodyMode), ...serverProblems]
    : serverProblems
  const error = (field: StoryField) => problems.find(problem => problem.field === field)?.message
  const set = (change: Partial<StoryFields>) => {
    setOutcome(null)
    setFields(current => ({ ...current, ...change }))
  }
  const followsTitle = !record || !record.everPublished
  const address = followsTitle ? `/stories/${storySlug(fields.title)}/` : (record?.path ?? '')
  const live = record?.liveVersion ?? null
  const status = !record
    ? 'New story, not saved yet'
    : live === null
      ? record.everPublished
        ? `Not live (unpublished) · version ${record.version} saved`
        : `Never published · version ${record.version} saved`
      : live === record.version
        ? `Live · version ${record.version}`
        : `Live version ${live} · version ${record.version} saved and not published yet`
  const canPublish = Boolean(record) && !dirty && live !== record?.version

  function save() {
    setShowProblems(true)
    if (validateStory(fields, bodyDirty ? body : null, bodyMode).length) {
      setOutcome({ ok: false, message: 'Fix the highlighted fields before saving.' })
      return
    }
    startTransition(async () => {
      try {
        const result = await saveNationalStory({
          zuid: record?.zuid ?? null,
          version: record?.version ?? null,
          fields,
          body: bodyDirty || !record ? body : null,
          bodyMode,
        })
        setOutcome({ ok: result.ok, message: result.message })
        setServerProblems(result.ok ? [] : (result.problems ?? []))
        if (!result.ok) return
        if (!fields.displayOnNational) router.push('/tools/national-newsroom')
        else if (!record) router.replace(`/tools/national-newsroom/${result.zuid}`)
        else router.refresh()
      } catch {
        setOutcome({
          ok: false,
          message: 'The save could not be confirmed. Reload to check Zesty before trying again.',
        })
      }
    })
  }

  function publish() {
    if (!record) return
    startTransition(async () => {
      try {
        const result = await publishNationalStory({ zuid: record.zuid, version: record.version })
        if (!result.ok) {
          setDialogError(result.message)
          return
        }
        setConfirmPublish(false)
        setOutcome({ ok: true, message: result.message })
        router.refresh()
      } catch {
        setDialogError('The publish could not be confirmed. Reload to check Zesty.')
      }
    })
  }

  function remove() {
    if (!record) return
    startTransition(async () => {
      try {
        const result = await deleteNationalStory({ zuid: record.zuid, confirm: typed })
        if (!result.ok) {
          setDialogError(result.message)
          return
        }
        router.push('/tools/national-newsroom')
      } catch {
        setDialogError('The delete could not be confirmed. Reload to check Zesty.')
      }
    })
  }

  const textField = (field: keyof StoryFields, label: string, kind: 'text' | 'url' = 'text', required = false) => (
    <Field id={`story-${field}`} label={label} error={error(field)} required={required}>
      <input
        value={String(fields[field] ?? '')}
        {...(kind === 'url' ? { type: 'url', inputMode: 'url' as const, placeholder: 'https://' } : {})}
        onChange={event => set({ [field]: event.target.value } as Partial<StoryFields>)}
      />
    </Field>
  )

  return (
    <>
      <form
        className={styles.stack}
        noValidate
        onSubmit={event => {
          event.preventDefault()
          save()
        }}
      >
        <Card density="compact">
          <CardContent>
            <div className={styles.toolbar}>
              <div className={styles.status}>
                <strong>{status}</strong>
                <span className={styles.links}>
                  {liveUrl && <External href={liveUrl}>View live</External>}
                  {record && <External href={preprodUrl}>Open on preprod</External>}
                </span>
              </div>
              <div className={styles.toolbarActions}>
                {dirty && <Badge tone="pending">Unsaved changes</Badge>}
                <Button type="submit" variant="primary" loading={pending}>
                  Save draft
                </Button>
                <Button
                  variant="publish"
                  disabled={!canPublish || pending}
                  title={dirty ? 'Save your changes first' : undefined}
                  onClick={() => {
                    setDialogError(undefined)
                    setConfirmPublish(true)
                  }}
                >
                  Publish
                </Button>
                {record && (
                  <Button
                    variant="tertiary"
                    disabled={pending}
                    onClick={() => {
                      setTyped('')
                      setDialogError(undefined)
                      setDeleting(true)
                    }}
                  >
                    <IconTrash size={16} /> Delete
                  </Button>
                )}
              </div>
            </div>
            {outcome && (
              <div
                className={'notice ' + (outcome.ok ? 'notice-ok' : 'notice-error')}
                role={outcome.ok ? 'status' : 'alert'}
              >
                <p>{outcome.message}</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card density="compact">
          <CardContent>
            <div className={styles.form}>
              <h2 className={styles.sectionHeading}>Story</h2>
              {textField('title', 'Title', 'text', true)}
              <ZestyImageField
                id="story-image"
                endpoint="/api/tools/national-newsroom/images"
                previewLabel="Story image preview"
                imageUrl={imageUrl}
                error={error('image')}
                onUploaded={image => {
                  setImageUrl(image.url)
                  set({ image: image.zuid })
                }}
              />
              <div className={styles.pair}>
                <Field id="story-pageLayout" label="Page layout" required error={error('pageLayout')}>
                  <select
                    value={fields.pageLayout}
                    onChange={event => set({ pageLayout: event.target.value as PageLayout })}
                  >
                    {PAGE_LAYOUTS.map(layout => (
                      <option key={layout}>{layout}</option>
                    ))}
                  </select>
                </Field>
                <Field id="story-storyDate" label="Story date" required error={error('storyDate')}>
                  <input
                    type="date"
                    value={fields.storyDate}
                    onChange={event => set({ storyDate: event.target.value })}
                  />
                </Field>
              </div>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={fields.displayOnNational}
                  onChange={event => set({ displayOnNational: event.target.checked })}
                />
                Display on National
              </label>
              {!fields.displayOnNational && (
                <Note tone="warning">
                  Saved with this off, the story leaves the national site and this list. It stays in Zesty.
                </Note>
              )}
              {textField('author', 'Author')}
            </div>
          </CardContent>
        </Card>

        <Card density="compact">
          <CardContent>
            <div className={styles.form}>
              <h2 className={styles.sectionHeading} id="story-body-label">
                Body
              </h2>
              {bodyMode === 'rich' ? (
                <RichTextField
                  id="story-body"
                  labelId="story-body-label"
                  value={body}
                  sourceMode={false}
                  onChange={next => {
                    setOutcome(null)
                    setBody(next)
                    setBodyDirty(true)
                  }}
                />
              ) : (
                <>
                  <Note tone="info">
                    This body has embeds or custom formatting that the rich text editor would remove, so it opens as
                    HTML. Edit carefully; scripts and event handlers are refused.
                  </Note>
                  <textarea
                    id="story-body"
                    aria-labelledby="story-body-label"
                    className={'code ' + styles.html}
                    rows={18}
                    spellCheck={false}
                    value={body}
                    onChange={event => {
                      setOutcome(null)
                      setBody(event.target.value)
                      setBodyDirty(true)
                    }}
                  />
                  <div>
                    <Button variant="tertiary" size="s" onClick={() => setConfirmRich(true)}>
                      Switch to the rich text editor
                    </Button>
                  </div>
                </>
              )}
              {error('body') && (
                <p className={styles.error} role="alert">
                  {error('body')}
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card density="compact">
          <CardContent>
            <div className={styles.form}>
              <h2 className={styles.sectionHeading}>Donation and buttons</h2>
              {textField('donationLink', 'Donation link', 'url')}
              <div className={styles.pair}>
                {textField('primaryName', 'Primary CTA name')}
                {textField('primaryLink', 'Primary CTA link', 'url')}
              </div>
              <div className={styles.pair}>
                {textField('secondaryName', 'Secondary CTA name')}
                {textField('secondaryLink', 'Secondary CTA link', 'url')}
              </div>
              {textField('externalUrl', 'External URL', 'url')}
            </div>
          </CardContent>
        </Card>

        <Card density="compact">
          <CardContent>
            <div className={styles.form}>
              <h2 className={styles.sectionHeading}>SEO</h2>
              <Field
                id="story-metaTitle"
                label="Meta title"
                help="Leave empty to use the title."
                error={error('metaTitle')}
              >
                <input
                  value={fields.metaTitle}
                  placeholder={fields.title}
                  onChange={event => set({ metaTitle: event.target.value })}
                />
              </Field>
              <Field
                id="story-metaDescription"
                label="Meta description"
                counter={`${fields.metaDescription.length} of ${META_DESCRIPTION_MAX}`}
                error={
                  error('metaDescription') ??
                  (fields.metaDescription.length > META_DESCRIPTION_MAX
                    ? `Shorten this to ${META_DESCRIPTION_MAX} characters before saving.`
                    : undefined)
                }
              >
                <textarea
                  rows={3}
                  maxLength={META_DESCRIPTION_MAX}
                  value={fields.metaDescription}
                  onChange={event => set({ metaDescription: event.target.value })}
                />
              </Field>
              <div>
                <Button
                  variant="tertiary"
                  size="s"
                  disabled={!body.trim()}
                  onClick={() => set({ metaDescription: suggestedDescription(body) })}
                >
                  Use the opening of the body
                </Button>
              </div>
              <p className={styles.meta}>
                <strong>Meta image:</strong> uses the story image. <strong>Address:</strong> {address}
                {followsTitle
                  ? ' (from the title until the story is first published)'
                  : ' (kept so existing links work)'}
                . Advanced settings stay at Zesty’s defaults.
              </p>
            </div>
          </CardContent>
        </Card>

        <SeoPanel
          storyKey={record?.zuid ?? 'new'}
          title={fields.title}
          metaTitle={fields.metaTitle}
          metaDescription={fields.metaDescription}
          slug={address.replace(/^\/stories\/|\/$/g, '')}
          addressLocked={!followsTitle}
          body={body}
          hasImage={Boolean(fields.image)}
          noImageLayout={fields.pageLayout === 'No Image'}
        />
      </form>

      {confirmRich && (
        <ConfirmDialog
          title="Switch to the rich text editor?"
          what="Embeds, images, styles and custom blocks in this body are removed; text, headings, lists, quotes and links stay."
          reassurance="Nothing changes in Zesty until you save. Reload the page to undo the switch."
          confirmLabel="Switch and remove formatting"
          onConfirm={() => {
            setBody(sanitizeRichText(body))
            setBodyDirty(true)
            setBodyMode('rich')
            setConfirmRich(false)
          }}
          onCancel={() => setConfirmRich(false)}
        />
      )}
      {confirmPublish && record && (
        <ConfirmDialog
          title="Publish this story?"
          tone="publish"
          what={
            <>
              Version {record.version} of “{record.fields.title || 'Untitled story'}” goes live on salvationarmyusa.org.
            </>
          }
          reassurance="Earlier versions stay in Zesty’s history."
          confirmLabel="Publish"
          pending={pending}
          error={dialogError}
          onConfirm={publish}
          onCancel={() => setConfirmPublish(false)}
        />
      )}
      {deleting && record && (
        <ConfirmDialog
          title="Delete this story?"
          what={
            <>
              <p>
                “{record.fields.title || 'Untitled story'}” will be deleted from Zesty
                {live !== null ? ' and removed from salvationarmyusa.org right away' : ''}. This cannot be undone here.
              </p>
              <Field id="story-delete-confirm" label="Type DELETE to confirm">
                <input value={typed} autoComplete="off" onChange={event => setTyped(event.target.value)} />
              </Field>
            </>
          }
          confirmLabel="Delete story"
          confirmDisabled={typed !== 'DELETE'}
          pending={pending}
          error={dialogError}
          onConfirm={remove}
          onCancel={() => setDeleting(false)}
        />
      )}
    </>
  )
}
