import { createFakeApi } from './fake'
import { createHttpApi } from './http'
import { BASE } from './http'
import type { ApiClient, Application } from './types'

const asked = import.meta.env.VITE_API_MODE

// Production builds use the real API unless the demo is asked for by name. The dev server defaults to the demo.
export const apiMode: 'fake' | 'http' = asked === 'fake' || asked === 'http' ? asked : import.meta.env.DEV ? 'fake' : 'http'

export const api: ApiClient = apiMode === 'http' ? createHttpApi() : createFakeApi()

// Where the employer downloads an uploaded CV. Their session cookie goes with it, so only they can open it.
// The demo keeps only small files in the browser, so a larger one has nothing to download there.
export const cvDownloadUrl = (a: Application) =>
  a.cvFileUrl ?? (apiMode === 'http' ? `${BASE}/applications/${encodeURIComponent(a.id)}/cv` : null)
