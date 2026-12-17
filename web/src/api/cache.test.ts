import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearCached, readCached, writeCached } from './cache'

let store: Map<string, string>

// A stand-in for localStorage whose stored keys show up in Object.keys, as they do in a browser.
beforeEach(() => {
  store = new Map()
  const api = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  vi.stubGlobal(
    'localStorage',
    new Proxy(api, { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('page cache', () => {
  it('gives back what was written, per id', () => {
    writeCached('jobs:[]', [{ id: 'job_1' }])
    expect(readCached('jobs:[]')).toEqual([{ id: 'job_1' }])
    expect(readCached('job:["job_2"]')).toBeUndefined()
  })

  it('clears only its own keys', () => {
    store.set('applybond-demo', 'keep')
    writeCached('dashboard:["emp_1"]', [{ id: 'job_1' }])
    clearCached()
    expect(readCached('dashboard:["emp_1"]')).toBeUndefined()
    expect(store.get('applybond-demo')).toBe('keep')
  })

  it('skips very large results and ignores damaged entries', () => {
    writeCached('big', 'x'.repeat(300_000))
    expect(readCached('big')).toBeUndefined()
    store.set('applybond:cache:v1:bad', '{not json')
    expect(readCached('bad')).toBeUndefined()
  })

  it('keeps only the newest 20 entries, counting a re-read as new', () => {
    for (let i = 0; i < 20; i++) writeCached(`job:${i}`, { i })
    writeCached('job:0', { i: 0 })
    writeCached('job:20', { i: 20 })
    expect(readCached('job:1')).toBeUndefined()
    expect(readCached('job:0')).toEqual({ i: 0 })
    expect(readCached('job:20')).toEqual({ i: 20 })
    expect([...store.keys()].filter((k) => k.startsWith('applybond:cache:v1:') && !k.endsWith('@order'))).toHaveLength(20)
    clearCached()
    expect([...store.keys()]).toEqual([])
  })

  it('keeps working when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(() => writeCached('jobs:[]', [])).not.toThrow()
    expect(readCached('jobs:[]')).toBeUndefined()
    expect(() => clearCached()).not.toThrow()
  })
})
