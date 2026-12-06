import { Extension, type Extensions, Mark } from '@tiptap/core'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import { type HighlightName, nearestHighlight } from '../../../shared/highlight'
import { fontName, fontSize, textStyleCss } from '../../../shared/textStyle'

// Word puts highlights into inline styles; Chromium drops `mso-highlight` from el.style, so read the raw attribute.
function highlightFromStyle(el: HTMLElement): HighlightName | null {
  const style = el.getAttribute('style') ?? ''
  const value =
    style.match(/mso-highlight:\s*([^;]+)/i)?.[1] ??
    style.match(/background(?:-color)?:\s*([^;]+)/i)?.[1]
  return value ? nearestHighlight(value) : null
}

const DiaryHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: 'yellow',
        parseHTML: (el: HTMLElement) =>
          el.getAttribute('data-color') ?? highlightFromStyle(el) ?? 'yellow',
        renderHTML: (attrs: { color: HighlightName }) => ({ 'data-color': attrs.color }),
      },
    }
  },
  parseHTML() {
    return [
      { tag: 'mark' },
      {
        tag: 'span',
        getAttrs: (el: HTMLElement) => (highlightFromStyle(el) ? null : false),
      },
    ]
  },
})

const styleAttr = (name: 'fontFamily' | 'fontSize', parse: (el: HTMLElement) => string | null) => ({
  default: null,
  parseHTML: parse,
  renderHTML: (attrs: Record<string, unknown>) =>
    attrs[name] ? { style: textStyleCss({ [name]: attrs[name] }) } : {},
})

const parseFont = (el: HTMLElement) => fontName(el.style.fontFamily)
const parseSize = (el: HTMLElement) => fontSize(el.style.fontSize)

const WordTextStyle = Mark.create({
  name: 'textStyle',
  // Must see Word spans before Highlight, which consumes them.
  priority: 101,
  addAttributes() {
    return {
      fontFamily: styleAttr('fontFamily', parseFont),
      fontSize: styleAttr('fontSize', parseSize),
    }
  },
  parseHTML() {
    return [
      {
        tag: 'span',
        consuming: false,
        getAttrs: (el: HTMLElement) => (parseFont(el) || parseSize(el) ? null : false),
      },
    ]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

// Enter on an empty line ends the highlight; other formatting carries on.
const EndHighlightOnEmptyLine = Extension.create({
  name: 'endHighlightOnEmptyLine',
  // Runs before the built-in Enter, which splits the line with the stored marks.
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { empty, $from } = editor.state.selection
        if (empty && !$from.parent.content.size) editor.commands.unsetHighlight()
        return false
      },
    }
  },
})

const numberAttr = (name: string, fallback: number | null) => ({
  default: fallback,
  parseHTML: (el: HTMLElement) => Number(el.getAttribute(`data-${name}`)) || fallback,
  renderHTML: (attrs: Record<string, unknown>) =>
    attrs[name] ? { [`data-${name}`]: attrs[name] } : {},
})

const DiaryImage = Image.extend({
  addAttributes() {
    return {
      src: { default: null },
      size: numberAttr('size', 50),
      width: numberAttr('width', null),
      height: numberAttr('height', null),
    }
  },
}).configure({ allowBase64: true })

export const diaryExtensions: Extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: false,
  }),
  TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right'] }),
  DiaryHighlight,
  EndHighlightOnEmptyLine,
  WordTextStyle,
  DiaryImage,
  Placeholder.configure({ placeholder: 'Як минув день?' }),
]
