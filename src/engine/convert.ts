import type { Settings } from './settings'

export const sampleX = 6
export const sampleY = 8
export const samples = sampleX * sampleY
export const maxCells = 120_000
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const dotBits = [1, 8, 2, 16, 4, 32, 64, 128]

export interface Metrics {
  advance: number
  height: number
  baseline: number
}

export interface Glyph {
  char: string
  density: number
  mask: Float32Array
  gradients: number[]
}

export interface Grid {
  columns: number
  rows: number
  metrics: Metrics
  glyphs: string[]
  cells: Uint16Array
  colors?: Uint32Array
}

export const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v))
const luminance = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
export const rgb = (color: string) => [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16))
export const hex = (color: number) => '#' + color.toString(16).padStart(6, '0')

export function dimensions(width: number, height: number, columns: number, metrics: Metrics) {
  const idealRows = columns * height / width * metrics.advance / metrics.height
  const scale = Math.min(1, Math.sqrt(maxCells / Math.max(1, columns * idealRows)), 800 / Math.max(1, idealRows))
  const fittedColumns = Math.max(1, Math.floor(columns * scale))
  const rows = Math.max(1, Math.min(800, Math.floor(maxCells / fittedColumns),
    Math.round(fittedColumns * height / width * metrics.advance / metrics.height)))
  return { columns: fittedColumns, rows }
}

export function gradients(mask: ArrayLike<number>): number[] {
  let horizontal = 0
  let vertical = 0
  let diagonal = 0
  let backDiagonal = 0
  for (let y = 0; y < sampleY - 1; y++) {
    for (let x = 0; x < sampleX - 1; x++) {
      const i = y * sampleX + x
      const dx = mask[i + 1] + mask[i + sampleX + 1] - mask[i] - mask[i + sampleX]
      const dy = mask[i + sampleX] + mask[i + sampleX + 1] - mask[i] - mask[i + 1]
      horizontal += Math.abs(dx)
      vertical += Math.abs(dy)
      diagonal += Math.abs(dx + dy) * 0.7071
      backDiagonal += Math.abs(dx - dy) * 0.7071
    }
  }
  return [horizontal, vertical, diagonal, backDiagonal].map(v => v / 35)
}

function diffuse(errors: Float32Array, width: number, height: number, x: number, y: number, error: number, direction: number) {
  const next = x + direction
  const previous = x - direction
  if (next >= 0 && next < width) errors[y * width + next] += error * 7 / 16
  if (y + 1 >= height) return
  const line = (y + 1) * width
  if (previous >= 0 && previous < width) errors[line + previous] += error * 3 / 16
  errors[line + x] += error * 5 / 16
  if (next >= 0 && next < width) errors[line + next] += error / 16
}

export function brailleMask(bits: number) {
  let result = 0
  for (let i = 0; i < 8; i++) if ((bits & (1 << i)) !== 0) result |= dotBits[i]
  return result
}

function ordered(x: number, y: number, intensity: number) {
  return (bayer[(y & 3) * 4 + (x & 3)] / 16 - 0.46875) * intensity
}

function braille(tones: Float32Array, alpha: Uint8ClampedArray, width: number, height: number,
  columns: number, settings: Settings, cells: Uint16Array) {
  const dotWidth = columns * 2
  const dotHeight = height / 2
  const errors = new Float32Array(dotWidth * dotHeight)
  for (let y = 0; y < dotHeight; y++) {
    const direction = y % 2 === 0 ? 1 : -1
    for (let offset = 0; offset < dotWidth; offset++) {
      const x = direction === 1 ? offset : dotWidth - 1 - offset
      let total = 0
      let peak = 0
      let visible = false
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < 3; i++) {
          const sample = (y * 2 + j) * width + x * 3 + i
          total += tones[sample]
          peak = Math.max(peak, tones[sample])
          visible ||= alpha[sample * 4 + 3] > 0
        }
      }
      if (settings.transparency === 'Preserve' && !visible) continue
      let value = total / 6
      value += (peak - value) * settings.edge / 400
      const intensity = settings.intensity / 100
      if (settings.dither === 'Ordered') value += ordered(x, y, intensity * 0.65)
      if (settings.dither === 'Floyd–Steinberg') value += errors[y * dotWidth + x]
      const on = value > settings.threshold / 100
      if (on) cells[(y >> 2) * columns + (x >> 1)] |= dotBits[(y & 3) * 2 + (x & 1)]
      if (settings.dither === 'Floyd–Steinberg') {
        diffuse(errors, dotWidth, dotHeight, x, y, (clamp(value) - Number(on)) * intensity, direction)
      }
    }
  }
}

function levels(tones: Float32Array, pixels: Uint8ClampedArray) {
  const histogram = new Uint32Array(256)
  let count = 0
  for (let i = 0; i < tones.length; i++) {
    if (pixels[i * 4 + 3] < 24) continue
    histogram[Math.round(tones[i] * 255)]++
    count++
  }
  let low = 0
  let high = 255
  const limit = count * 0.015
  for (let acc = 0; low < high && (acc += histogram[low]) < limit; low++) {}
  for (let acc = 0; high > low && (acc += histogram[high]) < limit; high--) {}
  return high - low < 12 ? [0, 1] : [low / 255, high / 255]
}

function candidates(glyphs: Glyph[], detail: boolean) {
  const ceiling = Math.max(0.0001, ...glyphs.map(glyph => glyph.density))
  const density = glyphs.map(glyph => glyph.density / ceiling)
  const table = Array.from({ length: 256 }, (_, level) => density.map((value, index) => ({
    distance: Math.abs(value - level / 255), index,
  })).sort((a, b) => a.distance - b.distance).slice(0, detail ? 24 : 1).map(item => item.index))
  return { density, table }
}

