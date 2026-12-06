import { useEffect, useState } from 'react'
import { isIOS, isStandalone } from '../lib/push'

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void> }
const KEY = 'install-hint-closed'

/** In the browser only (not the home-screen app): how to put Hello Klaver on the home screen. Can be closed. */
export default function InstallHint() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [closed, setClosed] = useState(() => localStorage.getItem(KEY) === '1')
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as BeforeInstallPromptEvent) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (isStandalone() || closed) return null
  const close = () => { localStorage.setItem(KEY, '1'); setClosed(true) }
  if (prompt) return <button className="btn secondary" onClick={() => prompt.prompt()}>Zet Hello Klaver op je beginscherm</button>
  if (!isIOS()) return null
  return (
    <div className="hint">
      <span>Tik in Safari op <b>Deel</b> en dan <b>Zet op beginscherm</b>. Open de app daarna vanaf je beginscherm.</span>
      <button className="x" onClick={close} aria-label="Sluiten">✕</button>
    </div>
  )
}
