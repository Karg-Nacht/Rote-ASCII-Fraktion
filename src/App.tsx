import {
  ArrowDownToLine, Check, ChevronDown, Clipboard, Copy, Crop, FileImage, FolderOpen, History,
  Layers2, Moon, PanelRightOpen, Pause, Play, Plus, Redo2, RotateCw, SlidersHorizontal, Sun, Undo2, X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BatchDialog, CropDialog, Dialog, PresetDialog, acceptImages } from './Dialogs'
import { Inspector } from './Inspector'
import { Bitmap, Stage } from './Stage'
import { Engine } from './engine/client'
import { ansi, extensions, formats, mime, plain, type Format } from './engine/export'
import { defaults, identity, presets, type Settings } from './engine/settings'
import type { Job } from './engine/worker'
import { usePreview } from './usePreview'
import {
  clearProjects, readLocal, recentProjects, remember, useDocument, writeLocal,
  type ImageSource, type Recent, type UserPreset,
} from './workspace'

type Modal = 'crop' | 'preset' | 'batch' | 'history' | 'report' | undefined
type Operation = { engine: Engine; cancelled: boolean }
const sampleName = 'Alpine Study.jpg'
const sizeLabel = (size: number) => size >= 1024 * 1024 ? (size / (1024 * 1024)).toFixed(1) + ' MB' : Math.max(1, Math.round(size / 1024)) + ' KB'
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

function filename(file: File, format: Format) {
  return (file.name.replace(/\.[^.]+$/, '') || 'Text art') + '.' + extensions[format]
}

