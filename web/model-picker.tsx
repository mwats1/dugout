import { useEffect, useRef, useState } from 'react'
import { Check, Search } from 'lucide-react'
import type { ModelChoice, Provider } from '../src/shared.ts'
import { useDesk } from './state.ts'

export function ModelPicker({
  host,
  provider,
  value,
  pick,
  close,
}: {
  host: string
  provider: Exclude<Provider, 'demo'>
  value: string
  pick: (id: string) => void
  close: () => void
}) {
  const { act } = useDesk()
  const [choices, set] = useState<ModelChoice[]>()
  const [query, type] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    void act({ type: 'models', host, provider }).then((result) => {
      if (active) set(result?.models ?? [])
    })
    return () => {
      active = false
    }
  }, [host, provider])
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [choices])
  const models = [{ id: '', label: 'CLI default' }, ...(choices || [])].filter((c) =>
    (c.label + ' ' + c.id).toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <div
      className="model-picker"
      ref={panel}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}
    >
      <span className="search-input">
        <Search size={15} />
        <input
          autoFocus
          aria-label="Filter models"
          placeholder={host === 'local' ? 'Search models on this computer' : 'Search models on ' + host}
          value={query}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (models.length) pick(models[0].id)
            }
          }}
        />
      </span>
      <div className="model-list">
        {models.map((c) => (
          <button
            type="button"
            key={c.id}
            onClick={() => pick(c.id)}
            className="option"
            aria-pressed={c.id === value}
          >
            <span>
              {c.label}
              {c.label !== c.id && c.id && <small>{c.id}</small>}
            </span>
            {c.id === value && <Check className="tick" size={15} />}
          </button>
        ))}
        {choices === undefined ? (
          <p className="hint" role="status">
            Checking {host === 'local' ? 'the local CLI' : 'the CLI on ' + host}…
          </p>
        ) : !choices.length ? (
          <p className="hint">No model list available. Type a model ID or use the CLI default.</p>
        ) : (
          !models.length && (
            <p className="hint">No matches. You can also type an ID in the Model field.</p>
          )
        )}
      </div>
    </div>
  )
}
