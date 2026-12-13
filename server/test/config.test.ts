import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'

const KEY = 'a'.repeat(64)

describe('settings', () => {
  it('has safe defaults for development', () => {
    const c = loadConfig({})
    expect(c).toMatchObject({ NODE_ENV: 'development', PORT: 4000, HOST: '127.0.0.1', FIBER_NETWORK: 'testnet', TRUST_PROXY: 0 })
    expect(c.WEB_ORIGINS).toEqual(['http://localhost:5173'])
  })

  it('accepts several origins and drops a trailing slash', () => {
    expect(loadConfig({ WEB_ORIGIN: 'https://a.example/, https://b.example' }).WEB_ORIGINS).toEqual([
      'https://a.example',
      'https://b.example',
    ])
  })

  it('needs an https origin in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/WEB_ORIGIN: is required in production/)
    expect(() => loadConfig({ NODE_ENV: 'production', WEB_ORIGIN: 'http://applybond.example', SECRET_KEY: KEY })).toThrow(/must use https/)
    expect(loadConfig({ NODE_ENV: 'production', WEB_ORIGIN: 'https://applybond.example', SECRET_KEY: KEY }).WEB_ORIGINS).toEqual([
      'https://applybond.example',
    ])
  })

  it('matches origins the way browsers send them', () => {
    expect(loadConfig({ WEB_ORIGIN: 'https://ApplyBond.Example' }).WEB_ORIGINS).toEqual(['https://applybond.example'])
  })

  it('refuses an origin with a path', () => {
    expect(() => loadConfig({ WEB_ORIGIN: 'https://applybond.example/app' })).toThrow(/scheme and host only/)
  })

  it('reports every problem at once, without echoing values', () => {
    let message = ''
    try {
      loadConfig({ PORT: 'not-a-port', FIBER_NETWORK: 'secret-value-123', NODE_ENV: 'staging' })
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toMatch(/PORT/)
    expect(message).toMatch(/FIBER_NETWORK/)
    expect(message).toMatch(/NODE_ENV/)
    expect(message).not.toContain('secret-value-123')
  })

  it('needs a real secret key in production, and refuses the Fiber stand-in there', () => {
    const prod = { NODE_ENV: 'production', WEB_ORIGIN: 'https://applybond.example' }
    expect(() => loadConfig(prod)).toThrow(/SECRET_KEY: is required in production/)
    expect(() => loadConfig({ ...prod, SECRET_KEY: 'too-short' })).toThrow(/SECRET_KEY: must be 32 bytes/)
    expect(() => loadConfig({ ...prod, SECRET_KEY: KEY, FIBER_MODE: 'fake' })).toThrow(/FIBER_MODE: cannot be fake in production/)
    const ok = loadConfig({ ...prod, SECRET_KEY: KEY })
    expect(ok.FIBER_MODE).toBe('off')
    expect(ok.SECRET_KEY).toEqual(Buffer.from(KEY, 'hex'))
    expect(loadConfig({ ...prod, SECRET_KEY: Buffer.alloc(32, 7).toString('base64url') }).SECRET_KEY).toEqual(Buffer.alloc(32, 7))
  })

  it('needs a node URL to use a real Fiber node', () => {
    expect(() => loadConfig({ FIBER_MODE: 'rpc' })).toThrow(/FIBER_RPC_URL: is required when FIBER_MODE is rpc/)
    expect(() => loadConfig({ FIBER_MODE: 'rpc', FIBER_RPC_URL: 'ftp://127.0.0.1:8227' })).toThrow(/FIBER_RPC_URL: must be an http\(s\) URL/)
    expect(loadConfig({ FIBER_MODE: 'rpc', FIBER_RPC_URL: 'http://127.0.0.1:8227' })).toMatchObject({ FIBER_MODE: 'rpc', FIBER_RPC_URL: 'http://127.0.0.1:8227' })
  })

  it('uses the Fiber stand-in and a fixed key outside production', () => {
    const dev = loadConfig({})
    expect(dev.FIBER_MODE).toBe('fake')
    expect(dev.SECRET_KEY).toHaveLength(32)
  })

  it('keeps the stand-in and the fixed key to a server only this machine can reach', () => {
    const exposed = { NODE_ENV: 'development', HOST: '0.0.0.0' }
    expect(() => loadConfig(exposed)).toThrow(/SECRET_KEY: is required unless HOST is 127.0.0.1/)
    expect(() => loadConfig({ ...exposed, SECRET_KEY: KEY, FIBER_MODE: 'fake' })).toThrow(/FIBER_MODE: can only be fake when HOST is 127.0.0.1/)
    expect(loadConfig({ ...exposed, SECRET_KEY: KEY }).FIBER_MODE).toBe('off')
    for (const HOST of ['127.0.0.1', 'localhost', '::1']) expect(loadConfig({ HOST }).FIBER_MODE).toBe('fake')
  })

  it('never prints the secret key', () => {
    let message = ''
    try {
      loadConfig({ NODE_ENV: 'production', SECRET_KEY: 'my-secret-key-value' })
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).not.toContain('my-secret-key-value')
  })

  it('refuses out-of-range numbers', () => {
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/)
    expect(() => loadConfig({ TRUST_PROXY: '-1' })).toThrow(/TRUST_PROXY/)
    expect(() => loadConfig({ WRITE_LIMIT_PER_MINUTE: '0' })).toThrow(/WRITE_LIMIT_PER_MINUTE/)
  })
})