async function save(filename: string, data: ArrayBuffer, format: Format) {
  if (window.desktop) return window.desktop.save(filename, new Uint8Array(data))
  const url = URL.createObjectURL(new Blob([data], { type: mime[format] }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
  return filename
}

export function App() {
  const editor = useDocument()
  const { settings, transform } = editor.document
  const [source, setSource] = useState<ImageSource>()
  const [recent, setRecent] = useState<Recent[]>([])
  const [theme, setTheme] = useState(() => readLocal<'dark' | 'light'>('theme', 'dark'))
  const [userPresets, setUserPresets] = useState(() => readLocal<UserPreset[]>('presets', []))
  const [activePreset, setActivePreset] = useState('High Definition')
  const [parameters, setParameters] = useState(true)
  const [modal, setModal] = useState<Modal>()
  const [queued, setQueued] = useState<File[]>([])
  const [report, setReport] = useState<string[]>([])
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [exportMenu, setExportMenu] = useState(false)
  const [activity, setActivity] = useState('')
  const [notice, setNotice] = useState('')
  const [dropping, setDropping] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const dragDepth = useRef(0)
  const operation = useRef<Operation>(undefined)
  const sourceChosen = useRef(false)
  const [historyEnabled, setHistoryEnabled] = useState(true)
  const job = useMemo<Job | undefined>(() => source ? {
    file: source.file, source: source.id, settings, transform, frame,
  } : undefined, [source, settings, transform, frame])
  const { preview, busy, error } = usePreview(job)
  const validSource = !!preview && !error
  const presetOptions = useMemo(() => [...presets, ...userPresets], [userPresets])
  const pickedPreset = presetOptions.find(preset => preset.name === activePreset)
  const presetChanged = !pickedPreset || JSON.stringify(pickedPreset.settings) !== JSON.stringify(settings)

  useEffect(() => {
    let cancelled = false
    recentProjects().then(setRecent).catch(reason => setNotice(errorText(reason)))
    fetch(import.meta.env.BASE_URL + 'sample.jpg').then(response => {
      if (!response.ok) throw new Error('Could not load the sample image.')
      return response.blob()
    }).then(blob => {
      if (!cancelled && !sourceChosen.current) setSource({ id: 'sample', file: new File([blob], sampleName, { type: 'image/jpeg' }) })
    }).catch(reason => { if (!cancelled && !sourceChosen.current) setNotice(errorText(reason)) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => { document.documentElement.dataset.theme = theme; writeLocal('theme', theme) }, [theme])
  useEffect(() => { writeLocal('settings', settings) }, [settings])
  useEffect(() => { writeLocal('presets', userPresets) }, [userPresets])
  useEffect(() => {
    if (!source || !validSource || source.id === 'sample' || !historyEnabled) return
    const timer = setTimeout(() => {
      remember({ ...source, document: { settings, transform }, updated: Date.now() }).then(setRecent).catch(reason => setNotice(errorText(reason)))
    }, 200)
    return () => clearTimeout(timer)
  }, [source, settings, transform, validSource, historyEnabled])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5500)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!playing || !preview || busy || preview.count < 2) return
    const timer = setTimeout(() => setFrame(value => (value + 1) % preview.count), preview.delay)
    return () => clearTimeout(timer)
  }, [playing, preview, busy])
  useEffect(() => {
    if (!exportMenu) return
    const dismiss = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) setExportMenu(false) }
    window.addEventListener('pointerdown', dismiss)
    return () => window.removeEventListener('pointerdown', dismiss)
  }, [exportMenu])

  function loadFiles(files: File[]) {
    if (!files.length) return
    sourceChosen.current = true
    setHistoryEnabled(true)
    setSource({ id: crypto.randomUUID(), file: files[0] })
    setFrame(0)
    setPlaying(false)
    editor.replace({ settings, transform: identity })
    if (files.length > 1) { setQueued(files); setModal('batch') }
  }

  function reopen(project: Recent) {
    sourceChosen.current = true
    setHistoryEnabled(true)
    setSource({ id: project.id, file: project.file })
    setFrame(0)
    setPlaying(false)
    editor.replace(project.document)
    setModal(undefined)
  }

  async function pasteImage() {
    try {
      if (window.desktop) {
        const png = await window.desktop.readImage()
        if (!png) throw new Error('The clipboard does not contain an image.')
        loadFiles([new File([png], 'Clipboard.png', { type: 'image/png' })])
        return
      }
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(type => type.startsWith('image/'))
        if (!type) continue
        loadFiles([new File([await item.getType(type)], 'Clipboard.' + type.slice(6), { type })])
        return
      }
      throw new Error('The clipboard does not contain an image.')
    } catch (reason) { setNotice(errorText(reason)) }
  }

  async function copy() {
    if (!preview || busy || !validSource) return
    try {
      const text = settings.mode === 'ANSI' ? ansi(preview.grid, settings) : plain(preview.grid)
      if (window.desktop) await window.desktop.copyText(text)
      else await navigator.clipboard.writeText(text)
      setNotice(settings.mode === 'ANSI' ? 'ANSI art copied to clipboard' : 'Text art copied to clipboard')
    } catch (reason) { setNotice(errorText(reason)) }
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') { setExportMenu(false); return }
      if (!(event.ctrlKey || event.metaKey) || modal) return
      const key = event.key.toLowerCase()
      if (key === 'o') { event.preventDefault(); input.current?.click(); return }
      if ((event.target as HTMLElement | null)?.closest('input:not([type=range]), textarea, select, [contenteditable=true]')) return
      if (key === 'z' || key === 'y') {
        event.preventDefault()
        if (event.shiftKey || key === 'y') editor.redo()
        else editor.undo()
      } else if (key === 'c' && !window.getSelection()?.toString()) { event.preventDefault(); void copy() }
      else if (key === 's') { event.preventDefault(); if (validSource) setExportMenu(value => !value) }
    }
    function paste(event: ClipboardEvent) {
      if (modal || (event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable=true]')) return
      const files = Array.from(event.clipboardData?.files ?? [])
      if (files.length) { event.preventDefault(); loadFiles(files) }
    }
    window.addEventListener('keydown', keydown)
    window.addEventListener('paste', paste)
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('paste', paste) }
  })

  async function exportFile(format: Format) {
    setExportMenu(false)
    if (!job || !validSource || operation.current) return
    const run = { engine: new Engine(), cancelled: false }
    operation.current = run
    setActivity(`Preparing ${format}`)
    try {
      const { data } = await run.engine.run({ ...job, type: 'export', format }, (current, total) => setActivity(`Encoding ${format} · ${current}/${total} frames`))
      if (run.cancelled) return
      const name = await save(filename(source!.file, format), data, format)
      if (name) setNotice(`Exported ${name}`)
    } catch (reason) { if (!run.cancelled) setNotice(errorText(reason)) }
    finally {
      run.engine.close()
      if (operation.current === run) { operation.current = undefined; setActivity('') }
    }
  }

  async function batch(format: Format) {
    if (operation.current || !queued.length) return
    const run = { engine: new Engine(), cancelled: false }
    operation.current = run
    const files = queued
    let finished = 0
    const failures: string[] = []
    try {
      if (window.desktop && !(await window.desktop.chooseBatchDirectory())) return
      if (run.cancelled) return
      setModal(undefined)
      for (const [index, file] of files.entries()) {
        if (run.cancelled) break
        setActivity(`Batch · ${index + 1}/${files.length} · ${file.name}`)
        try {
          const { data } = await run.engine.run({
            file, source: crypto.randomUUID(), settings, transform: identity, frame: 0, type: 'export', format,
          }, (current, total) => setActivity(`Batch · ${index + 1}/${files.length} · frame ${current}/${total}`))
          if (run.cancelled) break
          const name = filename(file, format)
          if (window.desktop) await window.desktop.saveBatch(name, new Uint8Array(data))
          else await save(name, data, format)
          finished++
        } catch (reason) { if (!run.cancelled) failures.push(`${file.name} — ${errorText(reason)}`) }
      }
      if (operation.current !== run) return
      if (failures.length) {
        setReport([`${finished} of ${files.length} images exported.`, ...failures])
        setModal('report')
      } else if (!run.cancelled) setNotice(`Exported ${finished} ${finished === 1 ? 'image' : 'images'}`)
    } catch (reason) {
      if (!run.cancelled) { setReport([errorText(reason)]); setModal('report') }
    }
    finally {
      run.engine.close()
      if (operation.current === run) { operation.current = undefined; setActivity('') }
    }
  }

  function cancelOperation() {
    if (!operation.current) return
    operation.current.cancelled = true
    operation.current.engine.close()
    setActivity('')
    setNotice('Export cancelled')
  }

  function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    editor.change(prev => ({
      ...prev, settings: { ...prev.settings, ...(key === 'mode' && value === 'ANSI' ? { color: true } : {}), [key]: value },
    }), key)
  }

  function rotate() {
    editor.change(prev => {
      const [l, t, r, b] = prev.transform.crop
      return { ...prev, transform: { rotation: (prev.transform.rotation + 90) % 360, crop: [100 - b, l, 100 - t, r] } }
    })
  }

  function applyPreset(name: string) {
    const preset = presetOptions.find(option => option.name === name)
    if (!preset) return
    setActivePreset(name)
    editor.change(prev => ({ ...prev, settings: preset.settings }))
  }

  function savePreset(name: string) {
    setUserPresets(prev => [...prev.filter(preset => preset.name !== name), { name, settings }])
    setActivePreset(name)
    setModal(undefined)
    setNotice(`Saved ${name}`)
  }

  const openFiles = () => input.current?.click()
  return <div className="app" onDragEnter={event => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current++
    setDropping(true)
  }} onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
  onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDropping(false) }}
  onDrop={event => {
    event.preventDefault()
    dragDepth.current = 0
    setDropping(false)
    loadFiles(Array.from(event.dataTransfer.files))
  }}>
    <input ref={input} className="sr-only" tabIndex={-1} type="file" accept={acceptImages} multiple
      aria-label="Open image file" onChange={event => { loadFiles(Array.from(event.target.files ?? [])); event.target.value = '' }} />
    <header className="top">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</span>
        <span>Rote ASCII <b>Fraktion</b></span>
      </div>
      <div className="top-tools">
        <button className="secondary open" onClick={openFiles} title="Open image (Ctrl+O)"><FolderOpen size={16} /> Open image</button>
        <button className="icon" title="Paste image" aria-label="Paste image" onClick={() => { void pasteImage() }}><Clipboard size={17} /></button>
        <button className="icon" title="Batch conversion" aria-label="Batch conversion" onClick={() => setModal('batch')}><Layers2 size={17} /></button>
      </div>
      <div className="top-tools top-right">
        <button className="icon undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!editor.canUndo} onClick={editor.undo}><Undo2 size={17} /></button>
        <button className="icon undo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!editor.canRedo} onClick={editor.redo}><Redo2 size={17} /></button>
        <span className="divider" />
        <button className="icon" title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} aria-label="Toggle theme"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
        <button className="secondary copy" title="Copy art (Ctrl+C)" disabled={!validSource || busy} onClick={() => { void copy() }}><Copy size={15} /> Copy</button>
        <div className="export" ref={menu}>
          <button className="primary" aria-expanded={exportMenu} disabled={!validSource || !!activity} onClick={() => setExportMenu(!exportMenu)}>
            <ArrowDownToLine size={16} /> Export <ChevronDown size={13} />
          </button>
          {exportMenu && <div className="export-menu" aria-label="Export formats">
            {formats.map(format => <button key={format} onClick={() => { void exportFile(format) }}>
              <span>{format}</span><small>.{extensions[format]}</small>
            </button>)}
          </div>}
        </div>
      </div>
    </header>
    <main>
      <div className="workspace-head">
        <div><h1>Image to text</h1></div>
        <div className="workspace-tools">
          <button className="subtle" onClick={() => setModal('history')}><History size={15} /> Recent projects</button>
          {!parameters && <button className="secondary" onClick={() => setParameters(true)}><PanelRightOpen size={15} /> Parameters</button>}
        </div>
      </div>
      <div className={`workspace ${parameters ? '' : 'without-inspector'}`}>
        <aside className="source-rail rail">
          <div className="rail-head"><h2><FileImage size={16} /> Source</h2>
            <button className="icon" title="Replace source" aria-label="Replace source" onClick={openFiles}><Plus size={16} /></button>
          </div>
          <div className="source-scroll">
            <button className="source-image" onClick={openFiles} title="Open another source image">
              {preview ? <Bitmap bitmap={preview.original} label="Source thumbnail" /> : <FileImage size={22} />}
            </button>
            <div className="file-info">
              <strong title={source?.file.name}>{source?.file.name ?? 'No image selected'}</strong>
              <span>{preview ? `${preview.width} × ${preview.height} px · ${sizeLabel(source!.file.size)}` : 'PNG, JPEG, WebP, BMP, GIF'}</span>
            </div>
            <div className="source-actions">
              <button className="secondary" disabled={!validSource} onClick={() => setModal('crop')}><Crop size={15} /> Crop</button>
              <button className="secondary" disabled={!validSource} onClick={rotate}><RotateCw size={15} /> Rotate</button>
            </div>
            {preview && preview.count > 1 && <div className="timeline">
              <button className="icon" title={playing ? 'Pause GIF' : 'Play GIF'} aria-label={playing ? 'Pause GIF' : 'Play GIF'} onClick={() => setPlaying(!playing)}>
                {playing ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <input type="range" min="0" max={preview.count - 1} value={frame} aria-label="GIF frame" onChange={event => { setPlaying(false); setFrame(+event.target.value) }} />
              <output>{frame + 1}/{preview.count}</output>
            </div>}
            <div className="preset-area">
              <div className="preset-head"><h2><SlidersHorizontal size={15} /> Presets</h2>
                <button className="icon" aria-label="Save custom preset" title="Save custom preset" onClick={() => setModal('preset')}><Plus size={16} /></button>
              </div>
              <div className="preset-list" aria-label="Conversion presets">
                {presetOptions.map((preset, i) => <button key={preset.name} aria-pressed={activePreset === preset.name && !presetChanged}
                  onClick={() => applyPreset(preset.name)}>
                  <span className="preset-glyph" aria-hidden="true">{['>_', '░▓', '▓▒', '::', '·°', '■', '[ ]', '⣿', '–·', 'RGB'][i] ?? '··'}</span>
                  <span>{preset.name}</span>{activePreset === preset.name && !presetChanged && <Check size={13} />}
                </button>)}
              </div>
            </div>
          </div>
        </aside>
        <Stage preview={preview} fileId={source?.id} background={settings.background} busy={busy} error={error} open={openFiles}
          exportFile={() => { void exportFile('PNG') }} />
        {parameters && <Inspector settings={settings} set={setSetting} close={() => setParameters(false)}
          reset={() => editor.change(prev => ({ ...prev, settings: defaults }))} />}
      </div>
    </main>
    <footer className="status"><span><i data-busy={!!activity || busy} />{activity || (busy ? 'Converting image' : error ? 'Source could not be opened' : 'Local processing')}</span>
      {activity ? <button className="subtle" onClick={cancelOperation}>Cancel export <X size={13} /></button> : <span>{settings.mode} <b>·</b> {settings.color ? 'Color' : 'Monochrome'}</span>}
    </footer>
    {notice && <div className="notice" role="status">{notice}
      <button className="icon" aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14} /></button>
    </div>}
    {dropping && <div className="drop-overlay"><FileImage size={28} /><strong>Drop images to open</strong></div>}
    {modal === 'crop' && preview && source && <CropDialog transform={transform} file={source.file} width={preview.width} height={preview.height} close={() => setModal(undefined)}
      apply={next => { editor.change(prev => ({ ...prev, transform: next })); setModal(undefined) }} />}
    {modal === 'preset' && <PresetDialog close={() => setModal(undefined)} save={savePreset} reserved={presets.map(preset => preset.name)} />}
    {modal === 'batch' && <BatchDialog files={queued} setFiles={setQueued} busy={!!activity} close={() => setModal(undefined)}
      start={format => { void batch(format) }} />}
    {modal === 'history' && <Dialog title="Recent projects" close={() => setModal(undefined)}>
      <div className="recent-list">{recent.length ? recent.map(project => <button className="secondary" key={project.id} onClick={() => reopen(project)}>
        <FileImage size={16} /><span>{project.file.name}</span><small>{new Date(project.updated).toLocaleDateString()}</small>
      </button>) : <p>Projects appear here after you open an image.</p>}</div>
      {!!recent.length && <div className="dialog-actions"><button className="subtle" onClick={() => {
        setHistoryEnabled(false)
        clearProjects().then(() => setRecent([])).catch(reason => setNotice(errorText(reason)))
      }}>Clear history</button></div>}
    </Dialog>}
    {modal === 'report' && <Dialog title="Batch results" close={() => setModal(undefined)}>
      <div className="batch-list">{report.map((line, i) => <p key={i}>{line}</p>)}</div>
    </Dialog>}
  </div>
}
