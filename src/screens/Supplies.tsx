// Huishouden & drogisterij: the household's own non-food products (wasmiddel, shampoo, wc-papier...), each with its
// rhythm. Due ones go on the next delivery by themselves; "Op!" puts one on now. Opened from the Winkelmandje.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import { addDays, euros, fmtShort, todayISO } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { KINDS, STARTER, addStarter, loadProducts, loadSupplies, removeSupply, saveSupply, searchProducts, suggestDays,
  supplyNotYet, supplyOut, type Kind, type Supply, type SupplyProduct } from '../lib/supplies'
import { Sheet, Toast, type ToastMsg } from '../components/ui'

export default function Supplies({ data }: { data: HouseholdData }) {
  const hh = data.household.id
  const [list, setList] = useState<Supply[] | null>(null)
  const [prods, setProds] = useState<Map<string, SupplyProduct>>(new Map())
  const [edit, setEdit] = useState<Supply | 'new' | null>(null)
  const [starter, setStarter] = useState(false)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const today = todayISO()
  const people = data.people

  const load = useCallback(async () => {
    try {
      const l = await loadSupplies(hh)
      setList(l)
      setProds(await loadProducts([...new Set(l.map((s) => s.ah_id).filter(Boolean) as string[])]))
    } catch (e) { setToast({ text: friendly(e) }) }
  }, [hh])
  useEffect(() => {
    load()
    const ch = supabase.channel(`supplies-${hh}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplies', filter: `household_id=eq.${hh}` }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [hh, load])

  const delivery = (id: string | null) => data.deliveries.find((d) => d.id === id)
  const owner = (id: string | null) => data.members.find((m) => m.user_id === id)?.display_name
  const groups = useMemo(() => KINDS.map((k) => ({ kind: k, items: (list ?? []).filter((s) => s.kind === k) })).filter((g) => g.items.length), [list])
  const onList = (list ?? []).filter((s) => s.on_delivery).length

  async function out(s: Supply) {
    try {
      await supplyOut(s.id)
      await load()
      const d = delivery((await loadSupplies(hh)).find((x) => x.id === s.id)?.on_delivery ?? null)
      setToast({ text: d ? `${s.name} staat op de bezorging van ${fmtShort(d.delivers_on)}` : `${s.name} komt op de volgende bezorging`,
        undo: () => { supplyNotYet(hh, s).then(load) } })
    } catch (e) { setToast({ text: friendly(e) }) }
  }

  return (
    <>
      <header className="topbar">
        <h1>Huishouden &amp; drogisterij</h1>
        <a className="btn ghost small" href="#/shopping">Terug</a>
      </header>
      <p className="muted">Wat je in huis gebruikt naast de maaltijden: schoonmaak, drogisterij, drinken en snacks. Elk product komt vanzelf op je boodschappen als het bijna op is. Eerder op? Tik <b>Op!</b></p>

      {list && !list.length && (
        <div className="card empty">
          <h2>Begin met de basis</h2>
          <p className="muted">Een lijstje met wat de meeste huishoudens gebruiken. Vink uit wat je niet gebruikt; merken kies je daarna per product.</p>
          <button className="btn" onClick={() => setStarter(true)}>Lijstje bekijken</button>
          <button className="btn ghost small" onClick={() => setEdit('new')}>Of zelf iets toevoegen</button>
        </div>
      )}
      {!list && <div className="skel" style={{ height: 320 }} />}

      {groups.map((g) => (
        <section key={g.kind} className="card flush">
          <div className="list-head"><h3>{g.kind}</h3></div>
          {g.items.map((s) => {
            const p = s.ah_id ? prods.get(s.ah_id) : undefined
            const d = delivery(s.on_delivery)
            const bonus = p?.bonus && (!p.bonus_until || p.bonus_until >= today) && !s.on_delivery && s.next_due <= addDays(today, 21)
            return (
              <div key={s.id} className="supply-row">
                <div className="supply-top">
                <button className="supply-main" onClick={() => setEdit(s)}>
                  {p?.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" />}
                  <span className="info">
                    <b>{s.name}{s.count > 1 ? ` (${s.count}×)` : ''}{owner(s.owner) ? <span className="muted"> · {owner(s.owner)}</span> : null}</b>
                    <span className="small muted">{p ? p.name : 'Nog geen product gekozen'}</span>
                    <span className={`small ${d ? 'on' : ''}`}>{d
                      ? `Op de bezorging van ${fmtShort(d.delivers_on)}`
                      : s.next_due <= today ? 'Komt op de volgende bezorging' : `Volgende keer rond ${fmtShort(s.next_due)} · elke ${s.every_days / 7} ${s.every_days === 7 ? 'week' : 'weken'}`}</span>
                  </span>
                </button>
                {d ? <button className="btn ghost small" onClick={() => supplyNotYet(hh, s).then(load).catch((e) => setToast({ text: friendly(e) }))}>Nog niet</button>
                  : <button className="btn small out" onClick={() => out(s)}>Op!</button>}
                </div>
                {bonus && <button className="bonus-line" onClick={() => out(s)}>Nu in de Bonus: {p!.bonus}. <b>Alvast meenemen</b></button>}
              </div>
            )
          })}
        </section>
      ))}

      {list && list.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <button className="btn block" onClick={() => setEdit('new')}>Product toevoegen</button>
          {onList > 0 && <a className="btn ghost block" href="#/shopping">{onList} {onList === 1 ? 'product staat' : 'producten staan'} op je boodschappen</a>}
        </div>
      )}

      {starter && <StarterSheet people={people} onClose={() => setStarter(false)} onAdd={async (picks, n) => {
        setStarter(false)
        try { await addStarter(hh, picks, n); await load(); setToast({ text: `${picks.length} producten toegevoegd` }) }
        catch (e) { setToast({ text: friendly(e) }) }
      }} />}
      {edit && <EditSheet supply={edit === 'new' ? null : edit} product={edit !== 'new' && edit.ah_id ? prods.get(edit.ah_id) : undefined}
        members={data.members} people={people} onClose={() => setEdit(null)}
        onSave={async (s) => { setEdit(null); try { await saveSupply(hh, s); await load() } catch (e) { setToast({ text: friendly(e) }) } }}
        onRemove={async (s) => { setEdit(null); try { await removeSupply(s.id); await load(); setToast({ text: `${s.name} verwijderd` }) } catch (e) { setToast({ text: friendly(e) }) } }} />}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

function StarterSheet({ people: counted, onClose, onAdd }: { people: number; onClose: () => void; onAdd: (picks: typeof STARTER, people: number) => void }) {
  const [off, setOff] = useState<Set<string>>(new Set())
  const [people, setPeople] = useState(counted)
  const picks = STARTER.filter((s) => !off.has(s.name))
  return (
    <Sheet label="Begin met de basis" onClose={onClose}>
      <div className="body top stack" style={{ gap: 12 }}>
        <h2>Wat gebruiken jullie?</h2>
        <p className="muted">Vink uit wat je niet gebruikt. De app kiest eerst een gewoon AH-product en hoe lang iets meegaat; dat pas je daarna per product aan.</p>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span><b>Met hoeveel zijn jullie?</b><br /><span className="small muted">Met meer mensen is alles sneller op</span></span>
          <span className="stepper">
            <button aria-label="Minder mensen" disabled={people <= 1} onClick={() => setPeople(people - 1)}>−</button>
            <span className="n">{people}</span>
            <button aria-label="Meer mensen" disabled={people >= 10} onClick={() => setPeople(people + 1)}>+</button>
          </span>
        </div>
        {KINDS.map((k) => {
          const items = STARTER.filter((s) => s.kind === k)
          return items.length > 0 && (
            <div key={k} className="stack" style={{ gap: 4 }}>
              <b className="small">{k}</b>
              {items.map((s) => (
                <label key={s.name} className="check-row">
                  <input type="checkbox" checked={!off.has(s.name)} onChange={(e) => {
                    const n = new Set(off); if (e.target.checked) n.delete(s.name); else n.add(s.name); setOff(n)
                  }} />
                  <span>{s.name} <span className="small muted">· elke {suggestDays(s.days, people) / 7} weken</span></span>
                </label>
              ))}
            </div>
          )
        })}
        <button className="btn block" disabled={!picks.length} onClick={() => onAdd(picks, people)}>Zet {picks.length} producten op de lijst</button>
      </div>
    </Sheet>
  )
}

type EditProps = { supply: Supply | null; product?: SupplyProduct; members: HouseholdData['members']; people: number
  onClose: () => void; onSave: (s: Partial<Supply> & { name: string }) => void; onRemove: (s: Supply) => void }

function EditSheet({ supply, product, members, people, onClose, onSave, onRemove }: EditProps) {
  const [name, setName] = useState(supply?.name ?? '')
  const [kind, setKind] = useState<Kind>(supply?.kind ?? 'Overig')
  const [owner, setOwner] = useState<string | null>(supply?.owner ?? null)
  const [count, setCount] = useState(supply?.count ?? 1)
  const [weeks, setWeeks] = useState(Math.round((supply?.every_days ?? 28) / 7))
  const [pick, setPick] = useState<SupplyProduct | null>(product ?? null)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<SupplyProduct[] | null>(null)
  const [searching, setSearching] = useState(!supply)
  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return }
    const t = setTimeout(() => { searchProducts(q).then(setFound).catch(() => setFound([])) }, 300)
    return () => clearTimeout(t)
  }, [q])
  const today = todayISO()
  // Something for one person lasts longer than the same thing shared by everyone: the rhythm follows.
  function setWho(next: string | null) {
    if (!owner && next) setWeeks(Math.min(52, Math.round(weeks * people)))
    if (owner && !next) setWeeks(Math.max(1, Math.round(weeks / people)))
    setOwner(next)
  }

  return (
    <Sheet label={supply ? supply.name : 'Product toevoegen'} onClose={onClose}>
      <div className="body top stack" style={{ gap: 14 }}>
        <h2>{supply ? supply.name : 'Product toevoegen'}</h2>
        <label className="field"><span className="lbl">Naam</span>
          <input type="text" maxLength={80} value={name} placeholder="Bijv. Wasmiddel" onChange={(e) => setName(e.target.value)} /></label>

        <div className="field"><span className="lbl">Product bij AH</span>
          {pick && !searching ? (
            <div className="pick-row">
              {pick.image ? <img src={pick.image} alt="" /> : <span className="noimg" />}
              <span className="grow"><b className="small">{pick.name}</b><br /><span className="small muted">{pick.unit} · {euros(pick.price_cents)}</span></span>
              <button className="btn ghost small" onClick={() => setSearching(true)}>Ander</button>
            </div>
          ) : (
            <>
              <input type="text" enterKeyHint="search" placeholder="Zoek bij AH, bijv. ariel pods of cola zero" value={q} onChange={(e) => setQ(e.target.value)} />
              {found && (found.length ? (
                <div className="pick-list">
                  {found.map((p) => (
                    <button key={p.id} className="pick-row" onClick={() => { setPick(p); setSearching(false); if (!name) setName(p.name) }}>
                      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" />}
                      <span className="grow"><b className="small">{p.name}</b><br /><span className="small muted">{p.unit} · {euros(p.price_cents)}{p.bonus && (!p.bonus_until || p.bonus_until >= today) ? ` · Bonus: ${p.bonus}` : ''}</span></span>
                    </button>
                  ))}
                </div>
              ) : <p className="small muted">Niets gevonden. Probeer een ander woord.</p>)}
              {pick && <button className="btn ghost small" onClick={() => setSearching(false)}>Houd {pick.name}</button>}
            </>
          )}
        </div>

        <div className="field"><span className="lbl">Soort</span>
          <div className="chips">{KINDS.map((k) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{k}</button>)}</div></div>

        {members.length > 1 && (
          <div className="field"><span className="lbl">Voor wie</span>
            <div className="chips">
              <button className={`chip ${!owner ? 'on' : ''}`} onClick={() => setWho(null)}>Iedereen</button>
              {members.map((m) => <button key={m.user_id} className={`chip ${owner === m.user_id ? 'on' : ''}`} onClick={() => setWho(m.user_id)}>{m.display_name}</button>)}
            </div></div>
        )}

        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span><b>Hoe vaak</b><br /><span className="small muted">elke {weeks} {weeks === 1 ? 'week' : 'weken'}</span></span>
          <span className="stepper">
            <button aria-label="Vaker" disabled={weeks <= 1} onClick={() => setWeeks(weeks - 1)}>−</button>
            <span className="n">{weeks}</span>
            <button aria-label="Minder vaak" disabled={weeks >= 52} onClick={() => setWeeks(weeks + 1)}>+</button>
          </span>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span><b>Hoeveel per keer</b></span>
          <span className="stepper">
            <button aria-label="Minder" disabled={count <= 1} onClick={() => setCount(count - 1)}>−</button>
            <span className="n">{count}</span>
            <button aria-label="Meer" disabled={count >= 10} onClick={() => setCount(count + 1)}>+</button>
          </span>
        </div>

        <button className="btn block" disabled={!name.trim()}
          onClick={() => onSave({ id: supply?.id, name: name.trim(), kind, owner, count, every_days: weeks * 7, ah_id: pick?.id ?? null })}>
          {supply ? 'Bewaren' : 'Toevoegen'}</button>
        {supply && <button className="btn ghost block" onClick={() => onRemove(supply)}>Verwijderen</button>}
      </div>
    </Sheet>
  )
}
