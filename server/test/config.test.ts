import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'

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
    expect(() => loadConfig({ NODE_ENV: 'production', WEB_ORIGIN: 'http://applybond.example' })).toThrow(/must use https/)
    expect(loadConfig({ NODE_ENV: 'production', WEB_ORIGIN: 'https://applybond.example' }).WEB_ORIGINS).toEqual([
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

  it('refuses out-of-range numbers', () => {
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/)
    expect(() => loadConfig({ TRUST_PROXY: '-1' })).toThrow(/TRUST_PROXY/)
    expect(() => loadConfig({ WRITE_LIMIT_PER_MINUTE: '0' })).toThrow(/WRITE_LIMIT_PER_MINUTE/)
  })
})
