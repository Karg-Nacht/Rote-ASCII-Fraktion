import type { Transform } from './settings'

interface GifTrack { frameCount: number; repetitionCount: number }
interface GifDecoder {
  tracks: { ready: Promise<void>; selectedTrack: GifTrack | null }
  completed: Promise<void>
  decode(options: { frameIndex: number }): Promise<{ image: VideoFrame }>
  close(): void
}

const Decoder = (globalThis as typeof globalThis & {
  ImageDecoder?: { new (options: { type: string; data: ArrayBuffer }): GifDecoder }
}).ImageDecoder

export interface Source {
  isGif: boolean
  count: number
  repeat: number
  frame(index: number): Promise<Frame>
  close(): void
}

export interface Frame {
  drawable: ImageBitmap | VideoFrame
  width: number
  height: number
  delay: number
}

function isGif(data: Uint8Array) {
  return data.length >= 6 && String.fromCharCode(...data.subarray(0, 6)).match(/^GIF8[79]a$/) !== null
}

export async function decode(file: Blob): Promise<Source> {
  if (file.size > 80 * 1024 * 1024) throw new Error('Images can be up to 80 MB.')
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const gif = isGif(header)
  const valid = gif || (header[0] === 137 && header[1] === 80 && header[2] === 78 && header[3] === 71) ||
    (header[0] === 255 && header[1] === 216) || (header[0] === 66 && header[1] === 77) ||
    (String.fromCharCode(...header.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...header.subarray(8, 12)) === 'WEBP')
  if (!valid) throw new Error('Choose a PNG, JPEG, WebP, BMP or GIF image.')
  if (gif && Decoder) {
    const decoder = new Decoder({ type: 'image/gif', data: await file.arrayBuffer() })
    try {
      await decoder.tracks.ready
      await decoder.completed
      const track = decoder.tracks.selectedTrack
      if (!track?.frameCount) throw new Error('The GIF contains no frames.')
      let cached: { index: number; frame: Frame } | undefined
      return {
        isGif: true,
        count: track.frameCount,
        repeat: Number.isFinite(track.repetitionCount) ? track.repetitionCount || -1 : 0,
        async frame(index) {
          index = Math.min(track.frameCount - 1, Math.max(0, index))
          if (index === cached?.index) return cached.frame
          const { image } = await decoder.decode({ frameIndex: index })
          cached?.frame.drawable.close()
          const frame = { drawable: image, width: image.displayWidth, height: image.displayHeight, delay: Math.max(20, (image.duration ?? 100_000) / 1000) }
          cached = { index, frame }
          return frame
        },
        close() { cached?.frame.drawable.close(); decoder.close() },
      }
    } catch (error) {
      decoder.close()
      throw error
    }
  }
  if (gif) throw new Error('Animated GIF decoding requires the Electron desktop app.')
  const bitmap = await createImageBitmap(file)
  return {
    isGif: false, count: 1, repeat: 0,
    async frame() { return { drawable: bitmap, width: bitmap.width, height: bitmap.height, delay: 100 } },
    close: () => bitmap.close(),
  }
}

export function frameRegion(frame: Frame, transform: Transform) {
  const odd = transform.rotation % 180 !== 0
  const width = odd ? frame.height : frame.width
  const height = odd ? frame.width : frame.height
  const [left, top, right, bottom] = transform.crop
  return {
    width: Math.max(1, width * (right - left) / 100),
    height: Math.max(1, height * (bottom - top) / 100),
    cx: width * (0.5 - left / 100), cy: height * (0.5 - top / 100),
  }
}

export function sampleFrame(frame: Frame, transform: Transform, width: number, height: number) {
  const region = frameRegion(frame, transform)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.scale(width / region.width, height / region.height)
  ctx.translate(region.cx, region.cy)
  ctx.rotate(transform.rotation * Math.PI / 180)
  ctx.drawImage(frame.drawable, -frame.width / 2, -frame.height / 2, frame.width, frame.height)
  return canvas
}
