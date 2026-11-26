import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { convert, dimensions, sampleX, sampleY, type Grid } from './convert'
import { exportStill, imageMetadata, json, jsonRows, render, type Format } from './export'
import { measure } from './font'
import { decode, frameRegion, sampleFrame, type Source } from './media'
import type { Settings, Transform } from './settings'

export interface Job {
  file: Blob
  source: string
  settings: Settings
  transform: Transform
  frame: number
}
export type Request = Job & ({ type: 'preview'; original: boolean } | { type: 'export'; format: Format })
export type Preview = {
  art: ImageBitmap; original?: ImageBitmap; grid: Grid
  count: number; delay: number; width: number; height: number
}
export type Reply =
  | { type: 'preview'; id: number; preview: Preview }
  | { type: 'export'; id: number; data: ArrayBuffer }
  | { type: 'progress'; id: number; current: number; total: number }
  | { type: 'error'; id: number; message: string }

const scope = self as unknown as DedicatedWorkerGlobalScope
let source: Source | undefined
let sourceId = ''
let cache: { key: string; data: Uint8ClampedArray } | undefined

async function prepare(job: Job, active: Source) {
  const frame = await active.frame(job.frame)
  const region = frameRegion(frame, job.transform)
  const { metrics, glyphs } = await measure(job.settings, scope.fonts)
  const { columns, rows } = dimensions(region.width, region.height, job.settings.columns, metrics)
  const key = JSON.stringify([job.source, job.frame, job.transform, columns, rows])
  if (cache?.key !== key) {
    const w = columns * sampleX
    const h = rows * sampleY
    const raster = sampleFrame(frame, job.transform, w, h)
    cache = { key, data: raster.getContext('2d')!.getImageData(0, 0, w, h).data }
  }
  return { frame, region, grid: convert(cache.data, columns, rows, metrics, glyphs, job.settings) }
}

async function gif(job: Job, active: Source, id: number) {
  const encoder = GIFEncoder()
  for (let frame = 0; frame < active.count; frame++) {
    const prepared = await prepare({ ...job, frame }, active)
    const canvas = render(prepared.grid, job.settings, 960, 920_000)
    const { width, height } = canvas
    const rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
    const transparent = job.settings.transparency === 'Preserve'
    const colors = quantize(rgba, transparent ? 255 : 256)
    const indices = applyPalette(rgba, colors)
    if (transparent) {
      const clear = colors.length
      colors.push([0, 0, 0])
      for (let i = 0; i < indices.length; i++) if (rgba[i * 4 + 3] < 96) indices[i] = clear
    }
    encoder.writeFrame(indices, width, height, {
      palette: colors, delay: prepared.frame.delay, repeat: active.count === 1 ? -1 : active.repeat,
      transparent, transparentIndex: colors.length - 1, dispose: transparent ? 2 : 1,
    })
    if (encoder.bytesView().byteLength > 125 * 1024 * 1024) throw new Error('The GIF exceeds 125 MB. Try fewer columns or a smaller font.')
    scope.postMessage({ type: 'progress', id, current: frame + 1, total: active.count } satisfies Reply)
  }
  encoder.finish()
  return encoder.bytes().buffer as ArrayBuffer
}

async function gifJson(job: Job, active: Source, id: number) {
  const encoder = new TextEncoder()
  const first = await prepare({ ...job, frame: 0 }, active)
  const metadata = imageMetadata(first.grid, first.region)
  const frameDurationsMs: number[] = []
  const suffix = '\n]\n}\n'
  const separator = ',\n'
  const parts: BlobPart[] = []
  const maxBytes = 128 * 1024 * 1024
  let bytes = suffix.length
  for (let index = 0; index < active.count; index++) {
    const { frame, grid } = index === 0 ? first : await prepare({ ...job, frame: index }, active)
    frameDurationsMs.push(frame.delay)
    const encoded = encoder.encode(jsonRows(grid))
    bytes += encoded.byteLength + (index > 0 ? separator.length : 0)
    if (bytes > maxBytes) throw new Error('The JSON exceeds 128 MiB. Try fewer columns.')
    if (index > 0) parts.push(separator)
    parts.push(encoded)
    scope.postMessage({ type: 'progress', id, current: index + 1, total: active.count } satisfies Reply)
  }
  const duration = frameDurationsMs.reduce((sum, delay) => sum + delay, 0)
  const fps = active.count * 1000 / duration
  const prefix = `{\n"metadata": ${JSON.stringify({ ...metadata, fps, frameDurationsMs })},\n"frames": [\n`
  if (bytes + prefix.length > maxBytes) throw new Error('The JSON exceeds 128 MiB. Try fewer columns.')
  return new Blob([prefix, ...parts, suffix], { type: 'application/json' }).arrayBuffer()
}

scope.onmessage = async ({ data }: MessageEvent<Request & { id: number }>) => {
  const { id } = data
  try {
    if (!source || data.source !== sourceId) {
      source?.close()
      source = undefined
      cache = undefined
      source = await decode(data.file)
      sourceId = data.source
    }
    if (data.type === 'export') {
      let result: ArrayBuffer
      if (data.format === 'GIF') result = await gif(data, source, id)
      else if (data.format === 'JSON' && source.isGif) result = await gifJson(data, source, id)
      else {
        const { grid, region } = await prepare(data, source)
        result = data.format === 'JSON'
          ? new TextEncoder().encode(json(grid, region)).buffer
          : await exportStill(data.format, grid, data.settings)
      }
      scope.postMessage({ type: 'export', id, data: result } satisfies Reply, [result])
      return
    }
    const { frame, grid, region } = await prepare(data, source)
    const art = render(grid, data.settings, 4096, 8_000_000).transferToImageBitmap()
    const scale = Math.min(1, 1600 / Math.max(region.width, region.height))
    const original = data.original
      ? sampleFrame(frame, data.transform, Math.max(1, Math.round(region.width * scale)), Math.max(1, Math.round(region.height * scale))).transferToImageBitmap()
      : undefined
    const preview = {
      art, original, grid, count: source.count, delay: frame.delay,
      width: Math.round(region.width), height: Math.round(region.height),
    }
    const transfer: Transferable[] = [art, grid.cells.buffer]
    if (grid.colors) transfer.push(grid.colors.buffer)
    if (original) transfer.push(original)
    scope.postMessage({ type: 'preview', id, preview } satisfies Reply, transfer)
  } catch (error) {
    scope.postMessage({ type: 'error', id, message: error instanceof Error ? error.message : String(error) } satisfies Reply)
  }
}
