import { useEffect, useRef, useState } from 'react'
import { Copy, FileDiff, GitBranch, MessageCircle, RefreshCw } from 'lucide-react'
import type { Changes } from '../src/shared.ts'
import { useRoom } from './state.ts'
import { basename, IconButton } from './ui.tsx'

export function ChangeView({ initial }: { initial?: string }) {
  const { room, act, hosts, compose, toast } = useRoom()
  const spaces = room.seats.filter((s, i, a) => a.findIndex((t) => s.host === t.host) === i)
  const [host, setHost] = useState(initial || spaces[0]?.host)
  const [snapshot, set] = useState<Changes>()
  const [busy, working] = useState(false)
  const request = useRef(0)
  const cwd = room.seats.find((s) => s.host === host && s.cwd)?.cwd
  const fallback = room.seats.find((s) => !s.benched && s.host === host)
  const online = hosts.some((h) => h.name === host)
  const canInspect = online && !!cwd
  const reviewer = room.seats.find((s) => !s.benched && s.duties.includes('review') && s.host === host)

  async function refresh() {
    const seq = ++request.current
    if (!canInspect) return
    working(true)
    const result = await act({ type: 'inspect', host })
    if (seq !== request.current) return
    set(result?.changes)
    working(false)
  }

  useEffect(() => {
    set(undefined)
    working(false)
    void refresh()
    return () => {
      request.current++
    }
  }, [host, canInspect])

  return (
    <div className="stack changes">
      <div className="actions">
        <select aria-label="Host workspace" value={host} onChange={(e) => setHost(e.target.value)}>
          {spaces.map((s) => (
            <option value={s.host} key={s.host}>
              {s.host} · {basename(s.workspace.path)}
            </option>
          ))}
        </select>
        <button className="secondary" disabled={!canInspect || busy} onClick={refresh}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {cwd && (
        <div className="copy-path">
          <code className="path">{cwd}</code>
          <IconButton
            label="Copy workspace path"
            onClick={() => navigator.clipboard.writeText(cwd).then(() => toast('Copied workspace path'))}
          >
            <Copy />
          </IconButton>
        </div>
      )}
      {!online ? (
        <p>Host offline. Reconnect it to inspect this workspace.</p>
      ) : !cwd ? (
        <p>The workspace opens on the first turn. No files have been requested.</p>
      ) : busy ? (
        <p role="status">Checking Git…</p>
      ) : !snapshot ? (
        <p>Workspace unavailable. Check the host and refresh.</p>
      ) : !snapshot.branch ? (
        <p>This folder has no Git baseline. Use the path above to inspect it locally.</p>
      ) : (
        <>
          <div className="status-head">
            <GitBranch size={16} />
            <strong>{snapshot.branch}</strong> <code>{snapshot.head}</code>
          </div>
          {!snapshot.status.length ? (
            <p>The working tree is clean.</p>
          ) : (
            <>
              <div className="file-list">
                {snapshot.status.map((file, i) => (
                  <div key={i}>
                    <span>{file.slice(0, 2)}</span>
                    {file.slice(3)}
                  </div>
                ))}
              </div>
              {snapshot.diff && (
                <pre className="diff">
                  {snapshot.diff.split('\n').map((line, i) => (
                    <span
                      key={i}
                      className={
                        line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ')
                          ? 'info'
                          : line.startsWith('+')
                            ? 'added'
                            : line.startsWith('-')
                              ? 'deleted'
                              : line.startsWith('@@')
                                ? 'hunk'
                                : ''
                      }
                    >
                      {line + '\n'}
                    </span>
                  ))}
                </pre>
              )}
              {snapshot.truncated && (
                <p className="problem">
                  This preview is truncated. Review the full diff in your checkout.
                </p>
              )}
              <p className="hint">
                Tracked edits relative to HEAD. Untracked files appear by name only. This preview stays
                out of the room history.
              </p>
              {!room.archived && fallback && (
                <footer className="actions">
                  <button
                    className="primary"
                    onClick={() =>
                      compose({
                        to: [reviewer ? '@' + reviewer.handle : '@' + fallback.handle],
                        quote: `Review the changes in your working tree against ${snapshot.head}. Inspect new files too. Report any concrete regressions before editing.`,
                      })
                    }
                  >
                    <MessageCircle />
                    Draft review request
                  </button>
                </footer>
              )}
            </>
          )}
        </>
      )}
      {!snapshot?.status.length && (
        <p className="hint">
          <FileDiff />
          Changes are read from the selected host when you open or refresh this view.
        </p>
      )}
    </div>
  )
}
