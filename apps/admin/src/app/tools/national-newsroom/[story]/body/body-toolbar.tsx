'use client'
import { useState, type ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { safeUrl } from '@cms/renderer/escape'
import { Button, Field } from '../../../../../components/ui/index.ts'
import {
  COLUMN_LAYOUTS,
  isColumn,
  isRow,
  YOUTUBE_ALLOW,
  youtubeEmbedUrl,
  youtubeId,
  type ColumnLayout,
} from '../../../../../lib/story-body-markup.ts'
import { ZestyImageField } from '../../../zesty-image-field.tsx'
import styles from './story-body.module.css'

type Panel = 'link' | 'image' | 'video' | 'columns' | null

/** The depth of the Bootstrap row around the cursor, or null. */
function rowDepth(editor: Editor): number | null {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth)
    if (node.type.name === 'container' && isRow(node.attrs['class'] as string | null)) return depth
  }
  return null
}

function toolbarState(editor: Editor) {
  const heading = [1, 2, 3, 4, 5, 6].find(level => editor.isActive('heading', { level }))
  return {
    block: heading ? `h${heading}` : 'p',
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    bullet: editor.isActive('bulletList'),
    ordered: editor.isActive('orderedList'),
    quote: editor.isActive('blockquote'),
    link: editor.isActive('link'),
    href: String(editor.getAttributes('link')['href'] ?? ''),
    empty: editor.state.selection.empty,
    inRow: rowDepth(editor) !== null,
    canUndo: editor.can().undo(),
    canRedo: editor.can().redo(),
  }
}

