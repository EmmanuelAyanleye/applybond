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

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    HOST: z.string().min(1).default('127.0.0.1'),
    DATABASE_PATH: z.string().min(1).default('data/applybond.db'),
    WEB_ORIGIN: z.string().optional(),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    FIBER_NETWORK: z.enum(['testnet', 'mainnet']).default('testnet'),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    WRITE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
    SIGNUP_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(10),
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
    const { WEB_ORIGIN: _drop, ...rest } = env
    return { ...rest, WEB_ORIGINS: origins }
  })

export type Config = z.output<typeof schema>

// Fails fast with every problem at once. Values are never printed, since some settings will be secrets.
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(env)
  if (result.success) return result.data
  const problems = result.error.issues.map((i) => `  ${i.path.join('.') || 'settings'}: ${i.message}`)
  throw new Error(`The server settings are invalid:\n${[...new Set(problems)].join('\n')}`)
}
