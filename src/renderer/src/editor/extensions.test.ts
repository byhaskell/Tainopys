// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import type { DocJson } from '../../../shared/types'
import { diaryExtensions } from './extensions'

let editor: Editor | null = null

const parse = (html: string) => {
  editor = new Editor({ extensions: diaryExtensions, content: html })
  return editor.getJSON() as DocJson
}

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('diaryExtensions', () => {
  it('turns Word highlight spans into highlight marks', () => {
    const json = parse(
      '<p><span style="background:yellow;mso-highlight:yellow">00:20 Привіт</span></p>',
    )
    const text = json.content?.[0].content?.[0]
    expect(text?.text).toBe('00:20 Привіт')
    expect(text?.marks).toEqual([{ type: 'highlight', attrs: { color: 'yellow' } }])
  })

  it('maps Word aqua highlight to cyan', () => {
    const json = parse('<p><span style="background:aqua;mso-highlight:aqua">x</span></p>')
    expect(json.content?.[0].content?.[0].marks).toEqual([
      { type: 'highlight', attrs: { color: 'cyan' } },
    ])
  })

  it('keeps Word fonts and sizes', () => {
    const json = parse(
      `<p><span style="font-family:'Monotype Corsiva',serif;font-size:14.0pt">рядок</span></p>`,
    )
    expect(json.content?.[0].content?.[0]).toEqual({
      type: 'text',
      text: 'рядок',
      marks: [{ type: 'textStyle', attrs: { fontFamily: 'Monotype Corsiva', fontSize: '14pt' } }],
    })
  })

  it('keeps font and highlight set on the same Word span', () => {
    const json = parse(
      '<p><span style="font-family:Georgia;background:yellow;mso-highlight:yellow">x</span></p>',
    )
    expect(json.content?.[0].content?.[0].marks).toEqual([
      { type: 'textStyle', attrs: { fontFamily: 'Georgia', fontSize: null } },
      { type: 'highlight', attrs: { color: 'yellow' } },
    ])
  })

  it('ignores Word spans without a font or size', () => {
    const json = parse('<p><span lang=UK style="mso-ansi-language:UK">x</span></p>')
    expect(json.content?.[0].content?.[0]).toEqual({ type: 'text', text: 'x' })
  })

  it('ignores relative font sizes', () => {
    const json = parse('<p><span style="font-size:larger">x</span></p>')
    expect(json.content?.[0].content?.[0]).toEqual({ type: 'text', text: 'x' })
  })

  it('keeps emoji', () => {
    const json = parse('<p>😘❤️</p>')
    expect(json.content?.[0].content?.[0].text).toBe('😘❤️')
  })

  it('keeps image size and natural dimensions', () => {
    const json = parse(
      '<img src="data:image/jpeg;base64,AAAA" data-size="25" data-width="800" data-height="600">',
    )
    expect(json.content?.[0]).toMatchObject({
      type: 'image',
      attrs: { src: 'data:image/jpeg;base64,AAAA', size: 25, width: 800, height: 600 },
    })
  })
})

describe('Enter after highlighted text', () => {
  const typeAfterEnters = (enters: number) => {
    const el = document.createElement('div')
    editor = new Editor({
      element: el,
      extensions: diaryExtensions,
      content: '<p><strong><mark data-color="yellow">abc</mark></strong></p>',
    })
    editor.commands.focus('end')
    for (let i = 0; i < enters; i++)
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 }))
    editor.commands.insertContent('d')
    const doc = editor.getJSON() as DocJson
    return doc.content?.[doc.content.length - 1].content?.[0].marks?.map((m) => m.type)
  }

  it('carries the highlight to the next line', () => {
    expect(typeAfterEnters(1)).toEqual(['bold', 'highlight'])
  })

  it('ends the highlight, and only it, on Enter in an empty line', () => {
    expect(typeAfterEnters(2)).toEqual(['bold'])
  })
})
