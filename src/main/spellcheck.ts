import { constants } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { app, session } from 'electron'
import ukDictionary from '../../resources/dictionaries/uk-UA-5-0.bdic?asset'

// Windows and Linux check spelling with Hunspell and would download the dictionary from Google;
// Chromium looks in userData/Dictionaries first, so the bundled copy keeps it offline.
// macOS uses its own spellchecker and needs none of this.
let dictionaryReady = process.platform === 'darwin'

export async function prepareSpellcheck(): Promise<void> {
  session.defaultSession.setSpellCheckerEnabled(false)
  if (dictionaryReady) return
  try {
    const dir = join(app.getPath('userData'), 'Dictionaries')
    await mkdir(dir, { recursive: true })
    await copyFile(ukDictionary, join(dir, 'uk-UA-5-0.bdic'), constants.COPYFILE_EXCL).catch(
      (e: NodeJS.ErrnoException) => {
        if (e.code !== 'EEXIST') throw e
      },
    )
    session.defaultSession.setSpellCheckerLanguages(['uk'])
    dictionaryReady = true
  } catch {
    // Without the local dictionary spellcheck stays off rather than fetching one.
  }
}

export function setSpellcheck(enabled: boolean): void {
  session.defaultSession.setSpellCheckerEnabled(enabled && dictionaryReady)
}