export function convert(pixels: Uint8ClampedArray, columns: number, rows: number, metrics: Metrics,
  glyphs: Glyph[], settings: Settings): Grid {
  const width = columns * sampleX
  const height = rows * sampleY
  const tones = new Float32Array(width * height)
  const processed = new Float32Array(tones.length)
  const [matteR, matteG, matteB] = rgb(settings.background)
  const matte = luminance(matteR, matteG, matteB)
  const preserve = settings.transparency === 'Preserve'
  const contrast = 2 ** (settings.contrast / 65)
  for (let i = 0; i < tones.length; i++) {
    const p = i * 4
    const value = luminance(pixels[p], pixels[p + 1], pixels[p + 2])
    tones[i] = settings.invert ? 1 - value : value
  }
  const [low, high] = settings.autoContrast ? levels(tones, pixels) : [0, 1]
  const threshold = (50 - settings.threshold) / 100
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const value = tones[index]
      const opacity = pixels[index * 4 + 3] / 255
      const neighbor = (position: number) => pixels[position * 4 + 3] < 16 ? value : tones[position]
      const average = (neighbor(index - Number(x > 0)) + neighbor(index + Number(x + 1 < width)) +
        neighbor(index - (y > 0 ? width : 0)) + neighbor(index + (y + 1 < height ? width : 0))) / 4
      const sharpened = value + (value - average) * settings.sharpness / 52
      const corrected = clamp(((sharpened - low) / (high - low) - 0.5) * contrast + 0.5 + settings.brightness / 100)
      const tonal = clamp(corrected ** (1 / settings.gamma) + (settings.mode === 'Braille' ? 0 : threshold))
      processed[index] = tonal * opacity + (preserve ? 0 : matte) * (1 - opacity)
    }
  }

  const cells = new Uint16Array(columns * rows)
  const colors = settings.color ? new Uint32Array(cells.length) : undefined
  const isBraille = settings.mode === 'Braille'
  const useShape = settings.shape || settings.mode === 'Hybrid'
  const detail = useShape || settings.edge > 0
  const lookup = isBraille ? undefined : candidates(glyphs, detail)
  const errors = new Float32Array(cells.length)
  const mask = new Float32Array(samples)
  const palette = isBraille ? Array.from({ length: 256 }, (_, bits) => bits === 0 ? ' ' : String.fromCharCode(0x2800 + bits))
    : glyphs.map(glyph => glyph.char)
  if (isBraille) braille(processed, pixels, width, height, columns, settings, cells)

  for (let y = 0; y < rows; y++) {
    const direction = y % 2 === 0 ? 1 : -1
    for (let offset = 0; offset < columns; offset++) {
      const x = direction === 1 ? offset : columns - 1 - offset
      const cell = y * columns + x
      let total = 0
      let peak = 0
      let alpha = 0
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < sampleY; j++) {
        for (let i = 0; i < sampleX; i++) {
          const index = (y * sampleY + j) * width + x * sampleX + i
          const value = processed[index]
          const opacity = pixels[index * 4 + 3] / 255
          const matteWeight = preserve ? 0 : 1 - opacity
          mask[j * sampleX + i] = value
          total += value
          peak = Math.max(peak, value)
          alpha += opacity + matteWeight
          if (colors) {
            r += (settings.invert ? 255 - pixels[index * 4] : pixels[index * 4]) * opacity + matteR * matteWeight
            g += (settings.invert ? 255 - pixels[index * 4 + 1] : pixels[index * 4 + 1]) * opacity + matteG * matteWeight
            b += (settings.invert ? 255 - pixels[index * 4 + 2] : pixels[index * 4 + 2]) * opacity + matteB * matteWeight
          }
        }
      }
      if (alpha === 0) continue
      const mean = total / samples
      if (colors) {
        const gray = luminance(r / alpha, g / alpha, b / alpha) * 255
        const saturation = settings.saturation / 100
        const gain = clamp((mean + 0.15) / (gray / 255 + 0.15), 0.45, 2.4)
        const channel = (value: number) => Math.round(clamp((gray + (value / alpha - gray) * saturation) * gain, 0, 255))
        colors[cell] = (channel(r) << 16) | (channel(g) << 8) | channel(b)
      }
      if (!lookup) continue
      const strength = settings.edge / 100
      let desired = mean + (peak - mean) * strength * 0.12
      const intensity = settings.intensity / 100
      if (settings.dither === 'Ordered') desired += ordered(x, y, intensity * 0.24)
      if (settings.dither === 'Floyd–Steinberg') desired += errors[cell]
      desired = clamp(desired)
      const options = lookup.table[Math.round(desired * 255)]
      let selected = options[0]
      if (detail && peak > 0.02 && peak - mean > 0.018) {
        const edges = gradients(mask)
        let best = Infinity
        for (const option of options) {
          const glyph = glyphs[option]
          let score = Math.abs(lookup.density[option] - desired)
          for (let i = 0; i < 4; i++) score += Math.abs(edges[i] - glyph.gradients[i]) * strength * 0.072
          if (useShape) {
            let error = 0
            for (let i = 0; i < samples; i++) {
              const delta = (mask[i] - mean) - (glyph.mask[i] - glyph.density)
              error += delta * delta
            }
            score += error / samples * (settings.shape ? 1.5 : 0.55)
          }
          if (score < best) {
            best = score
            selected = option
          }
        }
      }
      cells[cell] = selected
      if (settings.dither === 'Floyd–Steinberg') {
        diffuse(errors, columns, rows, x, y, (desired - lookup.density[selected]) * intensity, direction)
      }
    }
  }
  return { columns, rows, metrics, glyphs: palette, cells, colors }
}
