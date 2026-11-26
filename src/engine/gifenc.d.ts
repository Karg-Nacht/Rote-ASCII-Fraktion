declare module 'gifenc' {
  type Pixels = Uint8Array | Uint8ClampedArray
  export function quantize(pixels: Pixels, maxColors: number): number[][]
  export function applyPalette(pixels: Pixels, palette: number[][]): Uint8Array
  export function GIFEncoder(): {
    writeFrame(indices: Uint8Array, width: number, height: number, options: {
      palette: number[][]; delay: number; repeat: number; transparent: boolean; transparentIndex: number; dispose: number
    }): void
    bytes(): Uint8Array
    bytesView(): Uint8Array
    finish(): void
  }
}
