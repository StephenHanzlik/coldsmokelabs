import { useCallback, useEffect, useMemo, useState } from 'react'
import { navigate } from '../api/route'
import { allEvents, isWarm, loadStore, saveStore, warmScores, type ObserverStore } from '../api/observer'
import ObserverDataset from './ObserverDataset'
import ObserverWorkbench from './ObserverWorkbench'

// Observer (#/observer): where observers log the avalanches they saw and
// test the model against them. Two tabs share one store, kept in this
// browser: the Workbench, one event at a time (its outlines, its snowpack,
// and the runs tried on it), and the Dataset, every event and how each of
// the sweep grid's parameter sets does across a size class. A mockup: the
// engines are stand-ins (api/observer.ts), and nothing reaches the server.

export type StoreUpdate = (fn: (s: ObserverStore) => ObserverStore) => void

export default function ObserverPage({ tab, eventId }: { tab: 'workbench' | 'dataset'; eventId?: string }) {
  const [store, setStore] = useState<ObserverStore>(loadStore)
  const update = useCallback<StoreUpdate>((fn) => {
    setStore((s) => {
      const next = fn(s)
      saveStore(next)
      return next
    })
  }, [])
  const events = useMemo(() => allEvents(store), [store])

  // Score every event's sweep in the background, once, so the Dataset opens
  // with its figures and the Workbench's runs table fills at once.
  const [warm, setWarm] = useState(() => isWarm(events))
  const [progress, setProgress] = useState<[number, number]>([0, events.length])
  useEffect(() => {
    if (warm) return
    return warmScores(events, (done, total) => {
      setProgress([done, total])
      if (done >= total) setWarm(true)
    })
    // Events logged later are scored as they're swept.
  }, [])

  const tabs = [
    { id: 'workbench' as const, label: 'Workbench' },
    { id: 'dataset' as const, label: 'Dataset' },
  ]

  return (
    <div className="page ob">
      <header className="ob-head">
        <div className="title-tabs" role="tablist" aria-label="Observer">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => navigate(t.id === 'dataset' ? { view: 'observer', tab: 'dataset' } : { view: 'observer', tab: 'workbench', eventId: eventId })}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="ob-mock">
          Mockup. The engines are stand-ins that answer in the real ones’ shape, and everything is kept in this browser.
        </p>
      </header>
      {tab === 'workbench' ? (
        <ObserverWorkbench store={store} update={update} events={events} eventId={eventId} />
      ) : (
        <ObserverDataset store={store} events={events} warm={warm} progress={progress} />
      )}
    </div>
  )
}
