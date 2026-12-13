import { createHash } from 'node:crypto'
import { z } from 'zod'

// An origin is scheme + host (+ port), nothing after it: that's what browsers send in the Origin header.
function origin(value: string) {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value.replace(/\/$/, '')
  } catch {
    return false
  }
}

// A server listening on one of these can only be reached from this machine.
export const isLocalHost = (host: string) => ['127.0.0.1', 'localhost', '::1'].includes(host)

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    HOST: z.string().min(1).default('127.0.0.1'),
    DATABASE_PATH: z.string().min(1).default('data/applybond.db'),
    WEB_ORIGIN: z.string().optional(),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    // Shared with the web host (Vercel), which sends it with the visitor's IP. Without it every visitor coming
    // through that host would share one rate limit.
    PROXY_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
    FIBER_NETWORK: z.enum(['testnet', 'mainnet']).default('testnet'),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    WRITE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
    SIGNUP_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(10),
    APPLY_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(20),
    // CV uploads read at once, across all visitors, and the most unpaid applications' files can take on disk.
    UPLOADS_AT_ONCE: z.coerce.number().int().min(1).max(20).default(3),
    UPLOAD_READ_SECONDS: z.coerce.number().int().min(1).max(300).default(60),
    UNPAID_CV_LIMIT_MB: z.coerce.number().int().min(10).default(500),
    // off: no node, nothing that moves a stake can run. fake: an in-memory stand-in for development and tests.
    // rpc: a real fnn node at FIBER_RPC_URL.
    FIBER_MODE: z.enum(['off', 'fake', 'rpc']).optional(),
    FIBER_RPC_URL: z.url({ protocol: /^https?$/, error: 'must be an http(s) URL, like http://127.0.0.1:8227' }).optional(),
    // 32 random bytes as hex or base64url. Encrypts the hold-invoice secrets.
    SECRET_KEY: z.string().optional(),
    // Where spam stakes are forwarded, shown on the public transparency page. Unset until it's published.
    CHARITY_ADDRESS: z
      .string()
      .trim()
      .regex(/^(ckt|ckb)1[02-9ac-hj-np-z]{20,300}$/, 'must be a CKB address (ckt1… on testnet, ckb1… on mainnet)')
      .optional(),
    // The private key of the wallet that pays spam stakes on to CHARITY_ADDRESS. Without it they wait.
    FORWARDER_KEY: z.string().optional(),
    // A CKB node's JSON-RPC, for the forwarder. Defaults to the public node for FIBER_NETWORK.
    CKB_RPC_URL: z.url({ protocol: /^https$/, error: 'must be an https URL' }).optional(),
    // CKB can't send less than the cell that holds it (61 CKB for a plain address), so stakes are batched.
    FORWARD_MIN_CKB: z.coerce.number().int().min(61).max(100_000).default(61),
    // Testnet only: a Fiber node of ours that pays an applicant's stake when they have no Fiber wallet, so anyone
    // can try the whole flow. Off unless set. Small stakes only, and limited per IP.
    TESTNET_PAYER_RPC_URL: z.url({ protocol: /^https?$/, error: 'must be an http(s) URL, like http://127.0.0.1:8237' }).optional(),
    TESTNET_PAY_MAX_CKB: z.coerce.number().int().min(1).max(1000).default(20),
    TESTNET_PAY_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(10),
    // Stakes our node has paid that can be held at once for one visitor.
    TESTNET_PAY_HELD_PER_VISITOR: z.coerce.number().int().min(1).default(3),
  })
  .transform((env, ctx) => {
    const raw = env.WEB_ORIGIN ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:5173')
    // Browsers send origins in lower case, so the list is normalised the same way.
    const origins = raw
      .split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean)
      .map((o) => (origin(o.toLowerCase()) ? new URL(o).origin : o))
    if (!origins.length) ctx.addIssue({ code: 'custom', path: ['WEB_ORIGIN'], message: 'is required in production' })
    for (const o of origins) {
      if (!origin(o)) ctx.addIssue({ code: 'custom', path: ['WEB_ORIGIN'], message: 'must be scheme and host only, like https://applybond.example' })
      else if (env.NODE_ENV === 'production' && !o.startsWith('https://'))
        ctx.addIssue({ code: 'custom', path: ['WEB_ORIGIN'], message: 'must use https in production' })
    }
    const production = env.NODE_ENV === 'production'
    // The stand-in node and the fixed key are only for a server no one else can reach, so a deployment that
    // forgets NODE_ENV=production fails to start instead of taking free stakes.
    const local = isLocalHost(env.HOST)
    const fiberMode = env.FIBER_MODE ?? (production || !local ? 'off' : 'fake')
    if (env.CHARITY_ADDRESS && !env.CHARITY_ADDRESS.startsWith(env.FIBER_NETWORK === 'testnet' ? 'ckt1' : 'ckb1')) {
      ctx.addIssue({ code: 'custom', path: ['CHARITY_ADDRESS'], message: `must be a ${env.FIBER_NETWORK} address` })
    }
    if (production && fiberMode === 'fake') ctx.addIssue({ code: 'custom', path: ['FIBER_MODE'], message: 'cannot be fake in production' })
    else if (!local && fiberMode === 'fake')
      ctx.addIssue({ code: 'custom', path: ['FIBER_MODE'], message: 'can only be fake when HOST is 127.0.0.1, localhost or ::1' })
    if (env.TESTNET_PAYER_RPC_URL && env.FIBER_NETWORK !== 'testnet')
      ctx.addIssue({ code: 'custom', path: ['TESTNET_PAYER_RPC_URL'], message: 'is only allowed on testnet' })
    if (fiberMode === 'rpc' && !env.FIBER_RPC_URL) ctx.addIssue({ code: 'custom', path: ['FIBER_RPC_URL'], message: 'is required when FIBER_MODE is rpc' })
    const rawForwarderKey = env.FORWARDER_KEY?.trim().replace(/^0x/i, '')
    const forwarderKey = rawForwarderKey && /^[0-9a-f]{64}$/i.test(rawForwarderKey) ? Buffer.from(rawForwarderKey, 'hex') : null
    if (env.FORWARDER_KEY && !forwarderKey) ctx.addIssue({ code: 'custom', path: ['FORWARDER_KEY'], message: 'must be a 32-byte private key as 64 hex characters' })
    if (env.FORWARDER_KEY && !env.CHARITY_ADDRESS) ctx.addIssue({ code: 'custom', path: ['FORWARDER_KEY'], message: 'needs CHARITY_ADDRESS to send to' })
    let secretKey = env.SECRET_KEY ? keyBytes(env.SECRET_KEY) : null
    if (env.SECRET_KEY && !secretKey) ctx.addIssue({ code: 'custom', path: ['SECRET_KEY'], message: 'must be 32 bytes, as 64 hex characters or 43 base64url characters' })
    if (!env.SECRET_KEY && production) ctx.addIssue({ code: 'custom', path: ['SECRET_KEY'], message: 'is required in production' })
    else if (!env.SECRET_KEY && !local)
      ctx.addIssue({ code: 'custom', path: ['SECRET_KEY'], message: 'is required unless HOST is 127.0.0.1, localhost or ::1' })
    // Outside production a fixed key keeps local data readable across restarts. It protects nothing.
    secretKey ??= createHash('sha256').update('applybond development key, never for production').digest()
    const { WEB_ORIGIN: _o, SECRET_KEY: _k, FIBER_MODE: _f, FORWARDER_KEY: _w, ...rest } = env
    return {
      ...rest,
      WEB_ORIGINS: origins,
      FIBER_MODE: fiberMode,
      SECRET_KEY: secretKey,
      FORWARDER_KEY: forwarderKey ? `0x${forwarderKey.toString('hex')}` : null,
      CKB_RPC_URL: env.CKB_RPC_URL ?? (env.FIBER_NETWORK === 'testnet' ? 'https://testnet.ckb.dev/' : 'https://mainnet.ckb.dev/'),
    }
  })

function keyBytes(value: string) {
  const v = value.trim()
  const bytes = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, 'hex') : /^[\w-]{43}$/.test(v) ? Buffer.from(v, 'base64url') : null
  return bytes?.length === 32 ? bytes : null
}

export type Config = z.output<typeof schema>

// Fails fast with every problem at once. Values are never printed, since some settings will be secrets.
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(env)
  if (result.success) return result.data
  const problems = result.error.issues.map((i) => `  ${i.path.join('.') || 'settings'}: ${i.message}`)
  throw new Error(`The server settings are invalid:\n${[...new Set(problems)].join('\n')}`)
}
