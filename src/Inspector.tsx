import { ChevronDown, SlidersHorizontal, RotateCcw, PanelRightClose, Sparkles } from 'lucide-react'
import type { ChangeEvent, ReactNode } from 'react'
import { defaults, fonts, modes, type Settings } from './engine/settings'

export function Slider({ label, value, min, max, step = 1, suffix = '', onChange }: {
  label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (value: number) => void
}) {
  return <label className="slider">
    <span>{label}<output>{value}{suffix}</output></span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label}
      style={{ '--value': `${(value - min) / Math.max(step, max - min) * 100}%` } as React.CSSProperties}
      onChange={event => onChange(Number(event.target.value))} />
  </label>
}

export function Select({ label, value, children, onChange }: { label: string; value: string; children: ReactNode; onChange: (event: ChangeEvent<HTMLSelectElement>) => void }) {
  return <label className="select-field">
    <span>{label}</span>
    <div><select aria-label={label} value={value} onChange={onChange}>{children}</select><ChevronDown size={14} /></div>
  </label>
}

function Toggle({ name, description, value, onChange }: {
  name: string; description?: string; value: boolean; onChange: (value: boolean) => void
}) {
  return <label className="toggle-row">
    <span>{name}{description && <small>{description}</small>}</span>
    <input type="checkbox" role="switch" checked={value} onChange={e => onChange(e.target.checked)} />
    <i aria-hidden="true" />
  </label>
}

function Section({ name, children, initial }: { name: string; children: ReactNode; initial?: boolean }) {
  return <details open={initial} className="inspector-section">
    <summary>{name}<ChevronDown size={15} /></summary>
    <div className="section-controls">{children}</div>
  </details>
}

export function Inspector({ settings, set, close, reset }: {
  settings: Settings
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  close: () => void
  reset: () => void
}) {
  type Numeric = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings]
  const slider = (key: Numeric, label: string, min: number, max: number, step?: number, suffix?: string) =>
    <Slider label={label} value={settings[key]} min={min} max={max} step={step} suffix={suffix} onChange={value => set(key, value)} />
  return <aside className="inspector rail">
    <div className="rail-head">
      <h2><SlidersHorizontal size={16} /> Parameters</h2>
      <div className="actions">
        <button className="icon" title="Reset parameters" aria-label="Reset parameters" disabled={JSON.stringify(settings) === JSON.stringify(defaults)} onClick={reset}><RotateCcw size={15} /></button>
        <button className="icon" title="Hide parameters" aria-label="Hide parameters" onClick={close}><PanelRightClose size={16} /></button>
      </div>
    </div>
    <div className="inspector-scroll">
      <Section name="Conversion" initial>
        <Select label="Mode" value={settings.mode} onChange={event => set('mode', event.target.value as Settings['mode'])}>
          {modes.map(mode => <option key={mode}>{mode}</option>)}
        </Select>
        {settings.mode === 'Custom' && <label className="select-field"><span>Character palette</span>
          <input spellCheck={false} maxLength={512} value={settings.palette}
            onChange={e => set('palette', e.target.value)} />
        </label>}
        {slider('columns', 'Columns', 16, 480, 1, ' ch')}
        <Toggle name="Shape Matching" description="Experimental glyph matching" value={settings.shape}
          onChange={value => set('shape', value)} />
      </Section>
      <Section name="Tone" initial>
        {slider('brightness', 'Brightness', -100, 100)}
        {slider('contrast', 'Contrast', -80, 100)}
        {slider('gamma', 'Gamma', 0.2, 3, 0.05)}
        {slider('threshold', 'Brightness threshold', 0, 100, 1, '%')}
        <Toggle name="Auto contrast" value={settings.autoContrast} onChange={value => set('autoContrast', value)} />
        <Toggle name="Invert" value={settings.invert} onChange={value => set('invert', value)} />
      </Section>
      <Section name="Detail">
        {slider('sharpness', 'Sharpness', 0, 100, 1, '%')}
        {slider('edge', 'Edge sensitivity', 0, 100, 1, '%')}
        <Select label="Dithering" value={settings.dither} onChange={event => set('dither', event.target.value as Settings['dither'])}>
          {['None', 'Floyd–Steinberg', 'Ordered'].map(algorithm => <option key={algorithm}>{algorithm}</option>)}
        </Select>
        {slider('intensity', 'Dither intensity', 0, 100, 1, '%')}
      </Section>
      <Section name="Typography">
        <Select label="Font" value={settings.font} onChange={event => set('font', event.target.value as Settings['font'])}>
          {fonts.map(font => <option key={font}>{font}</option>)}
        </Select>
        {slider('fontSize', 'Font size', 6, 32, 1, ' px')}
        {slider('lineHeight', 'Line spacing', 0.75, 1.75, 0.01, '×')}
        {slider('tracking', 'Character spacing', -2, 6, 0.1, ' px')}
      </Section>
      <Section name="Color & transparency">
        <Toggle name="Source colors" value={settings.color} onChange={value => set('color', value)} />
        {slider('saturation', 'Saturation', 0, 200, 1, '%')}
        <Select label="Transparency" value={settings.transparency} onChange={event => set('transparency', event.target.value as Settings['transparency'])}>
          <option value="Preserve">Transparent backdrop</option><option value="Matte">Solid background</option>
        </Select>
        <div className="swatches">
          <label><input aria-label="Character color" type="color" value={settings.foreground} onChange={e => set('foreground', e.target.value)} /> Ink</label>
          <label><input aria-label="Background color" type="color" value={settings.background} onChange={e => set('background', e.target.value)} /> Backdrop</label>
        </div>
      </Section>
    </div>
    <div className="rail-foot"><Sparkles size={13} /> <span>Changes apply live</span></div>
  </aside>
}
