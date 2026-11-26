import { hex, rgb, type Grid } from './convert'
import { fontData, fontFamily, fontSpec } from './font'
import type { Settings } from './settings'

export const formats = ['PNG', 'TXT', 'ANSI', 'SVG', 'HTML', 'Markdown', 'GIF', 'JSON'] as const
export type Format = typeof formats[number]
export const extensions: Record<Format, string> = { PNG: 'png', TXT: 'txt', ANSI: 'ans', SVG: 'svg', HTML: 'html', Markdown: 'md', GIF: 'gif', JSON: 'json' }
export const mime: Record<Format, string> = {
  PNG: 'image/png', TXT: 'text/plain', ANSI: 'text/plain', SVG: 'image/svg+xml',
  HTML: 'text/html', Markdown: 'text/markdown', GIF: 'image/gif', JSON: 'application/json',
}

export function plain(grid: Grid) {
  const lines = []
  for (let y = 0; y < grid.rows; y++) {
    let line = ''
    for (let x = 0; x < grid.columns; x++) line += grid.glyphs[grid.cells[y * grid.columns + x]]
    lines.push(line)
  }
  return lines.join('\n')
}

type ImageSize = { width: number; height: number }

export function imageMetadata(grid: Grid, region: ImageSize) {
  return { width: Math.round(region.width), height: Math.round(region.height), columns: grid.columns, rows: grid.rows }
}

export function jsonRows(grid: Grid) {
  const rows = Array.from({ length: grid.rows }, (_, row) => {
    const start = row * grid.columns
    const glyphs = Array.from({ length: grid.columns }, (_, column) => grid.glyphs[grid.cells[start + column]])
    return JSON.stringify(glyphs)
  })
  return '[\n' + rows.join(',\n') + '\n]'
}

export function json(grid: Grid, region: ImageSize) {
  return `{\n"metadata": ${JSON.stringify(imageMetadata(grid, region))},\n"rows": ${jsonRows(grid)}\n}\n`
}

export function ansi(grid: Grid, settings: Settings) {
  const off = '\u001b[0m'
  const background = settings.transparency === 'Matte' ? `\u001b[48;2;${rgb(settings.background).join(';')}m` : ''
  const fallback = parseInt(settings.foreground.slice(1), 16)
  const lines = []
  for (let y = 0; y < grid.rows; y++) {
    let line = background
    let last = -1
    for (let x = 0; x < grid.columns; x++) {
      const index = y * grid.columns + x
      const color = grid.colors?.[index] ?? fallback
      const glyph = grid.glyphs[grid.cells[index]]
      if (glyph !== ' ' && color !== last) {
        line += `\u001b[38;2;${rgb(hex(color)).join(';')}m`
        last = color
      }
      line += glyph
    }
    lines.push(line + off)
  }
  return lines.join('\n')
}

export function markdown(grid: Grid) {
  const content = plain(grid)
  let longest = 2
  for (const [run] of content.matchAll(/`+/g)) longest = Math.max(longest, run.length)
  const fence = '`'.repeat(longest + 1)
  return fence + 'text\n' + content + '\n' + fence + '\n'
}

const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const round = (value: number) => Number(value.toFixed(3))

export function svg(grid: Grid, settings: Settings) {
  const { advance, height, baseline } = grid.metrics
  const w = Math.ceil(advance * grid.columns)
  const h = Math.ceil(height * grid.rows)
  const backdrop = settings.transparency === 'Matte' ? `<rect width="100%" height="100%" fill="${settings.background}"/>` : ''
  const style = settings.font === 'IBM Plex Mono' ? `<style>@font-face{font-family:'IBM Plex Mono';src:url('${fontData}') format('woff2')}</style>` : ''
  const pieces = [`<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Text art" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${style}${backdrop}<g font-family="${escape(fontFamily(settings.font))}" font-size="${settings.fontSize}" fill="${settings.foreground}" xml:space="preserve">`]
  for (let y = 0; y < grid.rows; y++) {
    pieces.push(`<text y="${round(y * height + baseline)}">`)
    for (let x = 0; x < grid.columns; x++) {
      const i = y * grid.columns + x
      const glyph = grid.glyphs[grid.cells[i]]
      const fill = grid.colors && glyph !== ' ' ? ` fill="${hex(grid.colors[i])}"` : ''
      const length = glyph.length > 1 || glyph.codePointAt(0)! >= 0x2e80 ? ` textLength="${round(advance)}" lengthAdjust="spacingAndGlyphs"` : ''
      pieces.push(`<tspan x="${round(x * advance)}"${fill}${length}>${escape(glyph)}</tspan>`)
    }
    pieces.push('</text>')
  }
  pieces.push('</g></svg>')
  return pieces.join('')
}

export function html(grid: Grid, settings: Settings) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Text art</title><style>body{margin:0;padding:1rem;background:${settings.background}}svg{display:block;max-width:100%;height:auto;margin:auto}</style><body>${svg(grid, settings)}</body></html>`
}

export function render(grid: Grid, settings: Settings, maxSide = 8192, maxPixels = 20_000_000) {
  const { advance, height, baseline } = grid.metrics
  const w = advance * grid.columns
  const h = height * grid.rows
  const scale = Math.min(1, maxSide / Math.max(w, h), Math.sqrt(maxPixels / (w * h)))
  const canvas = new OffscreenCanvas(Math.ceil(w * scale), Math.ceil(h * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: maxSide === 960 })!
  if (settings.transparency === 'Matte') {
    ctx.fillStyle = settings.background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.scale(scale, scale)
  ctx.font = fontSpec(settings)
  ctx.fillStyle = settings.foreground
  let last = -1
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.columns; x++) {
      const i = y * grid.columns + x
      const glyph = grid.glyphs[grid.cells[i]]
      if (glyph === ' ') continue
      if (grid.colors && grid.colors[i] !== last) {
        last = grid.colors[i]
        ctx.fillStyle = hex(last)
      }
      ctx.fillText(glyph, x * advance, y * height + baseline, advance)
    }
  }
  return canvas
}

export async function exportStill(format: Exclude<Format, 'GIF' | 'JSON'>, grid: Grid, settings: Settings) {
  if (format === 'PNG') return (await render(grid, settings).convertToBlob({ type: 'image/png' })).arrayBuffer()
  const text = { TXT: plain, ANSI: ansi, Markdown: markdown, SVG: svg, HTML: html }[format](grid, settings)
  return new TextEncoder().encode(text).buffer
}
