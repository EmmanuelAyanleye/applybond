import express, { Router } from 'express'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { requireEmployer } from '../auth/session.ts'
import { employerById, publicEmployer } from '../employers.ts'
import { badRequest, notFound } from '../errors.ts'
import { parse, requiredText as text } from '../validate.ts'

const profileBody = z.object({ name: text('name', 80), company: text('company name', 80) })

// The app sends a 256 × 256 image as a data URL, well under these limits.
const MAX_LOGO_CHARS = 200_000
export const LOGO_BODY_LIMIT = '220kb'
const MAX_LOGO_BYTES = 150_000

const logoBody = z.object({ logo: z.union([z.null(), z.string().max(MAX_LOGO_CHARS, 'Upload an image under 150 kB.')]) })

const signatures: Record<string, (b: Buffer) => boolean> = {
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
}

// Only plain raster images, and only when the bytes really are what the label says. SVG can carry scripts.
function decodeLogo(dataUrl: string) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
  if (!match) throw badRequest('Upload a PNG, JPEG or WebP image.')
  const [, type, base64] = match
  const bytes = Buffer.from(base64!, 'base64')
  if (bytes.length > MAX_LOGO_BYTES) throw badRequest('Upload an image under 150 kB.')
  if (bytes.length < 12) throw badRequest('That file is not the image type it says it is.')
  if (!signatures[type!]!(bytes)) throw badRequest('That file is not the image type it says it is.')
  return { type: type!, bytes }
}

export function employerRoutes({ db, config }: Deps) {
  const router = Router()
  const signedIn = requireEmployer(db, config)

  router.patch('/employer/me', signedIn, (req, res) => {
    const input = parse(profileBody, req.body)
    db.prepare('UPDATE employers SET name = ?, company = ?, updated_at = ? WHERE id = ?').run(
      input.name,
      input.company,
      Date.now(),
      res.locals.employer.id,
    )
    res.json({ employer: publicEmployer(employerById(db, res.locals.employer.id)) })
  })

  // Public, so job cards can show it. Each version has its own URL, so it's cached for a year.
  router.get('/employers/:id/logo', (req, res) => {
    const row = db.prepare('SELECT logo, logo_type FROM employers WHERE id = ?').get(req.params.id) as
      | { logo: Uint8Array | null; logo_type: string | null }
      | undefined
    if (!row?.logo || !row.logo_type) throw notFound('This employer has no logo.')
    res.setHeader('Content-Type', row.logo_type)
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.setHeader('Content-Disposition', 'inline; filename="logo"')
    res.end(Buffer.from(row.logo))
  })

  return router
}

// Mounted above the app's 16 kB JSON parser, with its own larger limit, since an image is bigger than any form.
export function logoUploadRoute({ db, config }: Deps) {
  const router = Router()
  router.post('/employer/logo', requireEmployer(db, config), express.json({ limit: LOGO_BODY_LIMIT, strict: true }), (req, res) => {
    const { logo } = parse(logoBody, req.body)
    const id = res.locals.employer.id
    if (logo === null) {
      db.prepare('UPDATE employers SET logo = NULL, logo_type = NULL, logo_version = logo_version + 1, updated_at = ? WHERE id = ?').run(
        Date.now(),
        id,
      )
    } else {
      const { type, bytes } = decodeLogo(logo)
      db.prepare('UPDATE employers SET logo = ?, logo_type = ?, logo_version = logo_version + 1, updated_at = ? WHERE id = ?').run(
        bytes,
        type,
        Date.now(),
        id,
      )
    }
    res.json({ employer: publicEmployer(employerById(db, id)) })
  })
  return router
}
