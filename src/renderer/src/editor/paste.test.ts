// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editorInserts } from '../hooks/pending'
import { diaryExtensions } from './extensions'
import { insertImageFiles } from './insertImages'
import { handlePaste, processPastedHtml } from './paste'

vi.mock('./insertImages', () => ({ insertImageFiles: vi.fn() }))
vi.mock('./images', () => ({
  compressImage: vi.fn(async (src: string) => ({ src: `${src}-small`, width: 10, height: 10 })),
}))

const deps = () => ({
  readFiles: vi.fn(async (urls: string[]) =>
    urls.map((u) => (u.includes('missing') ? null : `data:image/png;base64,RAW${urls.indexOf(u)}`)),
  ),
  compress: vi.fn(async (src: string) => ({ src: `${src}-small`, width: 320, height: 240 })),
})

describe('processPastedHtml', () => {
  it('replaces Word temp-file images with compressed data URLs', async () => {
    const d = deps()
    const html = await processPastedHtml(
      '<p>текст</p><img width=70 src="file:///C:/Users/u/AppData/Local/Temp/msohtmlclip1/01/clip_image002.png">',
      d,
    )
    expect(d.readFiles).toHaveBeenCalledWith([
      'file:///C:/Users/u/AppData/Local/Temp/msohtmlclip1/01/clip_image002.png',
    ])
    const img = new DOMParser().parseFromString(html, 'text/html').querySelector('img')
    expect(img?.getAttribute('src')).toBe('data:image/png;base64,RAW0-small')
    expect(img?.getAttribute('data-width')).toBe('320')
    expect(img?.getAttribute('data-height')).toBe('240')
    expect(img?.getAttribute('data-size')).toBe('25')
    expect(html).toContain('<p>текст</p>')
  })

  it('drops images whose file cannot be read', async () => {
    const html = await processPastedHtml('<p>a</p><img src="file:///tmp/missing.png">', deps())
    expect(html).not.toContain('<img')
  })

  it('drops remote images so the app never loads from the network', async () => {
    const html = await processPastedHtml('<img src="https://example.com/x.png"><p>b</p>', deps())
    expect(html).not.toContain('<img')
    expect(html).toContain('<p>b</p>')
  })

  it('compresses inline data images too', async () => {
    const d = deps()
    const html = await processPastedHtml('<img src="data:image/png;base64,BIG">', d)
    expect(d.compress).toHaveBeenCalledWith('data:image/png;base64,BIG')
    expect(html).toContain('data:image/png;base64,BIG-small')
  })

  it('drops only the image that fails to decode and keeps the rest', async () => {
    const d = deps()
    d.compress.mockImplementation(async (src: string) => {
      if (src.includes('wmf')) throw new Error('cannot decode')
      return { src: `${src}-small`, width: 10, height: 10 }
    })
    const html = await processPastedHtml(
      '<p>текст</p><img src="data:image/x-wmf;base64,AA"><img src="data:image/png;base64,OK">',
      d,
    )
    expect(html).toContain('<p>текст</p>')
    expect(html).not.toContain('x-wmf')
    expect(html).toContain('data:image/png;base64,OK-small')
  })

  it('unwraps paragraphs that hold only an image so no empty line appears above it', async () => {
    const html = await processPastedHtml(
      '<p>А</p><p class=MsoNormal><img src="data:image/png;base64,AA"><o:p></o:p></p><p>Б</p>',
      deps(),
    )
    expect(html).toBe(
      '<p>А</p><img src="data:image/png;base64,AA-small" data-width="320" data-height="240" data-size="25"><p>Б</p>',
    )
  })
})

// jsdom has no ClipboardEvent; ProseMirror creates one for view.pasteHTML.
class FakeClipboardEvent extends Event {
  clipboardData: DataTransfer | null
  constructor(type: string, init?: { clipboardData?: DataTransfer | null }) {
    super(type)
    this.clipboardData = init?.clipboardData ?? null
  }
}
vi.stubGlobal('ClipboardEvent', FakeClipboardEvent)

const clipboard = (html: string, files: File[] = []) =>
  new FakeClipboardEvent('paste', {
    clipboardData: { getData: (t: string) => (t === 'text/html' ? html : ''), files } as never,
  }) as unknown as ClipboardEvent

describe('handlePaste', () => {
  let editor: Editor | null = null
  afterEach(() => {
    editor?.destroy()
    editor = null
    vi.mocked(insertImageFiles).mockClear()
  })

  const pasteInto = async (content: string, event: ClipboardEvent) => {
    const el = document.createElement('div')
    editor = new Editor({ element: el, extensions: diaryExtensions, content })
    editor.commands.focus('end')
    vi.stubGlobal('window', Object.assign(window, { diary: { readImageFiles: async () => [] } }))
    const handled = handlePaste(editor, event)
    await editorInserts.idle()
    return handled
  }

  it('pastes the copied picture itself, not the HTML that links to it', async () => {
    const png = new File(['x'], 'image.png', { type: 'image/png' })
    const html =
      '<html><body>\r\n<!--StartFragment--><img src="https://example.com/a.png"/><!--EndFragment-->\r\n</body></html>'
    expect(await pasteInto('<p>x</p>', clipboard(html, [png]))).toBe(true)
    expect(insertImageFiles).toHaveBeenCalledWith(editor, [png])
    expect(editor?.getText()).toBe('x')
  })

  it('never inserts the StartFragment markers as text', async () => {
    const html =
      '<html><body>\r\n<!--StartFragment--><img src="https://example.com/a.png"/><!--EndFragment-->\r\n</body></html>'
    await pasteInto('<p>x</p>', clipboard(html))
    expect(editor?.getText()).toBe('x')
  })

  it('joins pasted text into the current paragraph like a normal paste', async () => {
    const html =
      '<!--StartFragment-->Word\r\ntext<img src="data:image/png;base64,AA"><!--EndFragment-->'
    await pasteInto('<p>x</p>', clipboard(html))
    expect(editor?.getJSON().content?.[0].content?.[0]).toEqual({
      type: 'text',
      text: 'xWord text',
    })
    expect(editor?.getHTML()).toContain('data:image/png;base64,AA-small')
  })
})
