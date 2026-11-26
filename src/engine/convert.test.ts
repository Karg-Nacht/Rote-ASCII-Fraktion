import { describe, expect, it } from 'vitest'
import { brailleMask, convert, dimensions, gradients, maxCells, samples, sampleX, sampleY, type Glyph } from './convert'
import { defaults, palette, type Settings } from './settings'
import { ansi, html, json, markdown, plain, svg } from './export'

const metrics = { advance: 6, height: 12, baseline: 9 }
const neutral: Settings = { ...defaults, mode: 'Custom', autoContrast: false, edge: 0, sharpness: 0, contrast: 0 }
const ramp = [glyph(' ', () => 0), glyph('░', i => Number(i % 4 === 0)), glyph('█', () => 1)]

function glyph(char: string, sample: (i: number) => number): Glyph {
  const mask = Float32Array.from({ length: samples }, (_, i) => sample(i))
  return { char, density: mask.reduce((a, b) => a + b) / samples, mask, gradients: gradients(mask) }
}

function raster(columns: number, rows: number, pixel: (x: number, y: number) => number[]) {
  const width = columns * sampleX
  const height = rows * sampleY
  const result = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) result.set(pixel(x, y), (y * width + x) * 4)
  }
  return result
}

const gray = (value: number, alpha = 255) => [value, value, value, alpha]

describe('grid geometry and glyph selection', () => {
  it('uses cell advance, height, and source aspect ratio including portrait images', () => {
    expect(dimensions(640, 480, 100, metrics)).toEqual({ columns: 100, rows: 38 })
    expect(dimensions(480, 640, 120, metrics)).toEqual({ columns: 120, rows: 80 })
    expect(dimensions(480, 640, 120, { ...metrics, advance: 8 })).toEqual({ columns: 120, rows: 107 })
    expect(dimensions(480, 640, 120, { ...metrics, height: 18 })).toEqual({ columns: 120, rows: 53 })
  })

  it('bounds both rows and total cells', () => {
    const tall = dimensions(50, 2900, 480, metrics)
    expect(tall.rows).toBeLessThanOrEqual(800)
    expect(tall.columns * tall.rows).toBeLessThanOrEqual(maxCells)
    const square = dimensions(1, 1, 480, { ...metrics, advance: 20 })
    expect(square.columns * square.rows).toBeLessThanOrEqual(maxCells)
  })

  it('chooses by measured density regardless of palette order', () => {
    const grid = convert(raster(3, 1, x => gray([0, 64, 255][Math.floor(x / sampleX)])),
      3, 1, metrics, [ramp[2], ramp[0], ramp[1]], neutral)
    expect(plain(grid)).toBe(' ░█')
  })

  it('recognizes the direction of equal-density masks in shape matching', () => {
    const horizontal = glyph('─', i => Number(Math.floor(i / sampleX) < sampleY / 2))
    const vertical = glyph('│', i => Number(i % sampleX < sampleX / 2))
    const library = [ramp[0], horizontal, vertical, ramp[2]]
    const grid = convert(raster(2, 1, (x, y) => gray((x < sampleX ? y < sampleY / 2 : x < sampleX * 1.5) ? 255 : 0)),
      2, 1, metrics, library, { ...neutral, shape: true, edge: 60 })
    expect(plain(grid)).toBe('─│')
  })

  it('leaves transparent inverted pixels blank and converts partial coverage', () => {
    const image = raster(3, 1, x => gray(0, [0, 64, 255][Math.floor(x / sampleX)]))
    expect(plain(convert(image, 3, 1, metrics, ramp, { ...neutral, invert: true }))).toBe(' ░█')
    const matte = convert(raster(1, 1, () => gray(255, 0)), 1, 1, metrics, ramp,
      { ...neutral, transparency: 'Matte', background: '#ffffff' })
    expect(plain(matte)).toBe('█')
  })

  it('applies auto contrast and threshold before glyph selection', () => {
    const image = raster(2, 1, x => gray(x < sampleX ? 100 : 145))
    expect(plain(convert(image, 2, 1, metrics, ramp, neutral))).toBe('░░')
    expect(plain(convert(image, 2, 1, metrics, ramp, { ...neutral, autoContrast: true }))).toBe(' █')
    expect(plain(convert(image, 2, 1, metrics, ramp, { ...neutral, threshold: 100 }))).toBe('  ')
  })

  it.each(['Ordered', 'Floyd–Steinberg'] as const)('distributes binary glyphs with %s', dither => {
    const image = raster(16, 8, () => gray(125))
    const binary = [ramp[0], ramp[2]]
    const baseline = convert(image, 16, 8, metrics, binary, neutral)
    const dithered = convert(image, 16, 8, metrics, binary, { ...neutral, dither, intensity: 100 })
    expect([...baseline.cells].filter(Boolean)).toHaveLength(0)
    expect([...dithered.cells].filter(Boolean).length).toBeGreaterThan(33)
    expect([...dithered.cells].filter(Boolean).length).toBeLessThan(95)
  })

  it('uses the Unicode Braille dot ordering and respects alpha', () => {
    expect([1, 2, 4, 8, 16, 32, 64, 128].map(brailleMask)).toEqual([1, 8, 2, 16, 4, 32, 64, 128])
    const image = raster(1, 1, (x, y) => gray(255, x >= 3 && y < 2 || x < 3 && y >= 6 ? 255 : 0))
    const grid = convert(image, 1, 1, metrics, [], { ...neutral, mode: 'Braille' })
    expect(grid.cells[0]).toBe(72)
    expect(plain(grid)).toBe(String.fromCharCode(0x2848))
  })

  it('keeps graphemes together and rejects terminal controls in custom palettes', () => {
    expect(palette({ ...neutral, palette: 'A\nA\u001b👩‍💻e\u0301' })).toEqual([' ', 'A', '👩‍💻', 'é'])
  })
})

