import { useCallback, useState } from 'react'
import { defaults, identity, type Settings, type Transform } from './engine/settings'
import type { Preview } from './engine/worker'

export interface DocumentState { settings: Settings; transform: Transform }
export interface ImageSource { id: string; file: File }
export interface Recent extends ImageSource { document: DocumentState; updated: number }
export interface UserPreset { name: string; settings: Settings }
export const starter: DocumentState = { settings: defaults, transform: identity }

export function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem('raf.' + key) ?? 'null') ?? fallback }
  catch { return fallback }
}

export function writeLocal<T>(key: string, value: T) {
  localStorage.setItem('raf.' + key, JSON.stringify(value))
}

type Timeline = { past: DocumentState[]; present: DocumentState; future: DocumentState[]; group?: string; at?: number }
export function useDocument() {
  const [timeline, set] = useState<Timeline>(() => ({
    past: [], future: [],
    present: { settings: { ...defaults, ...readLocal('settings', defaults) }, transform: identity },
  }))
  const change = useCallback((update: (state: DocumentState) => DocumentState, group?: string) => {
    const at = performance.now()
    set(prev => {
      const present = update(prev.present)
      if (JSON.stringify(present) === JSON.stringify(prev.present)) return prev
      const merge = group && prev.group === group && at - (prev.at ?? 0) < 500
      return { present, past: merge ? prev.past : [...prev.past.slice(-49), prev.present], future: [], group, at }
    })
  }, [])
  const undo = useCallback(() => set(prev => {
    if (!prev.past.length) return prev
    return { present: prev.past.at(-1)!, past: prev.past.slice(0, -1), future: [prev.present, ...prev.future] }
  }), [])
  const redo = useCallback(() => set(prev => {
    if (!prev.future.length) return prev
    return { present: prev.future[0], past: [...prev.past, prev.present], future: prev.future.slice(1) }
  }), [])
  const replace = useCallback((present: DocumentState) => set({ present, past: [], future: [] }), [])
  return { document: timeline.present, change, undo, redo, replace, canUndo: !!timeline.past.length, canRedo: !!timeline.future.length }
}

let database: Promise<IDBDatabase> | undefined
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('raf-workspace-v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('projects', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return database
}

export async function recentProjects() {
  const db = await openDatabase()
  return new Promise<Recent[]>((resolve, reject) => {
    const request = db.transaction('projects').objectStore('projects').getAll()
    request.onsuccess = () => resolve((request.result as Recent[]).sort((a, b) => b.updated - a.updated))
    request.onerror = () => reject(request.error)
  })
}

export async function remember(project: Recent) {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('projects', 'readwrite')
    const store = transaction.objectStore('projects')
    store.put(project)
    const read = store.getAll()
    read.onsuccess = () => {
      const entries = (read.result as Recent[]).sort((a, b) => b.updated - a.updated)
      let bytes = 0
      for (const [index, entry] of entries.entries()) {
        bytes += entry.file.size
        if (index >= 8 || bytes > 180 * 1024 * 1024) store.delete(entry.id)
      }
    }
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
  return recentProjects()
}

export async function clearProjects() {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('projects', 'readwrite')
    transaction.objectStore('projects').clear()
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}

export function discard(preview?: Preview) {
  preview?.art.close()
  preview?.original?.close()
}

declare global {
  interface Window {
    desktop?: {
      readImage(): Promise<Uint8Array<ArrayBuffer> | null>
      copyText(text: string): Promise<void>
      save(name: string, data: Uint8Array<ArrayBuffer>): Promise<string | null>
      chooseBatchDirectory(): Promise<boolean>
      saveBatch(name: string, data: Uint8Array<ArrayBuffer>): Promise<string>
    }
  }
}