function Tool({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/** A miniature of a column layout, for its button. */
function LayoutPreview({ layout }: { layout: ColumnLayout }) {
  return (
    <span className={styles.layoutPreview} aria-hidden="true">
      {layout.columns.map((column, index) => (
        <span key={index} style={{ flexGrow: Number(column.split('-').at(-1)) }} />
      ))}
    </span>
  )
}

export function BodyToolbar({ editor, id }: { editor: Editor | null; id: string }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: instance }) => (instance ? toolbarState(instance) : null),
  })
  const [panel, setPanel] = useState<Panel>(null)
  const [href, setHref] = useState('')
  const [newTab, setNewTab] = useState(false)
  const [image, setImage] = useState<{ zuid: string; url: string } | null>(null)
  const [alt, setAlt] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [videoTitle, setVideoTitle] = useState('')
  const [problem, setProblem] = useState('')
  const off = !editor || !state

  const open = (next: Panel) => {
    setProblem('')
    if (next === 'link') {
      setHref(state?.href ?? '')
      setNewTab(Boolean(editor?.getAttributes('link')['target']))
    }
    if (next === 'image') {
      setImage(null)
      setAlt('')
    }
    if (next === 'video') {
      setVideoUrl('')
      setVideoTitle('')
    }
    setPanel(current => (current === next ? null : next))
  }
  /** Closes the panel and puts the cursor back in the story (at `position` when given). */
  const close = (position?: number) => {
    setPanel(null)
    // After React removes the panel, which held focus.
    requestAnimationFrame(() => {
      if (!editor) return
      const chain = editor.chain().focus()
      ;(position === undefined ? chain : chain.setTextSelection(position)).run()
    })
  }
  const run = (command: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => {
    if (editor) command(editor.chain().focus()).run()
  }

  function applyLink() {
    const value = href.trim()
    if (!value) {
      run(chain => chain.extendMarkRange('link').unsetLink())
      close()
      return
    }
    if (safeUrl(value) !== value || !/^(https?:|mailto:|tel:|\/|#)/i.test(value)) {
      setProblem('Use a full address that starts with https://, or a path such as /give/.')
      return
    }
    if (state?.empty && !state.link) {
      setProblem('Select the words that should become a link first.')
      return
    }
    run(chain =>
      chain
        .extendMarkRange('link')
        .setLink({ href: value, target: newTab ? '_blank' : null, rel: newTab ? 'noopener' : null }),
    )
    close()
  }

  function insertImage() {
    if (!image) return setProblem('Upload an image first.')
    if (!alt.trim()) return setProblem('Describe the image for people who can’t see it.')
    run(chain =>
      chain.insertContent({
        type: 'image',
        attrs: { src: image.url, alt: alt.trim(), class: 'img-fluid rounded', dataId: image.zuid },
      }),
    )
    close()
  }

  function insertVideo() {
    const video = youtubeId(videoUrl)
    if (!video) return setProblem('Paste a YouTube address, such as https://www.youtube.com/watch?v=…')
    run(chain =>
      chain.insertContent([
        {
          type: 'container',
          attrs: { tag: 'div', class: 'ratio ratio-16x9 mb-4' },
          content: [
            {
              type: 'embed',
              attrs: {
                src: youtubeEmbedUrl(video),
                title: videoTitle.trim() || 'YouTube video',
                allow: YOUTUBE_ALLOW,
                referrerpolicy: 'strict-origin-when-cross-origin',
                allowfullscreen: true,
              },
            },
          ],
        },
        { type: 'paragraph' },
      ]),
    )
    close()
  }

  function insertColumns(layout: ColumnLayout) {
    const start = Math.max(0, (editor?.state.selection.from ?? 1) - 1)
    run(chain =>
      chain.insertContent([
        {
          type: 'container',
          attrs: { tag: 'div', class: 'row' },
          content: layout.columns.map(column => ({
            type: 'container',
            attrs: { tag: 'div', class: column },
            content: [{ type: 'paragraph' }],
          })),
        },
        { type: 'paragraph' },
      ]),
    )
    // Start typing in the first new column.
    let first: number | undefined
    editor?.state.doc.descendants((node, position) => {
      if (first !== undefined) return false
      if (position >= start && node.type.name === 'container' && isColumn(node.attrs['class'] as string | null))
        first = position + 2
      return true
    })
    close(first)
  }

  function deleteLayout() {
    if (!editor) return
    const depth = rowDepth(editor)
    if (depth === null) return
    const { $from } = editor.state.selection
    editor
      .chain()
      .focus()
      .deleteRange({ from: $from.before(depth), to: $from.after(depth) })
      .run()
  }

  return (
    <div className={styles.toolbarWrap}>
      <div className={'rich-editor-toolbar ' + styles.toolbar} role="toolbar" aria-label="Story body formatting">
        <label className="sr-only" htmlFor={`${id}-block`}>
          Text style
        </label>
        <select
          id={`${id}-block`}
          aria-label="Text style"
          disabled={off}
          value={state?.block ?? 'p'}
          onChange={event => {
            const value = event.target.value
            if (value === 'p') run(chain => chain.setParagraph())
            else run(chain => chain.setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6 }))
          }}
        >
          <option value="p">Paragraph</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="h4">Heading 4</option>
          {['h1', 'h5', 'h6'].includes(state?.block ?? '') && (
            <option value={state!.block}>Heading {state!.block.slice(1)}</option>
          )}
        </select>
        <span className="rich-editor-rule" aria-hidden="true" />
        <Tool label="Bold" pressed={state?.bold} disabled={off} onClick={() => run(chain => chain.toggleBold())}>
          <strong>B</strong>
        </Tool>
        <Tool label="Italic" pressed={state?.italic} disabled={off} onClick={() => run(chain => chain.toggleItalic())}>
          <em>I</em>
        </Tool>
        <Tool
          label="Underline"
          pressed={state?.underline}
          disabled={off}
          onClick={() => run(chain => chain.toggleUnderline())}
        >
          <u>U</u>
        </Tool>
        <Tool
          label="Add or edit link"
          pressed={state?.link || panel === 'link'}
          disabled={off}
          onClick={() => open('link')}
        >
          Link
        </Tool>
        <span className="rich-editor-rule" aria-hidden="true" />
        <Tool
          label="Bulleted list"
          pressed={state?.bullet}
          disabled={off}
          onClick={() => run(chain => chain.toggleBulletList())}
        >
          • List
        </Tool>
        <Tool
          label="Numbered list"
          pressed={state?.ordered}
          disabled={off}
          onClick={() => run(chain => chain.toggleOrderedList())}
        >
          1. List
        </Tool>
        <Tool
          label="Block quote"
          pressed={state?.quote}
          disabled={off}
          onClick={() => run(chain => chain.toggleBlockquote())}
        >
          “ Quote
        </Tool>
        <span className="rich-editor-rule" aria-hidden="true" />
        <Tool label="Add an image" pressed={panel === 'image'} disabled={off} onClick={() => open('image')}>
          Image
        </Tool>
        <Tool label="Add a YouTube video" pressed={panel === 'video'} disabled={off} onClick={() => open('video')}>
          Video
        </Tool>
        <Tool label="Add a column layout" pressed={panel === 'columns'} disabled={off} onClick={() => open('columns')}>
          Columns
        </Tool>
        <Tool label="Horizontal line" disabled={off} onClick={() => run(chain => chain.setHorizontalRule())}>
          ― Line
        </Tool>
        {state?.inRow && (
          <Tool label="Delete this column layout and its contents" disabled={off} onClick={deleteLayout}>
            Delete columns
          </Tool>
        )}
        <span className="rich-editor-rule" aria-hidden="true" />
        <Tool label="Undo" disabled={off || !state?.canUndo} onClick={() => run(chain => chain.undo())}>
          Undo
        </Tool>
        <Tool label="Redo" disabled={off || !state?.canRedo} onClick={() => run(chain => chain.redo())}>
          Redo
        </Tool>
      </div>

      {panel && (
        <div className={styles.panel} role="group" aria-label={`${panel} options`}>
          {panel === 'link' && (
            <>
              <Field id={`${id}-link`} label="Link address" help="Leave empty and apply to remove the link.">
                <input
                  value={href}
                  inputMode="url"
                  placeholder="https://"
                  autoFocus
                  onChange={event => setHref(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      applyLink()
                    }
                  }}
                />
              </Field>
              <label className={styles.check}>
                <input type="checkbox" checked={newTab} onChange={event => setNewTab(event.target.checked)} />
                Open in a new tab
              </label>
              <div className={styles.panelActions}>
                <Button size="s" onClick={applyLink}>
                  Apply link
                </Button>
                <Button size="s" variant="tertiary" onClick={() => close()}>
                  Cancel
                </Button>
              </div>
            </>
          )}
          {panel === 'image' && (
            <>
              <ZestyImageField
                id={`${id}-image`}
                endpoint="/api/tools/national-newsroom/images"
                previewLabel="Image to add"
                imageUrl={image?.url ?? null}
                error={undefined}
                onUploaded={uploaded => setImage(uploaded)}
              />
              <Field
                id={`${id}-image-alt`}
                label="Describe the image"
                help="Read aloud by screen readers and shown if the image can’t load."
                required
              >
                <input value={alt} maxLength={300} onChange={event => setAlt(event.target.value)} />
              </Field>
              <div className={styles.panelActions}>
                <Button size="s" disabled={!image} onClick={insertImage}>
                  Add image to the story
                </Button>
                <Button size="s" variant="tertiary" onClick={() => close()}>
                  Cancel
                </Button>
              </div>
            </>
          )}
          {panel === 'video' && (
            <>
              <Field
                id={`${id}-video`}
                label="YouTube address"
                help="The video fills the story’s width and keeps a 16:9 shape on every screen."
              >
                <input
                  value={videoUrl}
                  inputMode="url"
                  placeholder="https://www.youtube.com/watch?v=…"
                  autoFocus
                  onChange={event => setVideoUrl(event.target.value)}
                />
              </Field>
              <Field id={`${id}-video-title`} label="Video title" help="Read aloud by screen readers.">
                <input value={videoTitle} maxLength={200} onChange={event => setVideoTitle(event.target.value)} />
              </Field>
              <div className={styles.panelActions}>
                <Button size="s" onClick={insertVideo}>
                  Add video to the story
                </Button>
                <Button size="s" variant="tertiary" onClick={() => close()}>
                  Cancel
                </Button>
              </div>
            </>
          )}
          {panel === 'columns' && (
            <>
              <p className={styles.panelNote}>
                Columns sit side by side on tablets and computers and stack on phones. Click inside a column to type, or
                add images and videos to it.
              </p>
              <div className={styles.layouts}>
                {COLUMN_LAYOUTS.map(layout => (
                  <button
                    key={layout.id}
                    type="button"
                    className={styles.layoutButton}
                    onClick={() => insertColumns(layout)}
                  >
                    <LayoutPreview layout={layout} />
                    {layout.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {problem && (
            <p className={styles.problem} role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
