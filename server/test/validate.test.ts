import express from 'express'
import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { errorHandler } from '../src/errors.ts'
import { parse } from '../src/validate.ts'

const schema = z.object({
  title: z.string({ error: 'Give the job a title.' }).trim().min(1, 'Give the job a title.').max(120, 'Keep the title under 120 characters.'),
  hours: z.union([z.literal(24), z.literal(48), z.literal(72)]),
})

describe('parse', () => {
  it('returns the cleaned value', () => {
    expect(parse(schema, { title: '  Designer ', hours: 48 })).toEqual({ title: 'Designer', hours: 48 })
  })

  it('uses the schema message when it has one', () => {
    expect(() => parse(schema, { title: '', hours: 24 })).toThrow('Give the job a title.')
    expect(() => parse(schema, { title: 'x'.repeat(121), hours: 24 })).toThrow('Keep the title under 120 characters.')
    expect(() => parse(schema, { title: 42, hours: 24 })).toThrow('Give the job a title.')
  })

  it("names the field instead of zod's own wording", () => {
    expect(() => parse(schema, { title: 'ok', hours: 99 })).toThrow('Check the hours field.')
    expect(() => parse(schema, null)).toThrow('Check what you sent.')
  })
})

// A throwaway route, to prove any route that uses parse answers with the documented error.
describe('a route using parse', () => {
  it('answers 400 bad_request, and an unexpected crash answers 500 without details', async () => {
    const app = express()
    app.use(express.json())
    app.post('/jobs', (req, res) => {
      res.json(parse(schema, req.body))
    })
    app.get('/boom', () => {
      throw new Error('database password is hunter2')
    })
    app.get('/items/:id', (req, res) => {
      res.json({ id: req.params.id })
    })
    app.use(errorHandler)
    const server = app.listen(0)
    await new Promise<void>((r) => server.once('listening', () => r()))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    const bad = await fetch(`${base}/jobs`, { method: 'POST', body: '{"title":"","hours":24}', headers: { 'Content-Type': 'application/json' } })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: { code: 'bad_request', message: 'Give the job a title.' } })

    const original = console.error
    console.error = () => {}
    const boom = await fetch(`${base}/boom`)
    console.error = original
    expect(boom.status).toBe(500)
    const text = await boom.text()
    expect(JSON.parse(text)).toEqual({ error: { code: 'server_error', message: 'Something went wrong on our side. Please try again.' } })
    expect(text).not.toContain('hunter2')

    // A broken %-escape in the path is the client's mistake: 400, and nothing logged as a crash.
    let logged = 0
    console.error = () => {
      logged++
    }
    for (const path of ['/items/%', '/items/%E0%A4%A']) {
      expect(await (await fetch(`${base}${path}`)).json()).toEqual({ error: { code: 'bad_request', message: 'Check what you sent.' } })
    }
    console.error = original
    expect(logged).toBe(0)

    server.close()
  })
})
