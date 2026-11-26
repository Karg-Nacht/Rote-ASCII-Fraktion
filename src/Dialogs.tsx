import { FolderOpen, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formats, type Format } from './engine/export'
import type { Transform } from './engine/settings'
import { Select, Slider } from './Inspector'

export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === dialog.current) close() }}>
    <div className="dialog-body">
      <div className="dialog-head"><h2>{title}</h2><button className="icon" aria-label="Close dialog" onClick={close}><X size={18} /></button></div>
      {children}
    </div>
  </dialog>
}

export function CropDialog({ transform, file, width, height, close, apply }: {
  transform: Transform; file: File; width: number; height: number; close: () => void; apply: (transform: Transform) => void
}) {
  const [draft, setDraft] = useState(transform.crop)
  const [url, setUrl] = useState('')
  useEffect(() => {
    const image = URL.createObjectURL(file)
    setUrl(image)
    return () => URL.revokeObjectURL(image)
  }, [file])
  const [left, top, right, bottom] = draft
  const values = [left, top, 100 - right, 100 - bottom]
  const limits = [right - 4, bottom - 4, 96 - left, 96 - top]
  const [l, t, r, b] = transform.crop
  const ratio = (width / (r - l)) / (height / (b - t))
  const quarterTurn = transform.rotation % 180 !== 0
  return <Dialog title="Crop source" close={close}>
    <p>Adjust the edges to select the portion to convert.</p>
    <div className="crop-diagram" style={{ aspectRatio: ratio, width: `min(100%, ${155 * ratio}px)` }}>
      {url && <img src={url} alt="" draggable="false" style={{
        width: quarterTurn ? `${100 / ratio}%` : '100%',
        height: quarterTurn ? `${100 * ratio}%` : '100%',
        transform: `translate(-50%, -50%) rotate(${transform.rotation}deg)`,
      }} />}
      <div style={{ inset: `${top}% ${100 - right}% ${100 - bottom}% ${left}%` }} />
    </div>
    {['Left', 'Top', 'Right', 'Bottom'].map((label, i) => <Slider key={label} label={label} value={values[i]}
      min={0} max={limits[i]} suffix="%" onChange={value => setDraft(prev => prev.map((p, index) =>
        index === i ? i > 1 ? 100 - value : value : p) as Transform['crop'])} />)}
    <div className="dialog-actions">
      <button className="secondary" onClick={() => setDraft([0, 0, 100, 100])}>Reset crop</button>
      <button className="primary" onClick={() => apply({ ...transform, crop: draft })}>Apply crop</button>
    </div>
  </Dialog>
}

export function PresetDialog({ close, save, reserved }: { close: () => void; save: (name: string) => void; reserved: string[] }) {
  const [name, setName] = useState('')
  const occupied = reserved.includes(name.trim())
  return <Dialog title="Save preset" close={close}>
    <form onSubmit={event => { event.preventDefault(); if (name.trim() && !occupied) save(name.trim()) }}>
      <label className="select-field"><span>Preset name</span>
        <input autoFocus required value={name} maxLength={48} onChange={event => setName(event.target.value)} placeholder="My preset" />
      </label>
      {occupied && <p className="field-error">That name belongs to a built-in preset.</p>}
      <div className="dialog-actions"><button className="primary" disabled={!name.trim() || occupied}>Save preset</button></div>
    </form>
  </Dialog>
}

export function BatchDialog({ files, setFiles, busy, close, start }: {
  files: File[]; setFiles: (files: File[]) => void; busy: boolean; close: () => void; start: (format: Format) => void
}) {
  const [format, setFormat] = useState<Format>('PNG')
  return <Dialog title="Batch conversion" close={close}>
    <p>Apply the current conversion settings to every image. Each source keeps its own proportions.</p>
    <label className="secondary upload-files"><FolderOpen size={16} /> Add images
      <input type="file" multiple accept={acceptImages} onChange={event => {
        const additions = Array.from(event.target.files ?? [])
        const keyed = new Map([...files, ...additions].map(file => [`${file.name}/${file.size}/${file.lastModified}`, file]))
        setFiles([...keyed.values()])
        event.target.value = ''
      }} />
    </label>
    <div className="batch-list">
      {files.length ? files.map((file, index) => <div key={`${file.name}-${index}`}><span>{file.name}</span>
        <button className="icon" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((_, i) => i !== index))}><X size={14} /></button>
      </div>) : <p>No images selected</p>}
    </div>
    <Select label="Export format" value={format} onChange={event => setFormat(event.target.value as Format)}>
      {formats.map(item => <option key={item}>{item}</option>)}
    </Select>
    <div className="dialog-actions"><button className="primary" disabled={busy || !files.length} onClick={() => start(format)}>Choose folder & export</button></div>
  </Dialog>
}

export const acceptImages = '.png,.jpg,.jpeg,.webp,.bmp,.gif,image/png,image/jpeg,image/webp,image/bmp,image/gif'
