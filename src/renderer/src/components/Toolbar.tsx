import type { Editor } from '@tiptap/react'
import { useEditorState } from '@tiptap/react'
import { useRef } from 'react'
import { HIGHLIGHT_NAMES, HIGHLIGHTS, type HighlightName } from '../../../shared/highlight'
import { insertImageFiles } from '../editor/insertImages'
import {
  AlignIcon,
  BulletListIcon,
  ClearFormatIcon,
  ImageIcon,
  OrderedListIcon,
  QuoteIcon,
} from './icons'

const HIGHLIGHT_LABELS: Record<HighlightName, string> = {
  yellow: 'Жовтий маркер',
  cyan: 'Блакитний маркер',
  green: 'Зелений маркер',
  magenta: 'Рожевий маркер',
}

type Props = { editor: Editor; saving: boolean; disabled: boolean }

export function Toolbar({ editor, saving, disabled }: Props): React.JSX.Element {
  const fileInput = useRef<HTMLInputElement>(null)
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      left: e.isActive({ textAlign: 'left' }),
      center: e.isActive({ textAlign: 'center' }),
      right: e.isActive({ textAlign: 'right' }),
      highlight: e.getAttributes('highlight').color as HighlightName | undefined,
    }),
  })

  const chain = () => editor.chain().focus()

  const button = (label: string, active: boolean, run: () => void, content: React.ReactNode) => (
    <button
      key={label}
      type="button"
      className={active ? 'tb on' : 'tb'}
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => {
        e.preventDefault()
        run()
      }}
    >
      {content}
    </button>
  )

  return (
    <div className="toolbar" role="toolbar" aria-label="Форматування">
      {button('Жирний', state.bold, () => chain().toggleBold().run(), <b>Ж</b>)}
      {button('Курсив', state.italic, () => chain().toggleItalic().run(), <i>К</i>)}
      {button('Підкреслений', state.underline, () => chain().toggleUnderline().run(), <u>П</u>)}
      {button('Закреслений', state.strike, () => chain().toggleStrike().run(), <s>З</s>)}
      {button(
        'Прибрати форматування',
        false,
        () => chain().unsetAllMarks().run(),
        <ClearFormatIcon />,
      )}
      <span className="sep" />
      {HIGHLIGHT_NAMES.map((color) =>
        button(
          HIGHLIGHT_LABELS[color],
          state.highlight === color,
          () => chain().toggleHighlight({ color }).run(),
          <span className="swatch" style={{ background: HIGHLIGHTS[color] }} />,
        ),
      )}
      {button(
        'Прибрати маркер',
        false,
        () => chain().unsetHighlight().run(),
        <span className="swatch" style={{ background: '#fff' }} />,
      )}
      <span className="sep" />
      {([1, 2, 3] as const).map((level) =>
        button(
          `Заголовок ${level}`,
          state[`h${level}`],
          () => chain().toggleHeading({ level }).run(),
          <span className="h">H{level}</span>,
        ),
      )}
      <span className="sep" />
      {button(
        'Маркований список',
        state.bullet,
        () => chain().toggleBulletList().run(),
        <BulletListIcon />,
      )}
      {button(
        'Нумерований список',
        state.ordered,
        () => chain().toggleOrderedList().run(),
        <OrderedListIcon />,
      )}
      {button('Цитата', state.quote, () => chain().toggleBlockquote().run(), <QuoteIcon />)}
      <span className="sep" />
      {button(
        'Ліворуч',
        state.left,
        () => chain().setTextAlign('left').run(),
        <AlignIcon align="left" />,
      )}
      {button(
        'По центру',
        state.center,
        () => chain().setTextAlign('center').run(),
        <AlignIcon align="center" />,
      )}
      {button(
        'Праворуч',
        state.right,
        () => chain().setTextAlign('right').run(),
        <AlignIcon align="right" />,
      )}
      <span className="sep" />
      {button('Додати картинку', false, () => fileInput.current?.click(), <ImageIcon />)}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          await insertImageFiles(editor, files)
        }}
      />
      <span className={saving ? 'save-state saving' : 'save-state'}>
        {saving ? 'Зберігається…' : 'Збережено'}
      </span>
    </div>
  )
}
