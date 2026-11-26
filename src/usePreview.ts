import { useEffect, useRef, useState } from 'react'
import { Engine } from './engine/client'
import type { Job, Preview } from './engine/worker'
import { discard } from './workspace'

type Callback = (preview: Preview) => void
type QueueItem = { job: Job; accept: Callback; fail: (error: Error) => void }

export function usePreview(job?: Job) {
  const [result, setResult] = useState<{ source: string; preview: Preview }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const engine = useRef<Engine>(null)
  const current = useRef<Preview>(undefined)
  const key = useRef('')
  const latest = useRef<QueueItem>(undefined)
  const working = useRef(false)

  useEffect(() => {
    return () => {
      latest.current = undefined
      engine.current?.close()
      engine.current = null
      discard(current.current)
    }
  }, [])

  useEffect(() => {
    if (!job) return
    const worker = engine.current ??= new Engine()
    setError('')
    setBusy(true)
    let stale = false
    latest.current = {
      job,
      accept(next) {
        if (stale) { discard(next); return }
        const previous = current.current
        if (!next.original && previous?.original) {
          next.original = previous.original
          previous.original = undefined
        }
        current.current = next
        key.current = JSON.stringify([job.source, job.transform, job.frame])
        setResult({ source: job.source, preview: next })
        setBusy(false)
        // Canvas layout effects paint the new bitmap before releasing the old one.
        requestAnimationFrame(() => discard(previous))
      },
      fail(reason) {
        if (stale) return
        setError(reason.message)
        setBusy(false)
      },
    }
    async function flush() {
      if (working.current) return
      working.current = true
      while (latest.current) {
        const item = latest.current
        latest.current = undefined
        const nextKey = JSON.stringify([item.job.source, item.job.transform, item.job.frame])
        try {
          const result = await worker.run({ ...item.job, type: 'preview', original: key.current !== nextKey })
          item.accept(result.preview)
        } catch (reason) { item.fail(reason as Error) }
      }
      working.current = false
    }
    const timer = window.setTimeout(() => { void flush() }, 24)
    return () => { stale = true; window.clearTimeout(timer) }
  }, [job])

  return { preview: result?.source === job?.source ? result?.preview : undefined, busy, error }
}
