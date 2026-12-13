import { argon2, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(argon2)

// OWASP's minimum for argon2id: 19 MiB of memory, 2 passes, 1 lane.
const PARAMS = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 }

async function hashWith(password: string, nonce: Buffer, p = PARAMS) {
  return (await derive('argon2id', { message: password, nonce, ...p })) as Buffer
}

// Stored in the standard PHC format, so the cost can be raised later without breaking old hashes.
export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const tag = await hashWith(password, salt)
  return `$argon2id$v=19$m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${salt.toString('base64url')}$${tag.toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string) {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w-]+)\$([\w-]+)$/.exec(stored)
  if (!match) return false
  const [, m, t, p, salt, tag] = match
  const expected = Buffer.from(tag!, 'base64url')
  const actual = await hashWith(password, Buffer.from(salt!, 'base64url'), {
    memory: Number(m),
    passes: Number(t),
    parallelism: Number(p),
    tagLength: expected.length,
  })
  return timingSafeEqual(actual, expected)
}

// Checked against when an email has no account, so a wrong email takes as long as a wrong password.
export const DUMMY_HASH = await hashPassword(randomBytes(24).toString('base64url'))
