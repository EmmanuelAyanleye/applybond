import type { Db } from './db/index.ts'
import { notFound } from './errors.ts'

export type EmployerRow = {
  id: string
  name: string
  email: string
  company: string
  password_hash: string
  logo_type: string | null
  logo_version: number
}

// What the API shows about an employer. The password hash and logo bytes never leave the server.
export function publicEmployer(row: EmployerRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    company: row.company,
    logoUrl: row.logo_type ? logoUrl(row.id, row.logo_version) : null,
  }
}

// Versioned, so a changed logo gets a new address and browsers can cache each one for good.
export const logoUrl = (id: string, version: number) => `/api/employers/${encodeURIComponent(id)}/logo?v=${version}`

export function employerById(db: Db, id: string) {
  const row = db
    .prepare('SELECT id, name, email, company, password_hash, logo_type, logo_version FROM employers WHERE id = ?')
    .get(id) as EmployerRow | undefined
  if (!row) throw notFound('That account no longer exists.')
  return row
}