describe('text formats', () => {
  const grid = { columns: 2, rows: 2, metrics, glyphs: [' ', '<', '&', '`'],
    cells: Uint16Array.of(1, 2, 3, 3), colors: Uint32Array.of(0x12abef, 0x12abef, 0xffffff, 0xffffff) }

  it('serializes TXT and uses a safe Markdown fence', () => {
    expect(plain(grid)).toBe('<&\n``')
    expect(markdown(grid)).toBe('```text\n<&\n``\n```\n')
  })

  it('writes JSON rows with spaces and whole glyphs in their original cells', () => {
    const custom = { ...grid, glyphs: [' ', '"', '👩‍💻', 'e\u0301'], cells: Uint16Array.of(0, 2, 1, 3) }
    const exported = JSON.parse(json(custom, { width: 640, height: 360 }))
    expect(Object.keys(exported)).toEqual(['metadata', 'rows'])
    expect(exported.metadata).toEqual({ width: 640, height: 360, columns: 2, rows: 2 })
    expect(exported.rows).toEqual([[' ', '👩‍💻'], ['"', 'e\u0301']])
  })

  it('emits True Color runs and resets state at line boundaries', () => {
    expect(ansi(grid, neutral)).toBe('\u001b[38;2;18;171;239m<&\u001b[0m\n\u001b[38;2;255;255;255m``\u001b[0m')
    expect(ansi(grid, { ...neutral, transparency: 'Matte' })).toContain('\u001b[48;2;16;17;18m')
  })

  it('escapes glyphs, embeds the font and exports the measured geometry', () => {
    const result = svg(grid, neutral)
    expect(result).toContain('viewBox="0 0 12 24"')
    expect(result).toContain('&lt;</tspan>')
    expect(result).toContain('&amp;</tspan>')
    expect(result).toContain('@font-face')
    expect(result).not.toContain('<rect')
    expect(html(grid, { ...neutral, transparency: 'Matte' })).toContain('<rect width="100%"')
  })
})
