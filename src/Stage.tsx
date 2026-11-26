import { ArrowDownToLine, ArrowLeftRight, Expand, Focus, Image, Minus, Plus, ScanLine } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Preview } from './engine/worker'

export function Bitmap({ bitmap, label }: { bitmap?: ImageBitmap; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const node = canvas.current
    if (!node || !bitmap?.width) return
    node.width = bitmap.width
    node.height = bitmap.height
    const ctx = node.getContext('2d')
    ctx?.drawImage(bitmap, 0, 0)
  }, [bitmap])
  if (!bitmap) return null
  return <canvas ref={canvas} role="img" aria-label={label} />
}

const bound = (value: number) => Math.max(0.15, Math.min(6, value))
type View = 'art' | 'split' | 'source'

export function Stage({ preview, fileId, background, busy, error, open, exportFile }: {
  preview?: Preview; fileId?: string; background: string; busy: boolean; error: string
  open: () => void; exportFile: () => void
}) {
  const stage = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>('art')
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [split, setSplit] = useState(48)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [full, setFull] = useState(false)
  const drag = useRef<{ x: number; y: number; pan: { x: number; y: number } }>(undefined)
  function fit() { setZoom(1); setPan({ x: 0, y: 0 }) }
  useEffect(() => { fit() }, [fileId])
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => setSize({ width: contentRect.width, height: contentRect.height }))
    if (viewport.current) observer.observe(viewport.current)
    const fullscreen = () => setFull(document.fullscreenElement === stage.current)
    document.addEventListener('fullscreenchange', fullscreen)
    return () => { observer.disconnect(); document.removeEventListener('fullscreenchange', fullscreen) }
  }, [])
  useEffect(() => {
    const node = viewport.current
    if (!node) return
    const wheel = (event: WheelEvent) => {
      if (!preview) return
      event.preventDefault()
      setZoom(value => bound(value * Math.exp(-event.deltaY * 0.0015)))
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [preview])
  const aspect = preview ? preview.art.width / preview.art.height : 1
  const width = Math.max(1, Math.min(size.width - 72, (size.height - 70) * aspect))

  return <div className={'stage ' + (full ? 'is-full' : '')} ref={stage}>
    <div className="stage-head">
      <h2><ScanLine size={17} /> Canvas</h2>
      <div className="segmented" aria-label="Canvas view">
        <button aria-pressed={view === 'art'} onClick={() => setView('art')}>Art</button>
        <button aria-pressed={view === 'split'} onClick={() => setView('split')}><ArrowLeftRight size={13} /> Compare</button>
        <button aria-pressed={view === 'source'} onClick={() => setView('source')}>Original</button>
      </div>
      <button className="icon" title={full ? 'Exit fullscreen' : 'Fullscreen preview'} aria-label={full ? 'Exit fullscreen' : 'Fullscreen preview'}
        onClick={() => { void (full ? document.exitFullscreen() : stage.current?.requestFullscreen()) }}><Expand size={17} /></button>
    </div>
    <div ref={viewport} className="viewport" data-empty={!preview}
      onPointerDown={event => {
        if (!preview || event.button !== 0 || (event.target as HTMLElement).closest('input,button')) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, y: event.clientY, pan }
      }}
      onPointerMove={event => {
        if (!drag.current) return
        setPan({ x: drag.current.pan.x + event.clientX - drag.current.x, y: drag.current.pan.y + event.clientY - drag.current.y })
      }}
      onLostPointerCapture={() => { drag.current = undefined }}
      onDoubleClick={event => { if (!(event.target as HTMLElement).closest('input,button')) fit() }}>
      {preview ? <div className="artboard" style={{ width, height: width / aspect, background, transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})` }}>
        {view !== 'source' && <div className="art-layer"><Bitmap bitmap={preview.art} label="Generated text art" /></div>}
        {view !== 'art' && <div className="art-layer" style={view === 'split' ? { clipPath: `inset(0 ${100 - split}% 0 0)` } : undefined}>
          <Bitmap bitmap={preview.original} label="Original image on canvas" />
        </div>}
        {view === 'split' && <>
          <div className="split-line" style={{ left: split + '%' }}><ArrowLeftRight size={14} /></div>
          <input className="split-input" aria-label="Comparison position" type="range" min="0" max="100" value={split} onChange={e => setSplit(+e.target.value)} />
        </>}
      </div> : <div className="empty">
        <div className="empty-icon"><Image size={23} /></div>
        <h3>{busy ? 'Preparing the canvas' : 'Bring an image to the canvas'}</h3>
        <p>{error || (busy ? 'Reading and converting the source image.' : 'Drop an image, paste it, or browse your files.')}</p>
        {!busy && <button className="secondary" onClick={open}>Open image</button>}
      </div>}
    </div>
    <div className="stage-foot">
      <span className="canvas-meta">{preview ? `${preview.grid.columns} × ${preview.grid.rows} characters` : 'Canvas ready'}</span>
      <div className="zoom">
        <button className="icon" title="Zoom out" aria-label="Zoom out" disabled={!preview} onClick={() => setZoom(z => bound(z / 1.25))}><Minus size={15} /></button>
        <button className="zoom-value" title="Reset zoom and pan" onClick={fit}>{Math.round(zoom * 100)}%</button>
        <button className="icon" title="Zoom in" aria-label="Zoom in" disabled={!preview} onClick={() => setZoom(z => bound(z * 1.25))}><Plus size={15} /></button>
        <span className="divider" />
        <button className="icon" title="Fit to canvas" aria-label="Fit to canvas" onClick={fit}><Focus size={16} /></button>
      </div>
      <button className="icon canvas-download" title="Quick export PNG" aria-label="Quick export PNG" disabled={!preview} onClick={exportFile}><ArrowDownToLine size={16} /></button>
    </div>
  </div>
}
