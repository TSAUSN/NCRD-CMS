'use client'
import { useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { tidyStoryHtml } from '../../../../../lib/story-body-markup.ts'
import { BodyToolbar } from './body-toolbar.tsx'
import { storyBodyExtensions } from './extensions.ts'
import styles from './story-body.module.css'

type Props = { id: string; labelId: string; value: string; onChange: (value: string) => void }

/**
 * The story body: a visual editor by default, with a code view for the HTML.
 * Opening a story never changes its body; only an edit does.
 */
export function StoryBodyEditor({ id, labelId, value, onChange }: Props) {
  const [mode, setMode] = useState<'visual' | 'code'>('visual')
  const editor = useEditor({
    immediatelyRender: false,
    extensions: storyBodyExtensions(),
    content: value,
    editorProps: {
      attributes: {
        id,
        class: 'rich-editor-content ' + styles.content,
        role: 'textbox',
        'aria-labelledby': labelId,
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor: instance }) => onChange(tidyStoryHtml(instance.getHTML())),
  })

  function show(next: 'visual' | 'code') {
    // Code view edits the HTML itself; the visual editor picks them up when it opens again.
    if (next === 'visual' && mode === 'code') editor?.commands.setContent(value, { emitUpdate: false })
    setMode(next)
  }

  return (
    <div className="rich-editor" data-testid={`story-body-${id}`}>
      <div className="rich-editor-modes" role="group" aria-label="Body editing view">
        {(['visual', 'code'] as const).map(view => (
          <button
            key={view}
            type="button"
            className={mode === view ? 'on' : ''}
            aria-pressed={mode === view}
            onClick={() => show(view)}
          >
            {view === 'visual' ? 'Visual' : 'Code'}
          </button>
        ))}
      </div>

      <div hidden={mode !== 'visual'}>
        <BodyToolbar editor={editor} id={id} />
        <EditorContent editor={editor} />
        <p className="rich-editor-help">
          Videos and custom HTML blocks show as cards here and play or appear in full on the site. Open the story on
          preprod to check the layout.
        </p>
      </div>

      {mode === 'code' && (
        <div className="rich-editor-source">
          <label htmlFor={`${id}-code`}>HTML</label>
          <textarea
            id={`${id}-code`}
            className={'code ' + styles.code}
            rows={18}
            spellCheck={false}
            value={value}
            onChange={event => onChange(event.target.value)}
          />
          <p className="hint">
            The story’s HTML as saved in Zesty. Scripts, event handlers and script addresses are refused when you save.
          </p>
        </div>
      )}
    </div>
  )
}
