import { useEffect, useState } from 'react'
import { isIOS, isStandalone } from '../lib/push'

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void> }

/** Shown in the browser only: how to put the app on the home screen. */
export default function InstallHint() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as BeforeInstallPromptEvent) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (isStandalone()) return null
  if (prompt) return <button className="btn secondary" onClick={() => prompt.prompt()}>Add Menu to your home screen</button>
  return (
    <div className="hint">
      {isIOS()
        ? <>On iPhone: tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>. Open Hello Klaver from there, so notifications work.</>
        : <>Tip: in Chrome, open the menu (⋮) and choose <b>Add to home screen</b> or <b>Install app</b>.</>}
    </div>
  )
}
