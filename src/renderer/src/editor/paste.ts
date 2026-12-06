import type { Editor } from '@tiptap/core'
import { editorInserts } from '../hooks/pending'
import { type CompressedImage, compressImage } from './images'
import { insertImageFiles } from './insertImages'

type PasteDeps = {
  readFiles: (urls: string[]) => Promise<(string | null)[]>
  compress: (src: string) => Promise<CompressedImage>
}

// Word's pictures are small, so they come in at the smallest preset.
const PASTED_IMAGE_SIZE = '25'

export async function processPastedHtml(html: string, deps: PasteDeps): Promise<string> {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const images = [...doc.querySelectorAll('img')]
  const fileImages = images.filter((img) => img.getAttribute('src')?.startsWith('file:'))
  const fileData = await deps.readFiles(fileImages.map((img) => img.getAttribute('src') ?? ''))

  for (const img of images) {
    const src = img.getAttribute('src') ?? ''
    const raw = src.startsWith('data:image/') ? src : fileData[fileImages.indexOf(img)]
    if (!raw) {
      img.remove()
      continue
    }
    const small = await deps.compress(raw).catch(() => null)
    if (!small) {
      img.remove()
      continue
    }
    for (const attr of [...img.attributes]) img.removeAttribute(attr.name)
    img.setAttribute('src', small.src)
    img.setAttribute('data-width', String(small.width))
    img.setAttribute('data-height', String(small.height))
    img.setAttribute('data-size', PASTED_IMAGE_SIZE)
  }
  for (const p of doc.querySelectorAll('p')) {
    if (!p.textContent?.trim() && p.querySelector('img'))
      p.replaceWith(...p.querySelectorAll('img'))
  }
  return doc.body.innerHTML
}

const hasText = (html: string): boolean =>
  Boolean(new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim())

export function handlePaste(editor: Editor, event: ClipboardEvent): boolean {
  const data = event.clipboardData
  if (!data) return false
  const html = data.getData('text/html')
  const files = [...data.files].filter((f) => f.type.startsWith('image/'))
  // A copied picture comes with HTML that only links to it; the picture itself is in files.
  if (files.length && !hasText(html)) {
    event.preventDefault()
    insertImageFiles(editor, files)
    return true
  }
  if (!/<img/i.test(html)) return false
  event.preventDefault()
  editorInserts.track(
    processPastedHtml(html, {
      readFiles: window.diary.readImageFiles,
      compress: (src) => compressImage(src),
    }).then((clean) => {
      editor.commands.focus()
      // The editor's own paste drops Word's comments and the line wraps of its HTML source.
      editor.view.pasteHTML(clean)
    }),
  )
  return true
}
