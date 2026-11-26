import fontData from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?inline'
import { gradients, sampleX, sampleY, samples, type Glyph, type Metrics } from './convert'
import { palette, type Settings } from './settings'

export { fontData }
export const fontFamily = (font: Settings['font']) => font === 'monospace' ? font : '"' + font + '", monospace'
export const fontSpec = (settings: Settings) => settings.fontSize + 'px ' + fontFamily(settings.font)

let bundled: Promise<void> | undefined
function loadFont(settings: Settings, fonts: FontFaceSet) {
  if (settings.font !== 'IBM Plex Mono') return
  bundled ??= new FontFace('IBM Plex Mono', `url("${fontData}")`).load().then(face => { fonts.add(face) })
  return bundled
}

const atlas = new Map<string, { metrics: Metrics; glyphs: Glyph[] }>()
export async function measure(settings: Settings, fonts: FontFaceSet) {
  await loadFont(settings, fonts)
  const chars = palette(settings)
  const key = JSON.stringify([settings.font, settings.fontSize, settings.lineHeight, settings.tracking, chars])
  const cached = atlas.get(key)
  if (cached) return cached
  const canvas = new OffscreenCanvas(1, 1)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.font = fontSpec(settings)
  const text = ctx.measureText('M')
  const ascent = text.fontBoundingBoxAscent || settings.fontSize * 0.8
  const descent = text.fontBoundingBoxDescent || settings.fontSize * 0.2
  const height = (ascent + descent) * settings.lineHeight
  const metrics = { advance: Math.max(2, text.width + settings.tracking), height, baseline: (height + ascent - descent) / 2 }
  const raster = new OffscreenCanvas(Math.ceil(metrics.advance * 4), Math.ceil(height * 4))
  const ink = raster.getContext('2d')!
  const sampler = new OffscreenCanvas(sampleX, sampleY)
  const sample = sampler.getContext('2d', { willReadFrequently: true })!
  sample.imageSmoothingQuality = 'high'
  ink.scale(4, 4)
  ink.font = fontSpec(settings)
  const glyphs = settings.mode === 'Braille' ? [] : chars.map(char => {
    ink.clearRect(0, 0, raster.width, raster.height)
    ink.fillText(char, 0, metrics.baseline, metrics.advance)
    sample.clearRect(0, 0, sampleX, sampleY)
    sample.drawImage(raster, 0, 0, metrics.advance * 4, height * 4, 0, 0, sampleX, sampleY)
    const data = sample.getImageData(0, 0, sampleX, sampleY).data
    const mask = Float32Array.from({ length: samples }, (_, index) => data[index * 4 + 3] / 255)
    const density = mask.reduce((total, value) => total + value, 0) / samples
    return { char, density, mask, gradients: gradients(mask) }
  })
  if (atlas.size >= 12) atlas.delete(atlas.keys().next().value!)
  const result = { metrics, glyphs }
  atlas.set(key, result)
  return result
}
