import type { Reply, Request } from './worker'

type Result = Extract<Reply, { type: 'preview' | 'export' }>

export class Engine {
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private pending?: { resolve: (value: Result) => void; reject: (reason: Error) => void; progress?: (current: number, total: number) => void }
  private id = 0

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const request = this.pending
      if (!request || data.id !== this.id) return
      if (data.type === 'progress') {
        request.progress?.(data.current, data.total)
        return
      }
      this.pending = undefined
      if (data.type === 'error') request.reject(new Error(data.message))
      else request.resolve(data)
    }
    this.worker.onerror = event => {
      this.pending?.reject(new Error(event.message || 'The image worker stopped.'))
      this.pending = undefined
    }
  }

  run<T extends Request['type']>(request: Extract<Request, { type: T }>, progress?: (current: number, total: number) => void) {
    if (this.pending) throw new Error('Image worker is busy.')
    return new Promise<Extract<Result, { type: T }>>((resolve, reject) => {
      this.pending = { resolve: value => resolve(value as Extract<Result, { type: T }>), reject, progress }
      this.worker.postMessage({ ...request, id: ++this.id })
    })
  }

  close() {
    this.worker.terminate()
    this.pending?.reject(new Error('Cancelled'))
    this.pending = undefined
  }
}
