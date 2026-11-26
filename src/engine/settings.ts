export const modes = ['Classic ASCII', 'Extended ASCII', 'Unicode', 'Braille', 'ANSI', 'Custom', 'Hybrid'] as const
export const fonts = ['IBM Plex Mono', 'Consolas', 'Courier New', 'monospace'] as const

export interface Settings {
  mode: typeof modes[number]
  columns: number
  brightness: number
  contrast: number
  gamma: number
  saturation: number
  sharpness: number
  dither: 'None' | 'Floyd–Steinberg' | 'Ordered'
  intensity: number
  edge: number
  threshold: number
  shape: boolean
  invert: boolean
  autoContrast: boolean
  color: boolean
  transparency: 'Preserve' | 'Matte'
  font: typeof fonts[number]
  fontSize: number
  lineHeight: number
  tracking: number
  foreground: string
  background: string
  palette: string
}

export const defaults: Settings = {
  mode: 'Hybrid', columns: 150, brightness: 0, contrast: 14, gamma: 1,
  saturation: 100, sharpness: 24, dither: 'None', intensity: 40,
  edge: 55, threshold: 50, shape: false, invert: false, autoContrast: true,
  color: false, transparency: 'Preserve', font: 'IBM Plex Mono',
  fontSize: 12, lineHeight: 1.08, tracking: 0, foreground: '#e7e4dd',
  background: '#101112', palette: ' .:-=+*#%@',
}

export const presets = Object.entries({
  'Classic Terminal': { mode: 'Classic ASCII', columns: 100, foreground: '#9fdfa7', contrast: 6, edge: 25 },
  'High Definition': {},
  'Black Metal': { mode: 'Extended ASCII', contrast: 55, sharpness: 52, foreground: '#f5f5f5', background: '#080808' },
  'Raw & Grainy': { mode: 'Classic ASCII', dither: 'Floyd–Steinberg', intensity: 85, sharpness: 42 },
  Ghost: { gamma: 0.75, contrast: -20, foreground: '#b9bad2', background: '#1b1c29' },
  Silhouette: { mode: 'Custom', palette: ' █', contrast: 80, edge: 0 },
  'Retro Computer': { mode: 'Unicode', foreground: '#f1bb70', background: '#21190f', dither: 'Ordered', intensity: 64 },
  'Braille HD': { mode: 'Braille', columns: 180, threshold: 47, dither: 'Ordered', intensity: 25 },
  Minimal: { mode: 'Custom', columns: 64, palette: ' .+█', edge: 16, sharpness: 0 },
  'Full Color': { mode: 'ANSI', color: true, saturation: 119, contrast: 7 },
} satisfies Record<string, Partial<Settings>>).map(([name, settings]) => ({ name, settings: { ...defaults, ...settings } }))

export interface Transform {
  rotation: number
  crop: [number, number, number, number]
}

export const identity: Transform = { rotation: 0, crop: [0, 0, 100, 100] }

export function graphemes(value: string): string[] {
  return [...new Intl.Segmenter().segment(value)].map(({ segment }) => segment)
}

export function palette(settings: Settings): string[] {
  const classic = ' .,:;iIl!^~+=_-?][}{)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$'
  const extended = classic + '·∙°º±÷×¤¢£µ¶§ßÆæÐøœØþçéíŦŊ'
  const unicode = ' ░▒▓█▀▄▌▐■▪▫□◼◻◢◣◤◥▲▼◀▶◆◇●○◉◐◑◒◓╱╲╳╴╵╶╷─│┌┐└┘┼'
  const entries = {
    'Classic ASCII': classic, 'Extended ASCII': extended, Unicode: unicode,
    ANSI: extended + unicode, Custom: settings.palette, Hybrid: classic + unicode,
    Braille: '',
  }
  return [...new Set([' ', ...graphemes(entries[settings.mode]).filter(glyph =>
    !/[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]/u.test(glyph.replace(/\u200d/g, '')) && glyph !== '\u200d',
  )])].slice(0, 256)
}
