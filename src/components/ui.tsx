// Small shared building blocks: photo with a friendly fallback, bottom sheet, toast.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { photoUrl } from '../lib/supabase'
import { CloseIcon, PlateIcon } from './Icons'

/** A dish photo that fades in; without a photo, a soft green block with a plate (never an empty grey square). */
export function Photo({ path, priority, className = '' }: { path?: string | null; priority?: boolean; className?: string }) {
  const [loaded, setLoaded] = useState(false)
  const url = photoUrl(path)
  if (!url) return <div className={`ph ${className}`}><PlateIcon /></div>
  return (
    <img className={`photo fade ${loaded ? 'loaded' : ''} ${className}`} src={url} alt="" loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'} onLoad={() => setLoaded(true)} />
  )
}

/** Bottom sheet: closes on backdrop tap, Escape, the X, or a swipe down. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const startY = useRef<number | null>(null)
  const [drag, setDrag] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
  }, [onClose])

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={ref} tabIndex={-1} className="sheet" role="dialog" aria-modal="true" aria-label={label}
        style={drag ? { transform: `translateY(${drag}px)`, transition: 'none' } : undefined}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => { startY.current = ref.current && ref.current.scrollTop <= 0 ? e.touches[0].clientY : null }}
        onTouchMove={(e) => { if (startY.current != null) setDrag(Math.max(0, e.touches[0].clientY - startY.current)) }}
        onTouchEnd={() => { if (drag > 120) onClose(); setDrag(0); startY.current = null }}>
        <span className="handle" />
        <button className="icon-btn close" onClick={onClose} aria-label="Sluiten"><CloseIcon /></button>
        {children}
      </div>
    </div>
  )
}

export type ToastMsg = { text: string; undo?: () => void }

/** A message above the tab bar that goes away after 4 seconds, optionally with "Ongedaan maken". */
export function Toast({ msg, onDone }: { msg: ToastMsg | null; onDone: () => void }) {
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(onDone, 4000)
    return () => clearTimeout(t)
  }, [msg, onDone])
  if (!msg) return null
  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{msg.text}</span>
      {msg.undo && <button onClick={() => { msg.undo!(); onDone() }}>Ongedaan maken</button>}
    </div>
  )
}

/** Field with a visible label above and optional help text below. */
export function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      {children}
      {help && <span className="help">{help}</span>}
    </label>
  )
}
