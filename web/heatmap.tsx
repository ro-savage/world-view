import { useEffect, useRef, useState } from 'react'
import { Modal, State, Tabs, type Ctx, type Row, n, pct, pageName, useData } from './ui'

// The existing isolated player renders the reviewed snapshot. Never load the live site.
function Snapshot({ ctx: c, id }: { ctx: Ctx; id: string }) {
  const { data, error } = useData<Row>(() => c.api('replay/' + id + '?clip=true'), [id])
  const port = useRef<MessagePort | null>(null)
  useEffect(() => () => port.current?.close(), [])
  if (error) return <small>Preview unavailable</small>
  if (!data) return null
  return (
    <iframe
      title="Recorded layout"
      src="/player.html"
      ref={(el) => {
        el?.setAttribute('credentialless', '')
      }}
      onLoad={(e) => {
        port.current?.close()
        const channel = new MessageChannel()
        port.current = channel.port1
        channel.port1.onmessage = ({ data: d }) => {
          if (d.connected) channel.port1.postMessage({ manifest: data.manifest, frames: [data.frames[0]] })
        }
        e.currentTarget.contentWindow?.postMessage({}, location.origin, [channel.port2])
      }}
    />
  )
}
export function Heatmap({
  ctx: c,
  page,
  pages,
  selectPage,
  initialDevice,
  close,
}: {
  ctx: Ctx
  page: string
  pages: string[]
  selectPage: (page: string) => void
  initialDevice: string
  close: () => void
}) {
  const [device, choose] = useState(initialDevice)
  const [mode, set] = useState('Page top')
  const { data, busy, error } = useData<Row>(
    () => c.api('heatmap', { ...c.range, filters: { ...c.filters, device }, page, device }),
    [page, device],
  )
  const preview = mode === 'Page top'
  const field = preview ? 'top' : mode === 'All clicks' ? 'count' : 'repeats'
  const cells: Row[] = (data?.cells || []).filter((v: Row) => v[field])
  const peak = Math.max(1, ...cells.map((v) => v[field]))
  const sample = data?.sample
  const ratio = sample ? sample.width / sample.height : device === 'Mobile' ? 0.5 : 1.5
  return (
    <Modal title="Heatmaps" close={close} wide>
      <div className="tools heat-select">
        <select aria-label="Heatmap page" value={page} onChange={(e) => selectPage(e.target.value)}>
          {pages.map((path) => {
            const title = pageName(c, path)
            const count = (c.report.heatPages || [])
              .filter((p: Row) => p.page === path)
              .reduce((n: number, p: Row) => n + p.recordings, 0)
            return (
              <option key={path} value={path}>
                {title}
                {title === path ? '' : ' · ' + path}
                {count ? ' — ' + count + ' recorded' : ''}
              </option>
            )
          })}
        </select>
        <select aria-label="Heatmap device" value={device} onChange={(e) => choose(e.target.value)}>
          {['Desktop', 'Mobile', 'Tablet'].map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </div>
      <div className="tools">
        <Tabs
          value={mode}
          set={set}
          options={['Page top', 'All clicks', 'Repeated clicks', 'Scroll depth']}
        />
      </div>
      {data ? (
        <>
          {mode === 'Scroll depth' ? (
            <>
              <p>
                Share of {n(data.scroll.views)} recognised page views with a scroll to each depth in the
                selected period.
              </p>
              {data.scroll.depth.map((count: number, i: number) => (
                <div className="depth-row" key={i}>
                  <span>{25 * (i + 1)}%</span>
                  <meter min="0" max={data.scroll.views || 1} value={count} />
                  <b>
                    {n(count)} · {pct(count, data.scroll.views)}
                  </b>
                </div>
              ))}
              <p>Only observed scrolls count. Short pages may fit on screen without scrolling.</p>
            </>
          ) : (
            <>
              <p>
                Recorded views · {n(data.recordings)}　 Clicks · {n(data.clicks)}　 Repeated click clusters ·{' '}
                {n(data.repeats)}
              </p>
              {data.recordings > 0 ? (
                <>
                  <div
                    className="heat"
                    style={{
                      aspectRatio: ratio,
                      width: 'min(100%, ' + (sample?.width || 900) + 'px, ' + ratio * 49 + 'vh)',
                    }}
                  >
                    {preview && sample && <Snapshot key={sample.id} ctx={c} id={sample.id} />}
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label={mode + ' density'}>
                      <defs>
                        <radialGradient id="spot">
                          <stop stopColor="#ce173d" stopOpacity=".98" />
                          <stop offset=".48" stopColor="#ff812d" stopOpacity=".8" />
                          <stop offset="1" stopColor="#ffd552" stopOpacity="0" />
                        </radialGradient>
                      </defs>
                      {cells.map((v) => (
                        <ellipse
                          key={v.x + '-' + v.y}
                          cx={(v.x + 0.5) * 5}
                          cy={(v.y + 0.5) * 6.25}
                          rx={3 + (3 * v[field]) / peak}
                          ry={3 + (3 * v[field]) / peak}
                          fill="url(#spot)"
                          opacity={0.42 + 0.58 * Math.sqrt(v[field] / peak)}
                        >
                          <title>
                            {n(v[field])} {field === 'repeats' ? 'clusters' : 'clicks'}
                          </title>
                        </ellipse>
                      ))}
                    </svg>
                    {!cells.length && (
                      <strong>
                        No {preview ? 'clicks before scrolling' : mode.toLowerCase()} in this sample
                      </strong>
                    )}
                  </div>
                  <p className="heat-key">
                    <i />
                    Higher density · {n(peak)} {field === 'repeats' ? 'clusters' : 'clicks'} in the busiest
                    area
                  </p>
                </>
              ) : (
                <p>
                  No retained recordings for this device and page. Try another device or check scroll depth.
                </p>
              )}
              <p>
                {preview
                  ? 'Clicks before scrolling or resizing, positioned approximately on one recorded layout.'
                  : mode === 'All clicks'
                    ? 'Positions within the visible screen across all scroll positions.'
                    : 'Three or more clicks within 32 pixels in one second. Screen positions include all scroll positions.'}{' '}
                Up to 100 recent recordings from the last seven days.
              </p>
            </>
          )}
          <button
            onClick={() => {
              close()
              c.go('Replays', { page, device })
            }}
          >
            Watch replays
          </button>
        </>
      ) : (
        <State error={error} busy={busy} />
      )}
    </Modal>
  )
}
